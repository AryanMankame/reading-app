"""Generate three design-direction mockups as static HTML (screens rendered later)."""
import os, base64
M = '/tmp/claude-0/s/564153494661/scratchpad/mock'
def data_uri(p): return 'data:image/png;base64,' + base64.b64encode(open(p,'rb').read()).decode()
PAGE1 = data_uri(f'{M}/page-01.png'); PAGE2 = data_uri(f'{M}/page-02.png')

ICON = {
 'back':'<path d="M15 5l-7 7 7 7"/>',
 'search':'<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
 'notes':'<path d="M5 19l1-4L15.5 5.5l3 3L9 18z"/><path d="M13.5 7.5l3 3"/>',
 'contents':'<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.75" cy="6.5" r="0.6" fill="currentColor"/><circle cx="4.75" cy="12" r="0.6" fill="currentColor"/><circle cx="4.75" cy="17.5" r="0.6" fill="currentColor"/>',
 'bookmark':'<path d="M7 4h10v16l-5-4-5 4z"/>',
 'type':'<path d="M2.5 19L8 5l5.5 14M4.5 14h7"/><path d="M14 19l3.5-8.5L21 19M15.3 16h4.4"/>',
 'more':'<circle cx="5.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
 'grid':'<rect x="4.5" y="4.5" width="6" height="6" rx="1.5"/><rect x="13.5" y="4.5" width="6" height="6" rx="1.5"/><rect x="4.5" y="13.5" width="6" height="6" rx="1.5"/><rect x="13.5" y="13.5" width="6" height="6" rx="1.5"/>',
 'list':'<path d="M4.5 6.5h15M4.5 12h15M4.5 17.5h15"/>',
 'plus':'<path d="M12 5v14M5 12h14"/>',
 'book':'<path d="M5 4.5h10.5a2 2 0 012 2V19.5H7a2 2 0 01-2-2z"/><path d="M5 17.5a2 2 0 012-2h10.5"/>',
 'clock':'<circle cx="12" cy="12" r="7.5"/><path d="M12 8v4.5l3 2"/>',
 'chevdown':'<path d="M7 10l5 5 5-5"/>',
}
def ic(n, s=20): return f'<svg class="ic" width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">{ICON[n]}</svg>'

BOOKS = [
 dict(t='A Short Field Guide to Reading Technical Books', a='Reader Sample Press', p=40, prog=.30, when='Today', page=True),
 dict(t='Systems Under Load', a='M. Okafor', p=312, prog=.62, when='2 days ago', c=('#1f3a5f','#e9eef5')),
 dict(t='Linear Algebra, Slowly', a='R. Lindqvist', p=248, prog=.08, when='Last week', c=('#e8e2d0','#2a2620')),
 dict(t='Graphs in Practice', a='S. Iyer', p=190, prog=0, when='New', c=('#b5452f','#fbefe9')),
 dict(t='Probability for Builders', a='T. Nakamura', p=276, prog=1, when='Finished', c=('#2f4a3a','#e7efe9')),
 dict(t='Type Theory Field Notes', a='A. Moreau', p=154, prog=.41, when='3 weeks ago', c=('#f2d16b','#2b2410')),
 dict(t='Signals & Spectra', a='J. Haddad', p=402, prog=0, when='New', c=('#2b2b2e','#f1f1f1')),
]
def cover(b, cls='cover'):
    if b.get('page'):
        return f'<div class="{cls} pagecover"><img src="{PAGE1}"></div>'
    bg, fg = b['c']
    return f'<div class="{cls} gen" style="background:{bg};color:{fg}"><span class="ct">{b["t"]}</span><span class="ca">{b["a"]}</span></div>'

