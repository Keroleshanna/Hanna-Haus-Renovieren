from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import math
F='/tmp/r/node_modules/@fontsource/fira-sans/files/fira-sans-latin-800-italic.woff2'
f=TTFont(F);gs=f.getGlyphSet();cm=f.getBestCmap();U=f['head'].unitsPerEm
def text(t,x,y,w,cap,rot=0,sp=0):
    """Text als Pfad: Breite w, Versalhöhe cap."""
    ch=f['OS/2'].sCapHeight;ky=cap/ch;adv=sum(gs[cm[ord(c)]].width+sp for c in t)-sp;kx=w/adv
    a=math.radians(rot);c,s=math.cos(a),math.sin(a);o='';p=0
    for ch_ in t:
        g=gs[cm[ord(ch_)]];pen=SVGPathPen(gs,ntos=lambda v:f'{v:.1f}')
        g.draw(TransformPen(pen,(kx*c,kx*s,ky*s,-ky*c,x+p*kx*c,y+p*kx*s)));o+=pen.getCommands();p+=g.width+sp
    return o
ROOF='M20 495C70 425 120 365 185 315C225 286 265 262 310 238L656 32L1192 373L656 88L400 225C300 275 200 330 140 380C90 420 50 460 20 495z'
ROOFB='M20 495C50 460 90 420 140 380C200 330 300 275 400 225L656 88L1192 373L1040 335L656 165L370 295C270 335 170 385 110 430C75 455 45 480 20 495z'
KAMIN='M303 101H413V131H405V182L310 239V131H303z'
FEN=''.join(f'<rect x="{x}" y="{y}" width="58" height="53" rx="5"/>' for x in(590,667) for y in(237,307))
H='M75 465C120 405 200 366 305 350L270 470L398 457L432 340L507 333L412 630L330 634L366 517L243 530L210 645L108 702L205 425C160 425 110 440 75 465z'
ANNA='M430 626L560 418L622 411L657 606L600 609L594 570L512 577L486 622zM582 470L537 542L592 536zM670 603L728 404L778 399L838 500L868 392L916 388L862 587L812 590L748 485L718 600zM886 584L943 386L994 381L1055 480L1083 373L1131 369L1080 568L1030 571L964 466L936 580zM1094 566L1230 359L1285 354L1324 546L1267 552L1260 512L1180 519L1152 561zM1245 415L1203 485L1256 480z'
BAND='M155 710L205 683L1353 583L1308 738L103 844z'
SCHW1='M250 862L800 829L1290 777L1000 822L805 868z';SCHW2='M300 858L800 836L1200 790L1000 818L805 856z'
# Farben der Website
NAVY,ORANGE,W='#14294a','#f58220','#ffffff'
HELL=dict(dach=NAVY,dach2=ORANGE,kamin=NAVY,fenster=ORANGE,name=NAVY,band=ORANGE,schrift=NAVY,s1=NAVY,s2='#fff0')
DUNKEL=dict(dach=W,dach2=ORANGE,kamin=W,fenster=ORANGE,name=W,band=ORANGE,schrift=NAVY,s1=W,s2='#fff0')
def teile(c,wort,schwung=True,dach=True):
    s=''
    if dach:s+=f'<path d="{ROOF}" fill="{c["dach"]}"/><path d="{ROOFB}" fill="{c["dach2"]}"/><path d="{KAMIN}" fill="{c["kamin"]}"/><g fill="{c["fenster"]}">{FEN}</g>'
    s+=f'<path d="{H}{ANNA}" fill="{c["name"]}" fill-rule="evenodd"/><path d="{BAND}" fill="{c["band"]}"/><path d="{text(wort,182,802,1088,76,-4.8,18)}" fill="{c["schrift"]}"/>'
    if schwung:s+=f'<path d="{SCHW1}" fill="{c["s1"]}"/>'+(f'<path d="{SCHW2}" fill="{c["s2"]}"/>' if len(c['s2'])==7 else '')
    return s
def svg(vb,b):return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">{b}</svg>'
def voll(c,wort,schwung=True):return svg('8 20 1360 '+('860' if schwung else '836'),teile(c,wort,schwung))
# Symbol: Dach und H
def symbol(klein=False,rund=False):
    dach='M40 262L256 84L472 262L472 200L256 28L40 200z';dach2='M40 296L256 122L472 296L472 262L256 84L40 262z'
    k=1.0
    b=f'<path d="{dach}" fill="#fff"/><path d="{dach2}" fill="{ORANGE}"/><path d="M104 62h62v42l-62 52z" fill="#fff"/>'
    h=f'<g transform="translate(92 -33) scale(.76)"><path d="M96 398L252 374L226 462L300 455L326 367L404 360L322 616L240 622L276 516L206 523L180 606L88 650L150 446C130 440 112 420 96 398z" transform="translate(-30 0)" fill="#fff"/></g>'
    return svg('0 0 512 512',f'<rect width="512" height="512" fill="{NAVY}"/>'+b+h)
if __name__=='__main__':
    for n,wo in(('en','HAUS RENOVIEREN'),('ung','HAUS RENOVIERUNG')):
        open(f'hell-{n}.svg','w').write(voll(HELL,wo));open(f'dunkel-{n}.svg','w').write(voll(DUNKEL,wo))
    open('symbol.svg','w').write(symbol())
