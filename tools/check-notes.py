"""Exercise the private checklist against a temporary local server and fresh browser profiles."""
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


def open_local_list(page):
    page.get_by_role('button', name='הערות במכשיר הזה').click()
    page.locator('[data-new]').wait_for()


def exercise(browser, url):
    code = os.environ["YOMAN_TEST_NOTE_CODE"]
    profile = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    requests, errors = [], []
    profile.on("request", lambda r: requests.append((r.url, r.post_data)))
    page = profile.new_page()
    page.set_default_timeout(5000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url, wait_until="networkidle")
    page.locator('a[href="#/notes"]').tap()
    assert not page.locator('[data-new]').is_visible()
    choose_pattern(page, '123')
    page.get_by_text('הדפוס שגוי. נסו שוב.').wait_for()
    draw_pattern(page, code)
    open_local_list(page)
    page.locator('[data-new]').tap()
    marker = 'local-note-example'
    note = marker + ' <b>הערה</b>\nלבדוק את התאורה'
    page.fill('textarea', note)
    page.fill('.note-form input', 'תאורה')
    page.select_option('select[data-origin]', 'mentor')
    page.select_option('select[data-state]', 'check')
    page.locator('.note-form [type=submit]').tap()
    card = page.locator('.note-card')
    assert card.locator('p').inner_text() == note
    assert card.locator('b').count() == 0
    assert 'הערת המנחה' in card.inner_text()
    assert card.get_attribute('data-state') == 'check'
    assert page.url == url + '#/notes'
    assert not any(marker in str(request) for request in requests)
    page.reload(wait_until='networkidle')
    page.get_by_role('button', name='הערות במכשיר הזה').tap()
    assert card.locator('p').inner_text() == note
    page.fill('#search-input', marker)
    assert page.locator('#search-panel a').count() == 0
    page.locator('#search-input').press('Escape')
    page.get_by_text('עריכה', exact=True).tap()
    page.fill('textarea', 'לבדוק את התאורה בחניה')
    page.locator('.note-form [type=submit]').tap()
    card.locator('.note-toggle').tap()
    assert page.locator('[data-open-list] article').count() == 0
    page.locator('.notes-done summary').tap()
    assert 'בחניה' in card.inner_text()
    card.locator('.note-toggle').tap()
    assert card.get_attribute('data-state') == 'check'
    page.locator('#home-btn').tap()
    assert 'משימה אחת פתוחה' in page.locator('a[href="#/notes"]').inner_text()
    page.locator('a[href="#/notes"]').tap()
    page.get_by_role('button', name='הערות במכשיר הזה').tap()

    other = browser.new_context()
    second = other.new_page()
    second.goto(url + '#/notes', wait_until='networkidle')
    assert not second.locator('[data-new]').is_visible()
    choose_pattern(second, code)
    open_local_list(second)
    assert second.locator('.note-card').count() == 0
    other.close()

    page.once('dialog', lambda d: d.dismiss())
    card.locator('.note-delete').tap()
    assert card.count() == 1
    page.once('dialog', lambda d: d.accept())
    card.locator('.note-delete').tap()
    page.reload(wait_until='networkidle')
    page.get_by_role('button', name='הערות במכשיר הזה').tap()
    assert card.count() == 0

    # A failed write must leave the draft available to copy or retry.
    page.evaluate("() => { Storage.prototype.setItem = () => { throw Error('Storage unavailable'); }; }")
    page.locator('[data-new]').tap()
    page.fill('textarea', marker)
    page.locator('.note-form [type=submit]').tap()
    assert page.locator('[role=alert]').is_visible()
    assert page.locator('textarea').input_value() == marker
    assert card.count() == 0
    assert not errors, errors
    assert not any(marker in str(request) for request in requests)
    profile.close()


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=ROOT)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROME'))
            exercise(browser, f'http://127.0.0.1:{server.server_port}/')
            browser.close()
        server.shutdown()
    print('Local notes, reload, editing, completion, deletion, storage failure and profile isolation passed.')