COMMON = '''
*{box-sizing:border-box}html,body{margin:0}body{-webkit-font-smoothing:antialiased}
.ic{display:block;flex-shrink:0}
.cover{position:relative;aspect-ratio:2/3;border-radius:4px;overflow:hidden}
.cover img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
.cover.gen{display:flex;flex-direction:column;justify-content:space-between;padding:calc(var(--ct,15px)*.9) calc(var(--ct,15px)*.8)}
.cover.gen .ct{font-weight:600;line-height:1.12;font-size:var(--ct,15px);text-wrap:balance}
.cover.gen .ca{font-size:calc(var(--ct,15px)*.62);opacity:.8;letter-spacing:.04em}
.pagewrap img{display:block;width:100%;height:auto}
mark.hl{background:#ffe066;color:inherit;border-radius:2px}
'''
def page(title, css, body, w, h, fonts):
    return f'''<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width={w}">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?{fonts}&display=block">
<style>{COMMON}{css}html,body{{width:{w}px;height:{h}px;overflow:hidden}}</style></head><body>{body}</body></html>'''

def progress_txt(b):
    if b['prog'] >= 1: return 'Finished'
    if b['prog'] == 0: return f'New · {b["p"]} pages'
    return f'{round(b["prog"]*100)}% · {b["when"]}'

OUT = '/tmp/claude-0/s/564153494661/scratchpad/mockgen'
def write(name, html): open(f'{OUT}/{name}.html','w').write(html)

