// Checks the content the site is built from: the catalog, the questions an examiner may ask with their
// answers and formulas, and that the site has no lessons, no file uploads and no file downloads.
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

test('content: the catalog and the questions, and no lessons', () => {
  assert.deepEqual(readdirSync(new URL('content/', root)).sort(), ['catalog.json', 'questions.html']);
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

test('questions: links land', () => {
  const routes = new Set(['#/', '#/defense']);
  for (const s of subjects) {
    routes.add(`#/defense/${s.id}`);
    questionsOf(s).forEach((q, i) => routes.add(`#/defense/${s.id}/${i + 1}`));
  }
  for (const [, href] of questionsHtml.matchAll(/href="([^"]*)"/g)) {
    if (/^https?:/.test(href)) continue;
    if (href.startsWith('#')) assert.ok(routes.has(href), `link ${href}: the site has the home page and the questions`);
    else assert.ok(existsSync(new URL(href, root)), `link ${href} goes to a file that does not exist`);
  }
});

test('formulas: every piece of TeX renders', () => {
  const all = [...questionsHtml.matchAll(/<(span|div)\b[^>]*\bclass="(?:[^"]*\s)?tex(?:-block)?(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/\1>/g)].map(m => decode(m[2]));
  assert.ok(all.length > 0);
  for (const t of all) assert.doesNotThrow(() => katex.renderToString(t, { throwOnError: true }), t);
});

// the content is prepared inside the site; visitors neither upload files nor download them
const PAGES = ['index.html', 'assets/app.js', QUESTIONS, ...(catalog.drawings || []).map(d => d.file)];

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
