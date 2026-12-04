// Checks the content the site is built from: the catalog, the questions an examiner may ask with their answers and formulas,
// the pages ready for submission, the product data, and that the site has no lessons, no file uploads and no file downloads.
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

test('content: the catalog, the questions, the ready pages and the product data, and no lessons', () => {
  assert.deepEqual(readdirSync(new URL('content/', root)).sort(), ['catalog.json', 'products.json', 'questions.html', 'ready.html']);
});

// content/products.json: reference data from the partners' product booklet, item by item, as plain text
const PRODUCTS = 'content/products.json';
const productData = JSON.parse(read(PRODUCTS));
const KEYS = ['kind', 'model', 'codes', 'qty', 'unit', 'feed', 'check', 'notes', 'spec', 'final', 'source'];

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
  });
  // plain text: the site escapes it and isolates Latin and numbers by itself; no links to files or to anything else
  const text = JSON.stringify(productData);
  assert.doesNotMatch(text, /<[a-z/]/i, 'no markup');
  assert.doesNotMatch(text, /https?:|www\.[^,\s]*\.(pdf|docx?|xlsx?|dwg|zip)\b/i, 'no links');
  assert.deepEqual(invisible(text), [], `${PRODUCTS}: invisible format characters`);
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
      // the site gives each question its id, for the address #/defense/<subject>/<n>
      assert.equal(q.attrs, '', `${at}: <li> with nothing in it`);
      assert.doesNotMatch(q.html, /\sid="/, `${at}: no ids inside a question`);
      assert.match(q.html, /^<p>[\s\S]+?<\/p><details><summary>תשובה<\/summary><p>[\s\S]+<\/p><\/details>$/, `${at}: a question, then its answer`);
    });
  }
});

// content/ready.html: the partners' final documents, each an <article> whose parts are <section>s
const READY = 'content/ready.html';
const readySource = read(READY);
const readyHtml = withoutComments(readySource);
const ARTICLE = /<article\b([^>]*)>([\s\S]*?)<\/article>/g;
const ATTRS = ['id', 'data-title', 'data-subject', 'data-meta', 'data-summary'];
const docs = [...readyHtml.matchAll(ARTICLE)].map(m => {
  const attrs = Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(a => [a[1], a[2]]));
  return { attrs, id: attrs.id, body: m[2], parts: (m[2].match(/<section>/g) || []).length };
});

test('ready pages: each with an id, a title, a subject and a summary, then its parts', () => {
  assert.ok(docs.length > 0, 'at least one page');
  assert.equal(readyHtml.replace(ARTICLE, '').trim(), '', 'everything is inside a page');
  const ids = new Set();
  for (const d of docs) {
    for (const key of Object.keys(d.attrs)) assert.ok(ATTRS.includes(key), `${d.id}: unknown attribute ${key}`);
    // a page's address is #/ready/<id>, and its part n is at #/ready/<id>/<n>
    assert.match(d.id || '', /^[a-z0-9]+(-[a-z0-9]+)*$/, `page id "${d.id}"`);
    assert.ok(!ids.has(d.id), `page id "${d.id}" appears twice`);
    ids.add(d.id);
    for (const key of ['data-title', 'data-subject', 'data-summary']) assert.ok((d.attrs[key] || '').trim(), `${d.id}: ${key}`);
    // a lead line if any, the parts, each opening with its heading, then where the numbers come from, if anything
    assert.match(d.body, /^\s*(<p class="lead">[^<]*<\/p>\s*)?(<section>\s*<h2>[\s\S]*?<\/section>\s*)+(<p class="defense-sources">[\s\S]*?<\/p>\s*)?$/,
      `${d.id}: a lead line, its parts, then its sources`);
    assert.doesNotMatch(d.body, /\sid="/, `${d.id}: no ids inside a page`);
    // figures are drawn in the page; the partners' files are not part of the site
    assert.doesNotMatch(d.body, /<(img|iframe|object|embed)\b/i, `${d.id}: figures are drawn as SVG`);
    for (const [svg] of d.body.matchAll(/<svg\b[^>]*>/g)) {
      assert.match(svg, /class="dia\b/, `${d.id}: a drawing with the class dia`);
      assert.match(svg, /role="img" aria-label="[^"]+"/, `${d.id}: a drawing says what it shows`);
    }
  }
  assert.deepEqual(invisible(readySource), [], `${READY}: invisible format characters`);
});

test('links land', () => {
  const routes = new Set(['#/', '#/defense', '#/ready', '#/products']);
  for (const s of subjects) {
    routes.add(`#/defense/${s.id}`);
    questionsOf(s).forEach((q, i) => routes.add(`#/defense/${s.id}/${i + 1}`));
  }
  for (const d of docs) {
    routes.add(`#/ready/${d.id}`);
    for (let n = 1; n <= d.parts; n++) routes.add(`#/ready/${d.id}/${n}`);
  }
  productData.products.forEach((p, i) => routes.add(`#/products/${i + 1}`));
  for (const [, href] of (questionsHtml + readyHtml).matchAll(/href="([^"]*)"/g)) {
    if (/^https?:/.test(href)) continue;
    if (href.startsWith('#')) assert.ok(routes.has(href), `link ${href}: the site has the home page, the questions, the ready pages and the product data`);
    else assert.ok(existsSync(new URL(href, root)), `link ${href} goes to a file that does not exist`);
  }
});

test('formulas: every piece of TeX renders', () => {
  for (const [file, html] of [[QUESTIONS, questionsHtml], [READY, readyHtml]]) {
    const all = [...html.matchAll(/<(span|div)\b[^>]*\bclass="(?:[^"]*\s)?tex(?:-block)?(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/\1>/g)].map(m => decode(m[2]));
    assert.ok(all.length > 0, `${file}: formulas`);
    for (const t of all) assert.doesNotThrow(() => katex.renderToString(t, { throwOnError: true }), `${file}: ${t}`);
  }
});

// the content is prepared inside the site; visitors neither upload files nor download them
const PAGES = ['index.html', 'assets/app.js', QUESTIONS, READY, PRODUCTS, ...(catalog.drawings || []).map(d => d.file)];

test('the site has no file uploads and no file downloads', () => {
  for (const page of PAGES) {
    const source = withoutComments(read(page));
    assert.doesNotMatch(source, /type=["']?file\b/i, `${page}: no file input`);
    assert.doesNotMatch(source, /\bdownload\b\s*=|href="[^"]*\.(pdf|docx?|xlsx?|dwg|zip)"/i, `${page}: no file to download`);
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
