// Bedienung, Einwilligung und Formular im echten Browser.
// Erst: cd website && ANFRAGE_SPEICHER=/tmp/anfragen php -S 127.0.0.1:8099   (ohne mail-config.php geht keine E-Mail hinaus)
// Dann: node tests/pruefe_browser.js
const {chromium}=require('playwright');
const U=process.env.SEITE||'http://127.0.0.1:8099/';let ok=true;
const ist=(n,b,x='')=>{ok=ok&&!!b;console.log(b?'OK    ':'FEHLER',n,b?'':JSON.stringify(x));};
const fremd=(s,l)=>s.on('request',r=>{if(!r.url().startsWith(U)&&!r.url().startsWith('data:'))l.push(r.url());});
const vor='.schritt:not([hidden]) .vorwaerts';
(async()=>{
  const b=await chromium.launch();
  await Promise.all([320,360,768,1024,1440].map(async w=>{
    const g=await b.newPage({viewport:{width:w,height:850}}),er=[],ex=[],schl=[],alt=[];
    g.on('pageerror',e=>er.push(String(e)));fremd(g,ex);
    for(const s of ['','badsanierung-bitburg.html','fliesen-boeden.html','kueche-renovieren.html','tueren-fenster-trockenbau.html','referenzen.html','projekt-bad-grau-grossformat.html','anfrage.html','bewertung.html','danke.html','impressum.html','datenschutz.html','404.html']){
      await g.goto(U+s);if(await g.evaluate('document.documentElement.scrollWidth>innerWidth'))schl.push(s);
      await g.evaluate("document.querySelectorAll('img').forEach(i=>i.loading='eager')");await g.waitForLoadState('networkidle');
      alt.push(...await g.evaluate("[...document.images].filter(i=>i.src&&i.complete&&!i.naturalWidth).map(i=>i.src)"));
    }
    ist(`Breite ${w}: kein Querscrollen`,!schl.length,schl);ist(`Breite ${w}: keine Skriptfehler`,!er.length,er);
    ist(`Breite ${w}: ohne Einwilligung nichts nach außen`,!ex.length,ex.slice(0,2));ist(`Breite ${w}: alle Bilder laden`,!alt.length,alt);await g.close();
  }));
  const c=await b.newContext({viewport:{width:390,height:844}});const g=await c.newPage();const ex=[];fremd(g,ex);await c.route(/google|facebook/,r=>r.abort());
  await g.goto(U);ist('Cookie-Fenster erscheint',await g.locator('.cc').isVisible());await g.click('text=Alle ablehnen');ist('Ablehnen: nichts geladen',!ex.length,ex);
  await g.click('button:has-text("Menü")');await g.keyboard.press('Escape');ist('Escape schließt das Menü',await g.locator('button[aria-expanded]').first().getAttribute('aria-expanded')==='false');
  await g.goto(U+'projekt-dusche-kieselboden.html');await g.click('text=So etwas möchte ich auch');
  ist('Projekt übernommen',(await g.innerText('#wunsch')).includes('Dusche mit Kieselboden'));ist('Leistung gewählt',await g.isChecked('[value=Badsanierung]'));
  // Größen passen zur Leistung
  const sicht=()=>g.locator('.schritt:not([hidden]) [name=badgroesse]').evaluateAll(l=>l.filter(i=>i.closest('label').getClientRects().length).map(i=>i.value));
  const waehle=async v=>{await g.click('.schritt:not([hidden]) [data-z]');await g.locator(`label:has([name=leistung][value="${v}"])`).click();await g.locator(vor+' .btn, '+vor+'.btn').first().click();};
  await g.click(vor);const bad=await sicht();ist('Bad: Größen für Bäder',bad.includes('5–8 m²')&&!bad.some(v=>/100/.test(v)),bad);
  await waehle('Boden');const bod=await sicht();ist('Boden: Flächen statt Badgrößen',bod.some(v=>/100/.test(v))&&!bod.includes('5–8 m²'),bod);
  await waehle('Türen');ist('Türen: keine Größe',!(await sicht()).length,await sicht());await waehle('Badsanierung');
  await g.click('text=5 bis 8 m²');await g.click('text=in 1 bis 3 Monaten');await g.locator(vor+' .btn, '+vor+'.btn').first().click();
  await g.click('text=Anfrage senden');ist('Ohne Telefon wird nicht gesendet',g.url().includes('anfrage.html'),g.url());
  await g.fill('#name','Test Person');await g.fill('#tel','000 TEST');await g.fill('#ort','Bitburg');await g.check('#ds');const data=[];
  g.on('request',r=>{if(r.method()==='POST')data.push(r.postData());});await Promise.all([g.waitForNavigation(),g.click('button[type=submit]')]);
  const q=Object.fromEntries(new URLSearchParams(data[0]));
  ist('Felder kommen an',q.leistung==='Badsanierung'&&q.badgroesse==='5–8 m²'&&q.zeitraum==='in 1–3 Monaten'&&q.datenschutz==='ja'&&(q.kennung||'').length===32,q);
  ist('Ohne Marketing keine Herkunft',!Object.entries(q).some(([k,v])=>k.startsWith('src_')&&v),q);console.log('       Antwort:',(await g.innerText('h1')).slice(0,70));
  await g.goto(U+'anfrage.html');
  const k=await g.evaluate(()=>{const f=document.querySelector('form.f'),k=[];f.addEventListener('submit',e=>{e.preventDefault();k.push(f.kennung.value);f.removeAttribute('data-sent');});f.telefon.value='0';document.querySelector('#ds').checked=true;
    for(const v of ['Badsanierung','Badsanierung','Boden']){f.querySelector('[value="'+v+'"]').checked=true;f.dispatchEvent(new Event('submit',{cancelable:true}));}return k;});
  ist('Gleiche Anfrage = gleiche Kennung',k[0]===k[1],k);ist('Andere Auswahl = neue Kennung',k[1]!==k[2],k);
  await g.click('footer .cc-open');await g.click('text=Alle akzeptieren');await g.waitForTimeout(400);ist('Nach Zustimmung laden GA4 und Meta',ex.some(x=>x.includes('gtag/js?id=G-GQV0VDRG0J'))&&ex.some(x=>x.includes('fbevents')),ex);
  await g.goto(U+'?gclid=TESTKLICK');await g.click('.wand .btn');await g.waitForURL('**/anfrage.html*');await g.evaluate(()=>{const f=document.querySelector('form.f');f.addEventListener('submit',e=>e.preventDefault());f.dispatchEvent(new Event('submit',{cancelable:true}));});
  ist('Mit Marketing: GCLID bleibt bis zum Formular',await g.inputValue('[name=src_gclid]')==='TESTKLICK');
  await g.goto(U+'referenzen.html');await g.click('[data-a=treppe]');ist('Filter Treppen',await g.locator('#alle .kachel:visible').count()===2);
  const g2=await(await b.newContext({javaScriptEnabled:false})).newPage();await g2.goto(U+'anfrage.html');
  ist('Ohne JavaScript: Formular vollständig',await g2.locator('#tel').isVisible()&&await g2.locator('.schritt').first().isVisible());
  await g2.goto(U+'referenzen.html');ist('Ohne JavaScript: Projekte sichtbar',await g2.locator('.kachel').count()===16);
  await b.close();console.log(ok?'ALLES OK':'ES GIBT FEHLER');process.exit(ok?0:1);
})().catch(e=>{console.error(e);process.exit(1);});
