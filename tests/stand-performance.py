from pathlib import Path
from os import environ
from playwright.sync_api import sync_playwright
import sys,json
root=Path(__file__).resolve().parents[1]
path=Path(sys.argv[1]) if len(sys.argv)>1 else root
s=(path/'LocoVizor_standalone.html').read_text(encoding='utf-8')
s='<script>let seed=2026;Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);window.measure={};</script>'+s
for name,marker in [('preset','  RL.frameLoop(simPanel,frame,resetClock);'),('builder','  RL.frameLoop(simB,frame,resetClock);')]:
 if marker not in s:
  # old version: find the boot request, not recursive loop
  marker='  requestAnimationFrame(frame);\n})();'; idx=s.index(marker,s.index('/* РельсЛаб · симуляция готового макета */') if name=='preset' else s.index('function escapeCars'))
 else:idx=s.index(marker)
 hook=f'''  window.measure.{name}={{u:0,d:0,ut:0,dt:0,n:()=>trains.length,state:()=>trains.map(t=>[t.v,t.acc,t.len])}};{{const m=window.measure.{name},u=update,d=draw;update=function(...args){{const now=performance.now();try{{return u(...args)}}finally{{m.u++;m.ut+=performance.now()-now}}}};draw=function(...args){{const now=performance.now();try{{return d(...args)}}finally{{m.d++;m.dt+=performance.now()-now}}}};}}\n'''
 s=s[:idx]+hook+s[idx:]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox']);p=b.new_page(viewport={'width':1440,'height':900});errors=[];p.on('pageerror',lambda e:errors.append(str(e)));p.set_content(s,timeout=120000);p.locator('#stand-intro').click(force=True);p.wait_for_timeout(750)
 print('initial logistics buildings',p.locator('#lg-sites > g').count(),flush=True)
 def count(sel):p.locator(sel).evaluate("e=>{e.value=6;e.dispatchEvent(new Event('input'));e.dispatchEvent(new Event('change'))}")
 def sample(ms):return p.evaluate('''ms=>new Promise(resolve=>{const snap=()=>Object.fromEntries(Object.entries(measure).map(([k,v])=>[k,[v.u,v.d,v.ut,v.dt]]));const a=snap();let first,last,n=0;function f(t){if(first===undefined)first=t;last=t;n++;if(t-first<ms)requestAnimationFrame(f);else{const z=snap(),out={fps:Math.round((n-1)*1000/(last-first)*10)/10};for(const k in z){let [u,d,ut,dt]=z[k].map((v,i)=>v-a[k][i]);out[k]={updates:u,draws:d,updateMs:u?+(ut/u).toFixed(3):0,drawMs:d?+(dt/d).toFixed(3):0,cpuMsPerSecond:+((ut+dt)*1000/(last-first)).toFixed(1)};}resolve(out)}}requestAnimationFrame(f)})''',ms)
 count('#preset-count');assert p.evaluate('measure.preset.n()')==6
 if 'icon-only stand-play' in s:p.locator('#preset-transport [data-action=pause]').click()
 print('preset idle',sample(700),flush=True)
 p.locator('#preset-transport [data-action=pause]').click();print('preset active',sample(2500),flush=True)
 p.locator('#preset-transport [data-action=pause]').click();p.wait_for_timeout(1200);print('preset paused',sample(700),flush=True)
 p.locator('#tab-build').click()
 builder_count=6 if p.locator('#builder-count').count() else 3
 if builder_count==6:count('#builder-count')
 p.locator('#c-mode').click();assert p.evaluate('measure.builder.n()')==builder_count;print('builder active',sample(2500),flush=True)
 p.locator('#builder-transport [data-action=pause]').click();p.wait_for_timeout(1200);print('builder paused',sample(700),flush=True)
 p.locator('#c-mode').click();assert p.evaluate('measure.builder.n()')==0
 # Cycle all available examples, including simulation reset and toggles.
 for i in range(6):
  p.locator('#c-sample').click();p.locator('#c-mode').click();assert p.evaluate('measure.builder.n()')==builder_count;p.wait_for_timeout(100);p.locator('#c-mode').click()
 p.locator('#tab-logistics').click()
 if p.locator('#lg-modes').count():p.locator('[data-lg-scenario=plain]').click();p.wait_for_function("!document.getElementById('lg-stage').inert")
 def preset_tab():
  if p.locator('[data-lg-proxy="tab-preset"]').count():
   p.locator('#lg-menu summary').click()
   p.locator('[data-lg-proxy="tab-preset"]').click()
  else:p.locator('#tab-preset').click()
 p.wait_for_timeout(900);cache=p.locator('#lg-terrain + [data-lg-cache]');url=cache.get_attribute('data-cache-version') or cache.get_attribute('href');assert url
 preset_tab();p.locator('#tab-logistics').click();p.wait_for_timeout(300);url2=cache.get_attribute('data-cache-version') or cache.get_attribute('href');print('cache retained',url==url2,flush=True)
 preset_tab();p.locator('#thm-btn').click();p.locator('#tab-logistics').click();p.wait_for_timeout(900);assert (cache.get_attribute('data-cache-version') or cache.get_attribute('href'))!=url2
 print('six sample launches, theme cache, errors:',errors,flush=True);assert not errors;b.close()
