// Checks the content the site is built from: every lesson file exists, every question, concept and
// defense question points at a real place, every formula renders in KaTeX, and the site offers no file
// uploads and no file downloads. Run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const katex = createRequire(import.meta.url)('../assets/katex/katex.min.js');
const catalog = JSON.parse(read('content/catalog.json'));

// ids the app itself puts on its pages
const RESERVED_IDS = ['app', 'quiz', 'lesson-root', 'lesson-concepts', 'lesson-top', 'podcast', 'toc-sheet', 'toc-sheet-title',
  'search-input', 'search-panel', 'back-btn', 'home-btn', 'retry', 'learn-heading', 'defense-heading'];

const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const inlineTex = s => [...s.matchAll(/\\\(([\s\S]+?)\\\)/g)].map(m => m[1]);
const withoutComments = s => s.replace(/<!--[\s\S]*?-->/g, '');

function parseLesson(source) {
  const html = withoutComments(source);
  const quizMatch = html.match(/<script type="application\/json" id="quiz-data">([\s\S]*?)<\/script>/);
  const selfQs = [...html.matchAll(/<ol class="self-qs">([\s\S]*?)<\/ol>/g)].map(m => m[1]);
  return {
    html,
    ids: [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]),
    sections: [...html.matchAll(/<section id="([^"]+)" data-title="([^"]+)"/g)].map(m => ({ id: m[1], title: m[2] })),
    quiz: quizMatch ? JSON.parse(quizMatch[1]) : [],
    selfQs,
    defense: selfQs.reduce((n, list) => n + (list.match(/<li\b/g) || []).length, 0),
    tex: [...html.matchAll(/<(span|div)\b[^>]*\bclass="(?:[^"]*\s)?tex(?:-block)?(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/\1>/g)].map(m => decode(m[2])),
    localLinks: [...html.matchAll(/href="#([^"/][^"]*)"/g)].map(m => m[1]),
    lessonLinks: [...html.matchAll(/href="#\/([^"]*)"/g)].map(m => m[1]),
    fileLinks: [...html.matchAll(/href="([^"#][^"]*)"/g)].map(m => m[1]).filter(h => !/^(https?:|mailto:)/.test(h)),
    invisible: [...source.matchAll(/\p{Cf}/gu)].map(m => `U+${m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')} at ${m.index}`)
  };
}

const lessons = catalog.topics.flatMap(t => t.lessons.map(l => ({ t, l, key: `${t.id}/${l.n}` })));
const parsed = new Map(lessons.map(({ l, key }) => [key, parseLesson(read(l.file))]));

test('catalog: site, topics, lessons and drawings are complete', () => {
  assert.ok(catalog.site && catalog.site.title, 'site title');
  const topicIds = new Set();
  for (const t of catalog.topics) {
    assert.match(t.id, /^[a-z0-9-]+$/, `topic id "${t.id}"`);
    assert.ok(t.id !== 'defense', 'the address #/defense belongs to the page of defense questions');
    assert.ok(!topicIds.has(t.id), `topic id "${t.id}" appears twice`);
    topicIds.add(t.id);
    assert.ok(t.title, `${t.id}: title`);
    const numbers = new Set();
    for (const l of t.lessons) {
      assert.ok(Number.isInteger(l.n) && !numbers.has(l.n), `${t.id}: lesson number ${l.n}`);
      numbers.add(l.n);
      assert.ok(l.title, `${t.id}/${l.n}: title`);
      // a lesson about the project has no date of its own ("date": null)
      if (l.date !== null) assert.match(l.date, /^\d{4}-\d{2}-\d{2}$/, `${t.id}/${l.n}: date`);
      assert.ok(existsSync(new URL(l.file, root)), `${l.file} exists`);
      for (const p of [].concat(l.audio || [])) {
        const file = typeof p === 'string' ? p : p && p.file;
        assert.ok(file && existsSync(new URL(file, root)), `${t.id}/${l.n}: podcast ${file} exists`);
      }
    }
  }
  for (const d of catalog.drawings || []) {
    assert.ok(d.sheet && d.title, `drawing ${d.file}: sheet and title`);
    assert.ok(existsSync(new URL(d.file, root)), `drawing ${d.file} exists`);
  }
});

test('lessons: unique ids, titled sections, links that land', () => {
  for (const [key, p] of parsed) {
    const seen = new Set();
    for (const id of p.ids) {
      assert.ok(!seen.has(id), `${key}: id "${id}" appears twice`);
      assert.ok(!RESERVED_IDS.includes(id), `${key}: id "${id}" is used by the app`);
      seen.add(id);
    }
    assert.ok(p.sections.length > 0, `${key}: has sections`);
    for (const link of p.localLinks) assert.ok(seen.has(link), `${key}: link #${link} has no target`);
    // a lesson is shown inside index.html, so a link to a file is relative to the site's root
    for (const link of p.fileLinks) assert.ok(existsSync(new URL(link, root)), `${key}: link ${link} goes to a file that does not exist`);
  }
});

test('lessons: links to other lessons land, and no invisible direction marks', () => {
  for (const [key, p] of parsed) {
    for (const link of p.lessonLinks) {
      if (link === '' || link === 'defense') continue;
      const [topicId, n, anchor] = link.split('/');
      const target = parsed.get(`${topicId}/${n}`);
      assert.ok(target, `${key}: link #/${link} goes to a lesson that does not exist`);
      if (anchor) assert.ok(target.ids.includes(anchor), `${key}: link #/${link} has no target`);
    }
    // right-to-left marks and the like are invisible in an editor and change how text is shown; <bdi> does that job
    assert.deepEqual(p.invisible, [], `${key}: invisible format characters`);
  }
});

