from mimetypes import guess_type
from os import environ
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://locovizor.test'


def serve(route):
    path = ROOT / (urlsplit(route.request.url).path.lstrip('/') or 'index.html')
    if path.is_file():
        route.fulfill(path=str(path), content_type=guess_type(path)[0])
    else:
        route.fulfill(status=404)


def open_logistics(page):
    page.wait_for_function("window.LVCore && window.LGSnapshot")
    page.evaluate("document.getElementById('stand-intro')?.click()")
    page.locator('#tab-logistics').click()
    page.wait_for_function("document.querySelector('#lg-modes').open || !document.querySelector('#lg-stage').inert")
    if page.locator('#lg-modes').is_visible():
        page.locator('[data-lg-scenario="plain"]').click()
    expect(page.locator('#lg-stage')).not_to_have_attribute('inert', '')


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=environ.get('CHROMIUM_PATH'))
    page = browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route(f'{ORIGIN}/**', serve)
    page.goto(ORIGIN)
    open_logistics(page)
    expect(page.locator('#lg-site-total')).to_have_text('2')
    expect(page.locator('#lg-chains li')).to_have_count(1)
    expect(page.locator('#sim-logistics aside, #lg-clean, #lg-photo')).to_have_count(0)
    expect(page.locator('.lg-build-tools button')).to_have_count(4)
    expect(page.locator('#lg-modes [data-lg-scenario]')).to_have_count(4)
    expect(page.locator('#lg-modes .lg-mode-icon')).to_have_count(4)
    expect(page.locator('#lg-express')).to_be_disabled()
    page.keyboard.press('F9')
    expect(page.locator('#lg-modes')).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator('#lg-modes')).to_be_hidden()
    expect(page.locator('#fullscreen-btn, #lg-best, #lg-size, #lg-traffic')).to_have_count(0)

    play = page.locator('#lg-play')
    size = play.bounding_box()
    page.keyboard.press('Space')
    expect(play).to_have_attribute('aria-label', 'Пауза')
    assert play.bounding_box() == size
    page.keyboard.press('Space')
    expect(play).to_have_attribute('aria-label', 'Запустить')

    a, b = page.evaluate('''() => {
      const matrix = document.getElementById('lg-map').getScreenCTM();
      return [[4, 12], [5, 12]].map(([x, y]) => {
        const point = new DOMPoint(x * 40, y * 40).matrixTransform(matrix);
        return [point.x, point.y];
      });
    }''')

    def stroke(button='left'):
        page.mouse.move(*a)
        page.mouse.down(button=button)
        page.mouse.move(*b, steps=8)
        page.mouse.up(button=button)

    stroke()
    expect(page.locator('#lg-budget-rail')).to_have_text('27')
    page.keyboard.press('Digit4')
    expect(page.locator('#lg-erase')).to_have_attribute('aria-pressed', 'true')
    stroke()
    expect(page.locator('#lg-budget-rail')).to_have_text('28')
    page.keyboard.press('Digit1')
    stroke()
    expect(page.locator('#lg-budget-rail')).to_have_text('27')
    expect(page.locator('.lv-map-tools')).to_have_count(0)

    page.keyboard.press('Shift+Digit3')
    page.locator('#lg-menu summary').click()
    page.locator('[data-lg-proxy="thm-btn"]').click()
    page.reload()
    open_logistics(page)
    expect(page.locator('#lg-budget-rail')).to_have_text('27')
    expect(page.locator('[data-lg-speed="3"]')).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('html')).to_have_attribute('data-theme', 'light')

    page.evaluate("localStorage.removeItem('lv-logistics-save')")
    page.reload()
    open_logistics(page)
    expect(page.locator('#lg-budget-rail')).to_have_text('27')

    page.set_viewport_size({'width': 390, 'height': 844})
    area = page.locator('#lg-map').bounding_box()
    assert round(area['x']) == 0 and round(area['width']) == 390 and round(area['height']) == 844
    assert page.locator('.lg-industries').bounding_box()['y'] == page.locator('.lg-hud-bar').bounding_box()['y']
    page.locator('#lg-menu summary').click()
    page.locator('[data-lg-proxy="tab-preset"]').click()
    expect(page.locator('#preset-transport [data-action="reset"]')).to_have_count(0)
    page.locator('#tab-build').click()
    page.locator('#c-grid').select_option('hex')
    expect(page.locator('#cstage')).to_have_attribute('data-grid', 'hex')
    page.locator('#tab-logistics').click()
    expect(page.locator('#lg-map')).to_be_visible()
    assert not errors, errors
    print('Logistics UI, construction, local storage, IndexedDB and stand tabs passed')
    browser.close()
