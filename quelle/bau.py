# Baut die fertigen statischen Seiten aus dem freigegebenen Entwurf (entwurf/). Aufruf im Ordner quelle: python3 bau.py
import re,json,os,shutil,html
from PIL import Image
Q='entwurf/';O='../website/';B='https://www.hanna-haus-renovieren.de/';V='20261227c'
shutil.rmtree(O,ignore_errors=True);os.makedirs(O+'bilder/klein')
src=open(Q+'index.html').read();js=open(Q+'app.js').read()
# --- Projekte aus app.js lesen
P=[]
for l in js.split('\n'):
    m=re.match(r"\{id:'(\w+)',art:'(\w+)',(b:1,)?t:'(.*?)',s:'(.*?)',x:'(.*?)',bilder:(\[\[.*\]\])",l) or re.match(r"\{id:'(\w+)',art:'(\w+)',(b:1,)?t:'(.*?)',s:'(.*?)',x:'(.*?)',bilder:(\[\[.*?\]),?\]",l)
    if l.startswith("{id:"):
        assert m,l[:80]; bl=re.findall(r"\['([\w-]+)','(.*?)','(.*?)'(?:,'(quer)')?\]",l)
        P.append(dict(id=m[1],art=m[2],b=bool(m[3]),t=m[4],s=m[5],x=m[6],bilder=bl))
assert len(P)==16
SL=dict(grau='bad-grau-grossformat',waschtisch='bad-doppelwaschtisch-holzoptik',kiesel='dusche-kieselboden',dunkel='kueche-dunkles-grossformat',fenster='dusche-am-fenster',mosaik='bad-mosaikband',tiger='mosaik-tiger-medaillon',ecke='bad-eckwanne-glasdusche',beige='badewanne-beige',treppe='treppe-grau',aufsatz='aufsatzbecken-holz',eiche='boden-holzoptik',holzbad='waschplatz-holzoptik',spiegel='boden-schwarz-glaenzend',anthrazit='treppe-anthrazit',terrasse='terrasse-holzoptik')
N={'w1':'beshou-hanna-fliesenleger','w3':'sechseck-mosaik-verlegen','f5':'boden-holzoptik-warm'}
for p in P:
    for i,b in enumerate(p['bilder']): N[b[0]]=f"{SL[p['id']]}-{i+1}"
GR={}
def bild(k,klein=False):
    d=('klein/' if klein else ''); n=N[k]; z=O+'bilder/'+d+n+'.webp'
    if not os.path.exists(z): shutil.copy(Q+'img/'+('s/' if klein else '')+k+'.webp',z)
    GR['bilder/'+d+n+'.webp']=Image.open(z).size; return 'bilder/'+d+n+'.webp'
def link(h):
    t=h[2:].split('/')
    if t[0]=='start': return './'
    if t[0]=='bad': return 'badsanierung-bitburg.html'+('#'+t[1] if len(t)>1 else '')
    if t[0]=='fliesen': return 'fliesen-boeden.html'
    if t[0]=='projekte': return 'referenzen.html'
    if t[0]=='projekt': return 'projekt-'+SL[t[1]]+'.html'
    if t[0]=='anfrage': return 'anfrage.html'+('?leistung='+t[1] if len(t)>1 else '')+('&amp;projekt='+t[2] if len(t)>2 else '')
    raise Exception(h)
from urllib.parse import quote
WAT={'badsanierung-bitburg.html':'mein Bad renovieren','fliesen-boeden.html':'neue Fliesen oder einen neuen Boden','kueche-renovieren.html':'meine Küche renovieren','tueren-fenster-trockenbau.html':'etwas renovieren (Türen, Fenster oder Trockenbau)'}
def wa(f): return 'https://wa.me/491715816675?text='+quote(f'Hallo, ich möchte {WAT.get(f,"renovieren")}. Fotos schicke ich gleich mit.')
PLACE='ChIJ-3qVZMi7hCsRNV3Hzan9u1A'
BEWERTEN='https://search.google.com/local/writereview?placeid='+PLACE
GOOGLE='https://www.google.com/maps/search/?api=1&amp;query=Hanna+Haus+Renovieren+Metterich&amp;query_place_id=ChIJ-3qVZMi7hCsRNV3Hzan9u1A'
def fertig(h,f=''):
    h=re.sub(r'href="(#/[^"]*)"',lambda m:f'href="{link(m[1])}"',h)
    h=h.replace('data-wa href="#"',f'href="{wa(f)}" target="_blank" rel="noopener"')
    h=re.sub(r'src="img/(s/)?([\w-]+)\.webp"',lambda m:f'src="{bild(m[2],bool(m[1]))}"',h)
    def gr(m):
        w,hh=GR[m[1]]; return f'{m[0]} width="{w}" height="{hh}"'
    h=re.sub(r'src="(bilder/[^"]+)"',gr,h)
    h=h.replace('https://www.google.com/maps/search/?api=1&amp;query=Hanna+Haus+Renovieren+Metterich"',GOOGLE+'"')
    return h
def teil(n):
    m=re.search(rf'<main data-seite="{n}"[^>]*>(.*?)</main>',src,re.S); return m[1].strip()
