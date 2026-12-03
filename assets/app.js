/* הפרויקט שלנו: the whole site in one script, built on the study site at asafkiri.github.io/english.
   content/catalog.json lists the topics, their lessons and the concepts for search;
   each lesson is an HTML file with its sections, its defense questions and its yes/no questions (see README.md).
   Addresses: #/ home, #/<topic> lessons of a topic, #/<topic>/<n>[/<place>] a lesson,
   #/defense every defense question of every lesson on one page. */
(function () {
  'use strict';

  // both sites live under asafkiri.github.io and share its storage, so this site keeps its own prefix
  const STORE = 'projectSite.v1.';
  const app = document.getElementById('app');
  const header = document.querySelector('.site-header');
  const searchInput = document.getElementById('search-input');
  const searchPanel = document.getElementById('search-panel');
  const backBtn = document.getElementById('back-btn');
  const homeBtn = document.getElementById('home-btn');
  const readBar = document.querySelector('.read-progress > span');

  let catalog = null;
  let concepts = [];               // catalog concepts with their normalized forms
  const lessonCache = new Map();   // "topic/n" -> Promise of the parsed lesson
  let textIndex = null;            // Promise of every lesson section's text, for search
  let shownLesson = null;          // "topic/n" of the lesson on screen
  let stopFollowing = null;        // stops following the reader through the lesson on screen

  /* ---------- small helpers */

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function load(key) {
    try { const v = localStorage.getItem(STORE + key); return v ? JSON.parse(v) : null; } catch (_) { return null; }
  }
  function save(key, value) {
    try { localStorage.setItem(STORE + key, JSON.stringify(value)); } catch (_) { /* private mode: nothing is kept */ }
  }

  function tex(src, display) {
    if (typeof katex === 'undefined') return `<span class="tex-raw" dir="ltr">${esc(src)}</span>`;
    return katex.renderToString(src, { displayMode: !!display, throwOnError: false });
  }
  // text with \( ... \) formulas, as written in questions and concept definitions
  function rich(s) {
    return String(s).split(/\\\(([\s\S]+?)\\\)/).map((part, i) => (i % 2 ? tex(part) : esc(part))).join('');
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

  const fmtDate = iso => { const [y, m, d] = iso.split('-'); return `${+d}.${+m}.${y}`; };
  const lessonKey = (topic, lesson) => `${topic.id}/${lesson.n}`;
  const lessonHref = (topic, lesson, place) => `#/${topic.id}/${lesson.n}` + (place ? `/${place}` : '');

  function setTitle(title) {
    document.title = title ? `${title} · ${catalog.site.title}` : catalog.site.title;
  }
  function findLesson(where) {
    const [topicId, n, place] = where.split('/');
    const topic = catalog.topics.find(t => t.id === topicId);
    const lesson = topic && topic.lessons.find(l => String(l.n) === n);
    return { topic, lesson, place };
  }
  function whereLabel(topic, lesson) {
    return topic && lesson ? `${topic.title} · שיעור ${lesson.n}: ${lesson.title}` : '';
  }
  // a concept is explained in one place or in several ("topic/n/id", the main one first)
  const placesOf = c => (Array.isArray(c.where) ? c.where : [c.where]);
  // in a lesson that explains it, a concept leads to that lesson's explanation
  function bestPlace(c) {
    const places = placesOf(c);
    return (shownLesson && places.find(p => p.startsWith(shownLesson + '/'))) || places[0];
  }
  function placesLabel(c, chosen) {
    const { topic, lesson } = findLesson(chosen);
    const others = placesOf(c).filter(p => p !== chosen).map(p => findLesson(p)).filter(o => o.lesson);
    const more = others.map(o => (o.topic === topic ? `שיעור ${o.lesson.n}` : `${o.topic.title}, שיעור ${o.lesson.n}`));
    return whereLabel(topic, lesson) + (more.length ? ` · גם ב${more.join(' וב')}` : '');
  }

  /* ---------- icons: small line drawings in the color of the text around them */

  const ICONS = {
    back: '<path d="M9 5l7 7-7 7"/>',          // right to left: back points right
    forward: '<path d="M15 5l-7 7 7 7"/>',
    home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h4.5v-5.5h3V20H18V9.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    list: '<path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    headphones: '<path d="M4 15.5V12a8 8 0 0 1 16 0v3.5"/><rect x="3.5" y="14" width="4.5" height="6.5" rx="1.6"/><rect x="16" y="14" width="4.5" height="6.5" rx="1.6"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4"/>',
    up: '<path d="M6 14.5l6-6 6 6"/>',
    down: '<path d="M6 9.5l6 6 6-6"/>',
    book: '<path d="M12 7v13M12 7c-1.5-1.6-4-2.5-8-2.5V18c4 0 6.5.9 8 2.5 1.5-1.6 4-2.5 8-2.5V4.5c-4 0-6.5.9-8 2.5z"/>',
    bolt: '<path d="m14 2-9 12h6l-1 8 9-13h-6z"/>',
    ruler: '<path d="M3.5 3.5v17h17z"/><path d="M7.5 11.5v5h5"/>',
    building: '<path d="M3.5 20.5h17M5.5 20.5V9l6.5-4.5L18.5 9v11.5"/><path d="M9.5 20.5v-5h5v5"/>',
    question: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.6M12 16.9h.01"/>',
    mic: '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3M8.5 20.5h7"/>'
  };
  const icon = (name, cls) => `<svg class="ico${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;

  /* ---------- the bar at the top: back, search, home */

  // page: "home", "topic", "lesson" or "other"; back: {href, label}, or nothing on the home page
  function setChrome(page, back) {
    document.body.dataset.page = page;
    backBtn.hidden = !back;
    if (back) {
      backBtn.setAttribute('href', back.href);
      backBtn.setAttribute('aria-label', back.label);
      backBtn.title = back.label;
    }
    homeBtn.hidden = page === 'home';
    readBar.style.width = '0';
    readBar.parentElement.hidden = page !== 'lesson';
  }

  /* ---------- how far the reader got: per lesson, and the place they stopped last */

  // read.<topic/n> = {max: sections reached, total}; last = {key, place, label, idx, total}
  function readShare(topic, lesson) {
    const r = load('read.' + lessonKey(topic, lesson));
    return r && r.total ? Math.min(1, r.max / r.total) : 0;
  }
  function progressHtml(share, label) {
    const pct = Math.round(share * 100);
    return `<span class="progress"><span class="bar" aria-hidden="true"><span style="width: ${pct}%"></span></span>`
      + `<span class="progress-text">${label ? `${label} ${pct}%` : ''}</span></span>`;
  }

  /* ---------- lessons */

  function fetchLesson(topic, lesson) {
    const key = lessonKey(topic, lesson);
    if (!lessonCache.has(key)) {
      const job = fetch(lesson.file, { cache: 'no-cache' })
        .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
        .then(html => {
          const doc = new DOMParser().parseFromString(html, 'text/html');
          const quizEl = doc.getElementById('quiz-data');
          const quiz = quizEl ? JSON.parse(quizEl.textContent) : [];
          if (quizEl) quizEl.remove();
          const footer = doc.querySelector('footer.lesson-sources');
          const footerHtml = footer ? footer.outerHTML : '';
          if (footer) footer.remove();
          const sections = [...doc.querySelectorAll('section[id][data-title]')].map(s => ({ id: s.id, title: s.dataset.title }));
          // where each id sits: its order in the lesson and the section around it
          const places = {};
          [...doc.body.querySelectorAll('[id]')].forEach((el, order) => {
            const section = el.closest('section[id][data-title]');
            places[el.id] = { order, section: section ? section.id : null };
          });
          // the questions an examiner may ask, for the page that gathers them all;
          // data-ref names the place in the lesson that explains the answer
          const defense = [...doc.querySelectorAll('ol.self-qs > li')].map(li => {
            const section = li.closest('section[id][data-title]');
            return { html: li.innerHTML, ref: li.dataset.ref || (section ? section.id : null) };
          });
          return { body: doc.body.innerHTML, footer: footerHtml, quiz, sections, places, defense };
        });
      job.catch(() => lessonCache.delete(key));
      lessonCache.set(key, job);
    }
    return lessonCache.get(key);
  }

  /* ---------- pages */

  function greeting() {
    const h = new Date().getHours();
    return h >= 5 && h < 12 ? 'בוקר טוב' : h >= 12 && h < 17 ? 'צהריים טובים' : h >= 17 && h < 22 ? 'ערב טוב' : 'לילה טוב';
  }

  function showHome() {
    leaveLesson();
    setTitle(null);
    setChrome('home');
    const site = catalog.site;
    const lessons = catalog.topics.flatMap(t => t.lessons.map(l => ({ t, l })));
    const quizzes = lessons.filter(({ t, l }) => load('quiz.' + lessonKey(t, l))).length;
    const defense = lessons.reduce((sum, { l }) => sum + (l.defense || 0), 0);
    app.innerHTML = `
      <header class="home-hero">
        <p class="hero-hello">${greeting()}</p>
        <h1 tabindex="-1">${esc(site.title)}</h1>
        <p class="hero-owner">${esc(site.subtitle)}</p>
        <span class="hero-emblem" aria-hidden="true">${icon('building')}</span>
        <ul class="hero-stats">
          <li><b>${lessons.length}</b> שיעורים</li>
          ${defense ? `<li><b>${defense}</b> שאלות להגנה</li>` : ''}
          <li><bdi dir="ltr"><b>${quizzes}/${lessons.length}</b></bdi> שאלוני הבנה הושלמו</li>
        </ul>
      </header>
      ${site.stage ? `<p class="project-stage">${icon('calendar')}<span><b>השלב עכשיו:</b> ${esc(site.stage)}</span></p>` : ''}
      <div class="home-groups">
        <section aria-labelledby="learn-heading">
          <h2 id="learn-heading">לומדים את הפרויקט</h2>
          <div class="folder-grid">
            ${catalog.topics.map(topicFolder).join('')}
            ${(catalog.drawings || []).map(d => folderTile(d.file, d.color || 'amber', icon('ruler'), 'שרטוט', `${d.sheet} · ${d.title}`, d.detail)).join('')}
          </div>
        </section>
        <section aria-labelledby="defense-heading">
          <h2 id="defense-heading">הכנה למה״ט</h2>
          <div class="folder-grid">
            ${folderTile('#/defense', 'purple', icon('mic'), 'הכנה להגנה', 'שאלות שהבוחן יכול לשאול', defense ? `${defense} שאלות עם תשובות, מכל השיעורים` : 'מכל השיעורים')}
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

  function topicFolder(topic) {
    const n = topic.lessons.length;
    const count = n === 0 ? 'עוד אין שיעורים' : n === 1 ? 'שיעור אחד' : `${n} שיעורים`;
    return folderTile(`#/${topic.id}`, topic.color || 'teal', icon(topic.icon || 'bolt'), topic.label || 'שיעורים', topic.title, count);
  }

  function showTopic(topic) {
    leaveLesson();
    setTitle(topic.title);
    setChrome('topic', { href: '#/', label: 'חזרה לדף הבית' });
    const n = topic.lessons.length;
    const last = load('last');
    app.innerHTML = `
      <header class="page-head topic-head" style="--accent: var(--${esc(topic.color || 'teal')})">
        <span class="topic-icon" aria-hidden="true">${icon(topic.icon || 'bolt')}</span>
        <div>
          <h1 tabindex="-1">${esc(topic.title)}</h1>
          <p class="muted">${[topic.subtitle, n === 1 ? 'שיעור אחד' : `${n} שיעורים`].filter(Boolean).map(esc).join(' · ')}</p>
        </div>
      </header>
      <ol class="lesson-list">${topic.lessons.map(l => lessonItem(topic, l, last)).join('')}</ol>`;
    isolateNumbers(app);
    window.scrollTo(0, 0);
  }
  function lessonItem(topic, l, last) {
    const key = lessonKey(topic, l);
    const result = load('quiz.' + key);
    const parts = audioParts(l);
    const share = readShare(topic, l);
    // a lesson that has no date of its own has none ("date": null)
    const chips = l.date ? [`<span class="chip">${icon('calendar')}${fmtDate(l.date)}</span>`] : [];
    if (l.defense) chips.push(`<span class="chip">${icon('mic')}${l.defense} שאלות להגנה</span>`);
    if (parts.length) chips.push(`<span class="chip">${icon('headphones')}${parts.length > 1 ? `פודקאסט, ${parts.length} חלקים` : 'פודקאסט'}</span>`);
    if (result) chips.push(`<span class="chip ok">${icon('check')}שאלות: ${result.correct} מתוך ${result.total}</span>`);
    // the lesson the reader left last opens where they stopped
    const here = last && last.key === key;
    const place = here && last.place !== 'lesson-top' ? last.place : null;
    return `<li><a class="card lesson-card${here ? ' is-last' : ''}" href="${lessonHref(topic, l, place)}">
      <span class="lesson-num">${l.n}</span>
      <span class="lesson-info">
        ${here ? `<span class="here-tag">כאן עצרתי${last.idx ? ` · פרק ${last.idx}` : ''}</span>` : ''}
        <span class="lesson-title">${esc(l.title)}</span>
        <span class="chips">${chips.join('')}</span>
        ${l.summary ? `<span class="lesson-summary">${esc(l.summary)}</span>` : ''}
        ${share > 0 ? progressHtml(share, 'נקרא') : ''}
      </span>
    </a></li>`;
  }

  async function showLesson(topic, lesson, place) {
    const key = lessonKey(topic, lesson);
    setTitle(lesson.title);
    if (shownLesson === key && document.getElementById('lesson-root')) { closeNav(false); goToPlace(place); return; }
    leaveLesson();
    shownLesson = key;
    setChrome('lesson', { href: `#/${topic.id}`, label: `חזרה לשיעורים: ${topic.title}` });
    app.innerHTML = '<p class="loading">טוען את השיעור…</p>';
    let data;
    try {
      data = await fetchLesson(topic, lesson);
    } catch (_) {
      if (shownLesson !== key) return;
      shownLesson = null;
      app.innerHTML = `<p class="error">לא הצלחתי לטעון את השיעור. כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.</p>
        <button type="button" class="btn" id="retry">לנסות שוב</button>`;
      document.getElementById('retry').addEventListener('click', route);
      return;
    }
    if (shownLesson !== key) return; // moved on while it loaded

    const i = topic.lessons.indexOf(lesson);
    const prev = topic.lessons[i - 1], next = topic.lessons[i + 1];
    const here = lessonConcepts(topic, lesson, data);
    const parts = audioParts(lesson);
    const chips = [...(lesson.date ? [`<span class="chip">${icon('calendar')}${fmtDate(lesson.date)}</span>`] : []),
      `<span class="chip">${icon('list')}${data.sections.length} פרקים</span>`];
    if (data.defense.length) chips.push(`<span class="chip">${icon('mic')}${data.defense.length} שאלות להגנה</span>`);
    if (data.quiz.length) chips.push(`<span class="chip">${icon('question')}${data.quiz.length} שאלות כן/לא</span>`);
    if (parts.length) chips.push(`<span class="chip">${icon('headphones')}${parts.length > 1 ? `פודקאסט, ${parts.length} חלקים` : 'פודקאסט'}</span>`);
    app.innerHTML = `
      <article class="lesson" id="lesson-root" style="--accent: var(--${esc(topic.color || 'teal')})">
        <header class="lesson-head" id="lesson-top">
          <div class="lesson-kicker"><a href="#/${topic.id}">${esc(topic.title)}</a> · שיעור ${lesson.n}</div>
          <h1 tabindex="-1">${esc(lesson.title)}</h1>
          <div class="chips head-chips">${chips.join('')}</div>
          <button type="button" class="head-toc" data-open-nav>${icon('list')}<span>תוכן השיעור</span></button>
        </header>
        ${parts.length ? podcastHtml(parts) : ''}
        <div class="lesson-body">${data.body}</div>
        ${here.length ? conceptsHtml(here, data) : ''}
        ${data.quiz.length ? quizHtml(data.quiz) : ''}
        ${data.footer}
        <nav class="lesson-nav" aria-label="שיעורים סמוכים">
          ${prev ? `<a class="card nav-card prev" href="${lessonHref(topic, prev)}"><span class="nc-dir">${icon('back')}השיעור הקודם</span><span class="nc-title">${esc(prev.title)}</span></a>` : ''}
          ${next ? `<a class="card nav-card next" href="${lessonHref(topic, next)}"><span class="nc-dir">השיעור הבא${icon('forward')}</span><span class="nc-title">${esc(next.title)}</span></a>` : ''}
        </nav>
        <p class="to-list"><a class="btn ghost" href="#/${topic.id}">${icon('list')}לכל השיעורים</a></p>
      </article>
      ${navHtml(topic, lesson, data, here.length > 0)}`;

    const root = document.getElementById('lesson-root');
    // each section's heading carries its number, as in the table of contents
    data.sections.forEach((s, n) => {
      const h = root.querySelector(`#${CSS.escape(s.id)} > h2`);
      if (h) h.innerHTML = `<span class="sec-num" aria-hidden="true">${n + 1}</span><span class="sec-title">${h.innerHTML}</span>`;
    });
    // links inside the lesson are written as href="#place"
    root.querySelectorAll('a[href^="#"]').forEach(a => {
      const href = a.getAttribute('href');
      if (!href.startsWith('#/')) a.setAttribute('href', lessonHref(topic, lesson, href.slice(1)));
    });
    renderMath(root);
    isolateNumbers(root);
    if (data.quiz.length) setupQuiz(root.querySelector('.quiz'), data.quiz, key, topic, lesson);
    if (parts.length) setupPodcast(root.querySelector('.podcast'), key, parts);
    followReader(topic, lesson);
    goToPlace(place);
  }

  /* ---------- every defense question on one page */

  async function showDefense() {
    leaveLesson();
    setTitle('שאלות שהבוחן יכול לשאול');
    setChrome('other', { href: '#/', label: 'חזרה לדף הבית' });
    const hash = location.hash;
    app.innerHTML = '<p class="loading" role="status">אוספים את השאלות מכל השיעורים…</p>';
    const lessons = catalog.topics.flatMap(t => t.lessons.map(l => ({ t, l })));
    const loaded = await Promise.all(lessons.map(({ t, l }) => fetchLesson(t, l).then(d => ({ t, l, d }), () => null)));
    if (hash !== location.hash) return;
    const groups = loaded.filter(x => x && x.d.defense.length);
    const missing = loaded.some(x => !x);
    const total = groups.reduce((sum, g) => sum + g.d.defense.length, 0);
    app.innerHTML = `
      <header class="page-head topic-head" style="--accent: var(--purple)">
        <span class="topic-icon" aria-hidden="true">${icon('mic')}</span>
        <div>
          <h1 tabindex="-1">שאלות שהבוחן יכול לשאול</h1>
          <p class="muted">${total} שאלות מכל השיעורים · עונים בקול, ורק אחר כך פותחים את התשובה</p>
        </div>
      </header>
      <p class="defense-intro">בהגנה שואלים על הפרויקט כולו. כדאי ששני השותפים יתרגלו את כל השאלות, גם על חלקים שהשותף השני הכין.</p>
      ${missing ? '<p class="error">חלק מהשיעורים לא נטענו, ולכן חסרות כאן שאלות. אפשר לרענן את הדף.</p>' : ''}
      ${groups.map(({ t, l, d }) => `
        <section class="defense-group" aria-labelledby="dg-${esc(t.id)}-${l.n}">
          <h2 id="dg-${esc(t.id)}-${l.n}"><span class="lesson-num">${l.n}</span><a href="${lessonHref(t, l)}">${esc(l.title)}</a></h2>
          <ol class="self-qs">${d.defense.map(q => `<li>${q.html}${q.ref
            ? `<p class="defense-ref"><a href="${lessonHref(t, l, q.ref)}">לקריאה בשיעור: ${esc(sectionTitle(d, q.ref))}</a></p>` : ''}</li>`).join('')}
          </ol>
        </section>`).join('')}`;
    // links inside a question are written as href="#place" in its own lesson
    app.querySelectorAll('.defense-group').forEach((sec, i) => {
      const { t, l } = groups[i];
      sec.querySelectorAll('.self-qs a[href^="#"]').forEach(a => {
        const href = a.getAttribute('href');
        if (!href.startsWith('#/')) a.setAttribute('href', lessonHref(t, l, href.slice(1)));
      });
    });
    renderMath(app);
    isolateNumbers(app);
    window.scrollTo(0, 0);
  }

  // the title of the section a place in a lesson belongs to
  function sectionTitle(d, id) {
    const place = d.places[id];
    const section = d.sections.find(s => s.id === ((place && place.section) || id));
    return section ? section.title : '';
  }

  // the catalog's concepts that are explained in this lesson, in the order they come up
  function lessonConcepts(topic, lesson, data) {
    const prefix = `${topic.id}/${lesson.n}/`;
    return catalog.concepts
      .map(c => {
        const where = placesOf(c).find(p => p.startsWith(prefix));
        return where && { c, where, place: data.places[where.slice(prefix.length)] };
      })
      .filter(x => x && x.place)
      .sort((a, b) => a.place.order - b.place.order);
  }
  // folded away under the lesson: it opens with a tap, or when a link leads to it
  function conceptsHtml(list, data) {
    const groups = [];
    for (const { c, where, place } of list) {
      let group = groups[groups.length - 1];
      if (!group || group.section !== place.section) {
        const section = data.sections.find(s => s.id === place.section);
        group = { section: place.section, title: section ? section.title : '', items: [] };
        groups.push(group);
      }
      group.items.push({ c, where });
    }
    return `<details class="lesson-concepts" id="lesson-concepts">
      <summary>
        <span class="lc-head">${icon('book')}<span class="lc-title">מושגים בשיעור</span><span class="lc-count">${list.length}</span>${icon('down', 'lc-chevron')}</span>
        <span class="lc-hint">לפי הסדר בשיעור. לחיצה על מושג מובילה להסבר שלו.</span>
      </summary>
      ${groups.map(g => `
        ${g.title ? `<h3 class="concept-group">${esc(g.title)}</h3>` : ''}
        <ul class="concept-rows">${g.items.map(({ c, where }) => `
          <li><a href="#/${esc(where)}"><span class="concept-term">${esc(c.term)}</span><span class="concept-def">${rich(c.def)}</span></a></li>`).join('')}
        </ul>`).join('')}
    </details>`;
  }

  function goToPlace(place) {
    const el = place && document.getElementById(place);
    if (!el || place === 'lesson-top') { window.scrollTo(0, 0); return; }
    for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
    if (el.tagName === 'DETAILS') el.open = true;
    el.scrollIntoView({ block: 'start' });
    el.classList.remove('flash');
    void el.offsetWidth; // restart the animation
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 2700);
  }

  /* ---------- the lesson's table of contents, floating over the lesson */

  function navHtml(topic, lesson, data, hasConcepts) {
    const items = [{ id: 'lesson-top', mark: icon('up'), title: 'תחילת השיעור' }];
    if (audioParts(lesson).length) items.push({ id: 'podcast', mark: icon('headphones'), title: 'פודקאסט השיעור' });
    data.sections.forEach((s, n) => items.push({ id: s.id, mark: String(n + 1), title: s.title, section: true }));
    if (hasConcepts) items.push({ id: 'lesson-concepts', mark: icon('book'), title: 'מושגים בשיעור' });
    if (data.quiz.length) items.push({ id: 'quiz', mark: icon('question'), title: 'שאלות הבנה' });
    return `
      <button type="button" class="nav-fab" data-open-nav aria-haspopup="dialog" aria-controls="toc-sheet">
        ${icon('list')}<span class="fab-text">תוכן השיעור</span>
      </button>
      <div class="sheet-wrap" id="toc-sheet" hidden>
        <div class="sheet-backdrop" data-close-nav></div>
        <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="toc-sheet-title">
          <div class="sheet-grip" aria-hidden="true"></div>
          <div class="sheet-head">
            <div>
              <div class="sheet-kicker">שיעור ${lesson.n} · ${esc(lesson.title)}</div>
              <h2 id="toc-sheet-title">תוכן השיעור</h2>
            </div>
            <button type="button" class="icon-btn" data-close-nav aria-label="סגירה">${icon('close')}</button>
          </div>
          <div class="sheet-progress">${progressHtml(0, '')}</div>
          <ol class="sheet-list">${items.map(it => `
            <li><a class="sl-item${it.section ? ' section' : ''}" href="${lessonHref(topic, lesson, it.id)}" data-id="${esc(it.id)}">
              <span class="sl-num">${it.mark}</span><span class="sl-title">${esc(it.title)}</span>${it.section ? `<span class="sl-state">${icon('check')}</span>` : ''}</a></li>`).join('')}
          </ol>
        </div>
      </div>`;
  }

  // Follows the reader down the lesson: the floating button and the table of contents show the
  // section on screen, a thin bar under the header fills up, and how far the reader got and where
  // they stopped are kept for the list of lessons.
  function followReader(topic, lesson) {
    const key = lessonKey(topic, lesson);
    const fabText = app.querySelector('.nav-fab .fab-text');
    const sheet = document.getElementById('toc-sheet');
    const marks = [...sheet.querySelectorAll('.sl-item')]
      .map(a => ({ a, id: a.dataset.id, el: document.getElementById(a.dataset.id), title: a.querySelector('.sl-title').textContent, section: a.classList.contains('section') }))
      .filter(m => m.el);
    const sections = marks.filter(m => m.section);
    const total = sections.length;
    const lastSection = marks.indexOf(sections[total - 1]);
    const stored = load('read.' + key);
    let reached = stored ? Math.min(stored.max || 0, total) : 0;
    let current = null, ticking = false;

    function paintRead() {
      sections.forEach((m, n) => m.a.classList.toggle('read', n < reached));
      sheet.querySelector('.bar > span').style.width = (total ? Math.round(reached / total * 100) : 0) + '%';
      sheet.querySelector('.progress-text').textContent = `נקראו ${reached} מתוך ${total} פרקים`;
    }
    function update() {
      ticking = false;
      const line = header.offsetHeight + Math.min(160, window.innerHeight * 0.3);
      let cur = marks[0];
      for (const m of marks) { if (m.el.getBoundingClientRect().top <= line) cur = m; else break; }
      const room = document.documentElement.scrollHeight - window.innerHeight;
      readBar.style.width = (room > 0 ? Math.min(100, window.scrollY / room * 100) : 0) + '%';
      if (cur === current) return;
      current = cur;
      marks.forEach(m => m.a.classList.toggle('current', m === cur));
      const n = sections.indexOf(cur) + 1;
      const now = cur.section ? n : marks.indexOf(cur) > lastSection ? total : 0;
      if (now > reached) { reached = now; save('read.' + key, { max: reached, total }); paintRead(); }
      fabText.innerHTML = cur.section ? `<b>${n}/${total}</b>${esc(cur.title)}` : cur.id === 'lesson-top' ? 'תוכן השיעור' : esc(cur.title);
      save('last', { key, place: cur.id, label: cur.title, idx: cur.section ? n : 0, total });
    }
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    paintRead();
    update();
    stopFollowing = () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }
  function leaveLesson() {
    closeNav(false);
    if (stopFollowing) { stopFollowing(); stopFollowing = null; }
    shownLesson = null;
  }

  let navReturn = null; // where the focus goes back to when the table of contents closes
  function openNav() {
    const wrap = document.getElementById('toc-sheet');
    if (!wrap || !wrap.hidden) return;
    navReturn = document.activeElement;
    wrap.hidden = false;
    document.documentElement.classList.add('sheet-open');
    void wrap.offsetWidth; // start from below, so the sheet slides up
    wrap.classList.add('open');
    const list = wrap.querySelector('.sheet-list');
    const cur = wrap.querySelector('.sl-item.current') || wrap.querySelector('.sl-item');
    list.scrollTop = Math.max(0, cur.offsetTop - list.clientHeight / 2 + cur.offsetHeight / 2);
    cur.focus({ preventScroll: true });
  }
  function closeNav(returnFocus) {
    const wrap = document.getElementById('toc-sheet');
    if (!wrap || wrap.hidden) return;
    wrap.classList.remove('open');
    wrap.hidden = true;
    document.documentElement.classList.remove('sheet-open');
    if (returnFocus && navReturn && document.contains(navReturn)) navReturn.focus({ preventScroll: true });
    navReturn = null;
  }
  app.addEventListener('click', e => {
    if (e.target.closest('[data-open-nav]')) { openNav(); return; }
    if (e.target.closest('[data-close-nav]')) { closeNav(true); return; }
    if (e.target.closest('.sl-item')) closeNav(false); // and the link moves to its place
  });
  document.addEventListener('keydown', e => {
    const wrap = document.getElementById('toc-sheet');
    if (!wrap || wrap.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closeNav(true); return; }
    if (e.key !== 'Tab') return;
    // the focus stays inside the open sheet
    const items = [...wrap.querySelectorAll('a, button')];
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  function showNotFound() {
    leaveLesson();
    setTitle('לא נמצא');
    setChrome('other', { href: '#/', label: 'חזרה לדף הבית' });
    app.innerHTML = `<section class="empty-state">
      <div class="empty-emoji" aria-hidden="true">🧭</div>
      <h1 tabindex="-1">הדף הזה לא קיים</h1>
      <p class="muted">ייתכן שהקישור השתנה. כל השיעורים מחכים בדף הבית.</p>
      <a class="btn" href="#/">${icon('home')}לדף הבית</a>
    </section>`;
    window.scrollTo(0, 0);
  }

  /* ---------- yes/no questions */

  function quizHtml(quiz) {
    return `<section class="quiz" id="quiz">
      <div class="quiz-head">
        <h2>שאלות הבנה</h2>
        <span class="quiz-count"><b class="quiz-done">0</b>/${quiz.length}</span>
      </div>
      <span class="bar quiz-bar" aria-hidden="true"><span></span></span>
      <p class="quiz-intro">${quiz.length} שאלות של כן ולא. אחרי טעות מופיע הסבר, עם קישור למקום בשיעור.</p>
      <ol class="quiz-list">${quiz.map((q, i) => `
        <li class="q" data-i="${i}">
          <p class="q-text">${rich(q.q)}</p>
          <div class="q-actions" role="group" aria-label="תשובה">
            <button type="button" class="q-btn" data-answer="yes">כן</button>
            <button type="button" class="q-btn" data-answer="no">לא</button>
          </div>
          <div class="q-feedback" aria-live="polite"></div>
        </li>`).join('')}
      </ol>
      <div class="quiz-summary" aria-live="polite"></div>
    </section>`;
  }

  function setupQuiz(el, quiz, key, topic, lesson) {
    const answers = quiz.map(() => null); // true = right, false = wrong
    const summary = el.querySelector('.quiz-summary');
    let celebrated = false;
    el.addEventListener('click', e => {
      const btn = e.target.closest('.q-btn');
      if (btn) { answer(btn); return; }
      const again = e.target.closest('[data-again]');
      if (again) reset(again.dataset.again);
    });

    function answer(btn) {
      const item = btn.closest('.q');
      const i = Number(item.dataset.i);
      if (answers[i] !== null) return;
      const q = quiz[i];
      const right = (btn.dataset.answer === 'yes') === q.a;
      answers[i] = right;
      item.classList.add(right ? 'right' : 'wrong');
      item.querySelectorAll('.q-btn').forEach(b => {
        b.disabled = true;
        b.classList.toggle('chosen', b === btn);
        b.classList.toggle('correct', (b.dataset.answer === 'yes') === q.a);
      });
      const more = q.ref ? `<p><a class="q-ref" href="${lessonHref(topic, lesson, q.ref)}">לקריאה בשיעור</a></p>` : '';
      const feedback = item.querySelector('.q-feedback');
      feedback.innerHTML = right
        ? `<p class="q-verdict">נכון!</p><details><summary>למה?</summary><p>${rich(q.explain)}</p>${more}</details>`
        : `<p class="q-verdict">לא נכון. התשובה היא ״${q.a ? 'כן' : 'לא'}״.</p><p>${rich(q.explain)}</p>${more}`;
      isolateNumbers(feedback);
      update();
    }

    function update() {
      const done = answers.filter(a => a !== null).length;
      el.querySelector('.quiz-done').textContent = done;
      el.querySelector('.quiz-bar > span').style.width = (done / quiz.length * 100) + '%';
      if (done < quiz.length) { summary.innerHTML = ''; return; }
      const correct = answers.filter(Boolean).length;
      save('quiz.' + key, { correct, total: quiz.length, date: new Date().toISOString().slice(0, 10) });
      const share = correct / quiz.length;
      const [emoji, words] = share === 1 ? ['🎉', 'מושלם! כל התשובות נכונות.']
        : share >= 0.8 ? ['👏', 'יפה מאוד!']
        : share >= 0.6 ? ['👍', 'כמעט שם. כדאי לעבור שוב על הטעויות.']
        : ['💪', 'כדאי לקרוא שוב את ההסברים, ולנסות שוב.'];
      summary.innerHTML = `<span class="qs-emoji" aria-hidden="true">${emoji}</span>
        <p><strong>${correct} נכונות מתוך ${quiz.length}.</strong> <span class="qs-words">${words}</span></p>
        <div class="quiz-actions">
          ${correct < quiz.length ? '<button type="button" class="btn" data-again="wrong">לענות שוב על הטעויות</button>' : ''}
          <button type="button" class="btn ghost" data-again="all">להתחיל מחדש</button>
        </div>`;
      if (share >= 0.8 && !celebrated) { celebrated = true; celebrate(); }
    }

    function reset(which) {
      let first = null;
      el.querySelectorAll('.q').forEach(item => {
        const i = Number(item.dataset.i);
        if (which === 'wrong' && answers[i] !== false) return;
        answers[i] = null;
        item.classList.remove('right', 'wrong');
        item.querySelectorAll('.q-btn').forEach(b => { b.disabled = false; b.classList.remove('chosen', 'correct'); });
        item.querySelector('.q-feedback').innerHTML = '';
        first = first || item;
      });
      celebrated = false;
      update();
      if (first) first.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }

  // a short shower of confetti for a good score
  function celebrate() {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = document.createElement('div');
    box.className = 'confetti';
    box.setAttribute('aria-hidden', 'true');
    const colors = ['var(--teal)', 'var(--amber)', 'var(--blue)', 'var(--purple)', 'var(--ok)', 'var(--mark)'];
    for (let i = 0; i < 40; i++) {
      const s = document.createElement('span');
      s.style.left = (Math.random() * 100) + '%';
      s.style.background = colors[i % colors.length];
      s.style.animationDelay = (Math.random() * 0.5) + 's';
      s.style.setProperty('--dx', (Math.random() * 160 - 80) + 'px');
      s.style.setProperty('--turn', (Math.random() * 900 - 450) + 'deg');
      box.append(s);
    }
    document.body.append(box);
    setTimeout(() => box.remove(), 3000);
  }

  /* ---------- podcast, for a lesson that has one */

  const SPEEDS = [1, 1.25, 1.5, 1.75, 2];
  // a lesson's podcast in the catalog: one file, or a list of parts, each a file or {"title", "file"}
  function audioParts(lesson) {
    if (!lesson.audio) return [];
    return [].concat(lesson.audio).map((p, i) => typeof p === 'string'
      ? { label: `חלק ${i + 1}`, title: '', file: p }
      : { label: `חלק ${i + 1}`, title: p.title || '', file: p.file });
  }
  function podcastHtml(parts) {
    return `<section class="card podcast" id="podcast" aria-label="פודקאסט השיעור">
      <h2><span class="pod-ico">${icon('headphones')}</span>פודקאסט השיעור${parts.length > 1 ? ` <span class="pod-count">${parts.length} חלקים</span>` : ''}</h2>
      ${parts.length > 1 ? `<div class="pod-parts" role="group" aria-label="חלקי הפודקאסט">${parts.map((p, i) =>
        `<button type="button" class="pod-part" data-part="${i}" aria-pressed="false"${p.title ? ` title="${esc(p.title)}"` : ''}>${esc(p.label)}</button>`).join('')}</div>` : ''}
      ${parts.some(p => p.title) ? '<p class="pod-now" aria-live="polite"></p>' : ''}
      <audio controls preload="metadata" src="${esc(parts[0].file)}"></audio>
      <div class="speeds" role="group" aria-label="מהירות השמעה"><span class="speeds-label">מהירות:</span>
        ${SPEEDS.map(s => `<button type="button" class="speed" data-speed="${s}">${s}×</button>`).join('')}
      </div>
    </section>`;
  }

  function setupPodcast(el, key, parts) {
    const audio = el.querySelector('audio');
    const setSpeed = s => {
      audio.defaultPlaybackRate = s;
      audio.playbackRate = s;
      el.querySelectorAll('.speed').forEach(b => b.classList.toggle('on', Number(b.dataset.speed) === s));
    };
    setSpeed(load('speed') || 1);

    // each part remembers where the last listen stopped; a lesson with parts also remembers which part
    const posKey = i => parts.length > 1 ? `pos.${key}.${i}` : `pos.${key}`;
    let part = 0, saved = 0;
    function choose(i, play) {
      part = i;
      saved = 0;
      if (parts.length > 1) save('part.' + key, i);
      el.querySelectorAll('.pod-part').forEach(b => {
        const on = Number(b.dataset.part) === i;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      const now = el.querySelector('.pod-now');
      if (now) {
        now.innerHTML = parts[i].title
          ? `<span class="pod-now-n">${esc(parts[i].label)}</span> ${esc(parts[i].title)}` : '';
      }
      if (audio.getAttribute('src') !== parts[i].file) audio.setAttribute('src', parts[i].file);
      if (play) audio.play().catch(() => { /* the browser may ask for a tap first */ });
    }
    el.addEventListener('click', e => {
      const b = e.target.closest('.speed');
      if (b) { const s = Number(b.dataset.speed); setSpeed(s); save('speed', s); }
      const p = e.target.closest('.pod-part');
      if (p && Number(p.dataset.part) !== part) {
        const playing = !audio.paused;
        save(posKey(part), audio.currentTime);
        choose(Number(p.dataset.part), playing);
      }
    });
    audio.addEventListener('loadedmetadata', () => {
      const t = load(posKey(part));
      if (t > 5 && t < audio.duration - 5) audio.currentTime = t;
    });
    audio.addEventListener('timeupdate', () => {
      if (Math.abs(audio.currentTime - saved) >= 5) { saved = audio.currentTime; save(posKey(part), saved); }
    });
    audio.addEventListener('pause', () => { if (!audio.ended) save(posKey(part), audio.currentTime); });
    audio.addEventListener('ended', () => {
      save(posKey(part), 0);
      if (part < parts.length - 1) choose(part + 1, true); // on to the next part
    });
    const last = Number(load('part.' + key)) || 0;
    choose(parts.length > 1 && last < parts.length ? last : 0, false);
  }

  /* ---------- search */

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
    const out = [[q, 1]];
    if (q.length >= 3 && PREFIXES.includes(q[0])) out.push([q.slice(1), 0.9]);
    if (q.length >= 4 && PREFIXES.includes(q[0]) && PREFIXES.includes(q[1])) out.push([q.slice(2), 0.85]);
    return out;
  }
  const startsWord = (text, q) => text.split(' ').some(w => w.startsWith(q));
  function score(text, q, whole) {
    if (!text) return 0;
    if (text === q) return 100;
    if (text.startsWith(q)) return 80;
    if (startsWord(text, q)) return 70;
    // inside a word only for what was typed, not for a guess with a letter taken off
    if (whole && q.length >= 2 && text.includes(q)) return 50;
    return 0;
  }
  function searchConcepts(raw) {
    const q = norm(raw);
    if (!q) return [];
    const found = [];
    for (const e of concepts) {
      let best = 0;
      for (const [v, weight] of variants(q)) {
        const whole = v === q;
        best = Math.max(best, score(e.term, v, whole) * weight);
        for (const a of e.aliases) best = Math.max(best, score(a, v, whole) * 0.95 * weight);
        if (v.length >= 3 && startsWord(e.def, v)) best = Math.max(best, 20 * weight);
      }
      // between equally good matches, the concept of the lesson on screen comes first
      if (best > 0 && shownLesson && placesOf(e.c).some(p => p.startsWith(shownLesson + '/'))) best += 8;
      if (best > 0) found.push({ c: e.c, best });
    }
    found.sort((a, b) => b.best - a.best || a.c.term.length - b.c.term.length);
    return found.slice(0, 8).map(f => f.c);
  }

  function ensureTextIndex() {
    if (!textIndex) {
      const jobs = [];
      for (const t of catalog.topics) {
        for (const l of t.lessons) jobs.push(fetchLesson(t, l).then(d => ({ t, l, d }), () => null));
      }
      textIndex = Promise.all(jobs).then(list => {
        const entries = [];
        for (const item of list) {
          if (!item) continue;
          const doc = new DOMParser().parseFromString(item.d.body, 'text/html');
          doc.querySelectorAll('.tex, .tex-block, svg').forEach(n => n.remove());
          // keep words from neighbouring boxes apart
          doc.querySelectorAll('p, li, h2, h3, h4, div, figcaption, strong, b, span, td, th').forEach(n => n.after(' '));
          for (const s of doc.querySelectorAll('section[id][data-title]')) {
            const raw = s.textContent.replace(/\s+/g, ' ').trim();
            entries.push({ topic: item.t, lesson: item.l, id: s.id, title: s.dataset.title, raw, n: normalize(raw) });
          }
        }
        return entries;
      });
      textIndex.then(entries => { if (!entries.length) textIndex = null; });
    }
    return textIndex;
  }
  function searchText(entries, raw) {
    const q = norm(raw);
    if (q.length < 2) return [];
    const out = [];
    for (const e of entries) {
      for (const [v] of variants(q)) {
        let at = -1;
        if (v === q) {
          at = e.n.text.indexOf(v);
        } else if (v.length >= 4) {
          // a guess with a letter taken off must start a word (after its own ו/ה/ב/… if any)
          const m = new RegExp('(^| )[' + PREFIXES + ']{0,2}' + escapeRe(v)).exec(e.n.text);
          if (m) at = m.index + m[0].length - v.length;
        }
        if (at < 0) continue;
        const start = e.n.map[at], end = e.n.map[at + v.length - 1] + 1;
        const from = Math.max(0, start - 45), to = Math.min(e.raw.length, end + 55);
        const snippet = (from > 0 ? '…' : '') + esc(e.raw.slice(from, start)) + '<mark>' + esc(e.raw.slice(start, end)) + '</mark>'
          + esc(e.raw.slice(end, to)) + (to < e.raw.length ? '…' : '');
        out.push({ e, snippet });
        break;
      }
      if (out.length >= 6) break;
    }
    return out;
  }

  let searchRun = 0;
  let active = -1;
  async function updateSearch() {
    const raw = searchInput.value;
    const run = ++searchRun;
    if (!raw.trim()) { closeSearch(); return; }
    const found = searchConcepts(raw);
    renderResults(raw, found, null);
    const entries = await ensureTextIndex();
    if (run !== searchRun) return;
    renderResults(raw, found, searchText(entries, raw));
  }
  function renderResults(raw, found, texts) {
    let html = '';
    if (found.length) {
      html += '<div class="sp-group">מושגים</div>' + found.map(c => {
        const place = bestPlace(c);
        return `<a class="sp-item" role="option" href="#/${esc(place)}">
          <span class="sp-term">${esc(c.term)}</span><span class="sp-def">${rich(c.def)}</span>
          <span class="sp-where">${esc(placesLabel(c, place))}</span></a>`;
      }).join('');
    }
    if (texts && texts.length) {
      html += '<div class="sp-group">מופיע בשיעורים</div>' + texts.map(({ e, snippet }) =>
        `<a class="sp-item" role="option" href="${lessonHref(e.topic, e.lesson, e.id)}">
          <span class="sp-term">${esc(e.title)}</span><span class="sp-snippet">${snippet}</span>
          <span class="sp-where">${esc(e.topic.title)} · שיעור ${e.lesson.n}</span></a>`).join('');
    }
    if (!html) {
      html = texts === null
        ? '<div class="sp-empty">מחפשים…</div>'
        : `<div class="sp-empty">לא נמצא ״${esc(raw.trim())}״. אפשר לנסות מילה קצרה יותר, או מילה אחרת.</div>`;
    }
    searchPanel.innerHTML = html;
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
  searchInput.addEventListener('focus', () => { if (catalog) ensureTextIndex(); if (searchInput.value.trim()) updateSearch(); });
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
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    if (!parts.length) return showHome();
    if (parts[0] === 'defense' && parts.length === 1) return showDefense();
    const topic = catalog.topics.find(t => t.id === parts[0]);
    if (!topic) return showNotFound();
    if (parts.length === 1) return showTopic(topic);
    const lesson = topic.lessons.find(l => String(l.n) === parts[1]);
    if (!lesson) return showNotFound();
    return showLesson(topic, lesson, parts[2] || null);
  }

  const measureHeader = () => document.documentElement.style.setProperty('--header-h', header.offsetHeight + 'px');
  window.addEventListener('resize', measureHeader);
  window.addEventListener('hashchange', route);
  measureHeader();

  fetch('content/catalog.json', { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .then(data => {
      catalog = data;
      concepts = catalog.concepts.map(c => ({
        c,
        term: norm(c.term),
        aliases: (c.aliases || []).map(norm),
        def: norm(c.def.replace(/\\\(|\\\)/g, ' '))
      }));
      document.querySelector('.brand-text').textContent = catalog.site.title;
      route();
    })
    .catch(() => {
      app.innerHTML = '<p class="error">לא הצלחתי לטעון את האתר. כדאי לבדוק את החיבור לאינטרנט ולרענן את הדף.</p>';
    });
})();