test('defense questions: each with an answer and a place that explains it, counted right in the catalog', () => {
  for (const { l, key } of lessons) {
    const p = parsed.get(key);
    // the home page counts them from the catalog, the defense page from the lessons
    assert.equal(p.defense, l.defense || 0, `${key}: "defense" in the catalog is ${l.defense}, the lesson has ${p.defense}`);
    for (const list of p.selfQs) {
      for (const [, attrs, item] of list.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/g)) {
        assert.match(item, /^<p>[\s\S]+?<\/p><details><summary>תשובה<\/summary><p>[\s\S]+<\/p><\/details>$/, `${key}: a question, then its answer folded under "תשובה"`);
        // the questions of all lessons are also shown together on one page, where an id would repeat
        assert.doesNotMatch(item, /\sid="/, `${key}: no ids inside a defense question`);
        // the defense page links each question to the part of the lesson that explains its answer
        const ref = attrs.match(/^\s+data-ref="([^"]+)"\s*$/);
        assert.ok(ref, `${key}: <li${attrs}> names the place that explains the answer in data-ref, and nothing else`);
        assert.ok(p.ids.includes(ref[1]), `${key}: data-ref "${ref[1]}" exists in the lesson`);
      }
    }
  }
});

test('questions: yes or no, with an explanation and a place in the lesson', () => {
  for (const [key, p] of parsed) {
    assert.ok(p.quiz.length > 0, `${key}: has questions`);
    const ids = new Set(p.ids);
    p.quiz.forEach((q, i) => {
      const at = `${key} question ${i + 1}`;
      assert.ok(typeof q.q === 'string' && q.q.trim(), `${at}: text`);
      assert.equal(typeof q.a, 'boolean', `${at}: answer is true (yes) or false (no)`);
      assert.ok(typeof q.explain === 'string' && q.explain.trim(), `${at}: explanation`);
      assert.ok(ids.has(q.ref), `${at}: ref "${q.ref}" exists in the lesson`);
    });
  }
});

test('concepts: unique terms that point to a real place', () => {
  const terms = new Set();
  for (const c of catalog.concepts) {
    assert.ok(!terms.has(c.term), `concept "${c.term}" appears twice`);
    terms.add(c.term);
    assert.ok(c.def && c.def.trim(), `${c.term}: definition`);
    assert.ok(!/\p{Cf}/u.test(JSON.stringify(c)), `${c.term}: invisible format characters`);
    assert.ok(Array.isArray(c.aliases), `${c.term}: aliases is a list`);
    const places = Array.isArray(c.where) ? c.where : [c.where];
    assert.ok(places.length > 0, `${c.term}: has a place`);
    const lessonsSeen = new Set();
    for (const where of places) {
      const [topicId, n, anchor] = where.split('/');
      const key = `${topicId}/${n}`;
      assert.ok(!lessonsSeen.has(key), `${c.term}: two places in ${key}`);
      lessonsSeen.add(key);
      const p = parsed.get(key);
      assert.ok(p, `${c.term}: lesson ${key} exists`);
      assert.ok(p.ids.includes(anchor), `${c.term}: "${anchor}" exists in ${key}`);
    }
  }
});

test('drawings in lessons: SVG drawn anew, each one described', () => {
  for (const [key, p] of parsed) {
    assert.doesNotMatch(p.html, /<img\b/, `${key}: a drawing is drawn as SVG, not put in as a picture`);
    for (const [svg] of p.html.matchAll(/<svg\b[^>]*>/g)) {
      assert.match(svg, /\srole="img"/, `${key}: ${svg.slice(0, 60)} has role="img"`);
      assert.match(svg, /\saria-label="[^"]{20,}"/, `${key}: ${svg.slice(0, 60)} says in words what it shows`);
    }
  }
});

test('formulas: every piece of TeX renders', () => {
  const all = [];
  for (const [key, p] of parsed) {
    p.tex.forEach(t => all.push([key, t]));
    p.quiz.forEach((q, i) => [...inlineTex(q.q), ...inlineTex(q.explain)].forEach(t => all.push([`${key} question ${i + 1}`, t])));
  }
  catalog.concepts.forEach(c => inlineTex(c.def).forEach(t => all.push([`concept ${c.term}`, t])));
  assert.ok(all.length > 0);
  for (const [where, t] of all) {
    assert.doesNotThrow(() => katex.renderToString(t, { throwOnError: true }), `${where}: ${t}`);
  }
});

// the content is prepared inside the site; visitors neither upload files nor download them
const PAGES = ['index.html', 'assets/app.js', ...catalog.topics.flatMap(t => t.lessons.map(l => l.file)), ...(catalog.drawings || []).map(d => d.file)];

test('the site has no file uploads and no file downloads', () => {
  for (const page of PAGES) {
    const source = withoutComments(read(page));
    assert.doesNotMatch(source, /type=["']?file\b/i, `${page}: no file input`);
    assert.doesNotMatch(source, /\bdownload\b\s*=|href="[^"]*\.(pdf|docx?|xlsx?|dwg|zip)"/i, `${page}: no file to download`);
  }
});

test('the drawing pages lead back to the site', () => {
  for (const d of catalog.drawings || []) {
    const source = read(d.file);
    assert.match(source, /href="\.\.\/#\/"/, `${d.file}: a link back to the site`);
  }
});

test('sw.js only clears the removed app from browsers that still have it', () => {
  const sw = read('sw.js');
  // the cache storage is shared with the other sites under the same github.io address
  assert.match(sw, /OLD_CACHE_PREFIXES = \['yoman-'\]/);
  assert.match(sw, /registration\.unregister\(\)/);
  assert.doesNotMatch(sw, /addEventListener\(\s*'fetch'/, 'it answers no request, so nothing old is served');
});