ORTE=["Bitburg","Trier","Wittlich","Prüm","Daun","Speicher","Gerolstein","Schweich","Konz","Saarburg","Bernkastel-Kues","Echternach","Vianden","Diekirch","Luxemburg","St. Vith"]
GEBIET='<section class="sek gebiet" id="gebiet"><div class="w zwei"><h2>Wo wir arbeiten</h2><div><p>Hanna Haus Renovieren ist ein Handwerksbetrieb in Metterich bei Bitburg. Wir sanieren Bäder, verlegen Fliesen und Böden und fahren dafür bis zu 60 km weit:</p><p class="orte">'+', '.join(ORTE)+' und die Orte dazwischen.</p></div></div></section>\n'
def karte(p,i,l):
    n=sum(1 for x in l[1:] if not x['b']); c='kachel'+(' breit' if p['b'] else '')+(' m1' if i==0 or(i==len(l)-1 and n%2) else '')
    b=p['bilder'][0]; return f'<a class="{c}" data-art="{p["art"]}" href="#/projekt/{p["id"]}"><div class="b"><img src="img/s/{b[0]}.webp" alt="{b[2]}" loading="lazy"></div><h3>{p["t"]}</h3><p>{p["s"]}</p></a>'
def wand(ids=None):
    l=[next(p for p in P if p['id']==i) for i in ids] if ids else P; return '\n'.join(karte(p,i,l) for i,p in enumerate(l))
# --- Daten für Suchmaschinen
ID=B+'#betrieb'
BETRIEB={"@type":"HomeAndConstructionBusiness","@id":ID,"name":"Hanna Haus Renovieren","url":B,"image":B+"bilder/vorschau-bad.jpg","logo":B+"bilder/logo-512.png","description":"Handwerksbetrieb aus Metterich bei Bitburg für Badsanierung, Fliesen, Böden, Treppen und Küchenböden im Umkreis von 60 km.","telephone":"+49 151 53202020","email":"info@hanna-haus-renovieren.de","foundingDate":"2018","founder":{"@type":"Person","name":"Beshou Hanna","jobTitle":"Fliesenleger und Inhaber"},"address":{"@type":"PostalAddress","streetAddress":"Bademer Str. 10","postalCode":"54634","addressLocality":"Metterich","addressRegion":"Rheinland-Pfalz","addressCountry":"DE"},"hasMap":html.unescape(GOOGLE),"areaServed":ORTE,"openingHoursSpecification":[{"@type":"OpeningHoursSpecification","dayOfWeek":["Monday","Tuesday","Wednesday","Thursday","Friday"],"opens":"08:00","closes":"20:00"},{"@type":"OpeningHoursSpecification","dayOfWeek":"Saturday","opens":"10:00","closes":"17:00"}],"sameAs":["https://www.facebook.com/profile.php?id=61597318401140","https://www.instagram.com/hannas_haus_renovieren/"]}
def dienst(n,u,d,b): return {"@type":"Service","name":n,"serviceType":n,"url":B+u,"description":d,"image":B+b,"provider":{"@id":ID},"areaServed":ORTE}
def pfad(n,u): return {"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Startseite","item":B},{"@type":"ListItem","position":2,"name":n,"item":B+u}]}
def faq(h):
    q=re.findall(r'<details[^>]*><summary>(.*?)</summary><p>(.*?)</p></details>',h,re.S); return {"@type":"FAQPage","mainEntity":[{"@type":"Question","name":html.unescape(re.sub('<.*?>','',a)),"acceptedAnswer":{"@type":"Answer","text":html.unescape(re.sub('<.*?>','',b))}} for a,b in q]}
