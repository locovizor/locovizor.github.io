"""Frame gaps during live track changes on a dense map. Accepts another build directory."""
from pathlib import Path
from os import environ
from sys import argv
from playwright.sync_api import sync_playwright

root = Path(argv[1]) if len(argv)>1 and not argv[1].startswith('--') else Path(__file__).resolve().parents[1]
html=(root/'LocoVizor_standalone.html').read_text(encoding='utf-8')
marker='RL.frameLoop(pane,frame,resetClock);'
assert marker in html
html=html.replace(marker,marker+"""
window.editTest={
  setup(){
    free=true; scenario='legacy'; reset(1123);
    for(let i=0;i<19;i++)expand();
    const b=bounds;
    for(let y=b.y0+2;y<b.y1-1;y+=3)
      for(let x=b.x0+1;x<b.x1-1;x++)buildEdge(key(x,y),key(x+1,y));
    for(let x=b.x0+2;x<b.x1-1;x+=6)
      for(let y=b.y0+1;y<b.y1-1;y++)buildEdge(key(x,y),key(x,y+1));
    for(const s of sites){
      let y=s.y;
      while(y<b.y1-2&&((y-b.y0-2)%3!==0||y===s.y)){
        if(!buildEdge(key(s.x,y),key(s.x,y+1)))break;
        y++;
      }
    }
    drawRails();refresh();
    for(let i=0;i<150;i++)tick(.05);
    running=true;resetClock();
    return {edges:edges.size,sites:sites.length,trains:trains.length};
  },
  async run(){
    const nextFrame=()=>new Promise(requestAnimationFrame);
    const measure=values=>{
      values.sort((a,b)=>a-b);
      const q=p=>Number(values[Math.floor(p*(values.length-1))].toFixed(2));
      return {p50:q(.5),p95:q(.95),max:q(1),over50:values.filter(x=>x>50).length};
    };
    const times=[],gaps=[],added=[],growth=[];
    let stamp=await nextFrame(),n=0;
    const frame=async()=>{const t=await nextFrame();gaps.push(t-stamp);stamp=t};
    for(let y=bounds.y0+3;y<bounds.y1-2 && added.length<32;y+=3){
      for(let x=bounds.x0+2;x<bounds.x1-2 && added.length<32;x++){
        const a=key(x,y),b=key(x+1,y);
        if(!buildEdge(a,b))continue;
        added.push(edge(a,b));
        const start=performance.now();drawRails();times.push(performance.now()-start);
        await frame();
      }
    }
    for(const e of added.reverse()){
      if(reservations.has(e)||e.split('|').some(k=>reservedNodes.has(k)))continue;
      if(!removeEdge(e))continue;
      const start=performance.now();drawRails();times.push(performance.now()-start);
      await frame();
    }
    while(n++<40)await frame();
    for(let i=0;i<4;i++){
      const start=performance.now();expand();growth.push(+(performance.now()-start).toFixed(1));
      for(let j=0;j<20;j++)await frame();
    }
    return {edits:times.length,cpuMs:measure(times),frameMs:measure(gaps),expandMs:growth,sites:sites.length};
  }
};""")
if '--express' in argv:
    html=html.replace('    drawRails();refresh();\n    for(let i=0;i<150;', '    for(const e of edges)express.add(e);drawRails();refresh();\n    for(let i=0;i<150;')
    html=html.replace('if(!buildEdge(a,b))continue;', "if(!buildEdge(a,b,'express'))continue;")
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=environ.get('CHROMIUM_PATH'))
    page=browser.new_page(viewport={'width':1440,'height':900})
    if '--slow' in argv:
        page.context.new_cdp_session(page).send('Emulation.setCPUThrottlingRate',{'rate':4})
    errors=[]
    page.on('pageerror',lambda e: errors.append(e.stack))
    page.on('console',lambda msg: print(msg.text) if msg.type=='warning' else None)
    page.set_content(html)
    page.locator('#stand-intro').click(force=True)
    page.locator('#tab-logistics').click()
    page.locator('[data-lg-scenario=plain]').click();page.wait_for_function("!document.getElementById('lg-stage').inert")
    print(page.evaluate('editTest.setup()'),flush=True)
    page.wait_for_timeout(1200)
    out=page.evaluate('editTest.run()')
    print(out,flush=True)
    assert out['edits']>=32 and out['sites']==30 and not errors,errors
    browser.close()
