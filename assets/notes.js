// Shared notes backed by Firestore.
const ProjectNotes = (() => {
  'use strict';
  const origins = { team: 'הערה שלנו', mentor: 'הערת המנחה' };
  const states = { open: 'לביצוע', check: 'לבירור' };

  function show(root, icon) {
    root.innerHTML = `
      <header class="page-head topic-head" style="--accent:var(--amber)">
        <span class="topic-icon" aria-hidden="true">${icon}</span>
        <div><h1 tabindex="-1">הערות ומשימות</h1><p class="muted">תיקונים שזכרנו והערות שקיבלנו מהמנחה</p></div>
      </header>
      <section class="project-notes" aria-label="רשימת המעקב">
        <p data-cloud-status class="muted" role="status">טוען את ההערות המשותפות…</p>
        <button type="button" class="note-primary" data-new hidden>＋ הוספת הערה</button>
        <form class="note-form" hidden autocomplete="off">
          <h2>הערה חדשה</h2>
          <label>מה צריך לזכור או לשנות?
            <textarea rows="3" maxlength="4000" required placeholder="למשל, לבדוק עם המנחה מה יעד ההארה בחניה" spellcheck="false"></textarea>
          </label>
          <label>נושא (לא חובה)
            <input type="text" maxlength="160" placeholder="למשל, תאורה או טבלת הספקים" spellcheck="false">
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
        <div data-lists hidden>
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
    let cloud, entriesFromCloud, saving = false;
    const cloudStatus = find('[data-cloud-status]');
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
      add.hidden = false;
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
    async function save(previous, next) {
      if (saving || !entriesFromCloud) return;
      saving = true;
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      draw();
      try {
        if (!await cloud.save(previous, next)) {
          warn('ההערה עודכנה במכשיר אחר. פתחו את ההערה המעודכנת ונסו שוב.');
          return;
        }
        finish();
        warn();
        message.textContent = next ? 'השינוי נשמר ברשימה המשותפת.' : 'ההערה נמחקה מהרשימה המשותפת.';
      } catch {
        warn('השינוי לא נשמר בענן. בדקו את החיבור ונסו שוב.');
      } finally {
        saving = false;
        submit.disabled = false;
        draw();
      }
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
          save(item, { ...item, done: !item.done })),
        action('עריכה', '', () => edit(item)),
        action('מחיקה', 'note-delete', () => {
          if (confirm('למחוק את ההערה מהרשימה המשותפת?')) save(item, null);
        })
      );
      el.append(meta, text);
      el.append(actions);
      return el;
    }
    function draw() {
      if (!entriesFromCloud) return;
      const entries = entriesFromCloud;
      add.hidden = !form.hidden;
      add.disabled = saving;
      find('[data-lists]').hidden = false;
      const open = entries.filter(n => !n.done), done = entries.filter(n => n.done);
      find('[data-open-title]').textContent = 'מה עדיין פתוח (' + open.length + ')';
      find('summary').textContent = 'טיפלנו (' + done.length + ')';
      find('[data-open-list]').replaceChildren(...(open.length ? open.map(card) : [node('p', entries.length ? 'כל המשימות טופלו.' : 'עוד אין הערות ברשימה.', 'muted')]));
      find('[data-done-list]').replaceChildren(...(done.length ? done.map(card) : [node('p', 'כאן יופיעו הערות אחרי שתסמנו ״בוצע״.', 'muted')]));
    }
    add.onclick = () => edit(null);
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
      save(editing, next);
    };
    import('./notes-cloud.mjs').then(api => {
      if (!panel.isConnected) return;
      cloud = api;
      const stopNotes = api.watchNotes(entries => {
        entriesFromCloud = entries;
        cloudStatus.textContent = 'הרשימה משותפת. השינויים מסתנכרנים בין מכשירים.';
        draw();
      }, () => {
        cloudStatus.textContent = 'לא הצלחנו לטעון את הרשימה המשותפת. רעננו ונסו שוב.';
      });
      const observer = new MutationObserver(() => {
        if (panel.isConnected) return;
        stopNotes();
        observer.disconnect();
      });
      observer.observe(root, { childList: true });
    }).catch(() => {
      cloudStatus.textContent = 'לא הצלחנו להתחבר לרשימה המשותפת. רעננו ונסו שוב.';
    });
  }
  return { show };
})();
