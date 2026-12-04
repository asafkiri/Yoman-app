// Checks the content the site is built from: the catalog, the questions an examiner may ask with their answers and formulas,
// the document folders with their pages, the product data, and that the site has no lessons, no file uploads and no file downloads.
// Run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const katex = createRequire(import.meta.url)('../assets/katex/katex.min.js');
const catalog = JSON.parse(read('content/catalog.json'));

const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const withoutComments = s => s.replace(/<!--[\s\S]*?-->/g, '');
const invisible = s => [...s.matchAll(/\p{Cf}/gu)].map(m => `U+${m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')} at ${m.index}`);

// content/questions.html: the subjects, each a <section id data-title> with its list of questions
const QUESTIONS = 'content/questions.html';
const questionsSource = read(QUESTIONS);
const questionsHtml = withoutComments(questionsSource);
const SUBJECT = /<section id="([^"]*)" data-title="([^"]*)">([\s\S]*?)<\/section>/g;
const subjects = [...questionsHtml.matchAll(SUBJECT)].map(m => ({ id: m[1], title: m[2], body: m[3] }));
const questionsOf = s => [...s.body.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/g)].map(m => ({ attrs: m[1], html: m[2] }));

test('catalog: the site and its drawings', () => {
  assert.ok(catalog.site && catalog.site.title && catalog.site.subtitle, 'site title and subtitle');
  // the partners asked for questions an examiner may ask, not for lessons
  for (const key of ['topics', 'lessons', 'concepts']) assert.ok(!(key in catalog), `the site has no ${key}`);
  for (const d of catalog.drawings || []) {
    assert.ok(d.sheet && d.title && d.file, `drawing ${d.file}: sheet, title and file`);
    assert.ok(existsSync(new URL(d.file, root)), `drawing ${d.file} exists`);
  }
  assert.deepEqual(invisible(JSON.stringify(catalog)), [], 'catalog: invisible format characters');
});

test('content: the catalog, the questions, the documents and the product data, and no lessons', () => {
  assert.deepEqual(readdirSync(new URL('content/', root)).sort(), ['catalog.json', 'documents', 'documents.json', 'products', 'products.json', 'questions.html']);
});

// content/products.json: reference data from the partners' product booklet, item by item, as plain text, with the
// item's picture from the booklet (content/products/) and a link to its page at the maker
const PRODUCTS = 'content/products.json';
const productData = JSON.parse(read(PRODUCTS));
const KEYS = ['kind', 'model', 'codes', 'qty', 'unit', 'feed', 'check', 'notes', 'spec', 'final', 'source', 'image', 'caption', 'url', 'page', 'lang'];

test('product data: each item with its codes, quantity, power, feed, notes and source', () => {
  assert.ok(productData.title && productData.booklet, 'title and booklet');
  assert.ok(Array.isArray(productData.products) && productData.products.length > 0, 'items');
  productData.products.forEach((p, i) => {
    const at = `item ${i + 1}`;
    for (const key of Object.keys(p)) assert.ok(KEYS.includes(key), `${at}: unknown field ${key}`);
    for (const key of ['kind', 'model', 'source']) assert.ok(typeof p[key] === 'string' && p[key].trim(), `${at}: ${key}`);
    assert.ok(Array.isArray(p.codes) && p.codes.length > 0, `${at}: codes`);
    for (const c of p.codes) assert.match(c, /^[A-Z][A-Z0-9_-]*$/, `${at}: code ${c}`);
    assert.ok(Number.isInteger(p.qty) && p.qty > 0, `${at}: quantity`);
    assert.match(p.unit, /^\d+(\.\d+)? kW$/, `${at}: power per unit`);
    assert.ok(['חד־מופעי', 'תלת־מופעי'].includes(p.feed), `${at}: feed`);
    assert.ok(p.check === undefined || ['diff', 'assume'].includes(p.check), `${at}: check`);
    assert.ok(Array.isArray(p.notes) && p.notes.length > 0, `${at}: notes`);
    assert.ok(p.spec === undefined || (Array.isArray(p.spec) && p.spec.length > 0), `${at}: spec`);
    assert.ok(p.final === undefined || (typeof p.final === 'string' && p.final.trim()), `${at}: final`);
    // the picture as it is in the booklet, with the booklet's caption under it
    assert.match(p.image, /^[a-z0-9]+(-[a-z0-9]+)*\.jpg$/, `${at}: image`);
    assert.ok(typeof p.caption === 'string' && p.caption.trim(), `${at}: caption`);
    // the link: a web page of the maker, of the series or of a dealer, never a file; lang when it is not in English
    if (p.url !== undefined) {
      const url = new URL(p.url);
      assert.equal(url.protocol, 'https:', `${at}: url over https`);
      assert.doesNotMatch(url.pathname, /\.(pdf|docx?|xlsx?|dwg|dxf|zip|jpe?g|png)$/i, `${at}: url is a page, not a file`);
      assert.ok(['model', 'family', 'dealer'].includes(p.page), `${at}: page`);
      assert.ok(p.lang === undefined || ['de', 'nl'].includes(p.lang), `${at}: lang`);
    } else {
      assert.ok(p.page === undefined && p.lang === undefined, `${at}: page and lang go with a url`);
    }
  });
  // plain text: the site escapes it and isolates Latin and numbers by itself; no links but the url of an item
  const text = JSON.stringify({ ...productData, products: productData.products.map(({ url, ...p }) => p) });
  assert.doesNotMatch(text, /<[a-z/]/i, 'no markup');
  assert.doesNotMatch(text, /https?:|www\.[^,\s]*\.(pdf|docx?|xlsx?|dwg|zip)\b/i, 'no links');
  assert.deepEqual(invisible(JSON.stringify(productData)), [], `${PRODUCTS}: invisible format characters`);
});

test('product pictures: content/products holds the pictures of the items, each a JPEG, and nothing else', () => {
  const used = new Set(productData.products.map(p => p.image));
  assert.deepEqual(readdirSync(new URL('content/products/', root)).sort(), [...used].sort(), 'only the pictures in use');
  for (const file of used) {
    const bytes = readFileSync(new URL(`content/products/${file}`, root));
    assert.ok(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff, `${file}: a JPEG`);
    assert.ok(bytes.length < 120 * 1024, `${file}: small enough for a phone`);
  }
});

test('questions: subjects with an id and a title, each a list of questions', () => {
  assert.ok(subjects.length > 0, 'at least one subject');
  assert.equal(questionsHtml.replace(SUBJECT, '').trim(), '', 'everything is inside a subject');
  const ids = new Set();
  for (const s of subjects) {
    // a subject's address is #/defense/<id>
    assert.match(s.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `subject id "${s.id}"`);
    assert.ok(!ids.has(s.id), `subject id "${s.id}" appears twice`);
    ids.add(s.id);
    assert.ok(s.title.trim(), `${s.id}: title`);
    // the list, and after it where the subject's numbers come from, if anything
    assert.match(s.body, /^\s*<ol class="self-qs">[\s\S]*<\/ol>\s*(<p class="defense-sources">[\s\S]*?<\/p>\s*)?$/, `${s.id}: a list of questions, then its sources if any`);
  }
  // right-to-left marks and the like are invisible in an editor and change how text is shown; <bdi> does that job
  assert.deepEqual(invisible(questionsSource), [], `${QUESTIONS}: invisible format characters`);
});

test('questions: each a question, then its answer folded under "תשובה"', () => {
  for (const s of subjects) {
    const list = s.body.match(/<ol class="self-qs">([\s\S]*)<\/ol>/)[1];
    assert.equal(list.replace(/<li\b[^>]*>[\s\S]*?<\/li>/g, '').trim(), '', `${s.id}: the list holds only questions`);
    const questions = questionsOf(s);
    assert.ok(questions.length > 0, `${s.id}: has questions`);
    questions.forEach((q, i) => {
      const at = `${s.id} question ${i + 1}`;
      // the site gives each question its id, for the address #/defense/<subject>/q<n>
      assert.equal(q.attrs, '', `${at}: <li> with nothing in it`);
      assert.doesNotMatch(q.html, /\sid="/, `${at}: no ids inside a question`);
      assert.match(q.html, /^<p>[\s\S]+?<\/p><details><summary>תשובה<\/summary><p>[\s\S]+<\/p><\/details>$/, `${at}: a question, then its answer`);
    });
  }
});

// content/documents.json: the document folders, by subject; each document page by page, as in the partners' file,
// each page drawn as SVG in content/documents/<document>-<n>.svg by tools/sheets/build.py
const DOCUMENTS = 'content/documents.json';
const documentsSource = read(DOCUMENTS);
const { folders } = JSON.parse(documentsSource);
const COLORS = ['teal', 'blue', 'purple', 'amber', 'ok', 'bad'];
const ICON_NAMES = Object.keys(Object.fromEntries([...read('assets/app.js').match(/const ICONS = \{([\s\S]*?)\n  \};/)[1]
  .matchAll(/^\s*(\w+):/gm)].map(m => [m[1], 1])));
const ROUTES = ['defense', 'products', 'notes', 'book'];  // the addresses the site gives its other pages
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const pageFiles = folders.flatMap(f => f.docs.flatMap(d => d.pages.map(p => p.file)));

test('documents: folders by subject, each with its documents, each document with its pages', () => {
  assert.ok(Array.isArray(folders) && folders.length > 0, 'folders');
  const folderIds = new Set(), docIds = new Set();
  for (const f of folders) {
    // a folder's address is #/<folder>
    assert.match(f.id, SLUG, `folder id "${f.id}"`);
    assert.ok(!folderIds.has(f.id) && !ROUTES.includes(f.id), `folder id "${f.id}" is taken`);
    folderIds.add(f.id);
    for (const key of ['title', 'about']) assert.ok(typeof f[key] === 'string' && f[key].trim(), `${f.id}: ${key}`);
    assert.ok(COLORS.includes(f.color), `${f.id}: color ${f.color}`);
    assert.ok(ICON_NAMES.includes(f.icon), `${f.id}: icon ${f.icon}, one of ${ICON_NAMES.join(', ')}`);
    assert.ok(Array.isArray(f.docs) && f.docs.length > 0, `${f.id}: documents`);
    for (const d of f.docs) {
      // a document's address is #/<folder>/<document>, and its page n is at #/<folder>/<document>/<n>
      assert.match(d.id, SLUG, `document id "${d.id}"`);
      assert.ok(!docIds.has(d.id), `document id "${d.id}" appears twice`);
      docIds.add(d.id);
      for (const key of ['title', 'summary']) assert.ok(typeof d[key] === 'string' && d[key].trim(), `${d.id}: ${key}`);
      assert.ok(Array.isArray(d.meta) && d.meta.every(m => typeof m === 'string' && m.trim()), `${d.id}: meta, a list of short texts`);
      assert.ok(Array.isArray(d.pages) && d.pages.length > 0, `${d.id}: pages`);
      d.pages.forEach((p, k) => {
        const at = `${d.id} page ${k + 1}`;
        assert.equal(p.file, `${d.id}-${k + 1}.svg`, `${at}: file`);
        assert.ok(typeof p.title === 'string', `${at}: title`);
        assert.ok(p.w > 0 && p.h > 0, `${at}: size`);
        assert.ok(typeof p.text === 'string', `${at}: the words of the page, for search`);
      });
    }
  }
  // plain text: the site escapes it; no markup and no links
  assert.doesNotMatch(documentsSource, /<[a-z/]/i, 'no markup');
  assert.doesNotMatch(documentsSource, /https?:/, 'no links');
  assert.deepEqual(invisible(documentsSource), [], `${DOCUMENTS}: invisible format characters`);
});

test('document pages: one SVG for each page, drawn in the site, with nothing from outside it', () => {
  assert.deepEqual(readdirSync(new URL('content/documents/', root)).sort(), [...pageFiles].sort(), 'content/documents holds the pages, and only them');
  for (const f of folders) {
    for (const d of f.docs) {
      d.pages.forEach(p => {
        const at = `content/documents/${p.file}`;
        const svg = read(at);
        const head = svg.match(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" class="paper" viewBox="0 0 ([\d.]+) ([\d.]+)"[^>]*>/);
        assert.ok(head, `${at}: an <svg class="paper"> with its viewBox`);
        assert.ok(Math.abs(head[1] - p.w) < 0.01 && Math.abs(head[2] - p.h) < 0.01, `${at}: the size in ${DOCUMENTS}`);
        // the page is drawn in the file: no pictures, no links, no scripts, no styles of its own
        assert.doesNotMatch(svg, /<(image|img|use|foreignObject|script|style|a|iframe)\b/i, `${at}: only shapes and text`);
        assert.doesNotMatch(svg, /\s(href|xlink:href|style|on\w+)=/i, `${at}: no links, styles or scripts in attributes`);
        assert.doesNotMatch(svg, /url\((?!#)/, `${at}: nothing from outside the page`);
        // pages share a page of the site (the pages of a document, and the first pages on a folder's cards):
        // each id starts with the page's own name
        for (const [, id] of svg.matchAll(/\sid="([^"]*)"/g)) assert.ok(id.startsWith(p.file.replace(/\.svg$/, '-')), `${at}: id ${id}`);
        for (const [, cls] of svg.matchAll(/<text class="([^"]*)"/g)) assert.ok(['b', 'i', 'h', 'hb'].includes(cls), `${at}: font class ${cls}`);
        assert.deepEqual(invisible(svg), [], `${at}: invisible format characters`);
      });
    }
  }
});

test('fonts: every font the styles name is in assets/fonts, with its license', () => {
  for (const css of ['assets/style.css', 'assets/project.css']) {
    for (const [, url] of read(css).matchAll(/url\("?([^")]+)"?\)/g)) {
      if (url.startsWith('data:')) continue;
      assert.ok(existsSync(new URL(url, new URL(css, root))), `${css}: ${url}`);
    }
  }
  for (const license of ['OFL.txt', 'LICENSE-Plex.txt', 'LICENSE-DejaVu.txt', 'LICENSE-Liberation.txt']) assert.ok(existsSync(new URL(`assets/fonts/${license}`, root)), license);
});

// a drawing page draws its A4 picture with its own fonts, so they are the site's own files, as is everything it loads
test('the drawing pages load everything from the site, fonts included', () => {
  for (const d of catalog.drawings || []) {
    const html = read(d.file);
    assert.doesNotMatch(html, /<(?:link|script|img)\b[^>]*\b(?:href|src)="(?:https?:)?\/\//i, `${d.file}: nothing from outside`);
    const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n');
    assert.doesNotMatch(css, /@import/, `${d.file}: no outside styles`);
    for (const [, url] of css.matchAll(/url\("?([^")]+)"?\)/g)) assert.ok(existsSync(new URL(url, new URL(d.file, root))), `${d.file}: ${url}`);
  }
});

test('lecturer highlights label the three reported topics and leave practice follow-ups unmarked', () => {
  const prompts = subjects.flatMap(s => questionsOf(s).map(q => q.html.split('</p>')[0]));
  const stars = prompts.filter(q => q.includes('class="defense-star"'));
  for (const term of ['שני גנרטורים ושנאי אחד', '800 קו״א', 'שש דרגות']) {
    assert.ok(stars.some(q => q.includes(term)), term);
  }
  for (const q of stars) assert.match(q, /^<p><span class="defense-star" role="img" aria-label="נושא שהמרצה הזכיר">★<\/span> \S/);
  assert.equal((questionsHtml.match(/class="defense-star"/g) || []).length, stars.length);
  assert.ok(!stars.some(q => /מתקלקל והרשת|בכל שעת שיא|איך בקר מקדם|האולם מתרוקן/.test(q)));
});

test('links land', () => {
  const routes = new Set(['#/', '#/defense', '#/products']);
  for (const s of subjects) {
    routes.add(`#/defense/${s.id}`);
    questionsOf(s).forEach((q, i) => routes.add(`#/defense/${s.id}/q${i + 1}`));
  }
  for (const f of folders) {
    routes.add(`#/${f.id}`);
    for (const d of f.docs) {
      routes.add(`#/${f.id}/${d.id}`);
      d.pages.forEach((p, k) => routes.add(`#/${f.id}/${d.id}/${k + 1}`));
    }
  }
  productData.products.forEach((p, i) => routes.add(`#/products/${i + 1}`));
  for (const [, href] of questionsHtml.matchAll(/href="([^"]*)"/g)) {
    if (/^https?:/.test(href)) continue;
    if (href.startsWith('#')) assert.ok(routes.has(href), `link ${href}: the site has the home page, the questions, the documents and the product data`);
    else assert.ok(existsSync(new URL(href, root)), `link ${href} goes to a file that does not exist`);
  }
});

test('defense answers start with a spoken answer and keep calculations separate from Hebrew prose', () => {
  for (const subject of subjects) {
    for (const [i, question] of questionsOf(subject).entries()) {
      const at = subject.id + '/q' + (i + 1);
      assert.match(question.html, /<\/summary>\s*<p><strong>[\s\S]+?<\/strong><\/p>\s*<p[ >]/, at);
      const prose = question.html.replace(/<p class="answer-calc"><span class="tex">[^<]+<\/span><\/p>/g, '');
      assert.doesNotMatch(prose, /class="(?:tex|answer-calc)"/, at);
    }
  }
});

test('formulas: every piece of TeX renders', () => {
  for (const [file, html] of [[QUESTIONS, questionsHtml]]) {
    const all = [...html.matchAll(/<(span|div)\b[^>]*\bclass="(?:[^"]*\s)?tex(?:-block)?(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/\1>/g)].map(m => decode(m[2]));
    assert.ok(all.length > 0, `${file}: formulas`);
    for (const t of all) assert.doesNotThrow(() => katex.renderToString(t, { throwOnError: true }), `${file}: ${t}`);
  }
});

// Original sheet views export pictures only. Book downloads have separate tests.
const PAGES = ['index.html', 'assets/app.js', 'assets/notes.js', 'assets/pictures.js', QUESTIONS, DOCUMENTS, PRODUCTS, ...(catalog.drawings || []).map(d => d.file)];

test('original sheet views have no file uploads and export only pictures', () => {
  for (const page of PAGES) {
    const source = withoutComments(read(page));
    assert.doesNotMatch(source, /type=["']?file\b/i, `${page}: no file input`);
    assert.doesNotMatch(source, /href="[^"]*\.(pdf|docx?|xlsx?|dwg|zip|png|jpe?g)"/i, `${page}: no link to a file`);
    assert.doesNotMatch(source, /<a\b[^>]*\sdownload\b/i, `${page}: no download link in the markup`);
    // a download is a picture the page made a moment before: a blob, never a file from the server
    for (const m of source.matchAll(/\.download\s*=/g)) {
      assert.match(source.slice(Math.max(0, m.index - 200), m.index), /URL\.createObjectURL\(/, `${page}: a download is a picture the page made`);
    }
  }
});

test('the drawing pages lead back to the site', () => {
  for (const d of catalog.drawings || []) {
    assert.match(read(d.file), /href="\.\.\/#\/"/, `${d.file}: a link back to the site`);
  }
});

test('sw.js only clears the removed app from browsers that still have it', () => {
  const sw = read('sw.js');
  // the cache storage is shared with the other sites under the same github.io address
  assert.match(sw, /OLD_CACHE_PREFIXES = \['yoman-'\]/);
  assert.match(sw, /registration\.unregister\(\)/);
  assert.doesNotMatch(sw, /addEventListener\(\s*'fetch'/, 'it answers no request, so nothing old is served');
});

test('document links cover every model line, including wrapped names, and stay on the sheet', async () => {
  const { runInNewContext } = await import('node:vm');
  const linksFor = runInNewContext(read('assets/sheet-links.js') + '\nsheetLinks');
  for (const file of pageFiles) {
    const svg = read('content/documents/' + file);
    const [, w, h] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const links = linksFor(file, productData.products);
    const lines = [...svg.matchAll(/<text ([^>]+)>([^<]+)<\/text>/g)].map(([, attrs, text]) => ({
      x: parseFloat(attrs.match(/\bx="([^"]+)/)[1]), y: parseFloat(attrs.match(/\by="([^"]+)/)[1]),
      model: attrs.includes('fill="#1c548c"'), text
    }));
    const inside = (t, a) => t.x >= a.x && t.x < a.x+a.w && t.y >= a.y && t.y < a.y+a.h;
    for (const a of links) {
      assert.ok(a.x >= 0 && a.y >= 0 && a.w > 0 && a.h > 0 && a.x+a.w <= +w && a.y+a.h <= +h);
      assert.match(a.href, /^(https:\/\/|#\/)/);
      assert.ok(lines.some(t => inside(t,a)), file + ' empty link ' + a.code);
    }
    if (!/^table-[1-5]\.svg$/.test(file)) continue;
    assert.equal(links.length, [11,6,13,13,10][Number(file[6])-1], file);
    for (const t of lines.filter(t => t.model && t.y > 150 && t.x >= 555 && t.x < 755)) {
      const hits = links.filter(a => inside(t,a));
      assert.equal(hits.length, 1, file + ' ' + t.text);
      if (t.text.startsWith('WT120C')) assert.match(hits[0].href, /911401826985/);
    }
  }
});
