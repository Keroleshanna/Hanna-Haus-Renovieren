// Local tests of the form, storage, email, consent and counting. Usage: CHROME=/path/chrome node lokaltest.js <websiteDir> <label> <php> <workDir> [part 1..9]
// Taken over from v3.5. Changed for the new pages: the form is on anfrage.html, 28 pages, review sentence on index.html, field name in the privacy text, new part 9 checks (N..).
// Part 7 covers the legal decisions of 24 Dec 2026 (v3.5). The parts are independent (own ports, storage, browser) and can run at the same time. Without a part: all.
// Real PHP servers (4 x "php -S" behind a small local proxy, because Windows PHP handles one request at a time),
// fake TLS mail server, headless Chrome with an empty throwaway profile. Google/Meta requests are caught inside the
// browser and answered by stubs; every other outside host is unreachable. Nothing leaves this computer.
const fs=require('fs'),path=require('path'),os=require('os'),http=require('http'),net=require('net'),tls=require('tls'),cp=require('child_process');
process.env.TZ='Europe/Berlin'; // wie anfrage-lib.php
const [,,SITE,LABEL,PHP,WORK,PART]=process.argv;const OFF=(+PART||0)*200+(+process.env.PORTPLUS||0),part=n=>!PART||+PART===n;
const PROD_IMG=SITE;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const results=[];
function check(name,ok,ev){results.push({name,ok,ev});console.log((ok?'PASS ':'FAIL ')+name+'  ['+(typeof ev==='string'?ev:JSON.stringify(ev))+']');}

fs.rmSync(WORK,{recursive:true,force:true});fs.mkdirSync(WORK,{recursive:true});
const WEB=path.join(WORK,'public_html'),STORE=path.join(WORK,'anfragen-speicher'),BLOCK=path.join(WORK,'blockiert');
fs.cpSync(SITE,WEB,{recursive:true});fs.copyFileSync(path.join(PROD_IMG,'style.css'),path.join(WEB,'style.css'));
fs.writeFileSync(BLOCK,'this is a file, so no storage folder can be created below it');
fs.writeFileSync(path.join(WEB,'mail-config.php'),`<?php return ['host'=>'localhost','port'=>${2465+OFF},'user'=>'test@example.test','pass'=>'fake-local-only'];\n`);
// throwaway certificate
const crt=path.join(WORK,'c.pem'),key=path.join(WORK,'k.pem');
cp.execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',crt,'-days','2','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost'],{stdio:'ignore',env:{...process.env,MSYS_NO_PATHCONV:'1'}});
const ext=path.join(path.dirname(PHP),'ext');
// PHP mail(): Windows spricht SMTP, Linux ruft sendmail auf. Dieses kleine Programm leitet beides an denselben Test-Server.
const SENDMAIL=path.join(WORK,'sendmail.js');
fs.writeFileSync(SENDMAIL,`let t='';process.stdin.setEncoding('latin1').on('data',d=>t+=d).on('end',()=>{
const q=['EHLO test','MAIL FROM:<a@example.test>','RCPT TO:<b@example.test>','DATA',t.replace(/\\r?\\n/g,'\\r\\n')+'\\r\\n.','QUIT'];let b='',ok=false;
const s=require('net').connect(${2525+OFF},'127.0.0.1');s.setEncoding('latin1');s.on('error',()=>process.exit(1)).on('close',()=>process.exit(ok?0:1));
s.on('data',d=>{b+=d;let m;while((m=/^(\\d{3})( |-)[^\\n]*\\n/.exec(b))){b=b.slice(m[0].length);if(m[2]==='-')continue;if(+m[1]>=400){s.destroy();return;}if(q.length===1)ok=true;const n=q.shift();if(n===undefined){s.end();return;}s.write(n+'\\r\\n','latin1');}});});`);
const ini=path.join(WORK,'php.ini');
fs.writeFileSync(ini,`openssl.cafile="${crt}"\nSMTP=127.0.0.1\nsmtp_port=${2525+OFF}\nsendmail_path="'${process.execPath}' '${SENDMAIL}'"\nerror_log="${path.join(WORK,'php-error.log')}"\nlog_errors=On\ndisplay_errors=Off\n`);

// ---- fake mail servers
let mode='ok',alarmDown=false;const mails=[],alarms=[];
function smtp(sock,box,forceOk){
  let buf='',data=false;sock.setEncoding('latin1');sock.on('error',()=>{});
  const m=()=>forceOk?'ok':mode;
  if(m()==='down'){sock.destroy();return;}
  sock.write('220 fake\r\n');
  sock.on('data',d=>{buf+=d;for(;;){
    if(data){const i=buf.indexOf('\r\n.\r\n');if(i<0)return;const raw=buf.slice(0,i);buf=buf.slice(i+5);data=false;
      const [h,...b]=raw.split('\r\n\r\n');const sub=(/Subject: =\?UTF-8\?B\?(.*?)\?=/.exec(h)||[])[1]||'';
      box.push({subject:Buffer.from(sub,'base64').toString(),body:Buffer.from(b.join(''),'base64').toString(),raw,at:Date.now()});sock.write('250 ok\r\n');continue;}
    const i=buf.indexOf('\r\n');if(i<0)return;const l=buf.slice(0,i);buf=buf.slice(i+2);
    if(/^(EHLO|HELO)/i.test(l))sock.write('250 fake\r\n');
    else if(/^AUTH/.test(l)){sock.write('334 x\r\n');sock._auth=2;}
    else if(sock._auth>0){sock._auth--;sock.write(sock._auth?'334 x\r\n':'235 ok\r\n');}
    else if(/^MAIL/i.test(l))sock.write('250 ok\r\n');
    else if(/^RCPT/i.test(l))sock.write(m()==='tempfail'?'451 try later\r\n':m()==='permfail'?'550 rejected\r\n':'250 ok\r\n');
    else if(/^DATA/i.test(l)){data=true;sock.write('354 go\r\n');}
    else if(/^QUIT/i.test(l)){sock.end('221 bye\r\n');}
    else sock.write('250 ok\r\n');}});
}
const kids=[];
function phpServer(port,store){
  const c=cp.spawn(PHP,['-c',ini,'-S','127.0.0.1:'+port,'-t',WEB],{env:{...process.env,ANFRAGE_SPEICHER:store},stdio:['ignore','ignore','ignore']});kids.push(c);
}
let storage='ok',rr=0,claimFail=0,claimDelay=0;const httpLog=[];
const cookieless=['host','content-type','content-length','referer','origin','sec-fetch-site','user-agent'];
const proxy=http.createServer((q,s)=>{
  const chunks=[];q.on('data',d=>chunks.push(d));q.on('end',()=>{
    const body=Buffer.concat(chunks);
    if(q.url.startsWith('/img/')||q.url==='/favicon.ico'){const f=path.join(PROD_IMG,decodeURIComponent(q.url.split('?')[0]));if(fs.existsSync(f)&&fs.statSync(f).isFile()){s.end(fs.readFileSync(f));}else{s.statusCode=404;s.end();}return;}
    if(q.url.startsWith('/anfrage-zaehlen.php')&&claimFail>0){claimFail--;httpLog.push({m:q.method,u:q.url,st:'connection cut by test'});q.socket.destroy();return;}
    const port=storage==='ok'?9100+OFF+(rr++%4):9110+OFF;const h={};for(const k of cookieless)if(q.headers[k])h[k]=q.headers[k];
    h['content-length']=body.length;
    const r=http.request({host:'127.0.0.1',port,path:q.url,method:q.method,headers:h},p=>{
      const out=[];p.on('data',d=>out.push(d));p.on('end',()=>{const b=Buffer.concat(out);
        httpLog.push({m:q.method,u:q.url,st:p.statusCode,loc:p.headers.location,body:/zaehlen/.test(q.url)?b.toString():undefined,req:/zaehlen/.test(q.url)?body.toString():undefined});
        const hh={...p.headers};delete hh['transfer-encoding'];delete hh.connection;s.writeHead(p.statusCode,hh);s.end(b);});});
    r.on('error',e=>{s.statusCode=502;s.end(String(e));});r.end(body);
  });
});
const BASE=`http://localhost:${8099+OFF}/`;

// ---- storage helpers
const LOCKHEAD='<?php http_response_code(404); exit; ?>\n';
function records(){if(!fs.existsSync(STORE))return[];return fs.readdirSync(STORE).filter(f=>/^anfrage-[a-f0-9]{12}\.php$/.test(f)).map(f=>JSON.parse(fs.readFileSync(path.join(STORE,f),'utf8').slice(LOCKHEAD.length)));}
function editRec(id,fn){const p=path.join(STORE,`anfrage-${id}.php`);const a=JSON.parse(fs.readFileSync(p,'utf8').slice(LOCKHEAD.length));fn(a);fs.writeFileSync(p,LOCKHEAD+JSON.stringify(a,null,4)+'\n');}
const slim=r=>({id:r.id,status:r.status,versuche:r.versuche,fields:Object.keys(r).join()});
function cron(...a){return new Promise(res=>cp.execFile(PHP,['-c',ini,path.join(WEB,'anfrage-nachsenden.php'),...a],{env:{...process.env,ANFRAGE_SPEICHER:STORE}},(e,o,er)=>res((o+er).trim())));}
async function reset(){await sleep(150);mode='ok';alarmDown=false;storage='ok';claimFail=0;mails.length=0;alarms.length=0;events.length=0;httpLog.length=0;outside.length=0;fs.rmSync(STORE,{recursive:true,force:true});fs.mkdirSync(STORE);}
async function post(fields,hdr={}){const r=await fetch(BASE+'anfrage.php',{method:'POST',redirect:'manual',headers:{...hdr},body:new URLSearchParams(fields)});return{st:r.status,loc:r.headers.get('location'),text:await r.text()};}
const marked=r=>(/<meta name="anfrage-nr" content="([a-f0-9]{12})"/.exec(r.text)||[])[1]||'';