# ---------------------------------------------------------------- A: Gallery
A_FONTS = 'family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500'
A_CSS = '''
body{font-family:Geist,system-ui,sans-serif;background:#f7f7f5;color:#0f0f10;font-size:15px}
.mono{font-family:'Geist Mono',monospace;font-variant-numeric:tabular-nums}
.top{display:flex;align-items:center;gap:16px;padding:18px 40px;}
.wm{font-weight:700;letter-spacing:-.02em;font-size:17px;display:flex;align-items:center;gap:8px}
.wm i{width:18px;height:18px;border-radius:5px;background:#0f0f10;display:inline-block}
.searchbox{flex:1;max-width:460px;margin:0 auto;display:flex;align-items:center;gap:10px;height:40px;border-radius:999px;background:#fff;border:1px solid #e4e4df;padding:0 16px;color:#8a8a8f;font-size:14px}
.btn{height:40px;border-radius:999px;padding:0 18px;display:inline-flex;align-items:center;gap:8px;font-weight:600;font-size:14px;border:1px solid #dcdcd6;background:#fff}
.btn.primary{background:#0f0f10;color:#fff;border-color:#0f0f10}
.wrap{padding:8px 40px 40px;max-width:1200px}
h1{font-size:44px;font-weight:600;letter-spacing:-.035em;margin:18px 0 18px;line-height:1}
.hero{display:flex;gap:24px;align-items:center;background:#fff;border:1px solid #ecece7;border-radius:18px;padding:20px;margin-bottom:34px}
.hero .cover{width:96px;box-shadow:0 1px 2px rgb(0 0 0/.08),0 12px 24px -12px rgb(0 0 0/.25)}
.eyebrow{font-size:12.5px;color:#6e6e73;font-weight:500;margin-bottom:6px}
.hero h2{margin:0 0 4px;font-size:22px;letter-spacing:-.02em;font-weight:600;line-height:1.2}
.hero .by{color:#6e6e73;font-size:14px}
.bar{height:4px;border-radius:4px;background:#ececE6;overflow:hidden;margin:14px 0 8px;max-width:360px}
.bar span{display:block;height:100%;background:#3346ff}
.meta{color:#6e6e73;font-size:13px}
.hero .go{margin-left:auto}
.tabsrow{display:flex;align-items:center;gap:22px;border-bottom:1px solid #e7e7e3;margin-bottom:24px}
.tab{padding:10px 0 12px;font-size:14px;color:#6e6e73;font-weight:500;border-bottom:2px solid transparent;margin-bottom:-1px}
.tab.on{color:#0f0f10;border-color:#0f0f10}
.tab b{font-weight:500;color:#a1a1a6;margin-left:4px}
.tabsrow .right{margin-left:auto;display:flex;gap:6px;align-items:center;color:#6e6e73;font-size:14px}
.ibtn{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;color:#6e6e73}
.ibtn.on{background:#fff;color:#0f0f10;box-shadow:0 0 0 1px #e4e4df}
.grid{display:grid;grid-template-columns:repeat(6,1fr);gap:30px 24px}
.card .cover{box-shadow:0 1px 2px rgb(0 0 0/.08),0 14px 28px -16px rgb(0 0 0/.3)}
.card .t{margin-top:12px;font-weight:500;font-size:14px;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.card .m{margin-top:3px;font-size:12.5px;color:#6e6e73}
.card .pbar{height:2px;background:#e8e8e3;margin-top:8px;border-radius:2px;overflow:hidden}.card .pbar span{display:block;height:100%;background:#3346ff}
/* phone */
.ph .top{padding:14px 18px}
.ph .wrap{padding:0 18px 24px}
.ph h1{font-size:34px;margin:6px 0 14px}
.ph .hero{padding:14px;gap:14px;border-radius:16px;margin-bottom:22px}
.ph .hero .cover{width:64px}
.ph .hero h2{font-size:16px}
.ph .grid{grid-template-columns:repeat(2,1fr);gap:22px 16px}
.ph .tabsrow{gap:16px;margin-bottom:18px}
/* reader */
.reader{position:relative;width:100%;height:100%;background:#eeeeeb;overflow:hidden}
.rtop{position:absolute;left:0;right:0;top:0;height:56px;display:flex;align-items:center;justify-content:space-between;padding:0 10px;color:#0f0f10}
.rtop .ttl{text-align:center;font-size:13px;line-height:1.25}.rtop .ttl b{display:block;font-weight:600;font-size:13.5px}.rtop .ttl span{color:#6e6e73}
.rib{width:44px;height:44px;display:grid;place-items:center}
.pg{position:absolute;left:16px;right:16px;top:70px;background:#fff;box-shadow:0 1px 2px rgb(0 0 0/.06),0 18px 40px -22px rgb(0 0 0/.35);border-radius:2px;overflow:hidden}
.dock{position:absolute;left:50%;bottom:26px;transform:translateX(-50%);display:flex;align-items:center;gap:2px;padding:6px;background:rgb(255 255 255/.86);backdrop-filter:blur(14px);border:1px solid rgb(0 0 0/.07);border-radius:999px;box-shadow:0 12px 30px -12px rgb(0 0 0/.3)}
.dock .rib{width:42px;height:42px;border-radius:999px}
.dock .sep{width:1px;height:22px;background:#e4e4df;margin:0 4px}
.pfield{display:flex;align-items:center;gap:6px;padding:0 10px 0 4px;font-size:14px;color:#6e6e73;white-space:nowrap}
.pfield .in{min-width:38px;height:32px;border-radius:999px;background:#f1f1ee;display:grid;place-items:center;color:#0f0f10;font-weight:500}
.prog{position:absolute;left:0;right:0;bottom:0;height:3px;background:#e2e2dd}.prog span{display:block;height:100%;width:30%;background:#3346ff}
'''
def a_library(phone):
    hero_b = BOOKS[0]
    hero = f'''<div class="hero">{cover(hero_b)}<div><div class="eyebrow">Continue reading</div><h2>{hero_b["t"]}</h2><div class="by">{hero_b["a"]}</div>
<div class="bar"><span style="width:30%"></span></div><div class="meta mono">Page 12 of 40 · 30%</div></div>{'' if phone else '<span class="btn go">Resume</span>'}</div>'''
    cards = ''.join(f'<div class="card" style="--ct:{12 if phone else 14}px">{cover(b)}<div class="t">{b["t"]}</div><div class="m">{progress_txt(b)}</div>{f"<div class=pbar><span style=width:{b["prog"]*100}%></span></div>" if 0<b["prog"]<1 else ""}</div>' for b in BOOKS[1:] + ([] if phone else [BOOKS[0]]))
    top = (f'<div class="top"><div class="wm"><i></i>Reader</div><div class="searchbox">{ic("search",18)}Search your library</div><span class="btn primary">{ic("plus",18)}Import PDF</span></div>' if not phone else
           f'<div class="top"><div class="wm"><i></i>Reader</div><span style="margin-left:auto" class="ibtn">{ic("search")}</span><span class="btn primary" style="height:36px;padding:0 14px">{ic("plus",16)}Import</span></div>')
    tabs = f'''<div class="tabsrow"><span class="tab on">All<b>7</b></span><span class="tab">Reading<b>3</b></span><span class="tab">Finished<b>1</b></span>
<span class="right">{'' if phone else 'Recent ' + ic('chevdown',16)}<span class="ibtn on">{ic('grid',18)}</span>{'' if phone else '<span class="ibtn">'+ic('list',18)+'</span>'}</span></div>'''
    return f'<div class="{"ph" if phone else ""}">{top}<div class="wrap"><h1>Library</h1>{hero}{tabs}<div class="grid">{cards}</div></div></div>'
