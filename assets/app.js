/* הפרויקט שלנו: the whole site in one script, built on the study site at asafkiri.github.io/english.
   content/catalog.json holds the site's name, the stage the project is at and the drawings;
   content/questions.html holds the questions an examiner may ask, by subject (see README.md);
   content/ready.html holds the pages ready for submission: the partners' final documents, written again in the site;
   content/products.json holds the product data, a folder of reference data from the partners' product booklet.
   The site has no lessons: only the questions with their short answers, the ready pages, the product data and the drawings.
   Addresses: #/ home, #/defense every question on one page,
   #/defense/<subject> and #/defense/<subject>/<n> the same page at a subject or at one question,
   #/ready the ready pages, #/ready/<page> one of them, and #/ready/<page>/<n> the same page at its part n,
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
  let docs = [];          // the ready pages: [{id, title, subject, meta, summary, html, parts: [{title, text}]}]
  let pieces = [];        // every part of every ready page, folded for search
  let products = null;    // {title, booklet, products: [{kind, model, codes, qty, unit, feed, check, notes, spec, final, source}]}
  let items = [];         // every product, folded for search
  let onPage = null;      // "defense", "products" or "ready/<page>" while that page is on screen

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
  // belongs to the sentence (the comma in "A-01, גרסה"), and so does a sign standing alone at an edge
  // ("לאורך × 7 שורות", "= 84 גופים"), and a bracket whose pair is outside the run.
  const LTR_RUN = /[^\s֐-׿]+(?:\s+[^\s֐-׿]+)*/g;
  const HEBREW = /[א-ת]/;
  const LIST_BREAK = /[,;]\s+(?=[^\s,;]*\d)/g;
  const EDGE = /[.,;:!?·|/—–…]/;
  const SIGN_FIRST = /^[×=≈+−⇒]+(?=\s)/, SIGN_LAST = /(?<=\s)[×=≈+−⇒]+$/;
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
      let sign;
      if (/\s/.test(first) || EDGE.test(first) || CLOSE.includes(first) || unpaired(part, first)) start++;
      else if (/\s/.test(last) || EDGE.test(last) || OPEN.includes(last) || unpaired(part, last)) end--;
      else if ((sign = SIGN_FIRST.exec(part))) start += sign[0].length;
      else if ((sign = SIGN_LAST.exec(part))) end -= sign[0].length;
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
    alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.2M12 16.8v.2"/>',
    back: '<path d="M9 5l7 7-7 7"/>',
    file: '<path d="M6 3.5h8.5l3.5 3.5v13.5H6z"/><path d="M14.5 3.5V7H18M9 11.5h6M9 15h6M9 18.5h4"/>'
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

  /* ---------- the questions, by subject, and the ready pages */

  // the words of a part of a page, without its formulas and drawings, for search; drop: more to leave out
  function words(el, drop) {
    if (!el) return '';
    const copy = el.cloneNode(true);
    copy.querySelectorAll(`.tex, .tex-block, svg${drop ? ', ' + drop : ''}`).forEach(n => n.remove());
    copy.querySelectorAll('p, li, h3, th, td, figcaption').forEach(n => n.after(' '));
    return copy.textContent.replace(/\s+/g, ' ').trim();
  }

  // content/questions.html: each <section id data-title> is a subject, with its questions in <ol class="self-qs">
  function readQuestions(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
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

  // content/ready.html: each <article id data-title data-subject data-summary> is a page, and each <section> in it a part
  function readReady(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return [...doc.querySelectorAll('article[id][data-title]')].map(article => ({
      id: article.id,
      title: article.dataset.title,
      subject: article.dataset.subject || '',
      meta: (article.dataset.meta || '').split(' · ').filter(Boolean),
      summary: article.dataset.summary || '',
      html: article.innerHTML,
      parts: [...article.querySelectorAll(':scope > section')].map(section => {
        const h2 = section.querySelector(':scope > h2');
        return {
          title: h2 ? (h2.querySelector('.sec-title') || h2).textContent.replace(/\s+/g, ' ').trim() : '',
          text: words(section, ':scope > h2')
        };
      })
    }));
  }

  // "א", "א וב", "א, ב וג": a list in Hebrew
  function listHe(list) {
    if (list.length < 2) return list[0] || '';
    const last = list[list.length - 1];
    return `${list.slice(0, -1).join(', ')} ${/^[א-ת]/.test(last) ? 'ו' : 'ו־'}${last}`;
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
    const readySubjects = [...new Set(docs.map(d => d.subject))];
    app.innerHTML = `
      <header class="home-hero">
        <p class="hero-hello">${greeting()}</p>
        <h1 tabindex="-1">${esc(site.title)}</h1>
        <p class="hero-owner">${esc(site.subtitle)}</p>
        <span class="hero-emblem" aria-hidden="true">${icon('building')}</span>
        <ul class="hero-stats">
          <li><b>${total}</b> ${total === 1 ? 'שאלה' : 'שאלות'} להגנה</li>
          ${docs.length ? `<li><b>${docs.length}</b> ${docs.length === 1 ? 'דף מוכן' : 'דפים מוכנים'} להגשה</li>` : ''}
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
            ${docs.length ? folderTile('#/ready', 'blue', icon('file'), 'מוכן להגשה', listHe(readySubjects),
              `${count(docs.length, 'דף אחד', 'דפים')} עם הטבלאות, החישובים והשרטוטים`) : ''}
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

  // the ready pages, by subject
  function showReady() {
    onPage = null;
    setTitle('מוכן להגשה');
    setChrome('other', { href: '#/', label: 'חזרה לדף הבית' });
    const groups = [];
    docs.forEach((d, i) => {
      let g = groups.find(x => x.subject === d.subject);
      if (!g) groups.push(g = { subject: d.subject, list: [] });
      g.list.push({ d, n: i + 1 });
    });
    const chips = d => d.meta.length ? `<span class="chips">${d.meta.map(m => `<span class="chip">${esc(m)}</span>`).join('')}</span>` : '';
    app.innerHTML = `
      <header class="page-head topic-head" style="--accent: var(--blue)">
        <span class="topic-icon" aria-hidden="true">${icon('file')}</span>
        <div>
          <h1 tabindex="-1">מוכן להגשה</h1>
          <p class="muted">${count(docs.length, 'דף אחד', 'דפים')} · המסמכים הסופיים, כתובים בתוך האתר</p>
        </div>
      </header>
      <p class="defense-intro">המסמכים שכבר סופיים להגשה, עם הטבלאות, החישובים והשרטוטים שבהם. כשמסמך נוסף יהיה סופי, הוא יצטרף לכאן.</p>
      ${groups.map(g => `
        <h2 class="list-title">${esc(g.subject)}</h2>
        <ol class="lesson-list">${g.list.map(({ d, n }) => `
          <li><a class="card lesson-card ready-card" href="#/ready/${esc(d.id)}">
            <span class="lesson-num">${n}</span>
            <span class="lesson-info">
              <span class="lesson-title">${esc(d.title)}</span>
              ${chips(d)}
              <span class="lesson-summary">${esc(d.summary)}</span>
            </span>
          </a></li>`).join('')}
        </ol>`).join('')}`;
    isolateNumbers(app);
    window.scrollTo(0, 0);
  }

  // one ready page; n: its part to show, or nothing for the top of the page
  function showDoc(d, n) {
    setTitle(d.title);
    const place = n ? `s-${n}` : null;
    if (onPage === `ready/${d.id}` && document.getElementById('doc-top')) { goToPlace(place); return; }
    onPage = `ready/${d.id}`;
    setChrome('other', { href: '#/ready', label: 'חזרה לדפים המוכנים' });
    const i = docs.indexOf(d), prev = docs[i - 1], next = docs[i + 1];
    app.innerHTML = `
      <header class="lesson-head" id="doc-top">
        <div class="lesson-kicker"><a href="#/ready">מוכן להגשה</a> · ${esc(d.subject)}</div>
        <h1 tabindex="-1">${esc(d.title)}</h1>
        ${d.meta.length ? `<div class="chips head-chips">${d.meta.map(m => `<span class="chip">${esc(m)}</span>`).join('')}</div>` : ''}
      </header>
      <div class="lesson-body ready-doc">${d.html}</div>
      <nav class="lesson-nav" aria-label="דפים מוכנים נוספים">
        ${prev ? `<a class="card nav-card prev" href="#/ready/${esc(prev.id)}">
          <span class="nc-dir">${icon('back')}הדף הקודם</span><span class="nc-title">${esc(prev.title)}</span></a>` : ''}
        ${next ? `<a class="card nav-card next" href="#/ready/${esc(next.id)}">
          <span class="nc-dir">הדף הבא${icon('forward')}</span><span class="nc-title">${esc(next.title)}</span></a>` : ''}
      </nav>
      <p class="to-list"><a href="#/ready">לכל הדפים המוכנים</a></p>`;
    app.querySelectorAll('.ready-doc > section').forEach((s, k) => { s.id = `s-${k + 1}`; });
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
      <p class="muted">ייתכן שהקישור השתנה. השאלות, הדפים המוכנים ונתוני המוצרים מחכים בדף הבית.</p>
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
  // each search gives {href, term, snippet, where}, where term, snippet and where are HTML
  // questions that say it come first, then questions whose answer says it
  function searchQuestions(q) {
    const inAsk = [], inAnswer = [];
    for (const e of entries) {
      const found = (term, snippet) => ({ href: `#/defense/${esc(e.s.id)}/${e.n}`, term, snippet, where: `${esc(e.s.title)} · שאלה ${e.n}` });
      const a = findIn(e.askFolded, q);
      if (a) { inAsk.push(found(marked(e.ask, a, false), '')); continue; }
      const b = findIn(e.answerFolded, q);
      if (b) inAnswer.push(found(esc(e.ask), marked(e.answer, b, true)));
    }
    return inAsk.concat(inAnswer);
  }
  // the ready pages: a page by its title, then a part by its title, then a part by its words
  function indexReady() {
    docs.forEach(d => { d.titleFolded = normalize(d.title); });
    pieces = docs.flatMap(d => d.parts.map((p, k) => ({
      d, n: k + 1, title: p.title, body: p.text, titleFolded: normalize(p.title), bodyFolded: normalize(p.text)
    })));
  }
  function searchReady(q) {
    const pages = [], inTitle = [], inBody = [];
    for (const d of docs) {
      const a = findIn(d.titleFolded, q);
      if (a) pages.push({ href: `#/ready/${esc(d.id)}`, term: marked(d.title, a, false), snippet: '', where: esc(d.subject) });
    }
    for (const e of pieces) {
      const found = (term, snippet) => ({ href: `#/ready/${esc(e.d.id)}/${e.n}`, term, snippet, where: esc(e.d.title) });
      const a = findIn(e.titleFolded, q);
      if (a) { inTitle.push(found(marked(e.title, a, false), '')); continue; }
      const b = findIn(e.bodyFolded, q);
      if (b) inBody.push(found(esc(e.title), marked(e.body, b, true)));
    }
    return pages.concat(inTitle, inBody);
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
      const codes = `${esc(e.p.codes.slice(0, 3).join(', '))}${e.p.codes.length > 3 ? ', …' : ''}`;
      const found = (term, snippet) => ({ href: `#/products/${e.n}`, term, snippet, where: `מוצר ${e.n} · <bdi dir="ltr">${codes}</bdi>` });
      const a = findIn(e.headFolded, q);
      if (a) { inHead.push(found(marked(e.head, a, e.head.length > 90), '')); continue; }
      const b = findIn(e.bodyFolded, q);
      if (b) inBody.push(found(esc(`${e.p.kind} · ${e.p.model}`), marked(e.body, b, true)));
    }
    return inHead.concat(inBody);
  }

  let active = -1;
  function updateSearch() {
    const raw = searchInput.value;
    const q = norm(raw);
    if (q.length < 2) { closeSearch(); return; }
    const groups = [
      { label: 'שאלות', found: searchQuestions(q) },
      { label: 'מוכן להגשה', found: searchReady(q) },
      { label: products.title, found: searchProducts(q) }
    ];
    // eight results at most, given out in turn, so that every folder with a result shows some
    const shown = groups.map(() => 0);
    for (let left = 8, gave = true; left > 0 && gave;) {
      gave = false;
      groups.forEach((g, i) => { if (left > 0 && shown[i] < g.found.length) { shown[i]++; left--; gave = true; } });
    }
    const item = ({ href, term, snippet, where }) => `<a class="sp-item" role="option" href="${href}">
          <span class="sp-term">${term}</span>${snippet ? `<span class="sp-snippet">${snippet}</span>` : ''}
          <span class="sp-where">${where}</span></a>`;
    searchPanel.innerHTML = shown.some(Boolean)
      ? groups.map((g, i) => shown[i] ? `<div class="sp-group">${esc(g.label)}</div>${g.found.slice(0, shown[i]).map(item).join('')}` : '').join('')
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
    if (parts[0] === 'ready') {
      if (parts.length === 1) return showReady();
      const d = docs.find(x => x.id === parts[1]);
      if (!d || parts.length > 3) return showNotFound();
      if (parts.length === 2) return showDoc(d, null);
      const n = Number(parts[2]);
      if (!Number.isInteger(n) || n < 1 || n > d.parts.length) return showNotFound();
      return showDoc(d, n);
    }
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
  Promise.all([get('content/catalog.json', 'json'), get('content/questions.html', 'text'),
    get('content/ready.html', 'text'), get('content/products.json', 'json')])
    .then(([data, questions, ready, productData]) => {
      catalog = data;
      subjects = readQuestions(questions);
      docs = readReady(ready);
      products = productData;
      indexQuestions();
      indexReady();
      indexProducts();
      document.querySelector('.brand-text').textContent = catalog.site.title;
      route();
    })
    .catch(() => {
      app.innerHTML = '<p class="error">לא הצלחתי לטעון את האתר. כדאי לבדוק את החיבור לאינטרנט ולרענן את הדף.</p>';
    });
})();
