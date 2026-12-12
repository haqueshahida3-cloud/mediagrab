"""Deterministically generate 500 original 3840x2160 SVG wallpapers (no network/assets)."""
from pathlib import Path
import random

ROOT = Path(__file__).resolve().parents[1] / 'static' / 'wallpapers'


def render(index):
    rng = random.Random(index + 522)
    hue = (index * 137.508) % 360
    c1 = f'hsl({hue:.1f},65%,16%)'
    c2 = f'hsl({(hue + 55) % 360:.1f},80%,50%)'
    c3 = f'hsl({(hue + 145) % 360:.1f},75%,65%)'
    style = index // 50
    pieces = []
    for n in range(10):
        x, y = rng.randint(-400, 3400), rng.randint(-300, 2100)
        opacity = .12 + n * .035
        if style in (0, 4, 8):
            points = f'M -200 {y} C 700 {y-800} 2000 {y+1000} 4100 {y-200}'
            pieces.append(f'<path d="{points}" fill="none" stroke="url(#light)" stroke-width="{rng.randint(50,210)}" opacity="{opacity}"/>')
        elif style in (1, 3):
            points = f'-100,2400 -100,{y+500} {x+500},{y-400} {x+1900},{y+400} 4000,{y-100} 4000,2400'
            pieces.append(f'<polygon points="{points}" fill="url(#light)" opacity="{opacity}"/>')
        elif style in (2, 9):
            radius = 200 + n * 130
            pieces.append(f'<circle cx="{1900+index%50*8}" cy="{900+index%50*5}" r="{radius}" fill="none" stroke="url(#light)" stroke-width="{20+n*7}" opacity="{opacity}"/>')
        elif style in (5, 7):
            pieces.append(f'<rect x="{x}" y="{y}" width="{500+n*70}" height="{500+n*70}" rx="{40 if style == 7 else 0}" transform="rotate({index%60-30} {x} {y})" fill="none" stroke="url(#light)" stroke-width="24" opacity="{opacity}"/>')
        else:
            pieces.append(f'<ellipse cx="{x}" cy="{y}" rx="{rng.randint(150,800)}" ry="{rng.randint(150,650)}" fill="url(#light)" opacity="{opacity}"/>')
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="3840" height="2160" viewBox="0 0 3840 2160"><title>Prism original wallpaper {index+1}</title><defs><linearGradient id="base" x2="1" y2="1"><stop stop-color="{c1}"/><stop offset="1" stop-color="#020617"/></linearGradient><linearGradient id="light" x2="1" y2="1"><stop stop-color="{c2}"/><stop offset="1" stop-color="{c3}"/></linearGradient><radialGradient id="glow"><stop stop-color="{c2}" stop-opacity=".35"/><stop offset="1" stop-color="{c1}" stop-opacity="0"/></radialGradient></defs><path fill="url(#base)" d="M0 0h3840v2160H0z"/><ellipse cx="{1200+index%50*25}" cy="900" rx="2200" ry="1500" fill="url(#glow)"/>{''.join(pieces)}</svg>'''


if __name__ == '__main__':
    ROOT.mkdir(parents=True, exist_ok=True)
    for i in range(500):
        (ROOT / f'prism-{i+1:03d}.svg').write_text(render(i))
    print('Generated 500 original 4K SVG wallpapers')
