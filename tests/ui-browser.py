from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1];errs=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=b.new_page(viewport={'width':1440,'height':900},accept_downloads=True);page.on('pageerror',lambda e:errs.append(str(e)))
 def serve(r):
  import mimetypes
  from urllib.parse import urlparse
  f=root/urlparse(r.request.url).path.lstrip('/');f=f/'index.html' if f.is_dir() else f
  if f.is_file():r.fulfill(status=200,body=f.read_bytes(),content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
  else:r.fulfill(status=404,body='not found')
 page.set_content((root/'LocoVizor_standalone.html').read_text());page.locator('#stand-intro').click(force=True);page.wait_for_timeout(600);page.locator('#tab-logistics').click();assert page.locator('#lg-site-total').inner_text()=='3'
 # Real UI draw + erase one edge near open upper-left, using SVG coordinate transform.
 page.locator('#lg-build-tab').click();assert page.locator('#lg-draw').is_visible();
 a,bp=page.evaluate('''()=>{const m=document.getElementById('lg-map').getScreenCTM();return [[4,3],[5,3]].map(([x,y])=>{const p=new DOMPoint(x*40,y*40).matrixTransform(m);return [p.x,p.y]})}''')
 page.mouse.move(*a);page.mouse.down();page.mouse.move(*bp,steps=8);page.mouse.up();assert page.locator('#lg-budget-rail').inner_text()=='27'
 page.mouse.move(*a);page.mouse.down(button='right');page.mouse.up(button='right');assert page.locator('#lg-budget-rail').inner_text()=='28'
 page.locator('#lg-clean').click();assert 'lg-clean-view' in page.locator('#lg-map').get_attribute('class');page.locator('#lg-clean').click();
 page.get_by_role('button',name='Приблизить карту',exact=True).click();assert page.locator('.lv-zoom-pct').inner_text()=='125%';page.get_by_role('button',name='Вернуть масштаб 100%',exact=True).click();assert page.locator('.lv-zoom-pct').inner_text()=='100%'
 with page.expect_download(timeout=15000) as dl:page.locator('#lg-photo').click()
 assert dl.value.suggested_filename.endswith('.png')
 page.locator('#thm-btn').click();assert page.locator('html').get_attribute('data-theme')=='light';page.locator('#lg-reset').click();assert page.locator('#lg-site-total').inner_text()=='3'
 page.locator('#tab-preset').click();assert page.locator('.lv-map-tools').count()==1 and not page.locator('.lv-map-tools').is_visible();page.locator('#tab-build').click();assert not page.locator('.lv-map-tools').is_visible();page.locator('#tab-logistics').click();assert page.locator('.lv-map-tools').is_visible();print('UI_OK, errors:',errs);assert not errs;b.close()
