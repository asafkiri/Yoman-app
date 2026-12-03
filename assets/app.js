/* הפרויקט שלנו: the whole site in one script, built on the study site at asafkiri.github.io/english.
   content/catalog.json holds the site's name, the stage the project is at and the drawings;
   content/questions.html holds the questions an examiner may ask, by subject (see README.md);
   content/products.json holds the product data, a folder of reference data from the partners' product booklet.
   The site has no lessons: only the questions with their short answers, the product data and the drawings.
   Addresses: #/ home, #/defense every question on one page,
   #/defense/<subject> and #/defense/<subject>/<n> the same page at a subject or at one question,
   #/products the product data, and #/products/<n> the same page at one item. */
(function () {
  'use strict';

  const app = document.getElementById('app');
  const header = document.querySelector('.site-header');
  const searchInput = document.getElementById('search-input');
  const searchPanel = document.getElementById('search-panel');
  const backBtn = document.getElementById('back-btn');
  const homeBtn = document.getElementById('home-btn');

  let catalog = null;
  let subjects = [];      // [{id, title, questions: [{html, ask, answer}], sources}]
  let entries = [];       // every question, folded for search
  let products = null;    // {title, booklet, products: [{kind, model, codes, qty, unit, feed, check, notes, spec, final, source}]}
  let items = [];         // every product, folded for search
  let onPage = null;      // "defense" or "products" while that page is on screen

  /* ---------- small helpers */

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function tex(src, display) {
    if (typeof katex === 'undefined') return `<span class="tex-raw" dir="ltr">${esc(src)}</span>`;
    return katex.renderToString(src, { displayMode: !!display, throwOnError: false });
  }
  function renderMath(root) {
    root.querySelectorAll('.tex, .tex-block').forEach(el => {
      el.innerHTML = tex(el.textContent, el.classList.contains('tex-block'));
    });
  }

  // Numbers with Latin units and Latin data inside Hebrew read left to right: "630 kVA", "5.40 × 3.00", "+4°C",
  // "400 V / 50 Hz / 3N", "P1 = 11/0.933". The bidi algorithm would turn some of them around, so each run of words
  // with no Hebrew letter in it and a digit in it is isolated in <bdi dir="ltr">. Punctuation at the edges of a run
  // belongs to the sentence (the comma in "A-01, גרסה"), and so does a bracket whose pair is outside the run.
  const LTR_RUN = /[^\s֐-׿]+(?:\s+[^\s֐-׿]+)*/g;
  const HEBREW = /[א-ת]/;
  const LIST_BREAK = /[,;]\s+(?=[^\s,;]*\d)/g;
  const EDGE = /[.,;:!?·|/—–…]/;
  const NOT_PROSE = '.katex, .tex-raw, svg, script, style, bdi, code, pre, textarea';
  const OPEN = '([{', CLOSE = ')]}';
  const tally = (s, c) => s.split(c).length - 1;
  // a bracket with more of its kind than of its pair in the part
  function unpaired(part, c) {
    const i = OPEN.indexOf(c), j = CLOSE.indexOf(c);
    if (i >= 0) return tally(part, c) > tally(part, CLOSE[i]);
    if (j >= 0) return tally(part, c) > tally(part, OPEN[j]);
    return false;
  }
  // [start, end) of the part of a run that reads left to right
  function ltrPart(run) {
    let start = 0, end = run.length;
    while (start < end) {
      const part = run.slice(start, end), first = run[start], last = run[end - 1];
      if (/\s/.test(first) || EDGE.test(first) || CLOSE.includes(first) || unpaired(part, first)) start++;
      else if (/\s/.test(last) || EDGE.test(last) || OPEN.includes(last) || unpaired(part, last)) end--;
      else break;
    }
    return [start, end];
  }
  function isolateNumbers(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (/\d/.test(n.data) && !n.parentElement.closest(NOT_PROSE)) nodes.push(n);
    }
    for (const node of nodes) {
      const text = node.data, frag = document.createDocumentFragment();
      const hebrew = HEBREW.test(text);
      let last = 0;
      for (const m of text.matchAll(LTR_RUN)) {
        // in a Hebrew sentence "50 kW, 400 V" is a list: each value reads left to right, and the list right to left
        const pieces = [];
        let from = 0;
        if (hebrew) for (const b of m[0].matchAll(LIST_BREAK)) { pieces.push([from, b.index]); from = b.index + b[0].length; }
        pieces.push([from, m[0].length]);
        for (const [a, z] of pieces) {
          let [s, e] = ltrPart(m[0].slice(a, z));
          s += a; e += a;
          // the hyphen in "ל-50 kW" joins the Hebrew letter to the number
          if (m[0][s] === '-' && HEBREW.test(text[m.index + s - 1] || '')) s++;
          const run = m[0].slice(s, e);
          if (!/\d/.test(run)) continue;
          frag.append(text.slice(last, m.index + s));
          const bdi = document.createElement('bdi');
          bdi.dir = 'ltr';
          // a short run, like a number with its unit, stays on one line; in a longer one a line may break,
          // but not between a number and the unit after it ("0.892808 kW")
          if (run.length <= 18) bdi.className = 'no-break';
          bdi.textContent = run.replace(/(\d) (?=[A-Za-zµΩ°])/g, '$1 ');
          frag.append(bdi);
          last = m.index + e;
        }
      }
      if (!last) continue;
      frag.append(text.slice(last));
      node.replaceWith(frag);
    }
  }

  // a count in Hebrew: one in words ("שאלה אחת"), more with the number ("13 שאלות")
  const count = (n, one, many) => (n === 1 ? one : `${n} ${many}`);

  function setTitle(title) {
    document.title = title ? `${title} · ${catalog.site.title}` : catalog.site.title;
  }

  /* ---------- icons: small line drawings in the color of the text around them */

  const ICONS = {
    forward: '<path d="M15 5l-7 7 7 7"/>',
    home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h4.5v-5.5h3V20H18V9.5"/>',
    calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4"/>',
    ruler: '<path d="M3.5 3.5v17h17z"/><path d="M7.5 11.5v5h5"/>',
    building: '<path d="M3.5 20.5h17M5.5 20.5V9l6.5-4.5L18.5 9v11.5"/><path d="M9.5 20.5v-5h5v5"/>',
    mic: '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3M8.5 20.5h7"/>',
    box: '<path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z"/><path d="M3.5 7.5 12 11.5l8.5-4M12 11.5v9"/>',
    alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.2M12 16.8v.2"/>'
  };
  const icon = (name, cls) => `<svg class="ico${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;

  /* ---------- the bar at the top: back, search, home */

  // page: "home" or "other"; back: {href, label}, or nothing on the home page
  function setChrome(page, back) {
    document.body.dataset.page = page;
    backBtn.hidden = !back;
    if (back) {
      backBtn.setAttribute('href', back.href);
      backBtn.setAttribute('aria-label', back.label);
      backBtn.title = back.label;
    }
    homeBtn.hidden = page === 'home';
  }

  /* ---------- the questions, by subject */

  // content/questions.html: each <section id data-title> is a subject, with its questions in <ol class="self-qs">
  function readQuestions(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    // the words of a part of a question, without its formulas, for search
    const words = (el, drop) => {
      if (!el) return '';
      const copy = el.cloneNode(true);
      copy.querySelectorAll(`.tex, .tex-block${drop ? ', ' + drop : ''}`).forEach(n => n.remove());
      copy.querySelectorAll('p').forEach(n => n.after(' '));
      return copy.textContent.replace(/\s+/g, ' ').trim();
    };
    return [...doc.querySelectorAll('section[id][data-title]')].map(section => {
      const sources = section.querySelector('.defense-sources');
      return {
        id: section.id,
        title: section.dataset.title,
        questions: [...section.querySelectorAll('ol.self-qs > li')].map(li => ({
          html: li.innerHTML,
          ask: words(li.querySelector(':scope > p')),
          answer: words(li.querySelector(':scope > details'), 'summary')
        })),
        sources: sources ? sources.outerHTML : ''
      };
    });
  }

  /* ---------- pages */

  function greeting() {
    const h = new Date().getHours();
    return h >= 5 && h < 12 ? 'בוקר טוב' : h >= 12 && h < 17 ? 'צהריים טובים' : h >= 17 && h < 22 ? 'ערב טוב' : 'לילה טוב';
  }

  function showHome() {
    onPage = null;
    setTitle(null);
    setChrome('home');
    const site = catalog.site;
    const drawings = catalog.drawings || [];
    const total = subjects.reduce((sum, s) => sum + s.questions.length, 0);
    const kinds = products.products.length;
    app.innerHTML = `
      <header class="home-hero">
        <p class="hero-hello">${greeting()}</p>
        <h1 tabindex="-1">${esc(site.title)}</h1>
        <p class="hero-owner">${esc(site.subtitle)}</p>
        <span class="hero-emblem" aria-hidden="true">${icon('building')}</span>
        <ul class="hero-stats">
          <li><b>${total}</b> ${total === 1 ? 'שאלה' : 'שאלות'} להגנה</li>
          <li><b>${kinds}</b> ${kinds === 1 ? 'מוצר' : 'מוצרים'} בנתוני העזר</li>
          ${drawings.length ? `<li><b>${drawings.length}</b> ${drawings.length === 1 ? 'שרטוט' : 'שרטוטים'}</li>` : ''}
        </ul>
      </header>
      ${site.stage ? `<p class="project-stage">${icon('calendar')}<span><b>השלב עכשיו:</b> ${esc(site.stage)}</span></p>` : ''}
      <div class="home-groups">
        <section aria-labelledby="folders-heading">
          <h2 id="folders-heading">התיקיות</h2>
          <div class="folder-grid">
            ${folderTile('#/defense', 'purple', icon('mic'), 'שאלות להגנה', 'שאלות שהבוחן יכול לשאול',
              `${count(total, 'שאלה אחת', 'שאלות')} עם תשובות, ${subjects.length === 1 ? 'בנושא אחד' : `ב־${subjects.length} נושאים`}`)}
            ${folderTile('#/products', 'teal', icon('box'), 'נתוני עזר', products.title,
              `${count(kinds, 'מוצר אחד', 'מוצרים')}: כמות, הספק ונתוני היצרן`)}
          </div>
        </section>
        ${drawings.length ? `<section aria-labelledby="drawings-heading">
          <h2 id="drawings-heading">שרטוטים</h2>
          <div class="folder-grid">
            ${drawings.map(d => folderTile(d.file, d.color || 'amber', icon('ruler'), 'שרטוט', `${d.sheet} · ${d.title}`, d.detail)).join('')}
          </div>
        </section>` : ''}
      </div>`;
    isolateNumbers(app);
    window.scrollTo(0, 0);
  }

  function folderTile(href, color, symbol, label, title, detail) {
    return `<a class="card folder-tile" href="${esc(href)}" style="--folder-ink: var(--${esc(color)}); --folder-tint: var(--${esc(color)}-bg)">
      <span class="folder-top" aria-hidden="true"><span class="folder-symbol">${symbol}</span>${icon('forward', 'folder-arrow')}</span>
      <small class="folder-label">${esc(label)}</small>
      <strong class="folder-title">${esc(title)}</strong>
      <span class="folder-detail">${esc(detail)}</span>
    </a>`;
  }

  // every question on one page, by subject; place: the id to show, or nothing for the top of the page
  function showDefense(place) {
    setTitle('שאלות שהבוחן יכול לשאול');
    // a move inside the page keeps the answers that are open
    if (onPage === 'defense' && document.getElementById('defense-top')) { goToPlace(place); return; }
    onPage = 'defense';
    setChrome('other', { href: '#/', label: 'חזרה לדף הבית' });
    const total = subjects.reduce((sum, s) => sum + s.questions.length, 0);
    const where = subjects.length === 1 ? 'בנושא אחד' : `ב־${subjects.length} נושאים`;
    app.innerHTML = `
      <header class="page-head topic-head" id="defense-top" style="--accent: var(--purple)">
        <span class="topic-icon" aria-hidden="true">${icon('mic')}</span>
        <div>
          <h1 tabindex="-1">שאלות שהבוחן יכול לשאול</h1>
          <p class="muted">${count(total, 'שאלה אחת', 'שאלות')} ${where} · עונים בקול, ורק אחר כך פותחים את התשובה</p>
        </div>
      </header>
      <p class="defense-intro">בהגנה שואלים על הפרויקט כולו. כדאי ששני השותפים יתרגלו את כל השאלות, גם על חלקים שהשותף השני הכין.</p>
      ${subjects.map((s, i) => `
        <section class="defense-group" aria-labelledby="h-${esc(s.id)}">
          <h2 id="h-${esc(s.id)}"><span class="lesson-num">${i + 1}</span>${esc(s.title)}</h2>
          <ol class="self-qs">${s.questions.map((q, k) => `<li id="q-${esc(s.id)}-${k + 1}">${q.html}</li>`).join('')}</ol>
          ${s.sources}
        </section>`).join('')}`;
    renderMath(app);
    isolateNumbers(app);
    goToPlace(place);
  }

  // the product data, item by item, in the order of the booklet; n: the item to show, or nothing for the top of the page
  const CHECKS = {
    diff: ['הבדל בין מקורות', 'נמצא הבדל בין הטבלה למקור, או בין מקורות היצרן'],
    assume: ['הנחת תכנון', 'חלק מהנתונים הם הנחת תכנון או טעונים השלמה']
  };
  function showProducts(n) {
    setTitle(products.title);
    const place = n ? `p-${n}` : null;
    // a move inside the page keeps the items that are open
    if (onPage === 'products' && document.getElementById('products-top')) { openItem(place); goToPlace(place); return; }
    onPage = 'products';
    setChrome('other', { href: '#/', label: 'חזרה לדף הבית' });
    const list = products.products;
    const checks = list.map((p, i) => ({ p, n: i + 1 })).filter(x => CHECKS[x.p.check]);
    app.innerHTML = `
      <header class="page-head topic-head" id="products-top" style="--accent: var(--teal)">
        <span class="topic-icon" aria-hidden="true">${icon('box')}</span>
        <div>
          <h1 tabindex="-1">${esc(products.title)}</h1>
          <p class="muted">${count(list.length, 'מוצר אחד', 'מוצרים')} · נתוני עזר</p>
        </div>
      </header>
      <p class="defense-intro">מתוך ״${esc(products.booklet)}״. הכמות וההספק ליחידה הם כפי שנרשמו בטבלת ההספקים A.7, וטבלת ההספקים עוד משתנה. ליד כל מוצר: נתוני היצרן, מה מסומן במפרט, ומאיפה הנתון. בגופי התאורה כתוב גם מה נקבע בתכנון התאורה הסופי.</p>
      ${checks.length ? `<section class="product-checks" aria-labelledby="checks-heading">
        <h2 id="checks-heading">${icon('alert')}מה עוד צריך לבדוק</h2>
        <ul>${checks.map(({ p, n }) => `<li><a href="#/products/${n}">${n} · ${esc(p.kind)}</a>: ${CHECKS[p.check][0]}</li>`).join('')}</ul>
      </section>` : ''}
      <ol class="product-list">${list.map(productCard).join('')}</ol>`;
    isolateNumbers(app);
    openItem(place);
    goToPlace(place);
  }

  function productCard(p, i) {
    const n = i + 1;
    return `<li class="card product" id="p-${n}">
      <div class="product-head">
        <span class="lesson-num">${n}</span>
        <div class="product-name">
          <h2>${esc(p.kind)}</h2>
          <p class="product-model"><bdi dir="ltr">${esc(p.model)}</bdi></p>
        </div>
      </div>
      <dl class="product-facts">
        <div><dt>כמות בטבלה</dt><dd>${p.qty}</dd></div>
        <div><dt>הספק ליחידה</dt><dd>${esc(p.unit)}</dd></div>
        <div><dt>הזנה</dt><dd>${esc(p.feed)}</dd></div>
      </dl>
      <p class="chips product-codes" aria-label="קודים בטבלה">${p.codes.map(c => `<span class="chip"><bdi dir="ltr">${esc(c)}</bdi></span>`).join('')}</p>
      ${CHECKS[p.check] ? `<p class="product-check">${icon('alert')}<span>${CHECKS[p.check][1]}</span></p>` : ''}
      ${p.final ? `<p class="product-final">${esc(p.final)}</p>` : ''}
      <details class="product-more">
        <summary>נתוני היצרן והמקור</summary>
        <ul>${p.notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
        ${(p.spec || []).map(x => `<p class="product-spec"><b>מסומן במפרט:</b> ${esc(x)}</p>`).join('')}
        <p class="product-source">מקור: ${esc(p.source)}</p>
      </details>
    </li>`;
  }

  // an item reached from its address or from search opens its details
  function openItem(place) {
    const details = place && document.querySelector(`#${place} details`);
    if (details) details.open = true;
  }

  // shows a place on the page and lights it up for a moment; no place: the top of the page
  function goToPlace(place) {
    const el = place && document.getElementById(place);
    if (!el) { window.scrollTo(0, 0); return; }
    el.scrollIntoView({ block: 'start' });
    app.querySelectorAll('.flash').forEach(n => n.classList.remove('flash'));
    void el.offsetWidth; // restart the animation
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 2700);
  }

  function showNotFound() {
    onPage = null;
    setTitle('לא נמצא');
    setChrome('other', { href: '#/', label: 'חזרה לדף הבית' });
    app.innerHTML = `<section class="empty-state">
      <div class="empty-emoji" aria-hidden="true">🧭</div>
      <h1 tabindex="-1">הדף הזה לא קיים</h1>
      <p class="muted">ייתכן שהקישור השתנה. השאלות ונתוני המוצרים מחכים בדף הבית.</p>
      <a class="btn" href="#/">${icon('home')}לדף הבית</a>
    </section>`;
    window.scrollTo(0, 0);
  }

  /* ---------- search in the questions and their answers */

  const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
  // Folds text for matching: no niqqud or quote marks, final letters as regular ones,
  // lower case, punctuation as single spaces. map[i] is where text[i] came from in raw.
  function normalize(raw) {
    let text = '';
    const map = [];
    for (let i = 0; i < raw.length; i++) {
      let c = raw[i];
      if (/[֑-ֽֿ-ׇ]/.test(c)) continue;
      if (/['"`׳״]/.test(c)) continue;
      if (/[\s־\-–—_/\\.,:;!?()[\]{}·|]/.test(c)) c = ' ';
      else c = FINALS[c] || c.toLowerCase();
      if (c === ' ' && (text === '' || text.endsWith(' '))) continue;
      text += c;
      map.push(i);
    }
    return { text, map };
  }
  const norm = s => normalize(s).text.trim();
  const escapeRe = s => s.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
  const PREFIXES = 'והבכלמש';
  // Hebrew glues ו, ה, ב, כ, ל, מ, ש to the word: also try without them
  function variants(q) {
    const out = [q];
    if (q.length >= 3 && PREFIXES.includes(q[0])) out.push(q.slice(1));
    if (q.length >= 4 && PREFIXES.includes(q[0]) && PREFIXES.includes(q[1])) out.push(q.slice(2));
    return out;
  }
  // where the words typed are in a text: [start, end) in the text as written, or null
  function findIn(folded, q) {
    for (const v of variants(q)) {
      let at = -1;
      if (v === q) {
        at = folded.text.indexOf(v);
      } else if (v.length >= 4) {
        // a guess with a letter taken off must start a word (after its own ו/ה/ב/… if any)
        const m = new RegExp('(^| )[' + PREFIXES + ']{0,2}' + escapeRe(v)).exec(folded.text);
        if (m) at = m.index + m[0].length - v.length;
      }
      if (at >= 0) return [folded.map[at], folded.map[at + v.length - 1] + 1];
    }
    return null;
  }
  // a text with what was found marked; around: only the words near it
  function marked(raw, [start, end], around) {
    const from = around ? Math.max(0, start - 45) : 0, to = around ? Math.min(raw.length, end + 55) : raw.length;
    return (from > 0 ? '…' : '') + esc(raw.slice(from, start)) + '<mark>' + esc(raw.slice(start, end)) + '</mark>'
      + esc(raw.slice(end, to)) + (to < raw.length ? '…' : '');
  }
  function indexQuestions() {
    entries = subjects.flatMap(s => s.questions.map((q, k) => ({
      s, n: k + 1, ask: q.ask, answer: q.answer, askFolded: normalize(q.ask), answerFolded: normalize(q.answer)
    })));
  }
  // questions that say it come first, then questions whose answer says it
  function searchQuestions(q) {
    const inAsk = [], inAnswer = [];
    for (const e of entries) {
      const a = findIn(e.askFolded, q);
      if (a) { inAsk.push({ e, term: marked(e.ask, a, false), snippet: '' }); continue; }
      const b = findIn(e.answerFolded, q);
      if (b) inAnswer.push({ e, term: esc(e.ask), snippet: marked(e.answer, b, true) });
    }
    return inAsk.concat(inAnswer);
  }
  // the product data: what the item is, its model and its codes, then its notes
  function indexProducts() {
    items = products.products.map((p, i) => {
      const head = `${p.kind} · ${p.model} · ${p.codes.join(' ')}`;
      const body = [p.final || '', ...p.notes, ...(p.spec || [])].join(' ').trim();
      return { p, n: i + 1, head, body, headFolded: normalize(head), bodyFolded: normalize(body) };
    });
  }
  function searchProducts(q) {
    const inHead = [], inBody = [];
    for (const e of items) {
      const a = findIn(e.headFolded, q);
      if (a) { inHead.push({ e, term: marked(e.head, a, e.head.length > 90), snippet: '' }); continue; }
      const b = findIn(e.bodyFolded, q);
      if (b) inBody.push({ e, term: esc(`${e.p.kind} · ${e.p.model}`), snippet: marked(e.body, b, true) });
    }
    return inHead.concat(inBody);
  }

  let active = -1;
  function updateSearch() {
    const raw = searchInput.value;
    const q = norm(raw);
    if (q.length < 2) { closeSearch(); return; }
    // eight results at most; the product data gets at least three places when it has them
    const asked = searchQuestions(q), listed = searchProducts(q);
    const shownProducts = listed.slice(0, Math.min(listed.length, Math.max(3, 8 - asked.length)));
    const shownQuestions = asked.slice(0, 8 - shownProducts.length);
    const item = (href, term, snippet, where) => `<a class="sp-item" role="option" href="${href}">
          <span class="sp-term">${term}</span>${snippet ? `<span class="sp-snippet">${snippet}</span>` : ''}
          <span class="sp-where">${where}</span></a>`;
    searchPanel.innerHTML = shownQuestions.length || shownProducts.length
      ? (shownQuestions.length ? '<div class="sp-group">שאלות</div>' + shownQuestions.map(({ e, term, snippet }) =>
          item(`#/defense/${esc(e.s.id)}/${e.n}`, term, snippet, `${esc(e.s.title)} · שאלה ${e.n}`)).join('') : '')
        + (shownProducts.length ? `<div class="sp-group">${esc(products.title)}</div>` + shownProducts.map(({ e, term, snippet }) =>
          item(`#/products/${e.n}`, term, snippet, `מוצר ${e.n} · <bdi dir="ltr">${esc(e.p.codes.slice(0, 3).join(', '))}${e.p.codes.length > 3 ? ', …' : ''}</bdi>`)).join('') : '')
      : `<div class="sp-empty">לא נמצא ״${esc(raw.trim())}״. אפשר לנסות מילה קצרה יותר, או מילה אחרת.</div>`;
    isolateNumbers(searchPanel);
    searchPanel.hidden = false;
    searchInput.setAttribute('aria-expanded', 'true');
    active = -1;
  }
  function closeSearch() {
    searchPanel.hidden = true;
    searchInput.setAttribute('aria-expanded', 'false');
    active = -1;
  }
  function go(href) {
    closeSearch();
    searchInput.blur();
    if (location.hash === href) route(); else location.hash = href;
  }

  searchInput.addEventListener('input', updateSearch);
  searchInput.addEventListener('focus', () => { if (catalog && searchInput.value.trim()) updateSearch(); });
  // on a phone the search takes the whole bar while it is in use
  searchInput.addEventListener('focus', () => header.classList.add('searching'));
  searchInput.addEventListener('blur', () => setTimeout(() => {
    if (document.activeElement !== searchInput) header.classList.remove('searching');
  }, 250));
  searchInput.addEventListener('keydown', e => {
    const items = [...searchPanel.querySelectorAll('.sp-item')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return;
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((it, i) => it.classList.toggle('active', i === active));
      items[active].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      const it = items[active >= 0 ? active : 0];
      if (it) { e.preventDefault(); go(it.getAttribute('href')); }
    } else if (e.key === 'Escape') {
      closeSearch();
      searchInput.blur();
    }
  });
  searchPanel.addEventListener('click', e => {
    const a = e.target.closest('a');
    if (a) { e.preventDefault(); go(a.getAttribute('href')); }
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.search')) closeSearch();
    // a link to the place already in the address bar does not fire hashchange
    const a = e.target.closest('a[href^="#/"]');
    if (a && !a.closest('.search') && a.getAttribute('href') === location.hash) { e.preventDefault(); route(); }
  });

  /* ---------- routing and start */

  function route() {
    if (!catalog) return;
    closeSearch();
    let parts;
    try {
      parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    } catch (_) {
      return showNotFound();
    }
    if (!parts.length) return showHome();
    if (parts[0] === 'products') {
      if (parts.length === 1) return showProducts(null);
      const n = Number(parts[1]);
      if (parts.length > 2 || !Number.isInteger(n) || n < 1 || n > products.products.length) return showNotFound();
      return showProducts(n);
    }
    if (parts[0] !== 'defense' || parts.length > 3) return showNotFound();
    if (parts.length === 1) return showDefense(null);
    const subject = subjects.find(s => s.id === parts[1]);
    if (!subject) return showNotFound();
    if (parts.length === 2) return showDefense(`h-${subject.id}`);
    const n = Number(parts[2]);
    if (!Number.isInteger(n) || n < 1 || n > subject.questions.length) return showNotFound();
    return showDefense(`q-${subject.id}-${n}`);
  }

  const measureHeader = () => document.documentElement.style.setProperty('--header-h', header.offsetHeight + 'px');
  window.addEventListener('resize', measureHeader);
  window.addEventListener('hashchange', route);
  measureHeader();

  const get = (url, as) => fetch(url, { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw new Error(String(r.status)); return r[as](); });
  Promise.all([get('content/catalog.json', 'json'), get('content/questions.html', 'text'), get('content/products.json', 'json')])
    .then(([data, questions, productData]) => {
      catalog = data;
      subjects = readQuestions(questions);
      products = productData;
      indexQuestions();
      indexProducts();
      document.querySelector('.brand-text').textContent = catalog.site.title;
      route();
    })
    .catch(() => {
      app.innerHTML = '<p class="error">לא הצלחתי לטעון את האתר. כדאי לבדוק את החיבור לאינטרנט ולרענן את הדף.</p>';
    });
})();
