// Shared notes and the pre-existing private notes stored on this device.
const ProjectNotes = (() => {
  'use strict';
  const key = 'yoman-app.project-notes.v1';
  const origins = { team: 'הערה שלנו', mentor: 'הערת המנחה' };
  const states = { open: 'לביצוע', check: 'לבירור' };

  function read() {
    const raw = localStorage.getItem(key);
    const entries = raw === null ? [] : JSON.parse(raw);
    const ids = new Set();
    if (!Array.isArray(entries)) throw Error('Invalid list');
    for (const item of entries) {
      if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id) ||
          typeof item.text !== 'string' || !item.text.trim() || typeof item.topic !== 'string' ||
          !Object.hasOwn(origins, item.origin) || !Object.hasOwn(states, item.state) ||
          typeof item.done !== 'boolean') throw Error('Invalid note');
      ids.add(item.id);
    }
    return entries;
  }

  function summary() {
    try {
      const count = read().filter(note => !note.done).length;
      if (count === 1) return 'משימה אחת פתוחה במכשיר הזה';
      if (count) return count + ' משימות פתוחות במכשיר הזה';
    } catch { /* The local view shows storage failures. */ }
    return 'רשימה משותפת והערות במכשיר';
  }

  function show(root, icon, shared = true) {
    root.innerHTML = `
      <header class="page-head topic-head" style="--accent:var(--amber)">
        <span class="topic-icon" aria-hidden="true">${icon}</span>
        <div><h1 tabindex="-1">הערות ומשימות</h1><p class="muted">תיקונים שזכרנו והערות שקיבלנו מהמנחה</p></div>
      </header>
      <section class="project-notes" aria-label="רשימת המעקב">
        <nav class="note-actions" aria-label="בחירת רשימה">
          <button type="button" data-mode ${shared ? '' : 'hidden'}>הערות במכשיר הזה</button>
          <button type="button" data-mode ${shared ? 'hidden' : ''}>הערות משותפות</button>
        </nav>
        <p data-cloud-status class="muted" role="status" ${shared ? '' : 'hidden'}></p>
        <button type="button" data-auth hidden>התחברות עם Google לעריכה</button>
        <p class="notes-privacy" ${shared ? 'hidden' : ''}><strong>רק במכשיר ובדפדפן הזה.</strong> ההערות לא נשלחות לאתר, לא מסתנכרנות עם השותף ולא נכנסות לספר הפרויקט. מי שמשתמש באותו דפדפן יכול לקרוא אותן. ניקוי נתוני האתר או סיום גלישה פרטית עלולים למחוק אותן.</p>
        <button type="button" class="note-primary" data-new>＋ הוספת הערה</button>
        <form class="note-form" hidden autocomplete="off">
          <h2>הערה חדשה</h2>
          <label>מה צריך לזכור או לשנות?
            <textarea rows="3" required placeholder="למשל, לבדוק עם המנחה מה יעד ההארה בחניה" spellcheck="false"></textarea>
          </label>
          <label>נושא (לא חובה)
            <input type="text" placeholder="למשל, תאורה או טבלת הספקים" spellcheck="false">
          </label>
          <div class="note-selects">
            <label>מקור ההערה<select data-origin><option value="team">הערה שלנו</option><option value="mentor">הערת המנחה</option></select></label>
            <label>מצב המשימה<select data-state><option value="open">לביצוע</option><option value="check">לבירור</option></select></label>
          </div>
          <p class="muted" data-closed-help hidden>המשימה כבר טופלה. המצב שתבחרו יחול אם תחזירו אותה לרשימה הפתוחה.</p>
          <div class="note-actions"><button class="note-primary" type="submit">שמירה</button><button type="button" data-cancel>ביטול</button></div>
        </form>
        <p class="note-warning" role="alert" hidden></p>
        <p class="note-message" role="status" data-message></p>
        <div data-lists>
          <h2 class="list-title" data-open-title></h2>
          <div class="note-list" data-open-list></div>
          <details class="notes-done"><summary></summary><div class="note-list" data-done-list></div></details>
        </div>
      </section>`;
    const panel = root.querySelector('.project-notes');
    const find = selector => panel.querySelector(selector);
    const add = find('[data-new]'), form = find('form'), body = find('textarea'), topic = find('input');
    const origin = find('select[data-origin]'), state = find('select[data-state]');
    const warning = find('[role="alert"]'), message = find('[data-message]');
    let editing = null;
    let cloud, entriesFromCloud, signedIn = false, canEdit = !shared, saving = false;
    const authButton = find('[data-auth]');
    const cloudStatus = find('[data-cloud-status]');
    find('button[data-mode]:not([hidden])').onclick = () => {
      if (saving || (!form.hidden && !confirm('לעבור לרשימה השנייה ולבטל את העריכה?'))) return;
      show(root, icon, !shared);
    };
    const node = (tag, text, cls) => {
      const el = document.createElement(tag);
      el.textContent = text;
      if (cls) el.className = cls;
      return el;
    };
    function warn(text = '') {
      warning.textContent = text;
      warning.hidden = !text;
      message.textContent = '';
    }
    function finish() {
      editing = null;
      form.reset();
      body.setCustomValidity('');
      form.hidden = true;
      add.hidden = !canEdit;
    }
    function edit(item) {
      warn();
      editing = item;
      find('form h2').textContent = item ? 'עריכת הערה' : 'הערה חדשה';
      find('[data-closed-help]').hidden = !item?.done;
      body.value = item?.text || '';
      topic.value = item?.topic || '';
      origin.value = item?.origin || 'team';
      state.value = item?.state || 'open';
      body.setCustomValidity('');
      add.hidden = true;
      form.hidden = false;
      draw();
      form.scrollIntoView({ block: 'start' });
      body.focus({ preventScroll: true });
    }
    async function save(previous, next, notice) {
      if (saving || !canEdit) return;
      if (shared) {
        saving = true;
        form.querySelector('button[type="submit"]').disabled = true;
        draw();
        try {
          if (!await cloud.save(previous, next)) {
            warn('ההערה עודכנה במכשיר אחר. בטלו את העריכה ופתחו את ההערה המעודכנת.');
            return;
          }
          finish();
          warn();
          message.textContent = next ? 'השינוי נשמר ברשימה המשותפת.' : 'ההערה נמחקה מהרשימה המשותפת.';
        } catch {
          warn('השינוי לא נשמר בענן. בדקו את החיבור ואת הרשאת העריכה ונסו שוב.');
        } finally {
          saving = false;
          form.querySelector('button[type="submit"]').disabled = false;
          draw();
        }
        return;
      }
      try {
        // Re-read so an edit in another tab cannot silently erase unrelated changes.
        const entries = read();
        const index = previous ? entries.findIndex(n => n.id === previous.id) : -1;
        if (previous && JSON.stringify(entries[index]) !== JSON.stringify(previous)) {
          draw();
          warn('ההערה השתנתה בחלון אחר. השינוי כאן לא נשמר. אפשר להעתיק את הטקסט, לבטל ולפתוח שוב את ההערה העדכנית.');
          return;
        }
        if (!previous) entries.unshift(next);
        else if (next) entries[index] = next;
        else entries.splice(index, 1);
        localStorage.setItem(key, JSON.stringify(entries));
      } catch {
        warn('השינוי לא נשמר. בדקו שיש מקום פנוי ושהדפדפן מאפשר שמירת נתוני אתר. כדאי להעתיק טקסט חשוב לפני היציאה.');
        return;
      }
      finish();
      draw();
      warn();
      message.textContent = notice;
      add.focus({ preventScroll: true });
    }
    function action(label, cls, run) {
      const button = node('button', label, cls);
      button.type = 'button';
      button.disabled = !form.hidden || saving;
      button.onclick = run;
      return button;
    }
    function card(item) {
      const el = node('article', '', 'note-card');
      el.dataset.state = item.done ? 'done' : item.state;
      const meta = node('div', '', 'note-meta');
      meta.append(node('span', item.done ? 'בוצע' : states[item.state], 'note-status'), node('span', origins[item.origin]));
      if (item.topic) meta.append(node('strong', item.topic));
      const text = node('p', item.text);
      text.dir = 'auto';
      const actions = node('div', '', 'note-actions');
      actions.append(
        action(item.done ? 'החזרה לרשימה' : '✓ בוצע', 'note-toggle', () =>
          save(item, { ...item, done: !item.done }, item.done ? 'ההערה חזרה לרשימה הפתוחה.' : 'העברנו את ההערה לרשימת ״טיפלנו״ למטה.')),
        action('עריכה', '', () => edit(item)),
        action('מחיקה', 'note-delete', () => {
          if (confirm(shared ? 'למחוק את ההערה מהרשימה המשותפת?' : 'למחוק את ההערה מהמכשיר? לא ניתן לשחזר אותה.')) save(item, null, 'ההערה נמחקה.');
        })
      );
      el.append(meta, text);
      if (canEdit) el.append(actions);
      return el;
    }
    function draw() {
      let entries;
      if (shared && !entriesFromCloud) {
        add.hidden = true;
        find('[data-lists]').hidden = true;
        return;
      }
      try { entries = shared ? entriesFromCloud : read(); }
      catch {
        add.disabled = true;
        find('[data-lists]').hidden = true;
        warn('לא הצלחנו לקרוא את ההערות במכשיר הזה. בדקו את הרשאות השמירה של הדפדפן ופתחו שוב את התיקייה.');
        return;
      }
      add.hidden = !form.hidden || !canEdit;
      add.disabled = saving;
      find('[data-lists]').hidden = false;
      const open = entries.filter(n => !n.done), done = entries.filter(n => n.done);
      find('[data-open-title]').textContent = 'מה עדיין פתוח (' + open.length + ')';
      find('summary').textContent = 'טיפלנו (' + done.length + ')';
      find('[data-open-list]').replaceChildren(...(open.length ? open.map(card) : [node('p', entries.length ? 'כל המשימות טופלו.' : 'עוד אין הערות ברשימה.', 'muted')]));
      find('[data-done-list]').replaceChildren(...(done.length ? done.map(card) : [node('p', 'כאן יופיעו הערות אחרי שתסמנו ״בוצע״.', 'muted')]));
    }
    add.onclick = () => { if (canEdit) edit(null); };
    find('[data-cancel]').onclick = () => { finish(); warn(); draw(); add.focus(); };
    body.oninput = () => body.setCustomValidity('');
    form.onsubmit = event => {
      event.preventDefault();
      if (!body.value.trim()) {
        body.setCustomValidity('כתבו מה צריך לזכור או לשנות.');
        body.reportValidity();
        return;
      }
      const next = { id: editing?.id || crypto.randomUUID(), text: body.value.trim(), topic: topic.value.trim(),
        origin: origin.value, state: state.value, done: editing?.done || false };
      save(editing, next, 'ההערה נשמרה במכשיר הזה.');
    };
    if (!shared) panel.addEventListener('notes-refresh', draw);
    else {
      body.maxLength = 4000;
      topic.maxLength = 160;
      cloudStatus.textContent = 'טוען את ההערות המשותפות…';
      import('./notes-cloud.mjs').then(api => {
        if (!panel.isConnected) return;
        cloud = api;
        let accessKnown = false, accessError = false, listError = false;
        function status() {
          if (listError) cloudStatus.textContent = 'לא הצלחנו לטעון את הרשימה המשותפת. אפשר לרענן ולנסות שוב.';
          else if (!entriesFromCloud) cloudStatus.textContent = 'טוען את ההערות המשותפות…';
          else if (accessError) cloudStatus.textContent = 'הרשימה פתוחה לצפייה. בדיקת הרשאת העריכה נכשלה.';
          else if (signedIn && !canEdit) cloudStatus.textContent = 'הרשימה פתוחה לצפייה. עריכה זמינה לחשבונות שקיבלו הרשאה.';
          else cloudStatus.textContent = 'כל מבקר באתר יכול לקרוא את ההערות המשותפות.';
          authButton.hidden = !accessKnown;
          authButton.textContent = signedIn ? 'התנתקות' : 'התחברות עם Google לעריכה';
          draw();
        }
        authButton.onclick = async () => {
          if (saving) return;
          authButton.disabled = true;
          try { await (signedIn ? api.logout() : api.login()); }
          catch { warn('ההתחברות או ההתנתקות לא הושלמה. אפשר לנסות שוב.'); }
          finally { authButton.disabled = false; }
        };
        const stopAccess = api.watchAccess((loggedIn, editor) => {
          accessKnown = true;
          accessError = false;
          signedIn = loggedIn;
          canEdit = editor;
          if (!editor && !form.hidden) finish();
          status();
        }, () => { accessError = true; status(); });
        const stopNotes = api.watchNotes(entries => {
          entriesFromCloud = entries;
          listError = false;
          status();
        }, () => { listError = true; status(); });
        const observer = new MutationObserver(() => {
          if (panel.isConnected) return;
          stopAccess();
          stopNotes();
          observer.disconnect();
        });
        observer.observe(root, { childList: true });
      }).catch(() => {
        cloudStatus.textContent = 'לא הצלחנו להתחבר לרשימה המשותפת. אפשר לרענן או לפתוח את ההערות במכשיר הזה.';
      });
    }
    draw();
  }
  // Refresh an already-open list when the same browser changes it in another tab.
  function refresh() {
    document.querySelector('.project-notes')?.dispatchEvent(new Event('notes-refresh'));
    const detail = document.querySelector('a[href="#/notes"].folder-tile .folder-detail');
    if (detail) detail.textContent = summary();
  }
  window.addEventListener('storage', e => { if (e.key === key || e.key === null) refresh(); });
  window.addEventListener('pageshow', e => { if (e.persisted) refresh(); });
  return { show, summary };
})();
