"""Exercise the shared checklist with a mock Firestore module against a temporary local server and fresh browser profiles."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def choose_pattern(page, code):
    panel = page.locator('.project-notes')
    for digit in code:
        panel.get_by_role('button', name='נקודה ' + digit, exact=True).press('Space')
    panel.get_by_role('button', name='כניסה', exact=True).click()


def draw_pattern(page, code):
    board = page.locator('.note-pattern').bounding_box()
    session = page.context.new_cdp_session(page)
    try:
        for index, digit in enumerate(code):
            col, row = (int(digit) - 1) % 3, (int(digit) - 1) // 3
            point = {'x': board['x'] + (col + 0.5) * board['width'] / 3,
                     'y': board['y'] + (row + 0.5) * board['height'] / 3}
            session.send('Input.dispatchTouchEvent', {
                'type': 'touchMove' if index else 'touchStart', 'touchPoints': [point]
            })
        session.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    finally:
        session.detach()


MOCK_CLOUD = """
let items = [];
let update;
export function watchNotes(callback) {
  update = callback;
  update(items);
  return () => {};
}
export async function save(previous, next) {
  if (window.failNoteWrite) throw Error('Offline');
  if (previous) items = items.filter(item => item.id !== previous.id);
  if (next) items = [...items, next];
  update(items);
  return true;
}
"""


def exercise(browser, url):
    code = os.environ["YOMAN_TEST_NOTE_CODE"]
    profile = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    profile.route('**/notes-cloud.mjs', lambda route: route.fulfill(
        body=MOCK_CLOUD, content_type='text/javascript'
    ))
    profile.add_init_script("""localStorage.setItem(
        'yoman-app.project-notes.v1', '[{"id":"old","text":"previous local note"}]'
    );""")
    page = profile.new_page()
    page.set_default_timeout(5000)
    page.goto(url, wait_until="networkidle")
    page.locator('a[href="#/notes"]').tap()
    assert not page.locator('[data-new]').is_visible()
    choose_pattern(page, '123')
    page.get_by_text('הדפוס שגוי. נסו שוב.').wait_for()
    draw_pattern(page, code)
    page.locator('[data-new]').tap()
    assert page.get_by_role('button', name='הערות במכשיר הזה').count() == 0
    assert page.get_by_text('previous local note').count() == 0
    label = 'בדיקת הערה משותפת'
    page.fill('textarea', label)
    page.locator('.note-form [type=submit]').tap()
    card = page.locator('.note-card', has_text=label)
    card.wait_for()
    card.locator('.note-toggle').tap()
    page.locator('.notes-done summary').tap()
    card.wait_for()
    assert card.get_attribute('data-state') == 'done'
    card.locator('.note-toggle').tap()
    assert card.get_attribute('data-state') == 'open'

    page.evaluate('() => { window.failNoteWrite = true; }')
    page.locator('[data-new]').tap()
    page.fill('textarea', 'טיוטה ללא חיבור')
    page.locator('.note-form [type=submit]').tap()
    page.get_by_role('alert').wait_for()
    assert page.locator('textarea').input_value() == 'טיוטה ללא חיבור'
    assert page.get_by_text('טיוטה ללא חיבור').count() == 0
    assert page.evaluate("localStorage.getItem('yoman-app.project-notes.v1')") == '[{"id":"old","text":"previous local note"}]'
    profile.close()


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=ROOT)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROME'))
            exercise(browser, f'http://127.0.0.1:{server.server_port}/')
            browser.close()
        server.shutdown()
    print('Shared notes: pattern, writes, status changes, offline draft and legacy storage passed.')