def a_reader():
    return f'''<div class="reader"><div class="rtop"><span class="rib">{ic("back")}</span><div class="ttl"><b>A Short Field Guide…</b><span>1. Why Technical Books Are Hard</span></div><span class="rib">{ic("type")}</span></div>
<div class="pg pagewrap"><img src="{PAGE1}"></div>
<div class="dock"><span class="rib">{ic("contents")}</span><span class="rib">{ic("search")}</span><span class="rib">{ic("notes")}</span><span class="rib">{ic("bookmark")}</span><span class="sep"></span><span class="pfield"><span class="in mono">12</span><span class="mono">/ 40</span></span></div>
<div class="prog"><span></span></div></div>'''
write('A-desktop-library', page('A', A_CSS, a_library(False), 1280, 800, A_FONTS))
write('A-phone-library', page('A', A_CSS, a_library(True), 390, 844, A_FONTS))
write('A-phone-reader', page('A', A_CSS, a_reader(), 390, 844, A_FONTS))

# ---------------------------------------------------------------- B: Reading room
B_FONTS = 'family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=Source+Sans+3:wght@400;500;600'
B_CSS = '''
body{font-family:'Source Sans 3',system-ui,sans-serif;background:#13281f;color:#efe6d2;font-size:15.5px}
.serif{font-family:Fraunces,serif}
.top{display:flex;align-items:center;gap:14px;padding:20px 48px}
.wm{font-family:Fraunces,serif;font-weight:600;font-size:20px;letter-spacing:-.01em}
.wm em{color:#d4a24c;font-style:normal}
.ibtn{width:40px;height:40px;border-radius:999px;display:grid;place-items:center;color:#cfc4aa}
.btn{height:42px;border-radius:999px;padding:0 20px;display:inline-flex;align-items:center;gap:8px;font-weight:600;font-size:15px}
.btn.primary{background:#d4a24c;color:#13281f}
.wrap{padding:10px 48px 40px}
h1{font-family:Fraunces,serif;font-weight:600;font-size:56px;letter-spacing:-.02em;line-height:1;margin:14px 0 8px}
.sub{color:#b5ab93;font-size:16px;margin-bottom:34px}
.shelfhead{display:flex;align-items:baseline;justify-content:space-between;margin:0 0 14px}
.shelfhead h2{font-family:Fraunces,serif;font-weight:600;font-size:22px;margin:0}
.shelfhead span{color:#b5ab93;font-size:14px}
.shelf{position:relative;display:flex;align-items:flex-end;gap:26px;padding:0 18px 0;margin-bottom:10px}
.shelf .cover{box-shadow:0 2px 3px rgb(0 0 0/.35),0 18px 30px -12px rgb(0 0 0/.6);border-radius:3px 5px 5px 3px}
.shelf .cover::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,rgb(0 0 0/.18),transparent 6%,transparent 94%,rgb(0 0 0/.08))}
.ledge{height:10px;border-radius:2px;background:linear-gradient(#2a4a3d,#1d382d);box-shadow:0 10px 18px -6px rgb(0 0 0/.6),inset 0 1px 0 rgb(255 255 255/.06);margin:0 0 14px}
.labels{display:flex;gap:26px;padding:0 18px;margin-bottom:36px}
.lbl{color:#efe6d2;font-size:14px;line-height:1.3}
.lbl b{display:block;font-weight:600;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.lbl span{color:#b5ab93;font-size:13px}
.lbl .pb{height:3px;background:#2b4a3d;border-radius:3px;margin-top:6px;overflow:hidden}.lbl .pb i{display:block;height:100%;background:#d4a24c}
.cover.gen .ct{font-family:Fraunces,serif}
/* phone */
.ph .top{padding:16px 20px}
.ph .wrap{padding:0 20px 24px}
.ph h1{font-size:40px}
.ph .sub{margin-bottom:22px;font-size:15px}
.ph .shelf,.ph .labels{gap:16px;padding:0 8px}
/* reader */
.reader{position:relative;width:100%;height:100%;background:#efe6d2;overflow:hidden}
.rtop{position:absolute;left:0;right:0;top:0;height:60px;display:flex;align-items:center;gap:4px;padding:0 8px;background:#13281f;color:#efe6d2}
.rtop .ttl{flex:1;min-width:0;line-height:1.2}.rtop .ttl b{display:block;font-family:Fraunces,serif;font-weight:600;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rtop .ttl span{color:#b5ab93;font-size:12.5px}
.rib{width:42px;height:42px;display:grid;place-items:center;color:#d9cfb6}
.pg{position:absolute;left:18px;right:18px;top:78px;background:#fff;box-shadow:0 1px 2px rgb(40 30 10/.12),0 18px 36px -20px rgb(40 30 10/.45);overflow:hidden}
.rbot{position:absolute;left:0;right:0;bottom:0;height:72px;background:#13281f;color:#efe6d2;display:flex;align-items:center;gap:14px;padding:0 16px}
.track{flex:1;height:4px;border-radius:4px;background:#2b4a3d;position:relative}.track i{position:absolute;left:0;top:0;bottom:0;width:30%;background:#d4a24c;border-radius:4px}.track b{position:absolute;left:30%;top:50%;width:16px;height:16px;margin:-8px;border-radius:50%;background:#efe6d2;box-shadow:0 0 0 3px #d4a24c}
.pf{display:flex;align-items:center;gap:6px;color:#b5ab93;font-size:14px}.pf span{min-width:40px;height:34px;border-radius:8px;border:1px solid #3c5f50;display:grid;place-items:center;color:#efe6d2;font-weight:600}
'''
def b_library(phone):
    reading = [b for b in BOOKS if 0 < b['prog'] < 1]
    allb = [b for b in BOOKS if not (0 < b['prog'] < 1)]
    w = 74 if phone else 132
    def shelf(bs, n):
        bs = bs[:n]
        cs = ''.join(f'<div style="width:{w}px;--ct:{11 if phone else 15}px">{cover(b)}</div>' for b in bs)
        ls = ''.join(f'<div class="lbl" style="width:{w}px"><b>{b["t"]}</b><span>{progress_txt(b) if not phone else b["a"]}</span>{f"<div class=pb><i style=width:{b["prog"]*100}%></i></div>" if 0<b["prog"]<1 else ""}</div>' for b in bs)
        return f'<div class="shelf">{cs}</div><div class="ledge"></div><div class="labels">{ls}</div>'
    top = f'<div class="top"><div class="wm">Reader<em>.</em></div><span style="margin-left:auto" class="ibtn">{ic("search")}</span>{"" if phone else "<span class=ibtn>"+ic("type")+"</span>"}<span class="btn primary"{" style=height:38px;padding:0_14px" if phone else ""}>{ic("plus",18)}{"Import" if phone else "Import PDF"}</span></div>'
    return f'''<div class="{"ph" if phone else ""}">{top}<div class="wrap"><h1>Your shelf</h1><div class="sub">7 books · 3 in progress</div>
<div class="shelfhead"><h2>Currently reading</h2><span>See all</span></div>{shelf(reading, 3 if phone else 6)}
<div class="shelfhead"><h2>Everything else</h2><span>Recent ▾</span></div>{shelf(allb, 3 if phone else 6)}</div></div>'''
def b_reader():
    return f'''<div class="reader"><div class="rtop"><span class="rib">{ic("back")}</span><div class="ttl"><b>A Short Field Guide to Reading…</b><span>1. Why Technical Books Are Hard</span></div><span class="rib">{ic("search")}</span><span class="rib">{ic("contents")}</span><span class="rib">{ic("type")}</span></div>
<div class="pg pagewrap"><img src="{PAGE1}"></div>
<div class="rbot"><span class="rib" style="width:36px">{ic("notes")}</span><div class="track"><i></i><b></b></div><div class="pf"><span>12</span>of 40</div><span class="rib" style="width:36px">{ic("bookmark")}</span></div></div>'''
write('B-desktop-library', page('B', B_CSS, b_library(False), 1280, 800, B_FONTS))
write('B-phone-library', page('B', B_CSS, b_library(True), 390, 844, B_FONTS))
write('B-phone-reader', page('B', B_CSS, b_reader(), 390, 844, B_FONTS))

