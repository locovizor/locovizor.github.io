"""Browser integration for Rust pathfinding, freight, upgrades and all four scenarios."""
from pathlib import Path
from os import environ
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
html=(ROOT/'LocoVizor_standalone.html').read_text(encoding='utf-8')
marker='RL.frameLoop(pane,frame,resetClock);'
assert marker in html
html=html.replace(marker,marker+"""
window.testRound=(mode,seed,kind)=>{
 scenario=mode; free=kind!=='draw';reset(seed);
 const plan=starterPlan();if(!plan)throw Error('Missing start plan');
 for(const e of plan){if(!buildEdge(...e.split('|'),kind))throw Error('Cannot build '+e)}
 drawRails();
 const a=sites[0],b=sites[1];
 if(!route(a.k,b.k))throw Error('No route');
 for(let i=0;i<1202&&!notice;i++)tick(.05);
 const result={mode,seed,kind,delivered,notice,failed,week,railBudget,bridgeBudget,
   buildings:sites.length,trainCount:trains.length,fast:express.size,wide:doubleTrack.size};
 if(!delivered||failed||(!free&&notice!=='upgrade'))throw Error(JSON.stringify(result));
 if(kind==='express'&&express.size!==plan.size||kind==='double'&&doubleTrack.size!==plan.size)throw Error('Lost upgrade');
 if(!free){
   const choices=document.querySelectorAll('#lg-notice-actions button');
   if(choices.length!==3||!choices[1].querySelector('use[href="#ui-freight"]'))throw Error('Missing symbol');
   choices[1].click();running=false;
   if(fleet!==5||notice)throw Error('Fleet grant');
 }
 return result;
};
""")
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=environ.get('CHROMIUM_PATH'))
    page=browser.new_page(viewport={'width':1366,'height':768})
    errors=[]
    page.on('pageerror',lambda e: errors.append(e.stack))
    page.set_content(html)
    page.evaluate("document.getElementById('stand-intro')?.click()")
    page.locator('#tab-logistics').click()
    page.locator('[data-lg-scenario=plain]').click();page.wait_for_function("!document.getElementById('lg-stage').inert")
    for mode in ('plain','river','delta','hex'):
        for seed,kind in [(1123,'draw'),(422,'express'),(9012,'double'),(790,'draw')]:
            print(page.evaluate("args=>testRound(...args)",[mode,seed,kind]),flush=True)
    assert not errors, errors
    print('All scenarios passed')
    browser.close()