kopf=re.search(r'<header class="oben">.*?</header>',src,re.S)[0]
haus=Image.open('marke-haus.png').convert('RGBA');haus.resize((180,138),Image.LANCZOS).save(O+'bilder/marke-haus.webp',quality=88);GR['bilder/marke-haus.webp']=(180,138)
kopf,n=re.subn(r'(<a class="marke"[^>]*>)(HANNA<span>.*?</span>)</a>',r'\1<img src="bilder/marke-haus.webp" alt=""><span class="n">\2</span></a>',kopf); assert n==1
schluss=re.search(r'<section class="ende" id="schluss">.*?</section>',src,re.S)[0].replace('id="schluss"','id="kontakt"')
fuss=re.search(r'<footer>.*?</footer>',src,re.S)[0]
fuss=fuss.replace('<a href="#/projekte">Projekte</a></div>','<a href="kueche-renovieren.html">Küche renovieren</a><a href="tueren-fenster-trockenbau.html">Türen, Fenster, Trockenbau</a><a href="#/projekte">Projekte</a></div>').replace('Impressum<br>Datenschutz<br>Cookie-Einstellungen','<a href="impressum.html">Impressum</a><a href="datenschutz.html">Datenschutz</a><a href="#" class="cc-open">Cookie-Einstellungen</a>').replace('WhatsApp</a></div>',f'WhatsApp</a><a href="{GOOGLE}" target="_blank" rel="noopener">Bewertungen bei Google</a><a href="bewertung.html">Bewertung schreiben</a><a href="https://www.instagram.com/hannas_haus_renovieren/" target="_blank" rel="noopener">Instagram</a><a href="https://www.facebook.com/profile.php?id=61597318401140" target="_blank" rel="noopener">Facebook</a></div>')
leiste=re.search(r'<div class="leiste">.*?</div>',src,re.S)[0]; dialog=re.search(r'<dialog.*?</dialog>',src,re.S)[0]
SEITEN={}
def seite(f,titel,besch,inhalt,daten=(),aktiv='',vorschau='vorschau-bad.jpg',index=True,ende=True,klasse=''):
    k=kopf.replace(f'<a href="#/{aktiv}">',f'<a href="#/{aktiv}" aria-current="page">',1) if aktiv else kopf
    u=B+('' if f=='index.html' else f)
    ld=f'<script type="application/ld+json">\n{json.dumps({"@context":"https://schema.org","@graph":list(daten)},ensure_ascii=False,indent=1)}\n</script>\n' if daten else ''
    t=html.escape(titel,False);d=html.escape(besch)
    h=f'''<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{t}</title>
<meta name="description" content="{d}">
<link rel="canonical" href="{u}">
{'' if index else '<meta name="robots" content="noindex,follow">'+chr(10)}<meta property="og:type" content="website">
<meta property="og:locale" content="de_DE">
<meta property="og:site_name" content="Hanna Haus Renovieren">
<meta property="og:title" content="{t}">
<meta property="og:description" content="{d}">
<meta property="og:url" content="{u}">
<meta property="og:image" content="{B}bilder/{vorschau}">
<meta name="theme-color" content="#14294a">
<link rel="icon" href="favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" href="bilder/symbol-192.png" sizes="192x192">
<link rel="apple-touch-icon" href="bilder/symbol-180.png">
<link rel="manifest" href="manifest.json">
<link rel="preload" href="archivo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="style.css?v={V}">
{ld}</head>
<body>
<a class="skip" href="#inhalt">Zum Inhalt</a>
{k}
<main id="inhalt"{klasse}>
{inhalt}
</main>
{schluss if ende else ''}
{fuss}
{leiste}
{dialog if 'data-bild' in inhalt else ''}
<script src="app.js?v={V}"></script>
<script src="consent.js?v={V}"></script>
</body>
</html>
'''
    h=re.sub(r'\n{2,}','\n',fertig(h,f)); assert '#/' not in h,(f,re.findall('.{40}#/.{20}',h)[:3]); open(O+f,'w').write(h); SEITEN[f]=index
