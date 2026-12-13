"""Generate 500 original 4K subject illustrations. Offline, deterministic, no external assets."""
from pathlib import Path
import random

ROOT = Path(__file__).resolve().parents[1] / 'static' / 'wallpapers'
CATEGORIES = ['Animals', 'Food', 'Birds', 'Trees', 'People', 'Bridges', 'Cars', 'Rivers', 'Mountains', 'Gardens']


def render(index):
    r = random.Random(9017 + index)
    category = CATEGORIES[index // 50]
    hue = (index * 137.508) % 360
    ink = f'hsl({hue:.1f},35%,16%)'
    leaf = f'hsl({(hue+40)%360:.1f},40%,37%)'
    accent = f'hsl({(hue+170)%360:.1f},76%,72%)'
    pieces = []
    def add(s): pieces.append(s)
    def circle(x,y,rad,color): add(f'<circle cx="{x}" cy="{y}" r="{rad}" fill="{color}"/>')
    def path(d,fill=ink,stroke='none',width=1): add(f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"/>')
    def rect(x,y,w,h,color,rx=0): add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{color}"/>')
    def tree(x,y,scale=1):
        add(f'<g transform="translate({x} {y}) scale({scale})">')
        rect(-22,-400,44,440,ink);circle(0,-500,210,leaf);circle(-130,-360,160,leaf);circle(150,-380,180,leaf);add('</g>')
    def bird(x,y,size=1):
        add(f'<g transform="translate({x} {y}) scale({size})">')
        path('M-120 0 Q-55 -100 0 0 Q55 -100 120 0','none',ink,18);add('</g>')
    # Each variant changes framing, scene geometry, palette and subject placement.
    sunx, suny = r.randint(450,3300), r.randint(250,650)
    circle(sunx,suny,r.randint(150,290),accent)
    path(f'M0 1500 Q900 {r.randint(700,1400)} 1900 1420 T3840 1320 V2160 H0Z',leaf)
    path(f'M0 1840 Q1300 {r.randint(1100,1700)} 2500 1750 T3840 1600 V2160 H0Z',ink)
    x,y = r.randint(1350,2350),r.randint(1400,1650)
    if category == 'Animals':
        for tx in range(200,3800,650): tree(tx,1700,r.uniform(.4,.8))
        add(f'<g transform="translate({x} {y}) scale({r.uniform(.85,1.2):.3f})">')
        # Fox with pointed ears, angular muzzle and a broad curled tail.
        path('M-260 100 Q-700 100 -650 -250 Q-430 -90 -270 -130 L130 -130 L210 90Z',accent)
        path('M100 -120 L130 -470 L250 -370 L390 -460 L450 -140 L290 -20Z',accent)
        path('M130 -260 L280 -120 L450 -260 L290 -20Z','#fff0d9')
        circle(230,-260,12,ink);circle(360,-260,12,ink);circle(290,-130,18,ink)
        rect(-200,50,55,220,accent);rect(90,40,55,230,accent);add('</g>')
    elif category == 'Food':
        rect(0,1500,3840,660,ink)
        add(f'<g transform="translate({x} 1300)">')
        circle(0,0,520,'#f4e6d0');circle(0,0,435,leaf)
        for n in range(13):
            fx,fy=r.randint(-310,310),r.randint(-270,270)
            circle(fx,fy,r.randint(70,115),accent if n%2 else '#eeb071')
            path(f'M{fx} {fy-70} q-30 -80 60 -90 q30 70 -60 90',ink)
        add('</g>');rect(x+680,870,24,900,accent,12)
        for n in range(4):rect(x+625+n*36,870,18,200,accent,8)
    elif category == 'Birds':
        path('M300 1750 Q1900 1300 3500 1650','none',accent,55)
        for n in range(3):
            bx=900+n*950+r.randint(-100,100);by=1300+r.randint(-100,100)
            add(f'<g transform="translate({bx} {by})">')
            circle(0,-120,160,accent);circle(115,-240,105,accent)
            path('M190 -250 L320 -210 L200 -170Z','#efb06b');path('M-30 -140 Q-210 -200 -230 40 Q-30 20 70 -90Z',leaf)
            circle(145,-270,14,ink);path('M-40 0 L-40 140 M40 0 L40 140','none',accent,14);add('</g>')
        for n in range(5):bird(r.randint(300,3500),r.randint(250,600),.4)
    elif category == 'Trees':
        for n in range(14):tree(100+n*280+r.randint(-80,80),r.randint(1650,2100),r.uniform(.65,1.8))
    elif category == 'People':
        # Anonymous stylized hikers; no real person's likeness.
        for n in range(3):
            px=x-620+n*500;py=y+r.randint(-70,70)
            circle(px,py-560,76,accent)
            path(f'M{px} {py-440} L{px} {py-130} M{px} {py-360} l-150 180 M{px} {py-360} l170 120 M{px} {py-130} l-120 270 M{px} {py-130} l150 270','none',accent,65)
            rect(px-135,py-430,90,240,leaf,30)
    elif category == 'Bridges':
        path('M0 1720 Q1900 1400 3840 1720 V2160 H0Z',accent)
        rect(0,1320,3840,85,ink)
        for bx in [850+r.randint(-180,180),2900+r.randint(-180,180)]:
            rect(bx,600,80,1300,ink)
            path(f'M{bx+40} 650 Q1920 1600 {3840-bx} 650','none',ink,28)
        for bx in range(200,3700,200):path(f'M{bx} 1000 V1320','none',ink,12)
    elif category == 'Cars':
        rect(0,1660,3840,500,'#263140')
        for rx in range(0,3840,500):rect(rx,1930,260,18,accent)
        add(f'<g transform="translate({x-850} 1570)">')
        path('M0 0 L120 -210 L420 -260 L650 -530 H1220 L1460 -250 L1710 -160 L1800 70 H0Z',accent)
        path('M720 -470 H1180 L1350 -270 H550Z',ink)
        for wx in [400,1430]:circle(wx,70,175,ink);circle(wx,70,88,'#bcc9d4')
        rect(45,-120,160,60,'#fff3c9',20);add('</g>')
    elif category == 'Rivers':
        path(f'M{sunx} 1100 C900 1300 3000 1420 1800 1650 Q500 1950 2400 2160 H3600 Q900 1900 2450 1660 C3600 1350 1500 1250 {sunx+150} 1100Z',accent)
        for n in range(12):tree(r.choice([r.randint(0,800),r.randint(3100,3840)]),r.randint(1300,2200),r.uniform(.4,1.2))
    elif category == 'Mountains':
        for n in range(5):
            mx=n*900+r.randint(-200,200);my=r.randint(400,1000)
            path(f'M{mx-900} 2160 L{mx} {my} L{mx+1100} 2160Z',leaf if n%2 else ink)
            path(f'M{mx-200} {my+350} L{mx} {my} L{mx+230} {my+350} L{mx+20} {my+270}Z',accent)
    else:
        for n in range(24):
            fx,fy=r.randint(0,3840),r.randint(900,2160)
            path(f'M{fx} 2160 L{fx} {fy}','none',leaf,18)
            for dx,dy in [(0,-65),(65,0),(0,65),(-65,0)]:circle(fx+dx,fy+dy,65,accent)
            circle(fx,fy,45,'#efb76b')
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="3840" height="2160" viewBox="0 0 3840 2160"><title>{category} illustration {index%50+1:02}</title><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="hsl({hue:.1f},35%,23%)"/><stop offset="1" stop-color="hsl({(hue+45)%360:.1f},45%,60%)"/></linearGradient></defs><path fill="url(#sky)" d="M0 0H3840V2160H0Z"/>{"".join(pieces)}</svg>\n'


if __name__ == '__main__':
    ROOT.mkdir(parents=True, exist_ok=True)
    for i in range(500): (ROOT / f'scene-{i+1:03}.svg').write_text(render(i))
    print('Generated 500 subject illustrations; existing prism wallpapers are untouched.')
