from pathlib import Path
from playwright.sync_api import sync_playwright
from os import environ
from sys import argv
from statistics import median
root=Path(argv[1]) if len(argv)>1 else Path(__file__).resolve().parents[1];s=(root/'LocoVizor_standalone.html').read_text(encoding='utf-8')
marker="setTool('draw');$('lg-hover').setAttribute('visibility','hidden');RL.frameLoop(pane,frame,()=>{last=0});"
if marker not in s: marker=marker.replace('()=>{last=0}', 'resetClock')
assert marker in s
s=s.replace(marker,marker+'''window.Bench={test(seed){scenario="delta";free=true;const start=performance.now();reset(seed);const a=performance.now();const initial=sites.map(v=>v.k);for(const e of starterPlan())buildEdge(...e.split('|'));const b=performance.now();for(let i=0;i<23;i++)expand();const c=performance.now();return [a-start,b-a,c-b,world.seed,initial,sites.length]},routing(){scenario="plain";free=true;reset(1123);for(let i=0;i<23;i++)expand();const b=bounds;for(let y=b.y0+2;y<b.y1-1;y+=3)for(let x=b.x0+1;x<b.x1-1;x++)buildEdge(key(x,y),key(x+1,y));for(let x=b.x0+2;x<b.x1-1;x+=6)for(let y=b.y0+1;y<b.y1-1;y++)buildEdge(key(x,y),key(x,y+1));const keys=Array.from(edges).map(e=>e.split('|')[0]);let n=0;const start=performance.now();for(let j=0;j<500;j++){n+=route(keys[j*31%keys.length],keys[j*17%keys.length])?.length||0}return [performance.now()-start,n,edges.size]}};''')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=environ.get('CHROMIUM_PATH'))
 p=b.new_page(viewport={'width':1366,'height':768})
 p.on('pageerror',lambda e: print('ERROR',e))
 p.set_content(s)
 print('warm',p.evaluate('Bench.test(1)'),flush=True)
 a=[p.evaluate(f'Bench.test({x})') for x in (1123,422,9012,790,339)]
 print(a, [median(i) for i in list(zip(*a))[:3]],flush=True)
 print('routes',p.evaluate('Bench.routing()'),flush=True)