def r(h,a,b): assert h.count(a)==1,(h.count(a),a); return h.replace(a,b)
F=lambda l:'<section class="sek" id="fragen"><div class="w fragen"><h2>Häufige Fragen</h2><div>'+''.join(f'<details{" open" if i==0 else ""}><summary>{a}</summary><p>{b}</p></details>' for i,(a,b) in enumerate(l))+'</div></div></section>\n'
L=lambda l:'<ul class="liste">'+''.join(f'<li><b>{a}</b><span>{b}</span></li>' for a,b in l)+'</ul>'
# --- Start
s=teil('start').replace('<div class="projekte" id="start-projekte"></div>','<div class="projekte">'+wand(['kiesel','aufsatz','holzbad','dunkel','tiger'])+'</div>')
s=s.replace('<p class="mit">Türen, Fenster und Trockenbau erledigen wir mit, wenn Sie ohnehin renovieren.</p>','<p class="mit"><a href="tueren-fenster-trockenbau.html">Türen, Fenster und Trockenbau</a> erledigen wir mit, wenn Sie ohnehin renovieren.</p>')
s=s.replace('<a href="#/fliesen"><img src="img/s/f9b.webp"','<a href="kueche-renovieren.html"><img src="img/s/f9b.webp"')
# Dieser Satz ist rechtlich so freigegeben (24.12.2026) und bleibt wörtlich.
SATZ='Auszüge aus öffentlich zugänglichen Rezensionen unseres Google-Unternehmensprofils. Die Bewertungen stammen von den jeweiligen Verfassern. Quelle: Google.'
s=r(s,'<p class="klein">5,0 von 5','<p class="klein">Die drei Stimmen stammen von Kunden, für die wir gearbeitet haben. 5,0 von 5')
s=r(s,'Auszüge aus öffentlichen Rezensionen unseres Google-Unternehmensprofils. Quelle: Google.',SATZ)
m=re.search(r'<section class="angebot".*?</section>\s*<div class="w"><p class="mit">.*?</p></div>',s,re.S)
# Leistungen nach oben: Wer einen Boden sucht, soll nicht erst fünf Abschnitte über Bäder lesen.
s=s.replace(m[0],''); z='<section class="sek"><div class="w"><div class="kopf"><h2>Was Sie jetzt'; assert s.count(z)==1
s=s.replace(z,'<section class="sek" id="leistungen" style="padding-bottom:0"><div class="w"><div class="kopf"><h2>Was wir für Sie machen</h2></div></div></section>\n'+m[0]+'\n'+z.replace('class="sek"','class="sek" style="padding-top:0"',1))
s=r(s,'<p>Badsanierung in Bitburg, Trier und der Eifel. Vom','<p>Badsanierung, Fliesen und Böden in Bitburg, Trier und der Eifel. Vom')
s,n=re.subn(r'<p class="sterne">(.*?)</p>',lambda x:f'<p class="sterne"><a href="{GOOGLE}" target="_blank" rel="noopener">{x[1]}</a></p>',s); assert n==1
seite('index.html','Badsanierung & Fliesenleger Bitburg | Hanna Haus Renovieren','Badsanierung, Fliesen und Böden in Bitburg, Trier und der Eifel. Kostenlose Besichtigung, klares Angebot, 5 Jahre Garantie auf unsere Leistungen.',s+GEBIET,[{"@type":"WebSite","@id":B+"#website","url":B,"name":"Hanna Haus Renovieren","inLanguage":"de","publisher":{"@id":ID}},BETRIEB])
# --- Bad
s=teil('bad').replace('<div class="projekte" id="bad-projekte"></div>','<div class="projekte">'+wand(['grau','waschtisch','kiesel','beige','holzbad','aufsatz'])+'</div>')
s=r(s,'<p>Rückbau, Abdichtung, Fliesen und Übergabe. Ein Ansprechpartner, ein klares Angebot und 5 Jahre Garantie auf unsere Leistungen.</p>','<p>Ihr Bad komplett oder nur die Dusche, in Bitburg, Trier und im Umkreis von 60 km. Ein Ansprechpartner, ein klares Angebot und 5 Jahre Garantie auf unsere Leistungen.</p>')
s=r(s,'<h2>Ein Bad, das auch später noch passt</h2>','<h2>Wanne raus, Dusche rein</h2>')
s=r(s,'Eine Dusche ohne Schwelle ist heute bequem und später eine Erleichterung.','Eine bodengleiche Dusche ist heute bequem und später eine Erleichterung. Beshou Hanna schaut sich Ihr Bad an und sagt Ihnen ehrlich, was technisch möglich ist.')
s=r(s,'<details><summary>Arbeiten Sie auch nach','<details><summary>Wie lange dauert eine Badsanierung?</summary><p>Ein normales Bad dauert meist ein bis drei Wochen, je nach Größe, Untergrund und Trocknungszeit. Den genauen Zeitplan bekommen Sie mit dem Angebot.</p></details><details><summary>Was kostet eine Badsanierung in Bitburg?</summary><p>Das hängt von Größe, Untergrund, Ausstattung und Fliesen ab. Ein Pauschalpreis wäre unseriös. Nach der kostenlosen Besichtigung bekommen Sie ein Angebot mit allen Positionen.</p></details><details><summary>Arbeiten Sie auch nach')
seite('badsanierung-bitburg.html','Badsanierung Bitburg, Trier & Eifel | Hanna Haus Renovieren','Badsanierung in Bitburg, Trier und der Eifel: Rückbau, Abdichtung, bodengleiche Dusche, Fliesen. Kostenlose Besichtigung und 5 Jahre Garantie.',s+GEBIET,[pfad('Badsanierung','badsanierung-bitburg.html'),dienst('Badsanierung','badsanierung-bitburg.html','Komplette Badsanierung oder neue Dusche: Rückbau, Abdichtung, Vorwand, Wand- und Bodenfliesen. Sanitär und Elektro je nach Projekt durch einen Partnerbetrieb.','bilder/vorschau-bad.jpg'),faq(s),BETRIEB],'bad')
# --- Fliesen
s=teil('fliesen'); s=r(s,'Großformate bis 120 × 120 cm und größer, Holzoptik','Ihr Fliesenleger für Bitburg, Trier und die Eifel. Großformate bis 120 × 120 cm, Holzoptik')
s=r(s,'<a class="link" href="#/projekt/dunkel">Projekt ansehen</a>','<a class="link" href="kueche-renovieren.html">Mehr zur Küche</a>')
s=r(s,'<p>So müssen Sie bei einer Renovierung nicht mehrere Handwerker koordinieren.</p>','<p>So müssen Sie bei einer Renovierung nicht mehrere Handwerker koordinieren.</p><p style="margin-top:16px"><a class="link" href="tueren-fenster-trockenbau.html">Mehr zu Türen, Fenstern und Trockenbau</a></p>')
m=re.search(r'<section class="sek putz"><div class="w zwei"><div><h2>Türen, Fenster und Trockenbau</h2>(<ul.*?</ul>)(.*?)</div><div><h2>Gut zu wissen</h2>.*?</section>',s,re.S)
s=s.replace(m[0],f'<section class="sek putz"><div class="w zwei"><div><h2>Türen, Fenster und Trockenbau</h2><div style="margin-top:20px">{m[2]}</div></div><div>{m[1]}</div></div></section>\n'+F([('Können Sie Fliesen auf alte Fliesen legen?','In manchen Fällen ja. Wir prüfen den Untergrund bei der kostenlosen Besichtigung.'),('Verlegen Sie auch auf Fußbodenheizung?','Ja, auch Großformate bis 120 × 120 cm und Holzoptik.'),('Kann ich mein eigenes Material kaufen?','Gern. Wir beraten Sie oder verlegen, was Sie ausgesucht haben.'),('Was kostet Fliesenlegen in Bitburg und Trier?','Das hängt von Fläche, Untergrund, Format und Muster ab. Nach der kostenlosen Besichtigung bekommen Sie ein Angebot mit allen Positionen.')]))
seite('fliesen-boeden.html','Fliesenleger Bitburg, Trier & Eifel | Hanna Haus Renovieren','Fliesenleger aus Metterich bei Bitburg: Großformate bis 120 × 120 cm, Holzoptik, Mosaik, Treppen und Terrassen. Kostenlose Besichtigung, 5 Jahre Garantie.',s+GEBIET,[pfad('Fliesen und Böden','fliesen-boeden.html'),dienst('Fliesen und Böden verlegen','fliesen-boeden.html','Großformate bis 120 × 120 cm, Holzoptik, Mosaik, Treppen und Terrassen, auch auf Fußbodenheizung. Dazu Parkett, Vinyl und Laminat.','bilder/vorschau-boden.jpg'),faq(s),BETRIEB],'fliesen','vorschau-boden.jpg')
# --- Küche (Texte aus v3.5)
T=lambda h,p,b,alt,le:f'<section class="titel"><div class="t"><h1>{h}</h1><p>{p}</p><div class="reihe"><a class="btn" href="#/anfrage/{le}">Kostenlose Besichtigung anfragen</a><a class="btn linie" data-wa href="#">Fotos per WhatsApp senden</a></div></div><figure><img src="img/{b}.webp" alt="{alt}" fetchpriority="high"></figure></section>\n'
A=lambda l:'<section class="sek putz" id="ablauf"><div class="w"><div class="kopf"><h2>So läuft es ab</h2></div><ol class="ablauf">'+''.join(f'<li><h3>{a}</h3><p>{b}</p></li>' for a,b in l)+'</ol></div></section>\n'
s=T('Küche renovieren in Bitburg und der Eifel','Neuer Boden, neuer Fliesenspiegel, glatte Wände. Wir bereiten Ihre Küche so vor, dass die neuen Möbel passen.','f9b','Küchenzeile auf dunklem Großformatboden','Boden')
s+='<section class="sek"><div class="w zwei"><div><h2>Das übernehmen wir in Ihrer Küche</h2>'+L([('Küchenboden','Fliesen in Marmor-, Beton- oder Holzoptik, auch Vinyl'),('Fliesenspiegel und Rückwand','Von Metrofliesen bis Großformat'),('Offene Wohnküche','Ein Boden ohne Übergang, auch auf Fußbodenheizung'),('Alte Fliesen','Entfernen und entsorgen, Untergrund ausgleichen'),('Trockenbau','Wände, Decken und Verkleidungen')])+'<p>Küchenmöbel, Strom und Wasser übernimmt Ihr Küchenstudio oder Installateur. Den Ablauf stimmen wir gern mit ihnen ab.</p></div><figure><img src="img/f9.webp" alt="Küche mit dunklem Großformatboden und Holztresen" loading="lazy"><figcaption class="klein"><a href="#/projekt/dunkel">Dieses Projekt ansehen</a></figcaption></figure></div></section>\n'
s+=A([('Anfrage','Fotos der Küche und, wenn vorhanden, den Küchenplan.'),('Besichtigung','Wir messen aus und klären die Reihenfolge. Kostenlos.'),('Angebot','Mit allen Positionen.'),('Umsetzung','Boden vor der Montage, Fliesenspiegel danach.')])
s+=F([('Wann wird der Küchenboden gefliest, vor oder nach der neuen Küche?','Meist vor der Montage, damit der Boden durchgehend unter der Küche liegt. Der Fliesenspiegel kommt in der Regel nach Unterschränken und Arbeitsplatte, damit die Anschlüsse genau passen.'),('Montieren Sie auch die Küchenmöbel?','Nein. Wir übernehmen Fliesen, Boden und Trockenbau. Die Möbel montiert Ihr Küchenstudio oder Küchenmonteur.'),('Was kostet ein neuer Fliesenspiegel?','Das hängt von Fläche, Untergrund und Fliesen ab. Nach der kostenlosen Besichtigung bekommen Sie ein Angebot mit allen Positionen.'),('Können alte Küchenfliesen entfernt werden?','Ja. Wir entfernen und entsorgen sie und bereiten den Untergrund vor. Ob auch auf alte Fliesen gefliest werden kann, prüfen wir bei der Besichtigung.')])
seite('kueche-renovieren.html','Küche renovieren Bitburg & Eifel | Hanna Haus Renovieren','Küche renovieren in Bitburg, Trier und der Eifel: neuer Küchenboden, Fliesenspiegel, Rückwand und Trockenbau. Kostenlose Besichtigung, 5 Jahre Garantie.',s+GEBIET,[pfad('Küche renovieren','kueche-renovieren.html'),dienst('Küchenrenovierung','kueche-renovieren.html','Küchenboden, Fliesenspiegel, Rückwand und Trockenbau. Ohne Küchenmöbel.','bilder/vorschau-boden.jpg'),faq(s),BETRIEB],'','vorschau-boden.jpg')
# --- Türen, Fenster, Trockenbau (Texte aus v3.5)
s=T('Türen, Fenster und Trockenbau','Wenn Sie renovieren, erledigen wir auch die Arbeiten drumherum. So müssen Sie nicht mehrere Handwerker koordinieren.','b1-1','Raum mit neuer Trockenbauwand und abgehängter Decke vor dem Fliesen','Trockenbau')
s+='<section class="sek"><div class="w antworten"><div><h2 class="k3">Türen</h2>'+L([('Innentüren','Alte Türen raus, neue rein'),('Zargen','Einbauen und anpassen'),('Haus- und Nebeneingang','Eingangstüren montieren')])+'</div><div><h2 class="k3">Fenster</h2>'+L([('Alte Fenster','Ausbauen'),('Neue Fenster','Fachgerecht einbauen'),('Laibungen','Abdichten und sauber verputzen')])+'</div><div><h2 class="k3">Trockenbau</h2>'+L([('Wände und Decken','Trennwände und abgehängte Decken'),('Dachausbau','Mit Dämmung'),('Vorwände im Bad','Für WC, Leitungen und Ablagen')])+'</div></div></section>\n<section class="sek putz"><div class="w zwei"><h2>Alles greift ineinander</h2><div><p class="gr">Bei einer Badsanierung oder Wohnungsrenovierung hängen Trockenbau, Türen, Fliesen und Böden zusammen. Ein Ansprechpartner spart Ihnen Zeit und Abstimmung.</p><p class="gr">Für Vermieter und Hausverwaltungen renovieren wir auch zwischen zwei Mietern.</p><a class="link" href="#/bad">Zur Badsanierung</a></div></div></section>\n'
seite('tueren-fenster-trockenbau.html','Türen, Fenster & Trockenbau Bitburg | Hanna Haus Renovieren','Innentüren und Fenster austauschen, Trockenbau für Wände, Decken und Dachausbau in Bitburg, Trier und der Eifel. Kostenlose Besichtigung.',s+GEBIET,[pfad('Türen, Fenster und Trockenbau','tueren-fenster-trockenbau.html'),dienst('Türen, Fenster und Trockenbau','tueren-fenster-trockenbau.html','Innentüren und Fenster austauschen, Trennwände, Decken, Dachausbau und Vorwände.','bilder/vorschau-bad.jpg'),BETRIEB])
# --- Projekte
s=teil('projekte').replace('<div class="projekte" id="alle"></div>','<div class="projekte" id="alle">'+wand()+'</div>').replace('data-a="alle"','data-a="alle" aria-pressed="true"')
s=re.sub(r'data-a="(bad|boden|treppe|aussen)"',r'data-a="\1" aria-pressed="false"',s)
seite('referenzen.html','Referenzen: Bäder, Fliesen & Böden | Hanna Haus Renovieren','Fotos von unseren eigenen Baustellen: Bäder, bodengleiche Duschen, Böden, Treppen und Terrassen. Mit Bildern vom Rohzustand bis zur Übergabe.',s,[{"@type":"CollectionPage","name":"Referenzen","url":B+"referenzen.html","isPartOf":{"@id":B+"#website"},"about":{"@id":ID}},BETRIEB],'projekte')
LE=dict(bad='Badsanierung',boden='Boden',treppe='Fliesen',aussen='Fliesen')
for i,p in enumerate(P):
    k=len(p['bilder']);v,n=P[i-1],P[(i+1)%len(P)]
    fig=''.join(f'<figure class="{"solo" if k==1 or(k%2 and j==k-1) else ""}"><button type="button" class="{b[3]}" data-bild="{bild(b[0])}" aria-label="Bild vergrößern: {b[2]}"><img src="img/{b[0]}.webp" alt="{b[2]}"{" loading=lazy" if j>1 else " fetchpriority=high" if j==0 else ""}></button><figcaption class="schild">{b[1]}</figcaption></figure>' for j,b in enumerate(p['bilder']))
    s=f'<div class="w kopfz"><div><nav class="pfad" aria-label="Pfad"><a href="#/start">Startseite</a> / <a href="#/projekte">Projekte</a></nav><h1>{p["t"]}</h1></div><p>{p["x"]}</p></div><div class="bilder">{fig}</div><div class="w wie"><div><h2>Gefällt Ihnen das?</h2><p>Sagen Sie uns, was Sie sich vorstellen. Wir schauen, was in Ihrem Raum möglich ist.</p></div><a class="btn" href="#/anfrage/{LE[p["art"]]}/{p["id"]}">So etwas möchte ich auch</a></div><div class="w weiter"><a class="link" href="#/projekt/{v["id"]}">Zurück: {v["t"]}</a><a class="link" href="#/projekt/{n["id"]}">Weiter: {n["t"]}</a></div>'
    f='projekt-'+SL[p['id']]+'.html'
    seite(f,p['t']+' | Hanna Haus',p['x']+(' Aus unserer Arbeit rund um Bitburg.' if len(p['x'])<110 else ''),s,[{"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Startseite","item":B},{"@type":"ListItem","position":2,"name":"Projekte","item":B+"referenzen.html"},{"@type":"ListItem","position":3,"name":p['t'],"item":B+f}]}],'projekte',index=k>1,vorschau='vorschau-'+SL[p['id']]+'.jpg',klasse=' class="detail"')
