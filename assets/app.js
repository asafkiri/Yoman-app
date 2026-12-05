/* הפרויקט שלנו: the whole site in one script, built on the study site at asafkiri.github.io/english.
   content/catalog.json holds the site's name, the stage the project is at and the drawings;
   content/questions.html holds the questions an examiner may ask, by subject (see README.md);
   content/documents.json holds the document folders, by subject: each document page by page, as in the partners' file,
   drawn as SVG in content/documents/<document>-<n>.svg (tools/sheets/build.py draws them);
   content/products.json holds the product data, a folder of reference data from the partners' product booklet, each item
   with its picture from the booklet (content/products/) and a link to its page at the maker.
   The site has no lessons: only the questions with their short answers, the documents, the product data and the drawings.
   Addresses: #/ home, #/notes project follow-up, #/defense every question on one page,
   #/defense/<subject> and #/defense/<subject>/q<n> the same page at a subject or at one question,
   #/<folder> a folder, with a card for each of its documents, #/<folder>/<document> a document on a page of its own,
   and #/<folder>/<document>/<n> the same page at its page n,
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
  let folders = [];       // the document folders: [{id, title, about, color, icon, docs: [{id, title, meta, summary, pages: [{file, title, w, h, text}]}]}]
  let pages = [];         // every page of every document, folded for search
  let chapters = [];
  let products = null;    // {title, booklet, products: [{kind, model, codes, qty, unit, feed, check, notes, spec, final, source}]}
  let items = [];         // every product, folded for search
  let onPage = null;      // "defense", "products", "folder/<folder>" or "doc/<folder>/<document>" while that page is on screen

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
    checklist: '<rect x="4" y="4" width="16" height="18" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1" fill="var(--surface)"/><path d="m7 11 1.3 1.3L11 9m2 2h4M7 17l1.3 1.3L11 15m2 2h4"/>',
    forward: '<path d="M15 5l-7 7 7 7"/>',
    home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h4.5v-5.5h3V20H18V9.5"/>',
    calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4"/>',
    ruler: '<path d="M3.5 3.5v17h17z"/><path d="M7.5 11.5v5h5"/>',
    building: '<path d="M3.5 20.5h17M5.5 20.5V9l6.5-4.5L18.5 9v11.5"/><path d="M9.5 20.5v-5h5v5"/>',
    mic: '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3M8.5 20.5h7"/>',
    box: '<path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z"/><path d="M3.5 7.5 12 11.5l8.5-4M12 11.5v9"/>',
    alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.2M12 16.8v.2"/>',
    back: '<path d="M9 5l7 7-7 7"/>',
    file: '<path d="M6 3.5h8.5l3.5 3.5v13.5H6z"/><path d="M14.5 3.5V7H18M9 11.5h6M9 15h6M9 18.5h4"/>',
    bulb: '<path d="M9.5 17.5h5M10.5 20.5h3"/><path d="M12 3.5a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3.5z"/>',
    bolt: '<path d="M13.5 3 5.5 13.5h6l-1 7.5 8-10.5h-6z"/>',
    table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/>',
    plus: '<path d="M12 5.5v13M5.5 12h13"/>',
    minus: '<path d="M5.5 12h13"/>',
    download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 15.5v4h15v-4"/>',
    printer: '<path d="M7 9V4h10v5"/><rect x="3.5" y="9" width="17" height="8" rx="2"/><path d="M7 14h10v6H7z"/>',
    external: '<path d="M13.5 4.5h6v6M19.5 4.5 11 13"/><path d="M17.5 14v5.5h-13v-13H10"/>'
  };
  const icon = (name, cls) => `<svg class="ico${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;

  /* ---------- the bar at the top: back, search, home */

  // page: "home" or "other"; back: {href, label}, or nothing on the home page
  function setChrome(page, back) {
    document.body.dataset.page = page;
    if (page !== 'docs' && pageWatch) { pageWatch.disconnect(); pageWatch = null; }
    if (page !== 'docs') printSheet(null);
    backBtn.hidden = !back;
    if (back) {
      backBtn.setAttribute('href', back.href);
      backBtn.setAttribute('aria-label', back.label);
      backBtn.title = back.label;
    }
    homeBtn.hidden = page === 'home';
  }

  /* ---------- the questions, by subject */

  // Keep numbers searchable when a calculation moves out of the prose.
  // Omit TeX commands, drawings and labels from the search excerpts.
  function words(el, drop) {
    if (!el) return '';
    const copy = el.cloneNode(true);
    copy.querySelectorAll(`svg${drop ? ', ' + drop : ''}`).forEach(n => n.remove());
    copy.querySelectorAll('.tex, .tex-block').forEach(n => {
      const values = n.textContent.match(/\d+(?:\.\d+)?/g);
      n.replaceWith(values ? ' ' + values.join(' · ') + ' ' : '');
    });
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
          highlighted: !!li.querySelector(':scope > p > .defense-star'),
          ask: words(li.querySelector(':scope > p'), '.defense-star'),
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
    const docCount = folders.reduce((sum, f) => sum + f.docs.length, 0);
    app.innerHTML = `
      <header class="home-hero">
        <p class="hero-hello">${greeting()}</p>
        <h1 tabindex="-1">${esc(site.title)}</h1>
        <p class="hero-owner">${esc(site.subtitle)}</p>
        <span class="hero-emblem" aria-hidden="true">${icon('building')}</span>
        <ul class="hero-stats">
          ${docCount ? `<li><b>${docCount}</b> ${docCount === 1 ? 'מסמך' : 'מסמכים'} בתיקיות</li>` : ''}
          ${drawings.length ? `<li><b>${drawings.length}</b> ${drawings.length === 1 ? 'שרטוט' : 'שרטוטים'}</li>` : ''}
          <li><b>${total}</b> ${total === 1 ? 'שאלה' : 'שאלות'} להגנה</li>
          <li><b>${kinds}</b> ${kinds === 1 ? 'מוצר' : 'מוצרים'} בנתוני העזר</li>
        </ul>
      </header>
      ${site.stage ? `<p class="project-stage">${icon('calendar')}<span><b>השלב עכשיו:</b> ${esc(site.stage)}</span></p>` : ''}
      <div class="home-groups">
        <section aria-labelledby="folders-heading">
          <h2 id="folders-heading">מסמכי הפרויקט</h2>
          <div class="folder-grid">
            ${folderTile('#/book', 'blue', icon('file'), 'Word · PDF', 'ספר הפרויקט', 'הספר המלא, פרקים נפרדים ועמוד שער אישי')}
            ${folders.map(f => folderTile(`#/${f.id}`, f.color, icon(ICONS[f.icon] ? f.icon : 'file'), f.title, f.about,
              `${count(f.docs.length, 'מסמך אחד', 'מסמכים')} · ${count(pageCount(f), 'עמוד אחד', 'עמודים')}`)).join('')}
          </div>
        </section>
        ${drawings.length ? `<section aria-labelledby="drawings-heading">
          <h2 id="drawings-heading">שרטוטים</h2>
          <div class="folder-grid">
            ${drawings.map(d => folderTile(d.file, d.color || 'amber', icon('ruler'), 'שרטוט', `${d.sheet} · ${d.title}`, d.detail)).join('')}
          </div>
        </section>` : ''}
        <section class="home-apart" aria-labelledby="prep-heading">
          <h2 id="prep-heading">הכנה להגנה, נתוני עזר ומעקב</h2>
          <div class="folder-grid">
            ${folderTile('#/notes', 'amber', icon('checklist'), 'מעקב אחר שינויים', 'הערות ומשימות', 'רשימה משותפת שמסתנכרנת בין מכשירים')}
            ${folderTile('#/defense', 'purple', icon('mic'), 'שאלות להגנה', 'תרגול להגנה על הפרויקט',
              `${count(total, 'שאלה אחת', 'שאלות')} עם תשובות, ${subjects.length === 1 ? 'בנושא אחד' : `ב־${subjects.length} נושאים`}`)}
            ${folderTile('#/products', 'teal', icon('box'), 'נתוני עזר', products.title,
              `${count(kinds, 'מוצר אחד', 'מוצרים')}: תמונה, כמות, הספק, נתוני היצרן וקישור למוצר`)}
          </div>
        </section>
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
    setTitle('תרגול להגנה על הפרויקט');
    // a move inside the page keeps the answers that are open
    if (onPage === 'defense' && document.getElementById('defense-top')) { goToPlace(place); return; }
    onPage = 'defense';
    setChrome('other', { href: '#/', label: 'חזרה לדף הבית' });
    const total = subjects.reduce((sum, s) => sum + s.questions.length, 0);
    // The lecturer mentioned topics. Only mark the corresponding prompts, not our follow-ups.
    const highlights = subjects.flatMap(s => s.questions.flatMap((q, i) => q.highlighted
      ? [`<a href="#/defense/${esc(s.id)}/q${i + 1}">${esc(q.ask)}</a>`] : []));
    const where = subjects.length === 1 ? 'בנושא אחד' : `ב־${subjects.length} נושאים`;
    app.innerHTML = `
      <header class="page-head topic-head" id="defense-top" style="--accent: var(--purple)">
        <span class="topic-icon" aria-hidden="true">${icon('mic')}</span>
        <div>
          <h1 tabindex="-1">תרגול להגנה על הפרויקט</h1>
          <p class="muted">${count(total, 'שאלה אחת', 'שאלות')} ${where} · עונים בקול, ורק אחר כך פותחים את התשובה</p>
        </div>
      </header>
      <p class="defense-intro">לפי <a href="https://www.gov.il/BlobFolder/dynamiccollectorresultitem/protecting-final-project/he/11-4-52.pdf#page=6" target="_blank" rel="noopener">נוהל ההגנה של מה״ט</a>, כל שותף נבחן בנפרד. אחרי הצגה של עשר דקות, הבוחנים החיצוניים שואלים על העבודה. כל שותף צריך להסביר את חלקו ולהכיר את הפרויקט כולו. הוועדה רשאית לשאול גם על חומר לימוד שקשור לתכנון.</p>
      <p class="defense-intro">אלה שאלות תרגול לפי התכנון שלנו. השאלות בפועל תלויות בבוחנים. בתחילת כל תשובה הדגשנו מה אפשר לומר בעל פה. בהמשך הסברנו איך הגענו לתשובה.</p>
      ${highlights.length ? `<nav class="defense-priority" id="defense-priority" aria-labelledby="priority-heading">
        <h2 id="priority-heading"><span class="defense-star" aria-hidden="true">★</span> נושאים שהמרצה הזכיר</h2>
        ${highlights.join('')}
      </nav>` : ''}
      <nav class="defense-nav" aria-label="מעבר לנושא לתרגול">
        ${subjects.map(s => `<a href="#/defense/${esc(s.id)}">${esc(s.title)}</a>`).join('')}
      </nav>
      ${subjects.map((s, i) => `
        <section class="defense-group" aria-labelledby="h-${esc(s.id)}">
          <h2 id="h-${esc(s.id)}"><span class="lesson-num">${i + 1}</span>${esc(s.title)}</h2>
          <ol class="self-qs">${s.questions.map((q, k) => `<li id="q-${esc(s.id)}-${k + 1}">${q.html}</li>`).join('')}</ol>
          ${s.sources}
          <a class="defense-back" href="#/defense">חזרה לנושאי התרגול</a>
        </section>`).join('')}`;
    renderMath(app);
    isolateNumbers(app);
    goToPlace(place);
  }

  // Only the folder itself is searchable site-wide. Note text stays in the local view.
  function showNotes() {
    onPage = 'notes';
    setTitle('הערות ומשימות');
    setChrome('other', { href: '#/', label: 'חזרה לדף הבית' });
    const badge = icon('checklist');
    NotesEntry.show(app, () => ProjectNotes.show(app, badge), badge);
    window.scrollTo(0, 0);
  }

  /* ---------- the document folders: each document on a page of its own, page by page, as in the partners' file */

  const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3, 4];
  const MOST = 1.5;            // pixels a point at most when the page fits the screen: an A4 page is up to 893px wide
  let zoom = 1;                // times the width that fits
  let zoomDoc = null;          // the document the zoom was set in; another document starts fitted
  let pageWatch = null;        // loads the pages that come near the screen
  const sheets = new Map();    // file name: the promise of its SVG

  // Every page stands on an A4 sheet, portrait or landscape as in the file: on the screen, in print and in a saved
  // picture. A page of another size is scaled to the sheet and nothing else changes (the power table's file is A3).
  const A4 = [595.28, 841.89];   // points
  const PAPERS = { A0: [2383.94, 3370.39], A1: [1683.78, 2383.94], A2: [1190.55, 1683.78], A3: [841.89, 1190.55], A4, A5: [419.53, 595.28] };
  const wide = p => p.w > p.h;
  const sheetOf = p => (wide(p) ? { w: A4[1], h: A4[0] } : { w: A4[0], h: A4[1] });
  const mm = pt => Math.round(pt / 72 * 25.4);
  // the paper of the file itself: "A3", or its size in millimetres
  function paperOf(p) {
    const short = Math.min(p.w, p.h), long = Math.max(p.w, p.h);
    return Object.keys(PAPERS).find(k => Math.abs(PAPERS[k][0] - short) < 2 && Math.abs(PAPERS[k][1] - long) < 2) || `${mm(p.w)}×${mm(p.h)} מ״מ`;
  }
  const sheetName = d => (d.pages.every(p => wide(p) === wide(d.pages[0])) ? `A4 ${wide(d.pages[0]) ? 'לרוחב' : 'לאורך'}` : 'A4');

  const pageCount = f => f.docs.reduce((sum, d) => sum + d.pages.length, 0);
  const pageLabel = (d, p, n) => `${d.title}, עמוד ${n} מתוך ${d.pages.length}${p.title ? `: ${p.title}` : ''}`;
  const docLink = (f, d, n) => `#/${esc(f.id)}/${esc(d.id)}${n ? '/' + n : ''}`;
  const docChips = d => [...d.meta, sheetName(d), count(d.pages.length, 'עמוד אחד', 'עמודים')].map(m => `<span class="chip">${esc(m)}</span>`).join('');
  const docNum = (f, i) => `מסמך ${i + 1} מתוך ${f.docs.length}`;

  // pages in a row with one title make one link: "עמ׳ 1–5 טבלה 3.1"
  function pageGroups(d) {
    const groups = [];
    d.pages.forEach((p, k) => {
      const last = groups[groups.length - 1];
      if (last && last.title === p.title) last.to = k + 1;
      else groups.push({ title: p.title, from: k + 1, to: k + 1 });
    });
    return groups.filter(g => g.title);
  }

  // a folder: a card for each document, with its first page, that opens the document on a page of its own
  function showFolder(f) {
    onPage = `folder/${f.id}`;
    setTitle(f.title);
    setChrome('other', { href: '#/', label: 'חזרה לדף הבית' });
    app.innerHTML = `
      <header class="page-head topic-head" id="folder-top" style="--accent: var(--${esc(f.color)})">
        <span class="topic-icon" aria-hidden="true">${icon(ICONS[f.icon] ? f.icon : 'file')}</span>
        <div>
          <h1 tabindex="-1">${esc(f.title)}</h1>
          <p class="muted">${count(f.docs.length, 'מסמך אחד', 'מסמכים')} · ${count(pageCount(f), 'עמוד אחד', 'עמודים')}</p>
        </div>
      </header>
      <ol class="doc-list" style="--doc-ink: var(--${esc(f.color)}); --doc-tint: var(--${esc(f.color)}-bg)">${f.docs.map((d, i) => `
        <li><a class="card doc-card" href="${docLink(f, d)}">
          <span class="doc-thumb" aria-hidden="true"><span class="thumb-paper" data-file="${esc(d.pages[0].file)}" style="aspect-ratio: ${sheetOf(d.pages[0]).w} / ${sheetOf(d.pages[0]).h}"></span></span>
          <span class="doc-card-text">
            ${f.docs.length > 1 ? `<small class="doc-card-num">${docNum(f, i)}</small>` : ''}
            <strong class="doc-card-title">${esc(d.title)}</strong>
            <span class="chips">${docChips(d)}</span>
            <span class="doc-card-summary">${esc(d.summary)}</span>
          </span>
          ${icon('forward', 'doc-card-arrow')}
        </a></li>`).join('')}
      </ol>`;
    isolateNumbers(app);
    app.querySelectorAll('.thumb-paper').forEach(drawPage);
    window.scrollTo(0, 0);
  }

  // a document on a page of its own: its head, its pages, and the documents before and after it in the folder;
  // place: the id to show, or nothing for the top of the page
  function showDocument(f, d, place) {
    setTitle(d.title);
    if (onPage === `doc/${f.id}/${d.id}` && document.getElementById('doc-top')) { goToPlace(place); return; }
    onPage = `doc/${f.id}/${d.id}`;
    if (zoomDoc !== d.id) zoom = 1;
    zoomDoc = d.id;
    setChrome('docs', { href: `#/${esc(f.id)}`, label: `חזרה לתיקייה ${f.title}` });
    const i = f.docs.indexOf(d), prev = f.docs[i - 1], next = f.docs[i + 1];
    const groups = d.pages.length > 1 ? pageGroups(d) : [];
    const N = d.pages.length, other = d.pages.filter(p => paperOf(p) !== 'A4');
    const papers = [...new Set(other.map(p => `${paperOf(p)} (${mm(p.w)}×${mm(p.h)} מ״מ)`))];
    app.innerHTML = `
      <header class="lesson-head doc-head doc-narrow" id="doc-top">
        <p class="lesson-kicker"><a href="#/${esc(f.id)}">${esc(f.title)}</a>${f.docs.length > 1 ? ` · ${docNum(f, i)}` : ''}</p>
        <h1 tabindex="-1">${esc(d.title)}</h1>
        <p class="chips head-chips">${docChips(d)}</p>
      </header>
      <div class="doc-narrow doc-intro">
        <p class="doc-summary">${esc(d.summary)}</p>
        ${groups.length ? `<ul class="page-links">${groups.map(g => `
          <li><a href="${docLink(f, d, g.from)}"><span class="pl-num">${g.from === g.to ? `עמ׳ ${g.from}` : `עמ׳ ${g.from}–${g.to}`}</span>${esc(g.title)}</a></li>`).join('')}
        </ul>` : ''}
        ${papers.length ? `<p class="doc-note">${icon('alert')}<span>בקובץ ${N === 1 ? 'העמוד' : 'העמודים'} בגודל ${papers.map(esc).join(', ')}. כאן, בהדפסה ובתמונות ${N === 1 ? 'הוא מוקטן' : 'הם מוקטנים'} לדף ${sheetName(d)}, בלי שום שינוי בתוכן.</span></p>` : ''}
        ${d.id === 'table' ? '<p class="doc-note">בעמודים 1–5 לחצו על שם הדגם בעמודת ״יצרן ודגם״ כדי לפתוח את דף המוצר, הסדרה או המשווק. אפשר גם לפתוח את רשימת הקישורים מתחת לכל עמוד.</p>' : ''}
        <div class="doc-actions">
          <button type="button" class="btn" data-act="print">${icon('printer')}<span class="btn-text">הדפסה על A4</span></button>
          <button type="button" class="btn ghost" data-act="save" data-pages="all">${icon('download')}<span class="btn-text">${N > 1 ? `שמירת ${N} העמודים כתמונות A4` : 'שמירה כתמונת A4'}</span></button>
        </div>
      </div>
      <div class="doc-tools" role="toolbar" aria-label="תצוגת העמודים">
        <p class="doc-where"><span class="dw-doc"></span><span class="dw-page"></span></p>
        <div class="zoom">
          <button type="button" class="icon-btn" data-zoom="out" aria-label="הקטנה" title="הקטנה">${icon('minus')}</button>
          <button type="button" class="zoom-level" data-zoom="fit" aria-label="התאמה לרוחב המסך" title="התאמה לרוחב המסך">100%</button>
          <button type="button" class="icon-btn" data-zoom="in" aria-label="הגדלה" title="הגדלה">${icon('plus')}</button>
        </div>
      </div>
      <div class="doc-pages">${d.pages.map((p, k) => `
        <figure class="doc-page ${wide(p) ? 'landscape' : 'portrait'}" id="p-${esc(d.id)}-${k + 1}" data-doc="${esc(d.title)}" data-page="עמוד ${k + 1} מתוך ${N}">
          <figcaption><span>עמוד ${k + 1} מתוך ${N}${p.title ? ` · ${esc(p.title)}` : ''}</span>${N > 1 ? `
            <button type="button" class="save-page" data-act="save" data-pages="${k + 1}" aria-label="שמירת עמוד ${k + 1} כתמונת A4">${icon('download')}<span class="btn-text">שמירה כתמונה</span></button>` : ''}</figcaption>
          <div class="doc-paper" data-file="${esc(p.file)}" data-w="${sheetOf(p).w}" role="img" aria-label="${esc(pageLabel(d, p, k + 1))}" style="aspect-ratio: ${sheetOf(p).w} / ${sheetOf(p).h}"></div>
        </figure>`).join('')}
      </div>
      <p class="doc-end doc-narrow">סוף המסמך ״${esc(d.title)}״</p>
      ${prev || next ? `<nav class="lesson-nav doc-narrow" aria-label="המסמכים האחרים בתיקייה">
        ${prev ? `<a class="card nav-card prev" href="${docLink(f, prev)}"><span class="nc-dir">${icon('back')}המסמך הקודם</span><span class="nc-title">${esc(prev.title)}</span></a>` : ''}
        ${next ? `<a class="card nav-card next" href="${docLink(f, next)}"><span class="nc-dir">המסמך הבא${icon('forward')}</span><span class="nc-title">${esc(next.title)}</span></a>` : ''}
      </nav>` : ''}
      <p class="to-list doc-narrow"><a href="#/${esc(f.id)}">${f.docs.length > 1 ? `לכל המסמכים בתיקייה ״${esc(f.title)}״` : `לתיקייה ״${esc(f.title)}״`}</a></p>`;
    isolateNumbers(app);
    app.querySelector('.doc-tools').addEventListener('click', onZoom);
    for (const part of app.querySelectorAll('.doc-intro, .doc-pages')) part.addEventListener('click', e => onAct(e, d));
    printSheet(d);
    layoutPages();
    watchPages();
    goToPlace(place);
    showWhere();
    // the other pages follow soon, so that printing from the browser's own menu has them all
    const all = [...app.querySelectorAll('.doc-paper')];
    setTimeout(() => all.forEach(page => { if (page.isConnected) drawPage(page); }), 1500);
  }

  // every page as wide as the screen allows, up to MOST pixels a point, times the zoom
  function layoutPages() {
    app.querySelectorAll('.doc-pages').forEach(list => {
      const cs = getComputedStyle(list);
      const room = list.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      list.querySelectorAll('.doc-paper').forEach(page => {
        page.style.width = `${Math.floor(Math.min(room, Number(page.dataset.w) * MOST) * zoom)}px`;
      });
    });
    const level = app.querySelector('.zoom-level');
    if (!level) return;
    level.textContent = `${Math.round(zoom * 100)}%`;
    app.querySelector('[data-zoom="out"]').disabled = zoom === ZOOMS[0];
    app.querySelector('[data-zoom="in"]').disabled = zoom === ZOOMS[ZOOMS.length - 1];
  }

  // where the eye reads: a third of the way down the part of the screen under the bars
  function readingLine() {
    const tools = app.querySelector('.doc-tools');
    const top = header.offsetHeight + (tools ? tools.offsetHeight : 0);
    return top + (window.innerHeight - top) / 3;
  }

  // a change of size keeps in place the point of the page that is at the reading line
  function keepPlace(change) {
    const line = readingLine();
    const page = [...app.querySelectorAll('.doc-paper')].find(p => p.getBoundingClientRect().bottom > line);
    if (!page) { change(); return; }
    const list = page.closest('.doc-pages');
    let r = page.getBoundingClientRect(), box = list.getBoundingClientRect();
    const y = (line - r.top) / r.height, x = ((box.left + box.right) / 2 - r.left) / r.width;
    change();
    r = page.getBoundingClientRect();
    box = list.getBoundingClientRect();
    window.scrollBy(0, r.top + y * r.height - line);
    list.scrollLeft += r.left + x * r.width - (box.left + box.right) / 2;
  }

  function onZoom(e) {
    const b = e.target.closest('button[data-zoom]');
    if (!b) return;
    const i = ZOOMS.indexOf(zoom);
    const next = b.dataset.zoom === 'fit' ? 1 : ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + (b.dataset.zoom === 'in' ? 1 : -1)))];
    if (next === zoom) return;
    keepPlace(() => { zoom = next; layoutPages(); });
    showWhere();
  }

  // the bar says which document and page are at the reading line
  function showWhere() {
    const where = app.querySelector('.doc-where');
    if (!where) return;
    const line = readingLine();
    let at = null;
    for (const fig of app.querySelectorAll('.doc-page')) {
      if (fig.getBoundingClientRect().top > line) break;
      at = fig;
    }
    at = at || app.querySelector('.doc-page');
    if (!at) return;
    where.querySelector('.dw-doc').textContent = at.dataset.doc;
    where.querySelector('.dw-page').textContent = at.dataset.page;
  }

  // the pages are drawn when they come near the screen
  function watchPages() {
    if (pageWatch) pageWatch.disconnect();
    pageWatch = new IntersectionObserver(seen => {
      for (const e of seen) if (e.isIntersecting) { pageWatch.unobserve(e.target); drawPage(e.target); }
    }, { rootMargin: '1500px 0px' });
    app.querySelectorAll('.doc-paper').forEach(page => pageWatch.observe(page));
  }
  function sheetText(file) {
    if (!sheets.has(file)) {
      sheets.set(file, get(`content/documents/${encodeURIComponent(file)}`, 'text').catch(e => { sheets.delete(file); throw e; }));
    }
    return sheets.get(file);
  }
  // Keep the original sheet for export. HTML links scale with the displayed page;
  // the list below it provides larger touch targets when the sheet is zoomed out.
  function linkSheet(page) {
    if (!page.matches(".doc-paper")) return; // Folder thumbnails already link to the document.
    const links = sheetLinks(page.dataset.file, products.products);
    if (!links.length) return;
    const svg = page.querySelector('svg');
    const { width, height } = svg.viewBox.baseVal;
    page.setAttribute('role', 'group');
    const menu = document.createElement('details');
    menu.className = 'sheet-menu';
    menu.innerHTML = '<summary>קישורים בעמוד הזה</summary>';
    const seen = new Set();
    const words = [...svg.querySelectorAll('text')];
    for (const { code, label, href, x, y, w, h } of links) {
      const a = document.createElement('a');
      a.href = href;
      a.rel = 'noreferrer';
      a.className = 'sheet-hit';
      a.dataset.code = code;
      a.title = label;
      a.setAttribute('aria-label', label);
      Object.assign(a.style, {
        left: x / width * 100 + '%', top: y / height * 100 + '%',
        width: w / width * 100 + '%', height: h / height * 100 + '%'
      });
      page.append(a);
      for (const word of words) {
        const left = parseFloat(word.getAttribute('x')), baseline = parseFloat(word.getAttribute('y'));
        if (left >= x && left < x+w && baseline >= y && baseline < y+h) word.classList.add('linked-word');
      }
      if (seen.has(label)) continue;
      seen.add(label);
      const item = document.createElement('a');
      item.href = href;
      item.rel = 'noreferrer';
      item.dir = 'auto';
      item.textContent = label;
      menu.append(item);
    }
    page.after(menu);
  }

  // draws a page once; the promise settles when it is on the screen
  function drawPage(page) {
    if (!page.drawn) {
      page.drawn = sheetText(page.dataset.file)
        .then(svg => { if (page.isConnected) { page.innerHTML = svg; linkSheet(page); } })
        .catch(() => {
          page.drawn = null;
          if (page.isConnected) page.innerHTML = '<p class="doc-error">לא הצלחתי לטעון את העמוד. כדאי לבדוק את החיבור לאינטרנט ולרענן את הדף.</p>';
        });
    }
    return page.drawn;
  }

  /* ---------- print and save: each page on an A4 sheet */

  // the paper of the document's print: an A4 sheet a page, portrait or landscape like its first page (project.css, @media print)
  let pageRule = null;
  function printSheet(d) {
    if (!pageRule) { pageRule = document.createElement('style'); document.head.append(pageRule); }
    pageRule.textContent = d ? `@page { size: A4 ${wide(d.pages[0]) ? 'landscape' : 'portrait'}; margin: 0; }` : '';
  }
  window.addEventListener('beforeprint', () => app.querySelectorAll('.doc-paper').forEach(drawPage));

  function onAct(e, d) {
    const b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    if (b.dataset.act === 'print') printDocument(b);
    else savePages(b, d, b.dataset.pages === 'all' ? d.pages.map((_, k) => k + 1) : [Number(b.dataset.pages)]);
  }
  function label(b, text) {
    const span = b.querySelector('.btn-text');
    if (b.dataset.label === undefined) b.dataset.label = span.textContent;
    span.textContent = text === undefined ? b.dataset.label : text;
  }

  async function printDocument(b) {
    b.disabled = true;
    label(b, 'מכין להדפסה…');
    try {
      await Promise.all([...app.querySelectorAll('.doc-paper')].map(drawPage));
      await document.fonts.ready;
      window.print();
    } finally {
      b.disabled = false;
      label(b);
    }
  }

  // A picture of a page: the page's own SVG on an A4 sheet of 300 dots an inch (assets/pictures.js), with its fonts
  // inside it, since a picture cannot load fonts of its own
  const FACES = [['sheet-sans', 'Sheet Sans', 400, 'normal'], ['sheet-sans-bold', 'Sheet Sans', 700, 'normal'],
    ['sheet-sans-oblique', 'Sheet Sans', 400, 'italic'], ['sheet-grotesk', 'Sheet Grotesk', 400, 'normal'],
    ['sheet-grotesk-bold', 'Sheet Grotesk', 700, 'normal']];
  // the same as .paper text in project.css
  const PAPER_CSS = 'text{font-family:"Sheet Sans";font-weight:400;font-style:normal;direction:ltr;unicode-bidi:bidi-override;'
    + 'font-kerning:none;font-variant-ligatures:none}.b{font-weight:700}.i{font-style:italic}.h{font-family:"Sheet Grotesk"}'
    + '.hb{font-family:"Sheet Grotesk";font-weight:700}';
  const dataUrl = blob => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = fail; r.readAsDataURL(blob); });
  let pictureCss = null;
  function fontsInside() {
    if (!pictureCss) {
      pictureCss = Promise.all(FACES.map(([file, family, weight, style]) => get(`assets/fonts/${file}.woff2`, 'blob').then(dataUrl)
        .then(url => `@font-face{font-family:"${family}";font-weight:${weight};font-style:${style};src:url("${url}") format("woff2")}`)))
        .then(rules => rules.join('') + PAPER_CSS)
        .catch(e => { pictureCss = null; throw e; });
    }
    return pictureCss;
  }
  async function pagePicture(p) {
    const s = sheetOf(p);
    const W = Math.round(s.w / 72 * pictures.DPI), H = Math.round(s.h / 72 * pictures.DPI);
    const [svg, css] = await Promise.all([sheetText(p.file), fontsInside()]);
    return pictures.png(svg.replace(/^<svg /, `<svg width="${W}" height="${H}" `).replace(/^(<svg[^>]*>)/, `$1<style>${css}</style>`), W, H);
  }
  const pictureName = (d, n) => `${d.title.replace(/[\\/:*?"<>|]+/g, '-')}${d.pages.length > 1 ? ` - עמוד ${n}` : ''}.png`;

  function savePages(b, d, list) {
    pictures.save(b, async say => {
      const files = [];
      for (const n of list) {
        say(list.length > 1 ? `מכין תמונה ${files.length + 1} מתוך ${list.length}…` : 'מכין את התמונה…');
        files.push(new File([await pagePicture(d.pages[n - 1])], pictureName(d, n), { type: 'image/png' }));
      }
      return files;
    }, text => label(b, text));
  }

  let whereSoon = false, lastWidth = window.innerWidth;
  window.addEventListener('scroll', () => {
    if (whereSoon || !document.querySelector('.doc-tools')) return;
    whereSoon = true;
    requestAnimationFrame(() => { whereSoon = false; showWhere(); });
  }, { passive: true });
  window.addEventListener('resize', () => {
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    if (app.querySelector('.doc-pages')) keepPlace(layoutPages);
  });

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
      <p class="defense-intro">מתוך ״${esc(products.booklet)}״. הכמות וההספק ליחידה הם כפי שנרשמו בטבלת ההספקים A.7, וטבלת ההספקים עוד משתנה. ליד כל מוצר: התמונה שלו מהקובץ המלווה, עם הכיתוב שלה שם, נתוני היצרן, מה מסומן במפרט, מאיפה הנתון, וקישור לדף של המוצר באתר היצרן. בגופי התאורה כתוב גם מה נקבע בתכנון התאורה הסופי.</p>
      ${checks.length ? `<section class="product-checks" aria-labelledby="checks-heading">
        <h2 id="checks-heading">${icon('alert')}מה עוד צריך לבדוק</h2>
        <ul>${checks.map(({ p, n }) => `<li><a href="#/products/${n}">${n} · ${esc(p.kind)}</a>: ${CHECKS[p.check][0]}</li>`).join('')}</ul>
      </section>` : ''}
      <ol class="product-list">${list.map(productCard).join('')}</ol>`;
    isolateNumbers(app);
    openItem(place);
    goToPlace(place);
  }

  // where an item's link leads, and the language of the page when it is not English
  const PAGES = {
    model: 'לדף המוצר באתר היצרן',
    family: 'לדף הסדרה באתר היצרן',
    dealer: 'לדף המוצר אצל משווק'
  };
  const LANGS = { de: 'בגרמנית', nl: 'בהולנדית' };

  // an item: its name, its picture from the booklet, the numbers of the table, and the rest under them
  function productCard(p, i) {
    const n = i + 1;
    const destination = PAGES[p.page] + (p.lang ? ` (${LANGS[p.lang]})` : '');
    const productLink = body => p.url
      ? `<a href="${esc(p.url)}" rel="noreferrer" title="${esc(destination)}"${p.lang ? ` hreflang="${esc(p.lang)}"` : ''}>${body}</a>`
      : body;
    const link = p.url ? `<p class="product-link">${productLink(icon('external') + esc(destination))}</p>` : '';
    // The citation names a host and page number, not a URL for the original file.
    const source = productLink(esc(p.source) + (p.url ? ` · ${esc(destination)}` : ''));
    const search = 'https://www.google.com/search?q=' + encodeURIComponent(p.model + ' datasheet');
    return `<li class="card product" id="p-${n}">
      <div class="product-head">
        <span class="lesson-num">${n}</span>
        <div class="product-name">
          <h2>${esc(p.kind)}</h2>
          <p class="product-model">${productLink(`<bdi dir="ltr">${esc(p.model)}</bdi>`)}</p>
        </div>
      </div>
      <figure class="product-pic">
        ${productLink(`<span class="product-frame"><img src="content/products/${esc(p.image)}" alt="${esc(p.model)}" loading="lazy" decoding="async"></span>`)}
        <figcaption>${esc(p.caption)}</figcaption>
      </figure>
      <dl class="product-facts">
        <div><dt>כמות בטבלה</dt><dd>${p.qty}</dd></div>
        <div><dt>הספק ליחידה</dt><dd>${esc(p.unit)}</dd></div>
        <div><dt>הזנה</dt><dd>${esc(p.feed)}</dd></div>
      </dl>
      <div class="product-rest">
        <p class="chips product-codes" aria-label="קודים בטבלה">${p.codes.map(c => `<span class="chip"><bdi dir="ltr">${esc(c)}</bdi></span>`).join('')}</p>
        ${CHECKS[p.check] ? `<p class="product-check">${icon('alert')}<span>${CHECKS[p.check][1]}</span></p>` : ''}
        ${p.final ? `<p class="product-final">${esc(p.final)}</p>` : ''}
        ${link}
        <details class="product-more">
          <summary>נתוני היצרן והמקור</summary>
          <ul>${p.notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
          ${(p.spec || []).map(x => `<p class="product-spec"><b>מסומן במפרט:</b> ${esc(x)}</p>`).join('')}
          <p class="product-source">מקור: ${source}</p>
          <a class="product-search" href="${esc(search)}" rel="noreferrer">חיפוש מפרט הדגם ב־Google</a>
        </details>
      </div>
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
      <p class="muted">ייתכן שהקישור השתנה. השאלות, המסמכים ונתוני המוצרים מחכים בדף הבית.</p>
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
      s, n: k + 1, highlighted: q.highlighted, ask: q.ask, answer: q.answer, askFolded: normalize(q.ask), answerFolded: normalize(q.answer)
    })));
  }
  // each search gives {href, term, snippet, where}, where term, snippet and where are HTML
  // questions that say it come first, then questions whose answer says it
  function searchQuestions(q) {
    const inAsk = [], inAnswer = [];
    for (const e of entries) {
      const found = (term, snippet) => ({ href: `#/defense/${esc(e.s.id)}/q${e.n}`, term, snippet, where: `${e.highlighted ? '★ ' : ''}${esc(e.s.title)} · שאלה ${e.n}` });
      const a = findIn(e.askFolded, q);
      if (a) { inAsk.push(found(marked(e.ask, a, false), '')); continue; }
      const b = findIn(e.answerFolded, q);
      if (b) inAnswer.push(found(esc(e.ask), marked(e.answer, b, true)));
    }
    return inAsk.concat(inAnswer);
  }
  // the documents: a document by its title, then a page by its title, then a page by its words
  function indexDocuments() {
    pages = [];
    for (const f of folders) {
      for (const d of f.docs) {
        d.titleFolded = normalize(d.title);
        d.pages.forEach((p, k) => {
          const body = p.text.replace(/\n/g, ' · ');
          pages.push({ f, d, n: k + 1, title: p.title, body, titleFolded: normalize(p.title), bodyFolded: normalize(body) });
        });
      }
    }
  }
  function searchDocuments(q) {
    const inDoc = [], inTitle = [], inBody = [];
    for (const f of folders) {
      for (const d of f.docs) {
        const a = findIn(d.titleFolded, q);
        if (a) inDoc.push({ href: `#/${esc(f.id)}/${esc(d.id)}`, term: marked(d.title, a, false), snippet: '', where: esc(f.title) });
      }
    }
    for (const e of pages) {
      const found = (term, snippet) => ({ href: `#/${esc(e.f.id)}/${esc(e.d.id)}/${e.n}`, term, snippet, where: `${esc(e.d.title)} · עמוד ${e.n}` });
      // pages in a row with one title: the first of them
      const a = e.title && e.title !== (e.d.pages[e.n - 2] || {}).title && findIn(e.titleFolded, q);
      if (a) { inTitle.push(found(marked(e.title, a, false), '')); continue; }
      const b = findIn(e.bodyFolded, q);
      if (b) inBody.push(found(esc(e.title || e.d.title), marked(e.body, b, true)));
    }
    return inDoc.concat(inTitle, inBody);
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
      { label: 'ספר הפרויקט', found: [
        ...(findIn(normalize('ספר הפרויקט פרויקט גמר וורד וארד word docx pdf הורדה שער'),q) ? [{href:'#/book', term:'ספר הפרויקט',snippet:'',where:'Word · PDF'}] : []),
        ...chapters.flatMap(([title],i) => findIn(normalize(title),q) ? [{href:'#/book/'+(i+1),term:esc(title),snippet:'',where:'פרק '+(i+1)}] : [])
      ] },
      { label: 'הערות ומשימות', found: findIn(normalize('הערות ומשימות לפרויקט תזכורות תיקונים מעקב מנחה מרצה'), q)
        ? [{ href: '#/notes', term: 'הערות ומשימות', snippet: '', where: 'הערות הפרויקט' }] : [] },
      { label: 'שאלות', found: searchQuestions(q) },
      { label: 'מסמכים', found: searchDocuments(q) },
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
    // Keep the current page and zoom when returning from a supplier.
    const outbound = e.target.closest('a[href^="https://"]');
    if (outbound && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      const sheet = outbound.closest('.doc-page');
      const card = outbound.closest('.product');
      if (sheet || card) history.replaceState({
        returnTo: (sheet || card).id, zoom, left: app.querySelector('.doc-pages')?.scrollLeft,
        offset: (sheet || card).getBoundingClientRect().top,
        expanded: outbound.closest('details')?.open
      }, '');
    }
    // a link to the place already in the address bar does not fire hashchange
    const a = e.target.closest('a[href^="#/"]');
    if (a && !a.closest('.search') && a.getAttribute('href') === location.hash) { e.preventDefault(); route(); }
  });

  /* ---------- routing and start */

  // Saved numeric links predate the review. Point merged questions to the surviving
  // answer and retired ones to their topic. New links use q + the visible number.
  const legacyDefense = {
    building: ['building/1', 'building', 'lighting/3', 'building/2', 'building/3', 'building/4'],
    power: ['power/1', 'power/2', 'power/3', 'power/4', 'power'],
    sources: ['sources', ...Array.from({ length: 8 }, (_, i) => `sources/${i + 1}`)],
    lighting: ['lighting', ...[1, 2, 2, 3, 3, 4, 5, 6, 7, 8, 9, 0, 10, 11, 11, 12, 13, 14]
      .map(n => n ? `lighting/${n}` : 'lighting')]
  };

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
    if (parts[0] === 'notes' && parts.length === 1) return showNotes();
    if (parts[0] === 'book') {
      const n = Number(parts[1] || 0);
      if (parts.length > 2 || !Number.isInteger(n) || n < 0 || n > chapters.length) return showNotFound();
      onPage = 'book';
      setTitle('ספר הפרויקט');
      setChrome('other', { href: '#/', label: 'חזרה לדף הבית' });
      ProjectBook.show(app, chapters, catalog.drawings[0].file, esc, icon, n);
      return;
    }
    const folder = folders.find(f => f.id === parts[0]);
    if (folder) {
      if (parts.length === 1) return showFolder(folder);
      const d = folder.docs.find(x => x.id === parts[1]);
      if (!d || parts.length > 3) return showNotFound();
      if (parts.length === 2) return showDocument(folder, d, null);
      const n = Number(parts[2]);
      if (!Number.isInteger(n) || n < 1 || n > d.pages.length) return showNotFound();
      return showDocument(folder, d, `p-${d.id}-${n}`);
    }
    if (parts[0] === 'products') {
      if (parts.length === 1) return showProducts(null);
      const n = Number(parts[1]);
      if (parts.length > 2 || !Number.isInteger(n) || n < 1 || n > products.products.length) return showNotFound();
      return showProducts(n);
    }
    if (parts[0] !== 'defense' || parts.length > 3) return showNotFound();
    if (parts.length === 1) return showDefense(null);
    if (parts.length === 2 && parts[1] === 'priority') return showDefense('defense-priority');
    const subject = subjects.find(s => s.id === parts[1]);
    if (!subject) return showNotFound();
    if (parts.length === 2) return showDefense(`h-${subject.id}`);
    const legacy = /^\d+$/.test(parts[2]) && legacyDefense[subject.id]?.[Number(parts[2]) - 1];
    if (legacy) {
      const [topic, number] = legacy.split('/');
      return showDefense(number ? `q-${topic}-${number}` : `h-${topic}`);
    }
    const n = /^q\d+$/.test(parts[2]) ? Number(parts[2].slice(1)) : NaN;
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
    get('content/documents.json', 'json'), get('content/products.json', 'json'), get('book/chapters.json', 'json').catch(() => [])])
    .then(async ([data, questions, documents, productData, bookChapters]) => {
      chapters = bookChapters;
      catalog = data;
      subjects = readQuestions(questions);
      folders = documents.folders;
      products = productData;
      indexQuestions();
      indexDocuments();
      indexProducts();
      document.querySelector('.brand-text').textContent = catalog.site.title;
      route();
      const saved = history.state;
      if (saved?.returnTo && performance.getEntriesByType('navigation')[0]?.type === 'back_forward') {
        const item = document.getElementById(saved.returnTo);
        if (!item) return;
        const list = item.closest('.doc-pages');
        if (list) {
          zoom = saved.zoom;
          layoutPages();
          list.scrollLeft = saved.left;
          await drawPage(item.querySelector('.doc-paper'));
        }
        const more = item.querySelector('details');
        if (more && saved.expanded) more.open = true;
        await document.fonts.ready;
        window.scrollBy(0, item.getBoundingClientRect().top - saved.offset);
      }
    })
    .catch(() => {
      app.innerHTML = '<p class="error">לא הצלחתי לטעון את האתר. כדאי לבדוק את החיבור לאינטרנט ולרענן את הדף.</p>';
    });
})();
