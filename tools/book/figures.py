from pathlib import Path
from playwright.sync_api import sync_playwright
import os
def capture(out):
    root=Path.cwd()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROME') or None)
        p=b.new_page(viewport={'width':1200,'height':900},device_scale_factor=3)
        p.goto(next(root.glob('שרטוטים/*.html')).as_uri())
        p.wait_for_selector('.a4-sheet')
        p.evaluate('document.fonts.ready')
        p.locator('.a4-sheet').screenshot(path=str(out/'plan.png'))
        for name in ['hall-1','hall-2','wash-2','parking-1','parking-2']:
            html='<meta charset=utf-8><link rel=stylesheet href="'+(root/'assets/project.css').as_uri()+'"><style>body{margin:0;width:595.28px;height:841.89px}</style>'+(root/f'content/documents/{name}.svg').read_text()
            f=out/'render.html';f.write_text(html)
            p.goto(f.as_uri());p.evaluate('document.fonts.ready')
            p.locator('.paper').screenshot(path=str(out/(name+'.png')))
        b.close()
if __name__=='__main__':capture(Path('/tmp/bld'))