# --- Anfrage
s=teil('anfrage').replace('<form id="form"','<form class="f" id="form"').replace('Ich habe die Datenschutzerklärung gelesen','Ich habe die <a href="datenschutz.html" target="_blank">Datenschutzerklärung</a> gelesen')
s=r(s,'<label class="ok">','<input class="hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><input type="hidden" name="quelle" value="Website – Anfrageseite"><label class="ok">')
s=r(s,'<p>Rufen Sie an. Wir melden uns sonst in der Regel noch am selben Tag.</p>','<p>Montag bis Freitag 8 bis 20 Uhr, Samstag 10 bis 17 Uhr. Auf Anfragen melden wir uns in der Regel noch am selben Tag.</p>')
s+='\n<script type="application/json" id="projektliste">'+json.dumps({p['id']:[p['t'],bild(p['bilder'][0][0],True)] for p in P},ensure_ascii=False)+'</script>'
seite('anfrage.html','Kostenlose Besichtigung anfragen | Hanna Haus Renovieren','Bad, Fliesen oder Boden: In drei kurzen Schritten anfragen oder Fotos per WhatsApp senden. Besichtigung kostenlos und unverbindlich, rund um Bitburg.',s,[{"@type":"ContactPage","name":"Besichtigung anfragen","url":B+"anfrage.html","about":{"@id":ID}},BETRIEB],'anfrage',ende=False,klasse=' class="nurform"')
s=f'<div class="w danke"><h1>Wie war es mit uns?</h1><p>Ihre ehrliche Meinung bei Google hilft anderen bei der Auswahl und uns, besser zu werden.</p><p>Schreiben Sie gern dazu, was wir bei Ihnen gemacht haben und in welchem Ort. Sie brauchen dafür ein Google-Konto.</p><div class="reihe"><a class="btn" href="{BEWERTEN}" target="_blank" rel="noopener">Bewertung bei Google schreiben</a></div><p class="klein">Gern auch per <a href="tel:+4915153202020">Telefon</a> oder <a href="mailto:info@hanna-haus-renovieren.de">E-Mail</a>, wenn Sie uns etwas direkt sagen möchten.</p></div>'
seite('bewertung.html','Bewertung schreiben | Hanna Haus Renovieren','Schreiben Sie uns eine ehrliche Bewertung bei Google.',s,index=False,ende=False)
s=teil('danke').replace('<p class="klein">Hinweis zum Entwurf: Hier wurde nichts gesendet.</p>','')
seite('danke.html','Vielen Dank für Ihre Anfrage | Hanna Haus Renovieren','Ihre Anfrage ist bei uns eingegangen.',s,index=False,ende=False)
for f,t in(('impressum','Impressum'),('datenschutz','Datenschutzerklärung')):
    m=re.search(r'<main>(.*?)</main>',open('recht/'+f+'.html').read(),re.S)[1].strip()
    seite(f+'.html',t+' | Hanna Haus Renovieren',t+' von Hanna Haus Renovieren, Inhaber Beshou Hanna Matta Hanna, Metterich.',m,index=False,ende=False)
