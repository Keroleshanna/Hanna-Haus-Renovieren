// Hanna Haus Renovieren. Bedienung der Seiten. Ohne JavaScript bleiben alle Inhalte und das Formular nutzbar.
{
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
// Menü auf kleinen Bildschirmen
$('.menu').onclick=e=>{const o=$('.oben nav').classList.toggle('auf');e.currentTarget.setAttribute('aria-expanded',o)};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('.oben nav').classList.contains('auf')){$('.menu').click();$('.menu').focus()}});
// Vorher und Nachher
const g=$('#regler');if(g)g.oninput=()=>g.parentNode.style.setProperty('--x',g.value+'%');
// Projekte filtern
const f=$('.filter');if(f)f.onclick=e=>{const b=e.target.closest('button');if(!b)return;const a=b.dataset.a;$$('.filter button').forEach(x=>x.setAttribute('aria-pressed',x===b));
const l=$$('#alle .kachel').filter(k=>!(k.hidden=a!=='alle'&&k.dataset.art!==a)),n=l.slice(1).filter(k=>!k.classList.contains('breit')).length;
$$('#alle .kachel').forEach(k=>k.classList.toggle('m1',k===l[0]||(k===l[l.length-1]&&n%2===1)))};
// Große Bilder
const d=$('dialog');if(d){let r=$$('[data-bild]'),n=0;const zeig=()=>{const i=d.querySelector('img');i.src=r[n].dataset.bild;i.alt=r[n].querySelector('img').alt},blatt=x=>{n=(n+x+r.length)%r.length;zeig()};
d.querySelectorAll('[data-r]').forEach(b=>{b.hidden=r.length<2;b.onclick=()=>blatt(+b.dataset.r)});r.forEach((b,i)=>b.onclick=()=>{n=i;zeig();d.showModal()});
d.onclick=e=>{if(e.target===d)d.close()};d.onkeydown=e=>{if(e.key==='ArrowRight')blatt(1);if(e.key==='ArrowLeft')blatt(-1)}}
// Anfrage in drei Schritten. Senden, Schutz vor Doppelten und Messung macht consent.js (form.f).
const o=$('#form');if(o){
const q=new URLSearchParams(location.search),S=$$('.schritt'),liste=JSON.parse($('#projektliste').textContent),p=Object.hasOwn(liste,q.get('projekt'))?liste[q.get('projekt')]:null;let nr=0;
const geh=n=>{nr=n;S.forEach((x,i)=>x.hidden=i!==n);const s=$('#stand');s.textContent=`Schritt ${n+1} von ${S.length}`;s.style.setProperty('--p',(n+1)/S.length*100+'%')},
text=()=>{const x=new FormData(o),z=['Hallo, ich interessiere mich für: '+(x.get('leistung')||'eine Renovierung')+'.'];if(p)z.push('Mir gefällt Ihr Projekt „'+p[0]+'“.');if(x.get('badgroesse'))z.push('Größe: '+x.get('badgroesse')+'.');if(x.get('zeitraum'))z.push('Zeitraum: '+x.get('zeitraum')+'.');z.push('Fotos schicke ich gleich mit.');$('#wa').href='https://wa.me/491715816675?text='+encodeURIComponent(z.join(' '))};
// Bad: kleine Räume. Boden und Fliesen: Wohnflächen. Bei Türen und Fenstern hilft die Größe nicht.
const groesse=()=>{const l=new FormData(o).get('leistung'),art=l==='Badsanierung'?'bad':/^(Türen|Fenster)$/.test(l)?'':'flaeche',G=$('#groesse');G.hidden=!art;G.querySelector('legend').textContent=art==='bad'?'Wie groß ist der Raum ungefähr?':'Wie groß ist die Fläche ungefähr?';G.querySelectorAll('[data-g]').forEach(c=>{c.hidden=c.dataset.g!==art;if(c.hidden)c.querySelectorAll('input').forEach(i=>i.checked=false)})};
$$('[name=leistung]').forEach(r=>{if(r.value===q.get('leistung'))r.checked=true});
if(p){const w=$('#wunsch'),i=new Image,t=document.createElement('p'),b=document.createElement('b');i.src=p[1];i.alt='';t.textContent='Das gefällt Ihnen: ';b.textContent=p[0];t.append(b);w.append(i,t);w.hidden=false;if(!$('#nachricht').value)$('#nachricht').value='Mir gefällt Ihr Projekt „'+p[0]+'“.'}
o.addEventListener('click',e=>{const b=e.target.closest('button[type=button]');if(!b)return;geh(nr+(b.hasAttribute('data-z')?-1:1));o.scrollIntoView();const l=S[nr].querySelector('fieldset:not([hidden]) legend');l.tabIndex=-1;l.focus({preventScroll:true})});
o.addEventListener('keydown',e=>{if(e.key==='Enter'&&nr<S.length-1&&e.target.tagName==='INPUT'){e.preventDefault();S[nr].querySelector('.vorwaerts button,button.vorwaerts').click()}});
const neu=()=>{groesse();text()};o.addEventListener('input',neu);window.addEventListener('pageshow',neu);geh(0);neu()}
}