# ---------------------------------------------------------------- C: Night desk
C_FONTS = 'family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500'
C_CSS = '''
body{font-family:'IBM Plex Sans',system-ui,sans-serif;background:#0d0e11;color:#e8e9ec;font-size:14.5px}
.mono{font-family:'IBM Plex Mono',monospace;font-variant-numeric:tabular-nums}
.app{display:grid;grid-template-columns:232px 1fr;height:100%}
.side{border-right:1px solid #22252d;padding:18px 12px;display:flex;flex-direction:column;gap:2px;background:#0b0c0f}
.wm{display:flex;align-items:center;gap:10px;font-weight:600;padding:4px 10px 18px;font-size:15px}
.wm i{width:20px;height:20px;border-radius:6px;background:linear-gradient(135deg,#ffb224,#ff7a1a)}
.nav{display:flex;align-items:center;gap:10px;height:36px;padding:0 10px;border-radius:8px;color:#a3a8b3}
.nav.on{background:#181a20;color:#e8e9ec}
.nav .n{margin-left:auto;color:#6c717c;font-size:12px}
.side .foot{margin-top:auto;color:#6c717c;font-size:12.5px;padding:10px}
.main{padding:18px 32px;overflow:hidden}
.cmd{display:flex;align-items:center;gap:10px;height:42px;border-radius:10px;background:#15171c;border:1px solid #262a33;padding:0 14px;color:#7d828d;max-width:560px}
.cmd .k{margin-left:auto;font-size:12px;border:1px solid #30343e;border-radius:5px;padding:1px 6px;color:#8b909a}
.head{display:flex;align-items:center;gap:12px;margin:28px 0 18px}
h1{font-size:26px;font-weight:600;margin:0;letter-spacing:-.01em}
.count{color:#7d828d}
.btn{height:36px;border-radius:8px;padding:0 14px;display:inline-flex;align-items:center;gap:8px;font-weight:600;font-size:14px}
.btn.primary{background:#ffb224;color:#1a1204}
.btn.ghost{border:1px solid #2a2e37;color:#c9ccd3}
.now{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:28px}
.nowc{display:flex;gap:14px;padding:14px;border-radius:12px;background:#15171c;border:1px solid #22252d}
.nowc .cover{width:54px;flex-shrink:0}
.nowc b{display:block;font-weight:500;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.nowc .sm{color:#7d828d;font-size:12.5px;margin-top:4px}
.pb{height:3px;background:#262a33;border-radius:3px;overflow:hidden;margin-top:10px}.pb i{display:block;height:100%;background:#ffb224}
table{width:100%;border-collapse:collapse}
th{font-weight:500;text-align:left;color:#6c717c;font-size:12.5px;padding:0 10px 10px;border-bottom:1px solid #22252d}
td{padding:9px 10px;border-bottom:1px solid #1a1d23;color:#c9ccd3}
td.t{color:#e8e9ec;font-weight:500;display:flex;align-items:center;gap:12px}
td.t .cover{width:26px;border-radius:2px;--ct:4px}
td.t .cover.gen .ct,td.t .cover.gen .ca{display:none}
.pc{display:flex;align-items:center;gap:10px}.pc .pb{margin:0;width:90px}
/* phone */
.ph .main{padding:14px 16px}
.ph .head{margin:20px 0 14px}
.ph .row{display:flex;gap:12px;align-items:center;padding:12px 0;border-bottom:1px solid #1a1d23}
.ph .row .cover{width:44px;flex-shrink:0;--ct:7px}
.ph .row .cover.gen .ca{display:none}
.ph .row b{display:block;font-weight:500;font-size:14.5px;line-height:1.3}
.ph .row .sm{color:#7d828d;font-size:12.5px;margin-top:3px}
.ph .row .pb{margin-top:7px}
/* reader */
.reader{position:relative;width:100%;height:100%;background:#0d0e11;overflow:hidden}
.rtop{position:absolute;left:0;right:0;top:0;height:56px;display:flex;align-items:center;gap:2px;padding:0 6px;border-bottom:1px solid #1f2229;background:rgb(13 14 17/.9)}
.rtop .ttl{flex:1;min-width:0;line-height:1.25}.rtop .ttl b{display:block;font-weight:500;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rtop .ttl span{color:#7d828d;font-size:12px}
.rib{width:42px;height:42px;display:grid;place-items:center;color:#a3a8b3}
.pg{position:absolute;left:14px;right:14px;top:72px;overflow:hidden;border-radius:2px;filter:brightness(.93)}
.rbot{position:absolute;left:0;right:0;bottom:0;padding:12px 16px 20px;border-top:1px solid #1f2229;background:#0d0e11}
.ticks{position:relative;height:18px;margin-bottom:10px}
.ticks .line{position:absolute;left:0;right:0;top:8px;height:2px;background:#262a33;border-radius:2px}
.ticks .done{position:absolute;left:0;top:8px;height:2px;width:30%;background:#ffb224}
.ticks .t{position:absolute;top:4px;width:1px;height:10px;background:#3a3f4a}
.ticks .k{position:absolute;left:30%;top:2px;width:14px;height:14px;margin-left:-7px;border-radius:50%;background:#ffb224;box-shadow:0 0 0 4px rgb(255 178 36/.18)}
.rrow{display:flex;align-items:center;justify-content:space-between;color:#7d828d;font-size:13px}
.pf{display:flex;align-items:center;gap:6px}.pf span{height:30px;min-width:44px;border-radius:7px;background:#15171c;border:1px solid #2a2e37;display:grid;place-items:center;color:#e8e9ec}
'''
def c_desktop():
    reading = [b for b in BOOKS if 0 < b['prog'] < 1]
    now = ''.join(f'<div class="nowc" style="--ct:8px">{cover(b)}<div style="min-width:0;flex:1"><b>{b["t"]}</b><div class="sm">{b["a"]}</div><div class="pb"><i style="width:{b["prog"]*100}%"></i></div><div class="sm mono">p. {round(b["prog"]*b["p"])} / {b["p"]} · {b["when"]}</div></div></div>' for b in reading[:3])
    rows = ''.join(f'<tr><td class="t">{cover(b)}{b["t"]}</td><td>{b["a"]}</td><td class="mono">{b["p"]}</td><td><div class="pc"><div class="pb"><i style="width:{b["prog"]*100}%"></i></div><span class="mono">{round(b["prog"]*100)}%</span></div></td><td class="mono">{b["when"]}</td></tr>' for b in BOOKS)
    return f'''<div class="app"><aside class="side"><div class="wm"><i></i>Reader</div>
<div class="nav on">{ic("book",18)}Library<span class="n mono">7</span></div><div class="nav">{ic("clock",18)}Reading now<span class="n mono">3</span></div><div class="nav">{ic("notes",18)}Notes &amp; highlights<span class="n mono">24</span></div>
<div class="foot">Stored on this device · 46 MB</div></aside>
<main class="main"><div class="cmd">{ic("search",18)}Search books, notes and highlights<span class="k mono">⌘K</span></div>
<div class="head"><h1>Library</h1><span class="count mono">7</span><span style="margin-left:auto" class="btn ghost">{ic("grid",16)}View</span><span class="btn primary">{ic("plus",16)}Import PDF</span></div>
<div class="now">{now}</div>
<table><tr><th>Title</th><th>Author</th><th>Pages</th><th>Progress</th><th>Last opened</th></tr>{rows}</table></main></div>'''
def c_phone():
    rows = ''.join(f'<div class="row">{cover(b)}<div style="flex:1;min-width:0"><b>{b["t"]}</b><div class="sm">{b["a"]} · <span class="mono">{b["p"]} pp</span></div>{f"<div class=pb><i style=width:{b["prog"]*100}%></i></div>" if 0<b["prog"]<1 else ""}</div><span class="rib">{ic("more",18)}</span></div>' for b in BOOKS)
    return f'''<div class="ph"><div class="main"><div style="display:flex;align-items:center;gap:10px"><div class="wm" style="padding:0;display:flex;align-items:center;gap:10px;font-weight:600"><i style="width:20px;height:20px;border-radius:6px;background:linear-gradient(135deg,#ffb224,#ff7a1a);display:inline-block"></i>Reader</div><span class="btn primary" style="margin-left:auto;height:34px">{ic("plus",16)}Import</span></div>
<div class="cmd" style="margin-top:16px">{ic("search",18)}Search books and notes</div>
<div class="head"><h1>Library</h1><span class="count mono">7</span></div>{rows}</div></div>'''
def c_reader():
    ticks = ''.join(f'<span class="t" style="left:{x}%"></span>' for x in (0, 15, 33, 51, 69, 81))
    return f'''<div class="reader"><div class="rtop"><span class="rib">{ic("back")}</span><div class="ttl"><b>A Short Field Guide to Reading Tec…</b><span>1 · Why Technical Books Are Hard</span></div><span class="rib">{ic("search")}</span><span class="rib">{ic("notes")}</span><span class="rib">{ic("type")}</span></div>
<div class="pg pagewrap"><img src="{PAGE1}"></div>
<div class="rbot"><div class="ticks"><span class="line"></span><span class="done"></span>{ticks}<span class="k"></span></div>
<div class="rrow"><span class="rib" style="width:auto;gap:6px;display:flex">{ic("contents",18)}<span>Contents</span></span><span class="pf mono"><span>12</span>/ 40</span><span class="rib" style="width:auto">{ic("bookmark",18)}</span></div></div></div>'''
write('C-desktop-library', page('C', C_CSS, c_desktop(), 1280, 800, C_FONTS))
write('C-phone-library', page('C', C_CSS, c_phone(), 390, 844, C_FONTS))
write('C-phone-reader', page('C', C_CSS, c_reader(), 390, 844, C_FONTS))
print('ok')