// ---- Chrome over CDP
const events=[],outside=[],jsErrors=[],echt=[];
// Part 8 uses the real Google and Meta scripts (downloaded copies in Echte_Skripte). Every request they make is caught and answered here, nothing is sent.
const ECHT={};if(+PART===8)for(const [k,n] of [['ga','gtag.js'],['fb','fbevents.js'],['cfg','config.js']])ECHT[k]=fs.readFileSync(path.join(__dirname,'Echte_Skripte',n),'utf8');
const STUB_GA=`(function(){function s(a){a=[].slice.call(a);if(a[0]==='event')new Image().src='https://www.google-analytics.com/g/collect?en='+a[1]+'&lead='+((a[2]||{}).lead_id||'');}
var d=window.dataLayer,p=d.push;d.forEach(s);d.push=function(a){s(a);return p.apply(d,arguments)};})();`;
const STUB_FB=`(function(){function s(a){a=[].slice.call(a);if(a[0]==='track')new Image().src='https://www.facebook.com/tr?ev='+a[1]+'&lead='+((a[3]||{}).eventID||'');}
var q=fbq.queue;fbq.callMethod=function(){s(arguments)};q.forEach(s);})();`;
async function chrome(port,bfcache){
  const prof=path.join(WORK,'chrome-'+port);
  const c=cp.spawn(process.env.CHROME,['--no-sandbox','--headless=new',...(+PART===8?['--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36','--disable-blink-features=AutomationControlled']:[]),'--remote-debugging-port='+port,'--user-data-dir='+prof,'--no-first-run','--no-default-browser-check','--disable-sync','--disable-background-networking','--disable-component-update','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1',...(bfcache?[]:['--disable-features=BackForwardCache']),'about:blank'],{stdio:'ignore'});kids.push(c);
  let v;for(let i=0;i<60;i++){try{v=await(await fetch(`http://127.0.0.1:${port}/json/version`)).json();break;}catch{await sleep(250);}}
  const ws=new WebSocket(v.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
  let n=0;const wait={},subs=[];
  ws.onmessage=m=>{const j=JSON.parse(m.data);if(j.id){const w=wait[j.id];delete wait[j.id];j.error?w[1](new Error(j.error.message)):w[0](j.result);}else subs.forEach(f=>f(j));};
  const send=(method,params={},sessionId)=>new Promise((a,b)=>{wait[++n]=[a,b];ws.send(JSON.stringify({id:n,method,params,sessionId}));});
  return{send,subs,close:()=>{try{ws.close()}catch{}},async page(){
    const{browserContextId}=await send('Target.createBrowserContext');
    return newPage(browserContextId);
    async function newPage(ctx){
      const{targetId}=await send('Target.createTarget',{url:'about:blank',browserContextId:ctx});
      const{sessionId:s}=await send('Target.attachToTarget',{targetId,flatten:true});
      const S=(m,p)=>send(m,p,s);
      subs.push(async j=>{if(j.sessionId!==s)return;
        if(j.method==='Runtime.exceptionThrown')jsErrors.push(j.params.exceptionDetails.exception?.description||j.params.exceptionDetails.text);
        if(j.method==='Fetch.requestPaused'){const u=j.params.request.url,id=j.params.requestId;
          if(u.startsWith(BASE)){S('Fetch.continueRequest',{requestId:id}).catch(()=>{});return;}
          outside.push(u);const q=new URL(u);let b='',t='text/javascript';
          if(part(8)){const rq=j.params.request;echt.push({u,t:decodeURIComponent((u+' '+(rq.postData||'')+' '+JSON.stringify(rq.headers)).replace(/%(?![0-9a-f]{2})/gi,'%25')),at:Date.now()});b=/gtag\/js/.test(u)?ECHT.ga:/fbevents/.test(u)?ECHT.fb:/signals\/config/.test(u)?ECHT.cfg:'';}
          else if(/gtag\/js/.test(u))b=STUB_GA;else if(/fbevents/.test(u))b=STUB_FB;
          else{t='image/gif';const e=q.searchParams.get('en')||q.searchParams.get('ev');events.push({net:/google/.test(q.host)?'GA4':'Meta',ev:e,lead:q.searchParams.get('lead')});}
          S('Fetch.fulfillRequest',{requestId:id,responseCode:200,responseHeaders:[{name:'Content-Type',value:t},{name:'Access-Control-Allow-Origin',value:'*'}],body:Buffer.from(b).toString('base64')}).catch(()=>{});}});
      await S('Page.enable');await S('Runtime.enable');await S('Fetch.enable',{patterns:[{urlPattern:'*'}]});
      await S('Page.addScriptToEvaluateOnNewDocument',{source:"window.addEventListener('pageshow',function(e){window.__persisted=e.persisted});"});
      const ev=async x=>{const r=await S('Runtime.evaluate',{expression:x,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||'eval');return r.result.value;};
      const until=async(x,ms=9000)=>{const t=Date.now();for(;;){try{if(await ev(x))return true;}catch{}if(Date.now()-t>ms)return false;await sleep(80);}};
      const P={ev,until,cookies:()=>S('Network.getCookies').then(q=>q.cookies.map(c=>({n:c.name,tage:c.session?'Sitzung':Math.round((c.expires-Date.now()/1000)/864)/100}))),sibling:()=>newPage(ctx),
        async go(u){await S('Page.navigate',{url:u.startsWith('http')?u:BASE+u});await sleep(200);await until("document.readyState==='complete'");},
        async reload(){await S('Page.reload');await sleep(400);await until("document.readyState==='complete'");},
        async back(marker){await ev('history.back()').catch(()=>{});const ok=await until(marker||"!!document.querySelector('form.f')");await until("document.readyState==='complete'");await sleep(250);return ok;},
        async consent(kind){await until("!!document.querySelector('.cc')");
          if(kind==='all'||kind==='none')await ev(`document.querySelector('.cc [data-a=${kind}]').click()`);
          else await ev(`document.querySelector('.cc [data-a=more]').click();document.querySelector('${kind==='stats'?'#cc-s':'#cc-m'}').checked=true;document.querySelector('.cc [data-a=save]').click()`);await sleep(200);},
        async fill(o={}){const d={name:'TEST Person',telefon:'0000 111222',ort:'Teststadt',nachricht:'TEST kein Kunde',...o};
          await ev(`(function(){var d=${JSON.stringify(d)},f=document.querySelector('form.f');for(var k in d){f.elements[k].value=d[k];}f.elements.email.value='${o.email||'test@example.test'}';f.elements.datenschutz.checked=true;f.dispatchEvent(new Event('focusin',{bubbles:true}));})()`);},
        async submit(clicks=1){await ev(`(function(){var b=document.querySelector('form.f button[type=submit]');for(var i=0;i<${clicks};i++)b.click();})()`);await until("!document.querySelector('form.f')&&document.readyState==='complete'&&!!document.querySelector('h1')",20000);await sleep(700);},
        size:(w,h)=>S('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false}),shot:()=>S('Page.captureScreenshot',{}).then(q=>q.data),
        h1:()=>ev("document.querySelector('h1').textContent"),url:()=>ev('location.href'),persisted:()=>ev('window.__persisted===true')};
      return P;
    }}};
}
const leads=n=>events.filter(e=>(n?e.net===n:true)&&(e.ev==='generate_lead'||e.ev==='Lead'));
const ga=()=>leads('GA4').length,meta=()=>leads('Meta').length;
const state=()=>({records:records().length,emails:mails.length,ga4:ga(),meta:meta()});
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const exp=(r,e,g,m)=>({records:r,emails:e,ga4:g,meta:m});

(async()=>{
  tls.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(crt)},s=>smtp(s,mails)).on('tlsClientError',()=>{}).listen(2465+OFF);
  net.createServer(s=>alarmDown?s.destroy():smtp(s,alarms,true)).listen(2525+OFF,'127.0.0.1');
  for(let i=0;i<4;i++)phpServer(9100+OFF+i,STORE);phpServer(9110+OFF,path.join(BLOCK,'x'));proxy.listen(8099+OFF);
  fs.mkdirSync(STORE,{recursive:true});
  console.log('Version: '+LABEL+(PART?' | part '+PART:'')+' | '+cp.execFileSync(PHP,['-v']).toString().split('\n')[0].trim()+' | '+new Date().toLocaleString('de-DE'));
  for(const f of fs.readdirSync(WEB).filter(f=>f.endsWith('.php')))cp.execFileSync(PHP,['-c',ini,'-l',path.join(WEB,f)]);
  await sleep(800);
  const A=await chrome(9333+OFF,true),B=part(1)?await chrome(9334+OFF,false):null;let p,x;
  const NEW=true;

  if(part(1)){
  await reset();p=await A.page();await p.go('anfrage.html');await p.consent('all');await p.fill();await p.submit();x=state();
  check('T01 normal submission: 1 stored, 1 email, 1 conversion',same(x,exp(1,1,1,1)),{...x,url:await p.url(),http:httpLog.filter(l=>l.m==='POST').map(l=>l.st+' '+(l.loc||l.body||''))});
  const ids=[...new Set(leads().map(l=>l.lead))];check('T02 event ID = stored ID = ID in the email',ids.length===1&&records()[0]?.id===ids[0]&&mails[0]?.body.includes('Anfrage-ID: '+ids[0]),{event:ids,stored:records().map(r=>r.id)});
  await p.reload();await p.reload();x=state();check('T03 thank-you page reloaded twice: nothing more',same(x,exp(1,1,1,1)),x);
  await p.ev("var k=localStorage.getItem('hannas_consent_v3');localStorage.clear();localStorage.setItem('hannas_consent_v3',k)");const realId=records()[0].id;
  // same-origin link, so the referrer looks like the form page
  const viaLink=async(pg,u)=>{await pg.go('anfrage.html');await pg.ev(`(function(){var a=document.createElement('a');a.href=${JSON.stringify(u)};document.body.appendChild(a);a.click();})()`);await pg.until("location.pathname.indexOf('danke')>-1&&document.readyState==='complete'");await sleep(700);};
  await viaLink(p,'danke.html?lead='+realId);x=state();check('T04 real ID used again after the browser memory was cleared: nothing more',same(x,exp(1,1,1,1)),x);

  await reset();p=await A.page();await p.go('anfrage.html');await p.consent('all');await p.fill();await p.submit(2);x=state();
  check('T05 double click: 1 stored, 1 email, 1 conversion',same(x,exp(1,1,1,1)),x);

  for(const [nm,Br] of [['page kept by the browser',A],['page loaded again by the browser',B]]){
    await reset();p=await Br.page();await p.go('anfrage.html');await p.consent('all');await p.fill();await p.submit();await p.back();const per=await p.persisted();
    const kept=await p.ev("document.querySelector('form.f').elements.telefon.value");await p.fill();await p.submit();x=state();
    check(`T06 back, same data again (${nm}): still 1/1/1`,same(x,exp(1,1,1,1)),{...x,fromBrowserMemory:per,formStillFilled:!!kept});
    await p.back();await p.fill();await p.submit();x=state();
    check(`T07 back and same data a third time (${nm}): still 1/1/1`,same(x,exp(1,1,1,1)),x);
    await p.back();await p.fill({nachricht:'TEST zweites Projekt, Kueche'});await p.submit();x=state();
    check(`T08 back, really new data (${nm}): exactly one more`,same(x,exp(2,2,2,2)),x);
  }

  await reset();p=await A.page();await p.go('anfrage.html');await p.consent('all');await p.go('danke.html');x=state();
  check('T09 thank-you page opened directly: 0',same(x,exp(0,0,0,0)),x);
  await p.go('danke.html?lead=abcdef123456');x=state();check('T10 invented ID, opened directly: 0',same(x,exp(0,0,0,0)),x);
  await viaLink(p,'danke.html?lead=abcdef123456&art=Fliesen');x=state();
  check('T11 invented ID, reached from our own page: 0',same(x,exp(0,0,0,0)),x);

  }
  if(part(2)){
  for(const [m,nm] of [['tempfail','server says 451'],['down','connection fails']]){
    await reset();mode=m;p=await A.page();await p.go('anfrage.html');await p.consent('all');await p.fill();await p.submit();x=state();
    const st=httpLog.find(l=>l.m==='POST'&&/anfrage.php/.test(l.u));
    check(`T12 mail fails for now (${nm}): stored, counted once at once`,same(x,exp(1,0,1,1)),{...x,http:st.st,page:await p.h1(),record:records().map(slim)});
    mode='ok';const o=await cron('--jetzt');x=state();
    check(`T13 cron sends it later (${nm}): 1 email, still 1 conversion`,same(x,exp(1,1,1,1))&&records()[0].status==='gesendet',{...x,cron:o,record:records().map(slim),subject:mails.map(q=>q.subject)});
    await p.reload();await p.back();await p.fill();await p.submit();x=state();
    check(`T14 reload and same data again after the cron (${nm}): nothing more`,same(x,exp(1,1,1,1)),x);
  }

  await reset();mode='permfail';p=await A.page();await p.go('anfrage.html');await p.consent('all');await p.fill();await p.submit();for(let i=0;i<8;i++)await cron('--jetzt');x=state();
  check('T15 email never works (550, 8 cron runs): lead kept, counted once',same(x,exp(1,0,1,1))&&records()[0].status==='offen'&&records()[0].text.includes('0000 111222'),{...x,record:records().map(slim),alarms:alarms.length});
  await p.back();await p.fill();await p.submit();x=state();check('T16 customer sends the same again while mail is broken: still 1/0/1',same(x,exp(1,0,1,1)),x);

  await reset();storage='broken';p=await A.page();await p.go('anfrage.html');await p.consent('all');await p.fill();await p.submit();x=state();
  check('T17 storage fails, email works: email arrives, 0 conversions',same(x,exp(0,1,0,0)),{...x,page:await p.h1(),location:httpLog.find(l=>l.m==='POST').loc});
  await reset();storage='broken';mode='permfail';p=await A.page();await p.go('anfrage.html');await p.consent('all');await p.fill();await p.submit();x=state();
  check('T18 storage and email both fail: honest error, 0 conversions',same(x,exp(0,0,0,0))&&/nicht gesendet/.test(await p.h1()),{...x,page:await p.h1()});

  }
  if(part(3)){
  for(const [k,g,m] of [['none',0,0],['stats',1,0],['marketing',0,1],['all',1,1]]){
    await reset();p=await A.page();await p.go('anfrage.html?gclid=TESTKLICK');const before=outside.length,ls0=await p.ev('Object.keys(localStorage).join()');await p.consent(k);await p.fill();await p.submit();x=state();
    const hosts=[...new Set(outside.map(u=>new URL(u).host))],cl=httpLog.filter(l=>/zaehlen/.test(l.u)).length;/* no counting request any more */
    check(`T19 consent "${k}": lead arrives, only allowed tools`,same(x,exp(1,1,g,m))&&before===0&&ls0===''&&hosts.some(h=>/google/.test(h))===!!g&&hosts.some(h=>/facebook/.test(h))===!!m&&mails[0].body.includes('gclid:     TESTKLICK')===!!m&&cl===0,{...x,requestsBeforeChoice:before,hosts,serverAskedToCount:cl});
    if(k==='none'){await p.reload();check('T20 consent "none": nothing about the lead in the browser',!(await p.ev("localStorage.getItem('hannas_leads')")),await p.ev('JSON.stringify(localStorage)'));}
  }
  await reset();mode='tempfail';p=await A.page();await p.go('anfrage.html');await p.consent('none');await p.fill();await p.submit();x=state();
  check('T21 consent "none" and mail failure: stored, no Google/Meta',same(x,exp(1,0,0,0))&&outside.length===0,{...x,outside:outside.length});
  await reset();p=await A.page();await p.go('anfrage.html');await p.fill();await p.submit();x=state();const nul=outside.length;await p.consent('all');await sleep(700);const y=state();
  check('T22 no choice before sending, accepted on the thank-you page: 0, then 1',same(x,exp(1,1,0,0))&&nul===0&&same(y,exp(1,1,1,1)),{before:x,after:y});

  // direct requests, without the browser
  const F={name:'TEST',telefon:'0000 333',email:'',ort:'Teststadt',leistung:'Fliesen',nachricht:'TEST',datenschutz:'ja'};
  const tok=c=>c.repeat(32);
  await reset();let r=await Promise.all([1,2,3,4].map(()=>post({...F,kennung:tok('a')})));check('T23 same token, 4 requests at once: 1 stored, 1 email',records().length===1&&mails.length===1,{records:records().length,emails:mails.length,http:r.map(q=>q.st)});
  await reset();r=await Promise.all(['a','b','c','d'].map(c=>post({...F,kennung:tok(c)})));check('T24 same data, 4 different tokens at once: 1 stored, 1 email',records().length===1&&mails.length===1,{records:records().length,emails:mails.length,ids:[...new Set(r.map(q=>q.loc))].length});
  await reset();r=[await post(F),await post(F)];check('T25 no JavaScript (no token), sent twice: 1 stored, 1 email',records().length===1&&mails.length===1,{records:records().length,emails:mails.length});
  await reset();r=[await post({...F,kennung:tok('a')}),await post({...F,kennung:tok('a'),nachricht:'TEST anderes Projekt'})];check('T26 same token but different data: not swallowed, 2 stored, 2 emails',records().length===2&&mails.length===2&&mails.every(m=>records().some(q=>m.body.includes('Anfrage-ID: '+q.id))),{records:records().length,emails:mails.length});
  if(NEW){
    await reset();r=await Promise.all(Array.from({length:20},()=>post({...F,kennung:tok('a')})));const id=records()[0].id,yes=r.filter(marked);
    check('T27 20 identical submissions at once: exactly 1 answer reports a new lead',yes.length===1&&marked(yes[0])===id,{new:yes.length,repeat:r.length-yes.length});
    r=[];for(const c of 'abcde')r.push(await post({...F,kennung:tok(c)}));check('T28 5 more submissions of the same data: none reports a new lead',r.every(q=>!marked(q)&&q.loc==='danke.html'),r.map(q=>q.st+' '+q.loc));
    r=[];for(const u of ['danke.html','danke.html?lead='+id,'danke.html?lead=abcdef123456&art=Fliesen','anfrage.php'])r.push(await fetch(BASE+u).then(async q=>({st:q.status,text:await q.text()})));const ep=await fetch(BASE+'anfrage-zaehlen.php',{method:'POST',body:'lead='+id}).then(q=>q.status);
    check('T29 page opened with a real or invented ID, GET on the form script: no new lead reported; counting address is gone',r.every(q=>!marked(q))&&ep===404,{pages:r.map(q=>q.st),countingAddress:ep});
    editRec(id,a=>{a.eingang='2026-01-01 10:00:00'});await post({...F,kennung:tok('e')});check('T30 same data again after more than 24 hours: new lead',records().length===2&&mails.length===2,{records:records().length,emails:mails.length});
    await cron();check('T31 fingerprint removed after 24 hours',records().find(q=>q.id===id).abdruck==='',records().map(q=>({eingang:q.eingang,abdruck:q.abdruck?'set':'empty'})));
    const all=fs.readdirSync(STORE).map(f=>fs.readFileSync(path.join(STORE,f),'utf8')).join('');check('T32 after sending no customer data left in storage',!/0000 333|0000333|Teststadt/.test(all),fs.readdirSync(STORE).length+' files searched');
    await reset();r=await fetch(BASE+'anfrage.php',{method:'POST',body:new URLSearchParams({...F,kennung:tok('a')})}).then(async q=>({st:q.status,cc:q.headers.get('cache-control'),text:await q.text()}));
    check('T33 answer to a new lead: thank-you page with status 200, not stored in any cache',r.st===200&&/no-store/.test(r.cc)&&/Vielen Dank!/.test(r.text)&&!!marked(r),{http:r.st,cache:r.cc});
    await reset();mode='tempfail';const c1=marked(await post({...F,kennung:tok('a')}));mode='ok';await cron('--jetzt');const c2=marked(await post({...F,kennung:tok('a')}));
    check('T34 reported as new while the email is open, submitted again after the cron: not new',!!c1&&!c2,[c1,c2]);
    await reset();fs.writeFileSync(path.join(STORE,'anfrage-0123456789ab.php'),LOCKHEAD+JSON.stringify({id:'0123456789ab',status:'offen',eingang:'2026-12-22 19:00:00',versuche:1,letzter_versuch:'2026-12-22 19:00:01',alarm:'',unklar:0,art:'Fliesen',email:'',betreff:'TEST alt',text:'TEST alter Stand'}));const o=await cron('--jetzt');
    check('T35 record written by the current live version is still sent by the cron',mails.length===1&&records()[0].status==='gesendet',{cron:o});
  }
  }
  if(part(4)){
  for(const pg of ['','badsanierung-bitburg.html','fliesen-boeden.html','kueche-renovieren.html','referenzen.html','tueren-fenster-trockenbau.html']){
    await reset();p=await A.page();await p.go(pg);await p.consent('all');await p.ev("(document.querySelector('main a.btn[href^=\"anfrage.html\"]')||document.querySelector('a.btn[href^=\"anfrage.html\"]')).click()");await p.until("!!document.querySelector('form.f')");await p.until("document.readyState==='complete'");await p.fill();await p.submit();const x1=state();await p.back();await p.fill();await p.submit();x=state();
    check('T38 form reached from '+(pg||'index.html')+': 1/1/1, same again: still 1/1/1',same(x1,exp(1,1,1,1))&&same(x,exp(1,1,1,1)),{first:x1,again:x});
  }
  if(NEW&&process.env.ALTSTAND){
    await reset();mode='tempfail';await post({name:'TEST',telefon:'0000 444',leistung:'Fliesen',datenschutz:'ja'});const had=records().map(slim);mode='ok';
    const o=await new Promise(res=>cp.execFile(PHP,['-c',ini,path.join(process.env.ALTSTAND,'anfrage-nachsenden.php'),'--jetzt'],{env:{...process.env,ANFRAGE_SPEICHER:STORE,ANFRAGE_MAILCONFIG:path.join(WEB,'mail-config.php')}},(e,o,er)=>res((o+er).trim())));
    check('T39 rollback: the old cron script sends a lead stored by the new version',mails.length===1&&records()[0].status==='gesendet',{before:had,oldCron:o});
  }
  }
  if(part(5)&&NEW){
  const crypto=require('crypto'),KF=path.join(STORE,'abdruck-schluessel.php'),getKey=()=>fs.readFileSync(KF,'utf8').slice(LOCKHEAD.length).split('-')[0];
  const raw=u=>new Promise((a,b)=>http.request({host:'127.0.0.1',port:9100+OFF,path:u},r=>{let t='';r.on('data',d=>t+=d).on('end',()=>a({st:r.statusCode,t}));}).on('error',b).end());
  const ago=h=>{const d=new Date(Date.now()-h*36e5),z=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())+' '+z(d.getHours())+':'+z(d.getMinutes())+':'+z(d.getSeconds());};
  const D={name:'Max  TEST',telefon:'0000 / 55-66',email:'Test@Example.test',ort:'Teststadt',leistung:'Fliesen',nachricht:'TEST Zeile1\nZeile2',badgroesse:'bis 5 m²',zeitraum:'später',budget:'unter 7.000 €',datenschutz:'ja'};
  await reset();await post({...D,quelle:'Website',src_utm_source:'google',src_landing:'/'});const r0=records()[0],k0=getKey();
  const norm=[D.name,'00005566',D.email,D.ort,D.leistung,D.nachricht,D.badgroesse,D.zeitraum,D.budget].map(v=>v.replace(/\s+/g,' ').trim().toLowerCase());
  const own=crypto.createHmac('sha256',k0).update(JSON.stringify(norm).replace(/[\u0080-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))).digest('hex').slice(0,32),stored=r0.abdruck.split('-').pop();
  check('S01 fingerprint = HMAC-SHA256 (first 32 hex) over exactly the 9 listed fields, recomputed outside PHP',own===stored,{stored,recomputed:own});
  await post({...D,quelle:'Andere',src_utm_source:'bing',src_landing:'/x',src_gclid:'ABC',src_ad:'ja',kennung:'b'.repeat(32)});const n1=records().length;
  const alt={name:'Andere',telefon:'0000 77',email:'b@example.test',ort:'Anderswo',leistung:'Boden',nachricht:'anders',badgroesse:'5–8 m²',zeitraum:'noch offen',budget:'über 25.000 €'};
  let n=n1,each=[];for(const q in alt){await post({...D,[q]:alt[q]});const m=records().length;each.push(m===n+1);n=m;}
  check('S02 source, campaign, click ID and token do not matter; each of the 9 fields does',n1===1&&each.every(Boolean)&&each.length===9,{sameAfterOtherSource:n1,changedFieldGivesNewLead:each.length});
  check('S03 key: 64 random hex characters behind the PHP guard, created on first use',/^[a-f0-9]{64}$/.test(k0)&&fs.readFileSync(KF,'utf8').startsWith(LOCKHEAD)&&!fs.readFileSync(KF,'utf8').includes('undefined'),{length:k0.length,file:path.basename(KF)});
  const res=[];for(const u of ['/abdruck-schluessel.php','/anfragen-speicher/abdruck-schluessel.php','/../anfragen-speicher/abdruck-schluessel.php','/%2e%2e/anfragen-speicher/abdruck-schluessel.php','/..%5canfragen-speicher%5cabdruck-schluessel.php'])res.push(await raw(u));
  check('S04 normal place (outside the web folder): 5 web requests, key never returned',res.every(q=>!q.t.includes(k0)&&!q.t.includes(r0.abdruck)),res.map(q=>q.st));
  const IN=path.join(WEB,'anfragen-speicher');fs.cpSync(STORE,IN,{recursive:true});const g=[await raw('/anfragen-speicher/abdruck-schluessel.php'),await raw('/anfragen-speicher/anfrage-'+r0.id+'.php'),await raw('/anfragen-speicher/protokoll.php')];fs.rmSync(IN,{recursive:true,force:true});
  check('S05 emergency place inside the web folder, without .htaccess: still 404 and empty',g.every(q=>q.st===404&&q.t===''),g.map(q=>[q.st,q.t.length]));
  await reset();mode='tempfail';const a1=await post(D),i1=records()[0],kk=getKey();mode='ok';await cron('--jetzt');const o1=await cron('--liste'),o2=await cron('--pruefen'),a2=await post(D);
  const seen=[JSON.stringify([a1,a2]),o1,o2,JSON.stringify(mails),JSON.stringify(alarms),fs.readFileSync(path.join(STORE,'protokoll.php'),'utf8')].join('');
  check('S06 key and fingerprint appear in no web answer, email, alarm, log or cron output',!seen.includes(kk)&&!seen.includes(i1.abdruck)&&alarms.length>0,{checked:seen.length+' characters',pruefen:o2.split('\n').filter(l=>/Schl/.test(l)).join()});
  await reset();await post(D);const ida=records()[0].id;editRec(ida,a=>a.eingang=ago(23.4));await cron();const b1=records()[0];const again=await post(D);editRec(ida,a=>a.eingang=ago(23.6));await cron();const b2=records()[0];
  check('S07 fingerprint kept and working at 23.4 h, gone at 23.6 h (first cleanup before 24 h)',b1.abdruck!==''&&!marked(again)&&b2.abdruck==='',{at23_4:!!b1.abdruck,at23_6:!!b2.abdruck});
  await reset();const kt='d'.repeat(32);await post({...D,kennung:kt});editRec(records()[0].id,a=>a.eingang=ago(48));await cron();const s8=await post({...D,kennung:kt});check('S08 after the fingerprint is gone, the same form token is still not a new lead',!marked(s8)&&records().length===1,records().length+' record');
  editRec(records()[0].id,a=>a.gesendet=ago(24*30-0.1));await cron();const s9=records().length;editRec(records()[0].id,a=>a.gesendet=ago(24*30+0.1));await cron();check('S09 sent lead: kept just before 30 full days, then the whole record is deleted',s9===1&&records().length===0,{before:s9,after:records().length});
  await reset();mode='permfail';await post(D);const idb=records()[0].id;editRec(idb,a=>a.eingang=ago(24.1));await cron();const b3=records()[0];
  check('S10 lead with open email: fingerprint also gone after 24 h, customer data kept',b3.abdruck===''&&b3.status==='offen'&&!!b3.text,{abdruck:b3.abdruck,status:b3.status});
  await reset();fs.writeFileSync(KF,LOCKHEAD+'kaputt');await post(D);await post(D);check('S11 damaged key file: submission and duplicate check work',/^[a-f0-9]{64}$/.test(getKey())&&records().length===1&&mails.length===1,{records:records().length,emails:mails.length});
  await reset();const put=(id,o)=>fs.writeFileSync(path.join(STORE,'anfrage-'+id+'.php'),LOCKHEAD+JSON.stringify({id,...o}));
  const ken='c'.repeat(32),oid=crypto.createHash('sha256').update(ken).digest('hex').slice(0,12);
  put(oid,{status:'gesendet',eingang:ago(1),gesendet:ago(1),versuche:1,art:'Fliesen'});put('0123456789ab',{status:'offen',eingang:ago(1),versuche:2,letzter_versuch:ago(1),alarm:'',unklar:0,art:'Bad',email:'',betreff:'TEST alt',text:'TEST alt'});put('0123456789ac',{status:'gesendet',eingang:ago(800),gesendet:ago(800),versuche:1,art:'Bad'});
  const q1=marked(await post({...D,kennung:ken}));const m1=mails.map(q=>q.subject);const co=await cron('--jetzt');
  check('S12 old v3.3-R2 records: same token is not a new lead, open one sent, expired one deleted',!q1&&mails.length===1&&/TEST alt/.test(mails[0].subject)&&records().length===2&&records().every(q=>q.status==='gesendet'),{reportedAsNew:!!q1,emailsAfterResubmit:m1,emailsTotal:mails.length,cron:co,left:records().length});
  p=await A.page();
  await p.go('datenschutz.html');check('S14 privacy page opens and has no draft marks left',await p.ev("!/ENTWURF|KLÄREN/.test(document.querySelector('main').innerText)"),await p.h1());
  }
  if(part(6)&&NEW){
  const crypto=require('crypto'),KF=path.join(STORE,'abdruck-schluessel.php'),KK=path.join(STORE,'abdruck-schluessel-kopie.php');
  const ago=h=>{const d=new Date(Date.now()-h*36e5),z=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())+' '+z(d.getHours())+':'+z(d.getMinutes())+':'+z(d.getSeconds());};
  const D={name:'TEST Person',telefon:'0000 5566',email:'k@example.test',ort:'Teststadt',leistung:'Fliesen',nachricht:'TEST',datenschutz:'ja'};
  const files=()=>fs.readdirSync(STORE).map(f=>{try{return fs.readFileSync(path.join(STORE,f),'utf8')}catch{return''}}).join('\n');
  const log=()=>{try{return fs.readFileSync(path.join(STORE,'protokoll.php'),'utf8')}catch{return''}};
  const put=(id,o)=>fs.writeFileSync(path.join(STORE,'anfrage-'+id+'.php'),LOCKHEAD+(typeof o==='string'?o:JSON.stringify({id,...o})));
  const has=id=>fs.existsSync(path.join(STORE,'anfrage-'+id+'.php'));
  const DAY=24;
  await reset();mode='permfail';await post({...D,kennung:'f'.repeat(32)});let id=records()[0].id;const kept=[];
  for(const d of [1,7,14,21,28,29]){editRec(id,a=>{a.eingang=ago(d*DAY);a.letzter_versuch=ago(2);});await cron();kept.push(has(id)&&records()[0].status==='offen'&&records()[0].text.includes('0000 5566'));}
  check('L01 mail server refuses for good, days 1 to 29: lead and customer data kept',kept.every(Boolean)&&mails.length===0,{days:[1,7,14,21,28,29],kept,tries:records()[0]?.versuche});
  editRec(id,a=>{a.eingang=ago(30*DAY-0.05);});await cron();const k30=has(id);
  editRec(id,a=>{a.eingang=ago(30*DAY+0.02);});const eco=await cron();
  check('L02 3 minutes before 30 days: kept; about 1 minute after: deleted',k30&&!has(id),{before:k30,after:has(id),emails:mails.length,cron:eco});
  check('L03 no customer data left in any storage file, deletion is logged',!/0000 5566|Teststadt|TEST Person/.test(files())&&log().includes(id+' | nach 30 Tagen gelöscht'),log().split('\n').filter(l=>/gelöscht/.test(l)));
  check('L04 nothing refers to the deleted lead except the log line',!fs.readdirSync(STORE).some(f=>f.includes(id)),fs.readdirSync(STORE).length+' files');
  await reset();mode='permfail';await post({...D,kennung:'a'.repeat(32)});id=records()[0].id;const e0=ago(20*DAY);editRec(id,a=>{a.eingang=e0;a.abdruck='';});await cron('--jetzt');await post({...D,kennung:'a'.repeat(32)});await cron('--jetzt');
  check('L05 retries and a repeated submission do not move the original date',records().find(q=>q.id===id)?.eingang===e0,{date:records().map(q=>q.eingang===e0)});
  await reset();mode='permfail';put('0123456789ab',{status:'offen',eingang:ago(30*DAY+1),versuche:5,letzter_versuch:ago(2),alarm:'',unklar:0,art:'Bad',email:'',betreff:'TEST alt',text:'TEST alt'});put('0123456789ac',{status:'offen',eingang:ago(29*DAY),versuche:5,letzter_versuch:ago(2),alarm:'',unklar:0,art:'Bad',email:'',betreff:'TEST alt2',text:'TEST alt2'});await cron();
  check('L06 undelivered leads of the live version: 30 days deleted, 29 days kept',!has('0123456789ab')&&has('0123456789ac'),{d30:has('0123456789ab'),d29:has('0123456789ac')});
  mode='ok';put('0123456789ad',{status:'offen',eingang:ago(31*DAY),versuche:50,letzter_versuch:ago(0.1),alarm:ago(1),unklar:0,art:'Bad',email:'',betreff:'TEST alt3',text:'TEST alt3'});await post(D);await sleep(300);
  check('L07 without Cron, a new successful submission also deletes',!has('0123456789ad')&&!mails.some(m=>/alt3/.test(m.subject)),{left:records().map(q=>q.status)});
  await reset();put('0123456789a1','{ "status": "offen", "eingang": "'+ago(31*DAY)+'", "text": "TEST kapu');put('0123456789a2','{ "status": "offen", "eingang": "'+ago(5*DAY)+'", "text": "TEST kapu');put('0123456789a3','kaputt');await cron();const d1=[has('0123456789a1'),has('0123456789a2'),has('0123456789a3')];
  const old=(Date.now()-31*864e5)/1000;fs.utimesSync(path.join(STORE,'anfrage-0123456789a3.php'),old,old);await cron();
  check('L08 damaged files: deleted after 30 days, younger ones kept and reported',same(d1,[false,true,true])&&!has('0123456789a3')&&has('0123456789a2')&&alarms.length>0,{first:d1,noDateAfter31Days:has('0123456789a3'),alarms:alarms.length});
  {await reset();const p0=path.join(STORE,'protokoll.php'),d=n=>new Date(Date.now()-n*864e5).toISOString().slice(0,10)+' 12:00:00 | ';fs.writeFileSync(p0,LOCKHEAD+LOCKHEAD+d(40)+'alt\n'+d(31)+'alt\n'+d(29)+'jung\n');await cron();const g=fs.readFileSync(p0,'utf8');
  check('L10 log: lines older than 30 days are deleted even if the head line is there twice, younger ones stay',!/alt/.test(g)&&/jung/.test(g)&&g.startsWith(LOCKHEAD)&&g.split('http_response_code').length===2,g.split('\n').length+' lines');}
  await reset();mode='permfail';await post(D);await cron();const al=alarms.map(q=>Buffer.from(q.raw,'latin1').toString()).join('');check('L09 warning email names the deletion date, no customer data',/wird gelöscht ab \d\d\.\d\d\.\d{4}/.test(al)&&!/0000 5566|TEST Person/.test(al),(/wird gelöscht ab [\d.: ]+/.exec(al)||[''])[0]);

  await reset();await post(D);await sleep(200);check('K01 first use: two key files, no warning',fs.existsSync(KF)&&fs.existsSync(KK)&&alarms.length===0,{warnings:alarms.length});
  fs.writeFileSync(KF,LOCKHEAD+'kaputt');await post(D);await sleep(200);
  check('K02 one key file damaged: repaired from the copy, same data still recognised',records().length===1&&mails.length===1&&fs.readFileSync(KF,'utf8')===(fs.existsSync(KK)?fs.readFileSync(KK,'utf8'):''),{records:records().length,emails:mails.length});
  await reset();await post(D);await sleep(200);{const t=fs.readFileSync(KF,'utf8'),n=LOCKHEAD.length;fs.writeFileSync(KF,t.slice(0,n)+(t[n]==='a'?'b':'a')+t.slice(n+1));}await post(D);await sleep(200);
  check('K03 a single wrong character in the key is noticed and repaired',records().length===1&&mails.length===1,{records:records().length,emails:mails.length});
  const breakAll=()=>{for(const f of [KF,KK])if(fs.existsSync(f)||f===KF)fs.writeFileSync(f,LOCKHEAD+'kaputt');};
  await reset();await post({...D,kennung:'a'.repeat(32)});const o1=records()[0].id;breakAll();const k4=await post({...D,kennung:'b'.repeat(32)});await sleep(400);const n2=records().find(q=>q.id!==o1);const cl=marked(k4);const am=alarms.map(q=>q.subject+' '+Buffer.from(q.raw,'latin1').toString()).join('');
  check('K04 both key files damaged, same data again: kept, marked with the earlier number, not counted',!!n2&&/Vielleicht doppelt/.test(mails[1]?.subject)&&mails[1].body.includes(o1)&&!cl,{records:records().length,subject:mails[1]?.subject,reportedAsNew:!!cl});
  check('K05 a warning email goes out, without customer data',/Doppelt-Erkennung/.test(am)&&/Conversion/.test(am)&&!/0000 5566|TEST Person|Teststadt/.test(am)&&/WARNUNG/.test(log()),alarms.map(q=>q.subject));
  await post({...D,kennung:'c'.repeat(32)});await sleep(200);check('K06 third submission: recognised with the new key',records().length===2&&mails.length===2,{records:records().length,emails:mails.length});
  await reset();await post({...D,kennung:'a'.repeat(32)});breakAll();await post({...D,kennung:'a'.repeat(32)});await sleep(200);check('K07 both damaged, same form token: still one lead, one email',records().length===1&&mails.length===1,{records:records().length,emails:mails.length});
  await reset();await post(D);const f1=records()[0].id;breakAll();const k8=await post({...D,leistung:'Türen',name:'TEST Neu',nachricht:'anderes'});await sleep(200);const f2=records().find(q=>q.id!==f1);check('K08 both damaged, other service: normal new lead, counted',!!f2&&!/Vielleicht/.test(mails[1].subject)&&marked(k8)===f2.id,{subject:mails[1]?.subject});
  await reset();await post(D);editRec(records()[0].id,a=>a.eingang=ago(24.1));breakAll();await post(D);await sleep(200);check('K09 old-key record older than 24 hours: normal new lead, no warning',records().length===2&&!mails.some(q=>/Vielleicht/.test(q.subject))&&alarms.length===0,{warnings:alarms.length});
  await reset();await post(D);const own=getOwn();function getOwn(){return records()[0].abdruck}breakAll();await cron();await cron();check('K10 Cron notices the damage by itself: one warning, not repeated',alarms.length===1&&/Doppelt-Erkennung/.test(alarms[0].subject),{warnings:alarms.length});
  await reset();await post(D);breakAll();alarmDown=true;await cron();const w0=alarms.length;alarmDown=false;await cron();check('K11 warning email fails: tried again at the next Cron run',w0===0&&alarms.length===1,{first:w0,second:alarms.length});
  await reset();fs.mkdirSync(path.join(KF,'x'),{recursive:true});fs.mkdirSync(path.join(KK,'x'),{recursive:true});await post(D);await post(D);await sleep(400);
  check('K12 key cannot be stored at all: leads still arrive, second one marked, warning sent',records().length===2&&mails.length===2&&/Vielleicht doppelt/.test(mails[1].subject)&&alarms.length===1,{records:records().length,subjects:mails.map(q=>q.subject),warnings:alarms.length});
  await reset();await post(D);await cron();const pr=await cron('--pruefen');check('P01 self-test: lock, key files, 30-day and 24-hour checks report OK',[/OK +Dateisperre/,/OK +Schlüsseldateien: 2/,/OK +Schlüsseldateien unbesch/,/OK +Keine nicht zugestellte/,/OK +Kein Fingerabdruck/].every(q=>q.test(pr)),pr.split('\n').filter(l=>/sperre|Schl|30 Tage|24 St/.test(l)));
  mode='permfail';await post({...D,name:'TEST zwei'});const z=records().find(q=>q.status==='offen');editRec(z.id,a=>{a.eingang=ago(31*DAY);});const p2=await cron('--pruefen');check('P02 self-test reports an overdue lead and an overdue fingerprint',/FEHLER +Keine nicht zugestellte/.test(p2)&&/FEHLER +Kein Fingerabdruck/.test(p2),p2.split('\n').filter(l=>/^FEHLER/.test(l)));
  }
  if(part(7)){
  const all=()=>fs.readdirSync(STORE).sort().filter(f=>!/schluessel/.test(f)),txt=()=>all().map(f=>fs.readFileSync(path.join(STORE,f),'utf8')).join('\n');
  const store=pg=>pg.ev("JSON.stringify({c:document.cookie.split('; ').filter(Boolean).map(function(x){return x.split('=')[0]}).sort(),l:Object.keys(localStorage).sort(),s:Object.keys(sessionStorage).sort()})").then(JSON.parse);
  const plant=pg=>pg.ev("['_ga','_ga_TEST','_gcl_au','_gcl_aw','_fbp','_fbc','fremd'].forEach(function(n){document.cookie=n+'=1; path=/'});['_gcl_ls','lastExternalReferrer','lastExternalReferrerTime','fremd'].forEach(function(n){localStorage.setItem(n,'1')})");
  const reopen=async(pg,a)=>{await pg.ev("document.querySelector('.cc-open').click()");await pg.ev(a);await sleep(900);await pg.until("document.readyState==='complete'");await sleep(300);};
  // W: withdrawal and what the server knows
  const seen={};for(const k of ['none','stats','marketing','all']){await reset();p=await A.page();await p.go('anfrage.html');await p.consent(k);await p.fill();await p.submit();
    seen[k]={rec:records().map(q=>Object.keys(q).join()+'|'+q.status+'|'+q.versuche+'|'+q.art),files:all().map(f=>f.replace(/[a-f0-9]{12}/,'ID')).sort(),req:httpLog.map(l=>l.m+' '+l.u.split('?')[0]+' '+l.st).filter(l=>/php|danke/.test(l)),log:txt().split('\n').filter(l=>/ \| /.test(l)).map(l=>l.replace(/^.{19}/,'').replace(/[a-f0-9]{12}/,'ID'))};}
  check('W01 server requests, stored fields, files and log are the same for all four consent choices',Object.values(seen).every(v=>same(v,seen.none))&&seen.none.req.length===1,Object.values(seen).every(v=>same(v,seen.none))?seen.none:seen);
  await reset();p=await A.page();await p.go('anfrage.html?gclid=TESTKLICK');await p.consent('all');await p.fill();await p.submit();const t0=txt();x=state();
  check('W02 after a counted lead: no counting time, no mark, no consent information on the server',same(x,exp(1,1,1,1))&&!/gezaehlt|zaehl|conversion|consent|einwillig/i.test(t0),{fields:Object.keys(records()[0]).join()});
  await plant(p);const b0=await store(p),n0=events.length;await reopen(p,"document.querySelector('.cc [data-a=none]').click()");await p.go('anfrage.html');await p.go('danke.html');const b1=await store(p);
  check('W03 all consent withdrawn: Google/Meta cookies and entries and the source data are deleted, foreign ones stay',b0.s.includes('hannas_src')&&same(b1,{c:['fremd'],l:['fremd','hannas_consent_v3'],s:[]}),{before:b0,after:b1});
  check('W04 after withdrawal: no further event or request to Google or Meta',events.length===n0,{eventsBefore:n0,after:events.length});
  await reopen(p,"document.querySelector('.cc [data-a=all]').click()");await p.go('anfrage.html');await p.fill();await p.submit();x=state();
  check('W05 withdrawn, consented again, same data again: no second conversion',same(x,exp(1,1,1,1)),x);
  await plant(p);await reopen(p,"document.querySelector('#cc-m').checked=false;document.querySelector('.cc [data-a=save]').click()");const b2=await store(p);
  check('W06 only marketing withdrawn: Meta, Google Ads and source data deleted, statistics kept',b2.c.includes('_ga')&&!b2.c.some(n=>/^_(gcl|fb)/.test(n))&&!b2.l.some(n=>/_gcl|External/.test(n))&&!b2.s.includes('hannas_src'),b2);
  await plant(p);await reopen(p,"document.querySelector('#cc-m').checked=true;document.querySelector('.cc [data-a=save]').click()");await plant(p);await reopen(p,"document.querySelector('#cc-s').checked=false;document.querySelector('.cc [data-a=save]').click()");const b3=await store(p);
  check('W07 only statistics withdrawn: Analytics and Google Ads deleted, Meta kept',!b3.c.some(n=>/^_g/.test(n))&&b3.c.includes('_fbp'),b3);
  const before=txt();p=await A.page();await p.go('anfrage.html');await p.consent('all');await reopen(p,"document.querySelector('.cc [data-a=none]').click()");check('W08 withdrawal on a second device: server data unchanged, and it holds nothing about counting',txt()===before&&!/gezaehlt|zaehl/i.test(before),{identical:txt()===before});
  await reset();p=await A.page();await p.go('anfrage.html');await p.ev("localStorage.setItem('hannas_consent_v2',JSON.stringify({stats:true,marketing:true}));localStorage.setItem('hannas_leads',JSON.stringify(['abcdef123456']))");await p.reload();const b4=await store(p);
  check('W09 visitor of the live version: old choice and old lead numbers removed, banner asks again, nothing loaded',!b4.l.length&&await p.ev("!!document.querySelector('.cc')")&&outside.length===0,b4);
  await reset();fs.writeFileSync(path.join(STORE,'anfrage-0123456789ab.php'),LOCKHEAD+JSON.stringify({id:'0123456789ab',status:'gesendet',eingang:'2026-12-23 19:00:00',gesendet:new Date().toISOString().slice(0,10)+' 00:00:00',versuche:1,art:'Bad',abdruck:'',gezaehlt:'2026-12-23 19:00:05'}));await cron();
  check('W10 record of the local v3.4: stored counting time is removed at the next cleanup, request time stays',records().length===1&&!('gezaehlt' in records()[0])&&records()[0].eingang==='2026-12-23 19:00:00',slim(records()[0]));
  await reset();p=await A.page();await p.go('anfrage.html');await p.consent('all');const tb=await p.sibling();await tb.go('anfrage.html');await tb.fill();const cl0=events.length;await tb.ev("document.querySelector('a[href^=\"tel:\"]').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))");await sleep(400);const cl1=events.length;await reopen(p,"document.querySelector('.cc [data-a=none]').click()");const cl2=events.length;await tb.ev("document.querySelector('a[href^=\"tel:\"]').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))");await tb.submit();x=state();
  check('W11 withdrawal in one tab stops a second open tab: no click event, no conversion, filled form still arrives',cl1>cl0&&events.length===cl2&&same(x,exp(1,1,0,0))&&/Zeitpunkt|Anfrage/.test(mails[0]?.body||''),{clickEventsBefore:cl1-cl0,eventsAfterWithdrawal:events.length-cl2,...x});
  // W12, W13: pages that were already open when consent was withdrawn somewhere else
  const CLICK="document.querySelector('a[href^=\"tel:\"]').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))";
  {await reset();p=await A.page();await p.go('anfrage.html');await p.consent('all');const t2=await p.sibling();await t2.go('anfrage.html?gclid=TESTKLICK&utm_source=TESTQ');const s0=await store(t2);
  await p.ev("document.querySelector('.cc-open').click()");await p.ev("document.querySelector('.cc [data-a=none]').click()");await sleep(900);const s1=await store(t2);
  check('W12 withdrawal in one tab: a second open tab forgets the source data at once, without a reload',s0.s.includes('hannas_src')&&!s1.s.includes('hannas_src'),{before:s0.s,after:s1.s});}
  {await reset();p=await A.page();await p.go('anfrage.html');await p.consent('all');await p.ev("location.href='referenzen.html'");await p.until("location.pathname.indexOf('referenzen')>-1&&document.readyState==='complete'");await sleep(300);
  await reopen(p,"document.querySelector('.cc [data-a=none]').click()");await p.back("location.pathname.indexOf('referenzen')<0");const per=await p.persisted(),n1=events.length;await p.ev(CLICK);await sleep(500);
  check('W13 withdrawal, then back to a page the browser kept: no event to Google or Meta',per&&events.length===n1,{keptByBrowser:per,eventsAfterWithdrawal:events.length-n1});}
  // O: source data only with marketing consent
  for(const k of ['none','stats','marketing']){await reset();p=await A.page();await p.go('anfrage.html?gclid=TESTKLICK&utm_source=TESTQ&utm_campaign=TESTK');await p.consent(k);const sk=await store(p);await p.fill();await p.submit();const b=mails[0].body,has=/TESTKLICK/.test(b)&&/TESTQ/.test(b)&&/Einstieg: +\//.test(b)&&/GoogleAds/.test(b),none=!/TESTKLICK|TESTQ|TESTK|GoogleAds/.test(b)&&/Einstieg: +-/.test(b)&&/Referrer: +-/.test(b);
    check('O0'+({none:1,stats:2,marketing:3})[k]+' consent "'+k+'": source data '+(k==='marketing'?'sent and remembered':'neither stored nor sent'),k==='marketing'?has&&sk.s.includes('hannas_src'):none&&!sk.s.length,b.split('\n').filter(l=>/^(Kanal|gclid|UTM|Einstieg|Referrer)/.test(l)));}
  // B: banner
  for(const w of [1280,375]){p=await A.page();await p.size(w,800);await p.go('anfrage.html');await p.until("!!document.querySelector('.cc')");
    const g=await p.ev("JSON.stringify(['all','none','more'].map(function(a){var e=document.querySelector('.cc [data-a='+a+']'),r=e.getBoundingClientRect(),c=getComputedStyle(e);return {t:e.textContent,w:Math.round(r.width),h:Math.round(r.height),y:Math.round(r.top),bg:c.backgroundColor,col:c.color,f:c.fontSize+c.fontWeight,vis:r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===e}}))").then(JSON.parse);
    if(w===1280||w===375)fs.writeFileSync(path.join(WORK,'banner-'+w+'.png'),Buffer.from(await p.shot(),'base64'));
    check('B01 banner at '+w+' px: accept and reject have the same size, colour and font, all three visible',g[0].w===g[1].w&&g[0].h===g[1].h&&g[0].bg===g[1].bg&&g[0].col===g[1].col&&g[0].f===g[1].f&&g.every(q=>q.vis),g);}
  await p.ev("document.querySelector('.cc [data-a=more]').click()");check('B02 categories: statistics and marketing separate, nothing ticked in advance',await p.ev("!document.querySelector('.cc-opts').hidden&&!document.querySelector('#cc-s').checked&&!document.querySelector('#cc-m').checked&&document.querySelectorAll('.cc-opts input').length===3"),await p.ev("document.querySelector('.cc-opts').innerText"));
  await p.size(320,568);const kl=await p.ev("JSON.stringify(['all','none','save'].map(function(a){var e=document.querySelector('.cc [data-a='+a+']');e.scrollIntoView({block:'nearest'});var r=e.getBoundingClientRect(),b=document.querySelector('.cc-in').getBoundingClientRect();return b.top>=0&&r.top>=b.top&&r.bottom<=b.bottom&&r.bottom<=innerHeight}))").then(JSON.parse);check('B04 small phone 320 x 568 with categories open: banner fits and every button can be reached',kl.every(Boolean),kl);
  await reset();const pgs=fs.readdirSync(WEB).filter(f=>f.endsWith('.html'));p=await A.page();await p.go('anfrage.html');await p.consent('stats');const bad=[];for(const f of pgs){await p.go(f);await p.ev("document.querySelector('.cc-open').click()");if(!await p.ev("!document.querySelector('.cc-opts').hidden&&document.querySelector('#cc-s').checked&&!document.querySelector('#cc-m').checked&&!!document.querySelector('.cc [data-a=none]')&&document.activeElement===document.querySelector('.cc')"))bad.push(f);}
  check('B03 every page: settings open with one click, show the current choice and offer reject',bad.length===0&&pgs.length===28,{pages:pgs.length,bad});
  // R, D: texts
  const SATZ='Auszüge aus öffentlich zugänglichen Rezensionen unseres Google-Unternehmensprofils. Die Bewertungen stammen von den jeweiligen Verfassern. Quelle: Google.',html=pgs.map(f=>[f,fs.readFileSync(path.join(WEB,f),'utf8')]);
  check('R01 reviews: approved sentence exactly once, old wording gone',html.filter(q=>q[1].includes(SATZ)).map(q=>q[0]).join()==='index.html'&&!html.some(q=>/nicht überprüft/.test(q[1])),html.filter(q=>q[1].includes(SATZ)).map(q=>q[0]));
  const ds=html.find(q=>q[0]==='datenschutz.html')[1];
  // ---- v3.5, comparison with the original decision
  {const dl=async(url,k)=>{await reset();const q=await A.page();await q.go(url);const n0=outside.length;await q.consent(k);await sleep(300);const a=await q.ev('JSON.stringify([].map.call(dataLayer,x=>[].slice.call(x)))');await q.ev("location.href='referenzen.html'");await sleep(1500);const b=await q.ev('JSON.stringify([].map.call(dataLayer,x=>[].slice.call(x)))'),r=await q.ev('document.referrer');return {a,b,r,out:JSON.stringify(outside.slice(n0))};};
  const U='anfrage.html?gclid=TESTKLICK&utm_source=TESTQ&gbraid=TESTKLICK2',s=await dl(U,'stats'),v=await dl(U,'all');
  check('G01 consent "stats" only: the page address and the previous address given to Google Analytics carry no click ID',/page_location":"[^"]*utm_source=TESTQ"/.test(s.a)&&!/TESTKLICK/.test(s.a+s.b)&&/TESTKLICK/.test(s.r)&&/page_referrer":"[^"]*utm_source=TESTQ"/.test(s.b),{first:(/page_location":"[^"]*/.exec(s.a)||[''])[0],next:(/page_referrer":"[^"]*/.exec(s.b)||[''])[0]});
  check('G02 consent "all": page address is not changed',!/page_location/.test(v.a+v.b),'ok');
  const want=SATZ,no='Rezensionen werden von Google nicht überprüft',pages=fs.readdirSync(WEB).filter(f=>f.endsWith('.html')).map(f=>fs.readFileSync(path.join(WEB,f),'utf8')).join('');
  check('R02 reviews: sentence identical to the original decision, forbidden sentence on no page',!!want&&!!no&&pages.split(want).length===2&&!pages.includes(no)&&!/überprüft Rezensionen nicht|nicht überprüft/.test(pages),want||'');}
  check('D01 privacy text: no draft marks, RenoTrack without automatic deletion named, backup period as shown in the account (7 days, 7 weeks), no counting time, fingerprint called pseudonymous',!/ENTWURF|KLÄREN/.test(ds)&&/nicht automatisch gelöscht/.test(ds)&&/tägliche Kopien 7 Tage und wöchentliche Kopien 7 Wochen/.test(ds)&&(ds.match(/\d+ Wochen/g)||[]).every(w=>w==='7 Wochen')&&!/Zeitpunkt der Zählung/.test(ds)&&/pseudonymisiertes personenbezogenes Datum/.test(ds)&&(ds.match(/VOR VERÖFFENTLICHUNG KLÄREN/g)||[]).length===1,{openPoints:(ds.match(/VOR VERÖFFENTLICHUNG KLÄREN/g)||[]).length});
  check('D03 privacy draft, Meta: both functions described as switched off, structured page data still named as possible, old wording gone',/Zwei zusätzliche Funktionen von Meta haben wir ausgeschaltet: das automatische Erfassen ausführlicher Angaben zu Seiten und Produkten und die Messung von Conversions auf Ihrem Gerät\./.test(ds)&&/strukturiert im Code unserer Seiten stehen, kann das Pixel trotzdem auslesen und an Meta übermitteln/.test(ds)&&!/künstliche Intelligenz|ob diese Funktion eingeschaltet bleibt/.test(ds),'ok');
  check('D04 privacy draft names the RenoTrack copy, its fields, the IP address and the place',/Auftragsverwaltung \(RenoTrack\)/.test(ds)&&/bei Hostinger in Deutschland/.test(ds)&&/Klick-Kennungen werden nicht dorthin übermittelt/.test(ds)&&/IP-Adresse dient dort nur/.test(ds),'ok');
  check('D02 names in the draft match the code (23.5 h, 30 days, 9 fields)',/23 \* 3600 \+ 1800/.test(fs.readFileSync(path.join(WEB,'anfrage-lib.php'),'utf8'))&&/23,5 Stunden/.test(ds)&&/30 vollen Tagen/.test(ds)&&/Name, Telefonnummer, E-Mail-Adresse, Ort, Leistung, Nachricht, Raumgröße, Zeitraum und Budget/.test(ds),'ok');
  }
  if(+PART===8){
  const KUNDE=/TEST Person|0000 ?111222|0000111222|test@example|Teststadt|kein Kunde/i,KLICK=/TESTKLICK/,TEL="document.querySelector('a[href^=\"tel:\"]').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))";
  const ls=pg=>pg.ev("JSON.stringify({l:Object.keys(localStorage).sort(),s:Object.keys(sessionStorage).sort()})").then(JSON.parse);
  const hosts=()=>{const o={};for(const e of echt){const q=new URL(e.u);const k=q.host+q.pathname.replace(/\d{6,}/,'ID');o[k]=(o[k]||0)+1;}return o;};
  const tour=async k=>{await reset();echt.length=0;const q=await A.page();await q.go('anfrage.html?gclid=TESTKLICK&gbraid=TESTKLICK2&utm_source=TESTQ');await sleep(500);const vor=echt.length;await q.consent(k);await sleep(3000);await q.ev(TEL);await q.fill();await sleep(1500);
    await q.submit();await sleep(6500);return {q,vor,n:echt.length,klick:echt.filter(e=>KLICK.test(e.t)),kunde:echt.filter(e=>KUNDE.test(e.t)),ga:echt.filter(e=>/\/g\/collect/.test(e.u)),px:echt.filter(e=>/facebook\.com\/tr/.test(e.u)),h:hosts(),c:await q.cookies(),st:await ls(q)};};
  const kurz=e=>e.map(x=>x.t.slice(0,300)).slice(0,3);
  let r=await tour('none');check('E01 real scripts, consent "none": no request to Google or Meta at all',r.vor===0&&r.n===0,r.h);
  r=await tour('stats');check('E02 real Google tag, statistics only: requests are made, none carries a click ID',r.vor===0&&r.ga.length>0&&!r.klick.length&&!r.px.length,{requests:r.h,clickId:kurz(r.klick)});
  check('E03 real Google tag, statistics only: no customer data in any request',r.ga.length>0&&!r.kunde.length,kurz(r.kunde));
  check('E04 real Google tag: exactly one generate_lead after a stored lead',(r.ga.map(e=>e.t).join('\n').match(/en=generate_lead/g)||[]).length===1&&records().length===1,{n:(r.ga.map(e=>e.t).join('\n').match(/en=[a-z_]+/g)||[])});console.log('INFO stats',JSON.stringify({c:r.c,st:r.st}));
  r=await tour('marketing');check('E05 real Meta Pixel, marketing only: Google not contacted, no customer data',r.px.length>0&&!Object.keys(r.h).some(h=>/google/.test(h))&&!r.kunde.length,{requests:r.h,customer:kurz(r.kunde)});
  r=await tour('all');check('E06 real scripts, all consent: both work, no customer data, one Lead each',r.ga.length>0&&r.px.length>0&&!r.kunde.length&&(r.ga.map(e=>e.t).join('\n').match(/en=generate_lead/g)||[]).length===1&&r.px.filter(e=>/ev=Lead\b/.test(e.t)).length===1,{requests:r.h,customer:kurz(r.kunde)});console.log('INFO all',JSON.stringify({c:r.c,st:r.st}));
  const q=r.q,t2=await q.sibling();await q.go('fliesen-boeden.html');await t2.go('anfrage.html');await sleep(1200);await q.ev("document.querySelector('.cc-open').click()");await sleep(1500);const n0=echt.length,tW=Date.now();await q.ev("document.querySelector('.cc [data-a=none]').click()");await sleep(2500);
  await t2.ev(TEL);await t2.ev('scrollTo(0,document.body.scrollHeight)');await q.go('anfrage.html');await q.ev(TEL);await sleep(6500);const c=await q.cookies(),s=await ls(q),s2=await ls(t2);
  check('E07 real scripts, withdrawal: no further request, also not from a second open tab',echt.length===n0,echt.slice(n0).map(e=>({nachWiderrufMs:e.at-tW,t:e.t.replace(/\s*{"[\s\S]*/,'').replace(/^.*?&gcs=/,'gcs=').slice(0,900)})));
  check('E08 real scripts, withdrawal: no Google or Meta cookie or entry is left',!c.length&&same(s,{l:['hannas_consent_v3'],s:[]})&&!s2.s.length,{c,s,s2});
  }
  if(+PART===9){const tok=c=>c.repeat(32),F={name:'TEST',telefon:'0000 333',email:'',ort:'Teststadt',leistung:'Fliesen',nachricht:'TEST',datenschutz:'ja'};
  const got=[];let rt=201;const srv=http.createServer((q,s)=>{let b='';q.setEncoding('utf8');q.on('data',d=>b+=d);q.on('end',()=>{got.push({h:q.headers,b:JSON.parse(b)});s.statusCode=rt;s.end('{}');});});
  await new Promise(r=>srv.listen(9700+OFF,'127.0.0.1',r));const cfg=path.join(WEB,'renotrack-config.php');
  fs.writeFileSync(cfg,"<?php return ['url'=>'http://127.0.0.1:"+(9700+OFF)+"/','key'=>'fake-local-key'];\n");
  const K='0123456789abcdef'.repeat(2),D9={...F,src_gclid:'TESTKLICK',src_ad:'ja',src_utm_source:'google',src_landing:'/x'},rs=async()=>{await reset();got.length=0;rt=201;};const log=()=>{try{return fs.readFileSync(path.join(STORE,'protokoll.php'),'utf8');}catch(e){return '';}};
  await rs();let q1=await post({...D9,kennung:K});const q2=await post({...D9,kennung:K}),q3=await post({...D9,kennung:tok('b')});await sleep(400);
  check('R01 dashboard copy: one per lead, none for a repeated submission',got.length===1&&!!marked(q1)&&!marked(q2)&&!marked(q3)&&mails.length===1,{copies:got.length,mails:mails.length});
  check('R02 dashboard copy: right key and fields, no click ID, source or campaign',got[0].h['x-renotrack-intake-key']==='fake-local-key'&&Object.keys(got[0].b).join()==='name,phone,email,address,notes'&&got[0].b.phone===F.telefon&&!/TESTKLICK|google|gclid|utm/i.test(JSON.stringify(got[0])),Object.keys(got[0].b));
  await rs();q1=await post({...F,website:'https://autofill.example',kennung:K});await sleep(300);check('N01 hidden field filled by the browser, but sent from the real form: request arrives',mails.length===1&&got.length===1&&!!marked(q1),{mails:mails.length});
  await rs();q1=await post({...F,website:'spam'});await sleep(300);check('N02 hidden field filled without the form token: nothing stored or sent',mails.length===0&&got.length===0&&records().length===0,{mails:mails.length});
  await rs();q1=await post({...F,badgroesse:'50–100 m²',kennung:K});await sleep(300);check('N03 floor area reaches the email and the dashboard',/Größe: +50–100 m²/.test(mails[0].body)&&/Größe: 50–100 m²/.test(got[0].b.notes),got[0].b.notes);
  await rs();rt=500;q1=await post({...D9,kennung:K});await sleep(300);check('R03 dashboard answers with an error: lead stored, mailed and counted, log without customer data',!!marked(q1)&&mails.length===1&&records().length===1&&/RenoTrack: nicht angelegt, Antwort 500/.test(log())&&!log().includes(F.telefon),log().split('\n').slice(1));
  await rs();mode='permfail';q1=await post({...D9,kennung:K});await sleep(300);check('R04 email fails: lead stored and counted once, copy made once',q1.st===202&&!!marked(q1)&&got.length===1&&records()[0].status==='offen',{st:q1.st,copies:got.length});
  await rs();storage='broken';mode='permfail';q1=await post({...D9,kennung:K});await sleep(300);check('R05 storage and email fail, copy arrives: customer sees "stored", no conversion',q1.st===202&&got.length===1&&!marked(q1),{st:q1.st,copies:got.length});
  await rs();storage='broken';mode='permfail';rt=500;q1=await post({...D9,kennung:K});check('R06 everything fails: honest error page',q1.st===500,{st:q1.st});
  const g=await fetch(BASE+'renotrack-config.php').then(r=>r.text()),g2=await fetch(BASE+'renotrack-senden.php').then(r=>r.text());check('R07 key file and sender opened in the browser: empty',g===''&&g2==='',[g.length,g2.length]);
  await rs();fs.renameSync(path.join(WEB,'renotrack-senden.php'),path.join(WEB,'weg.txt'));q1=await post({...D9,kennung:K});check('R08 sender file missing: lead stored, mailed and counted as usual',!!marked(q1)&&mails.length===1&&records().length===1,{st:q1.st});srv.close();
  }
  check('T36 no JavaScript errors in any browser test',jsErrors.length===0,jsErrors.slice(0,3));
  const perr=fs.existsSync(path.join(WORK,'php-error.log'))?fs.readFileSync(path.join(WORK,'php-error.log'),'utf8').split('\n').filter(l=>/PHP (Warning|Notice|Fatal|Deprecated|Parse)/.test(l)):[];
  check('T37 no PHP warnings or errors',perr.length===0,perr.slice(0,3));
  const f=results.filter(r=>!r.ok);console.log(`\n${results.length} tests, ${f.length} failed`);
  A.close();B&&B.close();kids.forEach(k=>k.kill());process.exit(0);
})().catch(e=>{console.error('TEST RUN ABORTED',e);kids.forEach(k=>k.kill());process.exit(2);});
