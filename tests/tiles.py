"""Check map generation parity, canvas updates and complete erasure in a real browser."""
from pathlib import Path
from os import environ
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
html=(root/'LocoVizor_standalone.html').read_text(encoding='utf-8')
marker='RL.frameLoop(pane,frame,resetClock);'
assert marker in html
html=html.replace(marker,marker+"""
window.tilesTest=async mode=>{
  const seed=1123,prepared=await LGPrepare(seed,mode);
  if(!prepared)throw Error('Missing worker result');
  const original=LGWorld.create(seed,mode),w=LGWorld.create(seed,mode,prepared);
  for(const field of ['zones','transitions','rivers','lakes','scenery']){
    if(JSON.stringify(w[field])!==JSON.stringify(original[field]))throw Error('Mismatch '+field);
  }
  if(JSON.stringify(w.terrainContours())!==JSON.stringify(original.terrainContours()))throw Error('Contours');
  scenario=mode; free=true;reset(seed,0,prepared);
  const c=document.querySelector('#lg-rails + [data-lg-cache] canvas');
  const capture=()=>c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  function compare(a,b){
    let high=0,max=0,mismatch=0;
    for(let i=0;i<a.length;i+=4){
      const error=Math.max(Math.abs(a[i+3]-b[i+3]),Math.abs(a[i]*a[i+3]-b[i]*b[i+3])/255,
          Math.abs(a[i+1]*a[i+3]-b[i+1]*b[i+3])/255, Math.abs(a[i+2]*a[i+3]-b[i+2]*b[i+3])/255);
      if(error>5)mismatch++;
      if(error>40)high++;
      max=Math.max(max,error);
    }
    return {mismatch,high,max};
  }
  const clean=capture();
  const plan=starterPlan();let j=0;
  for(const e of plan){
    const kind=['draw','double','express'][j++%3];
    if(!buildEdge(...e.split('|'),kind))throw Error(e);
    drawRails();
  }
  const edited=capture();
  railBitmap.theme();drawRails();
  const diff=compare(edited,capture());
  for(const e of plan){removeEdge(e);drawRails()}
  const erased=compare(clean,capture());
  return {mode,segments:plan.size,diff,erased};
};
""")
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=environ.get('CHROMIUM_PATH'))
    page=browser.new_page(viewport={'width':1366,'height':768})
    errors=[]
    page.on('pageerror',lambda e: errors.append(e.stack))
    page.set_content(html)
    page.locator('#stand-intro').click(force=True)
    page.locator('#tab-logistics').click()
    page.locator('[data-lg-scenario=plain]').click()
    page.wait_for_function("!document.getElementById('lg-stage').inert")
    for mode in ('plain','river','delta','hex'):
        result=page.evaluate('mode=>tilesTest(mode)',mode)
        print(result,flush=True)
        assert result['diff']['high']<50 and result['erased']['high']<10
    assert not errors,errors
    browser.close()