seite('404.html','Seite nicht gefunden | Hanna Haus Renovieren','Diese Seite gibt es nicht.','<div class="w danke"><h1>Diese Seite gibt es nicht</h1><p>Vielleicht hat sich die Adresse geändert. Hier geht es weiter:</p><div class="reihe"><a class="btn" href="#/start">Zur Startseite</a><a class="btn grau" href="#/projekte">Projekte ansehen</a></div></div>',index=False,ende=False)
h=open(O+'404.html').read(); h=h.replace('<head>','<head>\n<base href="/">',1).replace('href="#inhalt"','href="/404.html#inhalt"'); open(O+'404.html','w').write(h)
# --- Bilder für Vorschau und Symbol
def og(k,n,fy):
    i=Image.open(Q+f'img/{k}.webp').convert('RGB'); w=1200;i=i.resize((w,int(i.height*w/i.width)),Image.LANCZOS);y=int((i.height-630)*fy);i.crop((0,y,w,y+630)).save(O+'bilder/'+n,quality=84)
for p in P: og(p['bilder'][0][0],'vorschau-'+SL[p['id']]+'.jpg',.5)
og('b2','vorschau-bad.jpg',.62);og('f9','vorschau-boden.jpg',.5)
# Eine Marke für alles: marke-logo.png ist das Logo mit Namen, marke-haus.png das Haus allein. In klein steht immer nur das Haus.
logo=Image.open('marke-logo.png').convert('RGBA')
def symbol(g,bild_,anteil,grund=None):
    b=round(g*anteil);h=round(b*bild_.height/bild_.width);x=Image.new('RGBA',(g,g),grund or (255,255,255,0));y=bild_.resize((b,h),Image.LANCZOS);x.alpha_composite(y,((g-b)//2,(g-h)//2));return x if grund is None else x.convert('RGB')
klein=[symbol(g,haus,.98) for g in(16,32,48)];klein[-1].save(O+'favicon.ico',sizes=[(16,16),(32,32),(48,48)],append_images=klein[:-1])
symbol(192,haus,.92).save(O+'bilder/symbol-192.png',optimize=True)
# Startbildschirm: weißer Grund und Rand, weil Handys die Ecken abrunden. Google blendet einen Kreis darüber.
for g in(180,512): symbol(g,haus,.78,'white').save(O+f'bilder/symbol-{g}.png',optimize=True)
symbol(512,haus,.66,'white').save(O+'bilder/symbol-maske-512.png',optimize=True)
symbol(512,logo,.92,'white').save(O+'bilder/logo-512.png',optimize=True)
# Die alten Adressen bleiben, weil Google und Browser sie noch gespeichert haben
symbol(48,haus,.96,'white').save(O+'bilder/logo-48.png',optimize=True);shutil.copy(O+'bilder/symbol-180.png',O+'bilder/logo-180.png')
json.dump({"name":"Hanna Haus Renovieren","short_name":"Hanna Haus","start_url":"./","display":"browser","background_color":"#ffffff","theme_color":"#14294a","icons":[{"src":"bilder/symbol-192.png","sizes":"192x192","type":"image/png"},{"src":"bilder/symbol-512.png","sizes":"512x512","type":"image/png"},{"src":"bilder/symbol-maske-512.png","sizes":"512x512","type":"image/png","purpose":"maskable"}]},open(O+'manifest.json','w'),ensure_ascii=False,indent=1)
shutil.copy(Q+'archivo.woff2',O)
open(O+'robots.txt','w').write('# Suchmaschinen und KI-Suche (Googlebot, Bingbot, OAI-SearchBot, PerplexityBot, Claude-SearchBot) dürfen alles lesen.\nUser-agent: *\nAllow: /\n\nSitemap: '+B+'sitemap.xml\n')
open(O+'sitemap.xml','w').write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+''.join(f'  <url><loc>{B+("" if f=="index.html" else f)}</loc><lastmod>2026-12-27</lastmod></url>\n' for f,i in SEITEN.items() if i)+'</urlset>\n')
# --- Einwilligung, Messung und PHP
shutil.copy('consent.js',O)
for f in os.listdir('php'): open(O+f,'w').write(open('php/'+f).read().replace('{V}',V))
# --- Stil
c=open(Q+'style.css').read()
assert c.count('@media(max-width:1120px)')==1;c=c.replace('@media(max-width:1120px)','@media(max-width:1210px)') # mit dem Haus braucht die Kopfzeile mehr Platz
c+='''
/* Ergänzungen für die echten Seiten */
.marke{display:flex;align-items:center;gap:11px}.marke img{width:60px;height:46px;flex:none;background:none}.marke .n{display:block;white-space:nowrap;font:inherit;color:inherit;letter-spacing:inherit;margin:0}@media(max-width:820px){.marke{gap:9px}.marke img{width:52px;height:40px}}@media(max-width:350px){.marke img{width:42px;height:32px}}
.sterne a{text-decoration-color:#ffffff66;text-underline-offset:4px}.sterne a:hover{text-decoration-color:#fff}
@media(max-width:820px){main.nurform~.leiste{display:none}.anfrage{padding-block:30px 60px}.anfrage fieldset{margin-top:28px}.wahl{grid-template-columns:repeat(3,minmax(0,1fr))}.wahl span{padding:10px 6px;font-size:14px;text-align:center;hyphens:manual}.schritt .vorwaerts .btn:first-child,.schritt>.btn.vorwaerts{flex:1}.schritt>.btn.vorwaerts{width:100%;margin-top:26px}}
.wrap{max-width:860px;margin-inline:auto;padding-inline:20px}.legal{padding-block:56px 90px}.legal h1{font-size:clamp(32px,4vw,50px);overflow-wrap:anywhere;hyphens:auto}.legal h2{font-size:23px;margin:38px 0 10px}.legal p,.legal ul{margin:0 0 14px}.legal ul{list-style:disc;padding-left:22px}
.hp{position:absolute!important;left:-9999px;width:1px!important;height:1px!important;min-height:0!important}
.gebiet{border-top:var(--f) solid var(--fuge)}.gebiet p{font-size:18px}.gebiet .orte{margin-top:12px;color:var(--text)}.gebiet .zwei{align-items:start}
.k3{font-size:clamp(26px,2.4vw,34px)}.pfad{font-size:16px;margin-bottom:16px;color:var(--text)}.kachel[hidden]{display:none}
.btn.small{min-height:46px;padding:8px 18px;font-size:16px}.btn.ghost{background:#fff;color:var(--navy);box-shadow:inset 0 0 0 2px var(--navy)}
.cc{position:fixed;left:16px;bottom:16px;z-index:40;width:min(480px,calc(100vw - 32px));background:#fff;color:var(--tinte);border:2px solid var(--navy);box-shadow:0 12px 40px #0c1b3340;font-size:15px;line-height:1.5}.cc-in{padding:20px 22px}.cc-t{font-weight:700;font-size:19px;color:var(--navy);margin-bottom:8px}.cc-opts{display:grid;gap:8px;margin-top:14px}.cc-opts[hidden]{display:none}.cc-opts label{display:flex;gap:10px;align-items:start}.cc-opts input{width:20px;height:20px;flex:none;accent-color:var(--navy)}.cc-b{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:16px}.cc-b .btn{padding-inline:10px}.cc-b .ghost{grid-column:1/-1}
@media(max-width:820px){.cc{left:0;right:0;bottom:0;width:auto;border-width:3px 0 0}}
@media print{.oben,.leiste,.ende,.cc{display:none}}
'''
open(O+'style.css','w').write(c)
open(O+'app.js','w').write(open('app.js').read())
print(len(SEITEN),'Seiten',sum(SEITEN.values()),'im Index')
