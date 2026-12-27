# Prüft die fertigen Seiten ohne Server. Aufruf im Übergabe-Ordner: python3 tests/pruefe_seiten.py website
import re,sys,glob,os,json,html
R=sys.argv[1].rstrip('/')+'/';F=[];W=[]
seiten=sorted(glob.glob(R+'*.html'));titel={};besch={}
for f in seiten:
    n=os.path.basename(f);h=open(f,encoding='utf8').read();e=lambda t:F.append(f'{n}: {t}')
    if len(re.findall('<h1',h))!=1:e('nicht genau eine H1')
    t=html.unescape(re.search('<title>(.*?)</title>',h)[1]);d=html.unescape(re.search('name="description" content="(.*?)"',h)[1]);no='noindex' in h
    if not no:
        if len(t)>62:W.append(f'{n}: Titel {len(t)} Zeichen')
        if not 70<=len(d)<=160:W.append(f'{n}: Beschreibung {len(d)} Zeichen')
        for x,m,w in((t,titel,'Titel'),(d,besch,'Beschreibung')):
            if x in m:e(f'{w} doppelt mit {m[x]}')
            m[x]=n
    if n!='404.html' and not re.search('rel="canonical" href="https://www.hanna-haus-renovieren.de/',h):e('canonical fehlt')
    ids=re.findall(r'\sid="([^"]+)"',h)
    if len(ids)!=len(set(ids)):e('doppelte id')
    for x in re.findall(r'(?:href|src|data-bild)="([^"]+)"',h):
        x=html.unescape(x)
        if re.match('https?:|tel:|mailto:|#$|/$',x):continue
        p,_,a=x.partition('#');p=p.split('?')[0].lstrip('/');p='index.html' if p=='./' else p
        z=R+(p or n)
        if not os.path.exists(z):e('Ziel fehlt: '+x)
        elif a and z.endswith('.html') and f'id="{a}"' not in open(z,encoding='utf8').read():e('Anker fehlt: '+x)
    for i in re.findall('<img[^>]*>',h):
        if 'alt=' not in i:e('Bild ohne alt')
        if 'bilder/' in i and 'width=' not in i:e('Bild ohne Größe')
    for j in re.findall(r'<script type="application/ld\+json">(.*?)</script>',h,re.S):
        g=json.loads(j)
        if 'aggregateRating' in j or '"review"' in j:e('Eigene Sterne im Schema')
        s=re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]+>','',h.split('</head>')[1])))
        for k in g['@graph']:
            for q in k.get('mainEntity',[]):
                if q['name'] not in s or q['acceptedAnswer']['text'] not in s:e('FAQ nicht sichtbar: '+q['name'])
    s=html.unescape(re.sub('<[^>]+>',' ',h.split('</head>')[1]))
    if n not in('datenschutz.html','impressum.html'):
        for w in(r'\d ?€',r'\bMeister',r'20 Jahre',r'Chef arbeitet',r'Festpreis',r'und größer',r'Entwurf'):
            if re.search(w,s):e('Verbotener Text: '+w)
    for x in re.findall('href="tel:([^"]+)"',h):
        if x!='+4915153202020':e('falsche Telefonnummer '+x)
    for x in re.findall(r'wa\.me/(\d+)',h):
        if x!='491715816675':e('falsche WhatsApp-Nummer '+x)
sm=re.findall('<loc>https://www.hanna-haus-renovieren.de/(.*?)</loc>',open(R+'sitemap.xml').read())
soll={os.path.basename(f) for f in seiten if 'noindex' not in open(f,encoding='utf8').read()}
if {x or 'index.html' for x in sm}!=soll:F.append('Sitemap passt nicht zu den Seiten')
for x in('badsanierung-bitburg.html','fliesen-boeden.html','kueche-renovieren.html','tueren-fenster-trockenbau.html','referenzen.html'):
    if x not in sm:F.append('Bisherige Adresse fehlt: '+x)
print(len(seiten),'Seiten,',len(F),'Fehler,',len(W),'Hinweise');print('\n'.join(F+W))
sys.exit(bool(F))
