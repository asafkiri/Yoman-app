/* הפרויקט שלנו: the whole site in one script, built on the study site at asafkiri.github.io/english.
   content/catalog.json holds the site's name, the stage the project is at and the drawings;
   content/questions.html holds the questions an examiner may ask, by subject (see README.md).
   The site has no lessons: only the questions with their short answers, and the drawings.
   Addresses: #/ home, #/defense every question on one page,
   #/defense/<subject> and #/defense/<subject>/<n> the same page at a subject or at one question. */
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
  let onDefense = false;  // the page of questions is on screen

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

  // Ranges and amounts with Latin units ("630 kVA", "3.00 × 4.00", "C01–C03") read left to right.
  // Inside Hebrew text the bidi algorithm would turn "3.00 × 4.00" around, so each such run is isolated in <bdi dir="ltr">.
  // A point or a comma belongs to the run only between two characters of it: the comma in "A-01, גרסה" stays in the sentence.
  const LTR_RUN = /[A-Za-z\d](?:[\w²³°Ωµ]|[.,](?=\w))*(?:\s?[–\-×]\s?[A-Za-z\d](?:[\w²³°Ωµ]|[.,](?=\w))*)+(?:\s[A-Za-zΩµ][A-Za-z²³\/Ω]*)?|\d(?:\d|[.,](?=\d))*\s[A-Za-zΩµ][A-Za-z²³\/Ω]*/g;
  const NOT_PROSE = '.katex, .tex-raw, svg, script, style, bdi, code, pre, textarea';
  function isolateNumbers(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      LTR_RUN.lastIndex = 0;
      if (/\d/.test(n.data) && LTR_RUN.test(n.data) && !n.parentElement.closest(NOT_PROSE)) nodes.push(n);
    }
    for (const node of nodes) {
      const text = node.data, frag = document.createDocumentFragment();
      let last = 0;
      for (const m of text.matchAll(LTR_RUN)) {
        if (!/\d/.test(m[0])) continue;
        frag.append(text.slice(last, m.index));
        const bdi = document.createElement('bdi');
        bdi.dir = 'ltr';
        bdi.textContent = m[0];
        frag.append(bdi);
        last = m.index + m[0].length;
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
    mic: '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3M8.5 20.5h7"/>'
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
    onDefense = false;
    setTitle(null);
    setChrome('home');
    const site = catalog.site;
    const drawings = catalog.drawings || [];
    const total = subjects.reduce((sum, s) => sum + s.questions.length, 0);
    app.innerHTML = `
      <header class="home-hero">
        <p class="hero-hello">${greeting()}</p>
        <h1 tabindex="-1">${esc(site.title)}</h1>
        <p class="hero-owner">${esc(site.subtitle)}</p>
        <span class="hero-emblem" aria-hidden="true">${icon('building')}</span>
        <ul class="hero-stats">
          <li><b>${total}</b> ${total === 1 ? 'שאלה' : 'שאלות'} להגנה</li>
          <li><b>${subjects.length}</b> ${subjects.length === 1 ? 'נושא' : 'נושאים'}</li>
          ${drawings.length ? `<li><b>${drawings.length}</b> ${drawings.length === 1 ? 'שרטוט' : 'שרטוטים'}</li>` : ''}
        </ul>
      </header>
      ${site.stage ? `<p class="project-stage">${icon('calendar')}<span><b>השלב עכשיו:</b> ${esc(site.stage)}</span></p>` : ''}
      <div class="home-groups">
        <section aria-labelledby="defense-heading">
          <h2 id="defense-heading">שאלות שהבוחן יכול לשאול</h2>
          <div class="folder-grid">
            ${subjects.map(s => folderTile(`#/defense/${s.id}`, 'purple', icon('mic'), 'שאלות להגנה', s.title,
              `${count(s.questions.length, 'שאלה אחת', 'שאלות')} עם תשובות`)).join('')}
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
    if (onDefense && document.getElementById('defense-top')) { goToPlace(place); return; }
    onDefense = true;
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
    onDefense = false;
    setTitle('לא נמצא');
    setChrome('other', { href: '#/', label: 'חזרה לדף הבית' });
    app.innerHTML = `<section class="empty-state">
      <div class="empty-emoji" aria-hidden="true">🧭</div>
      <h1 tabindex="-1">הדף הזה לא קיים</h1>
      <p class="muted">ייתכן שהקישור השתנה. כל השאלות מחכות בדף הבית.</p>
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
    return inAsk.concat(inAnswer).slice(0, 8);
  }

  let active = -1;
  function updateSearch() {
    const raw = searchInput.value;
    const q = norm(raw);
    if (q.length < 2) { closeSearch(); return; }
    const found = searchQuestions(q);
    searchPanel.innerHTML = found.length
      ? '<div class="sp-group">שאלות</div>' + found.map(({ e, term, snippet }) =>
        `<a class="sp-item" role="option" href="#/defense/${esc(e.s.id)}/${e.n}">
          <span class="sp-term">${term}</span>${snippet ? `<span class="sp-snippet">${snippet}</span>` : ''}
          <span class="sp-where">${esc(e.s.title)} · שאלה ${e.n}</span></a>`).join('')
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
  Promise.all([get('content/catalog.json', 'json'), get('content/questions.html', 'text')])
    .then(([data, questions]) => {
      catalog = data;
      subjects = readQuestions(questions);
      indexQuestions();
      document.querySelector('.brand-text').textContent = catalog.site.title;
      route();
    })
    .catch(() => {
      app.innerHTML = '<p class="error">לא הצלחתי לטעון את האתר. כדאי לבדוק את החיבור לאינטרנט ולרענן את הדף.</p>';
    });
})();
