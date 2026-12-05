// Convenience lock for the site interface.
const NotesEntry = (() => {
  'use strict';
  const digest = '2204f2f125c2a5e5eb4329051de5546c9533beec192d8ba5269b01b78df7f47f';
  const key = 'yoman-app.notes-pattern.v1';
  const points = Array.from({ length: 9 }, (_, index) => ({
    x: 50 + (index % 3) * 100,
    y: 50 + Math.floor(index / 3) * 100
  }));
  let unlocked = false;

  function show(root, onUnlock, showHeaderIcon) {
    try { unlocked ||= sessionStorage.getItem(key) === digest; }
    catch { /* The page can still be unlocked for the current visit. */ }
    if (unlocked) {
      onUnlock();
      return;
    }
    root.innerHTML = `
      <header class="page-head topic-head" style="--accent:var(--amber)">
        <span class="topic-icon" aria-hidden="true">${showHeaderIcon}</span>
        <h1 tabindex="-1">הערות ומשימות</h1>
      </header>
      <section class="project-notes">
        <form class="note-form note-pattern-form">
          <h2>דפוס כניסה לתיקייה</h2>
          <p id="note-pattern-help" class="muted">העבירו אצבע בין הנקודות ברצף ושחררו בסיום. אפשר גם לבחור נקודות לפי הסדר וללחוץ ״כניסה״.</p>
          <div class="note-pattern" dir="ltr" role="group" aria-label="תשע נקודות לבחירת דפוס" aria-describedby="note-pattern-help">
            <svg viewBox="0 0 300 300" aria-hidden="true"><polyline fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
            ${points.map((_, index) => `<button type="button" aria-label="נקודה ${index + 1}" aria-pressed="false"><span></span></button>`).join('')}
          </div>
          <div class="note-actions"><button class="note-primary" type="submit" disabled>כניסה</button><button type="button" data-clear disabled>ניקוי</button></div>
          <p class="note-warning" role="alert" hidden></p>
        </form>
      </section>`;

    const form = root.querySelector('form');
    const board = form.querySelector('.note-pattern');
    const dots = Array.from(board.querySelectorAll('button'));
    const line = board.querySelector('polyline');
    const notice = form.querySelector('[role="alert"]');
    const submit = form.querySelector('button[type="submit"]');
    const clear = form.querySelector('[data-clear]');
    const pattern = [];
    let pointer = null;
    let last = null;
    let busy = false;

    function draw(tail) {
      const path = pattern.map(index => points[index]);
      if (tail && path.length) path.push(tail);
      line.setAttribute('points', path.map(({ x, y }) => `${x},${y}`).join(' '));
      dots.forEach((dot, index) => dot.setAttribute('aria-pressed', String(pattern.includes(index))));
      submit.disabled = busy || !pattern.length;
      clear.disabled = busy || !pattern.length;
    }

    function add(index) {
      if (index < 0 || pattern.includes(index)) return;
      notice.hidden = true;
      pattern.push(index);
    }

    function reset() {
      pattern.length = 0;
      draw();
    }

    async function check() {
      if (busy || !pattern.length) return;
      busy = true;
      draw();
      try {
        const input = pattern.map(index => index + 1).join('');
        const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
        const submitted = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
        if (!form.isConnected) return;
        if (submitted === digest) {
          unlocked = true;
          try { sessionStorage.setItem(key, digest); } catch { /* The current tab is already unlocked. */ }
          onUnlock();
          return;
        }
        notice.textContent = 'הדפוס שגוי. נסו שוב.';
        notice.hidden = false;
      } catch {
        notice.textContent = 'לא הצלחנו לבדוק את הדפוס. רעננו את הדף ונסו שוב.';
        notice.hidden = false;
      } finally {
        busy = false;
        reset();
      }
    }

    function position(event) {
      const rect = board.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) * 300 / rect.width,
        y: (event.clientY - rect.top) * 300 / rect.height
      };
    }

    function hit({ x, y }) {
      return points.findIndex(point => Math.hypot(point.x - x, point.y - y) <= 26);
    }

    function track(event) {
      const now = position(event);
      const distance = Math.hypot(now.x - last.x, now.y - last.y);
      const steps = Math.max(1, Math.ceil(distance / 12));
      for (let step = 1; step <= steps; step++) {
        add(hit({ x: last.x + (now.x - last.x) * step / steps, y: last.y + (now.y - last.y) * step / steps }));
      }
      last = now;
      draw(now);
    }

    board.onpointerdown = event => {
      if (busy || pointer || event.button !== 0) return;
      const start = position(event);
      const index = hit(start);
      if (index < 0) return;
      event.preventDefault();
      pointer = { id: event.pointerId, start, length: pattern.length, dragged: false };
      board.setPointerCapture(event.pointerId);
      last = start;
      add(index);
      draw();
    };
    function move(event) {
      const now = position(event);
      const state = pointer;
      if (!state.dragged && Math.hypot(now.x - state.start.x, now.y - state.start.y) > 18) {
        state.dragged = true;
        if (state.length) {
          pattern.length = 0;
          add(hit(state.start));
        }
      }
      track(event);
    }
    board.onpointermove = event => {
      if (pointer?.id === event.pointerId) move(event);
    };
    board.onpointerup = event => {
      if (pointer?.id !== event.pointerId) return;
      move(event);
      const { dragged } = pointer;
      pointer = null;
      draw();
      if (dragged) check();
    };
    board.onlostpointercapture = board.onpointercancel = event => {
      if (pointer?.id !== event.pointerId) return;
      pointer = null;
      reset();
    };
    dots.forEach((dot, index) => dot.onclick = event => {
      if (event.detail !== 0 || busy || pointer) return;
      add(index);
      draw();
    });
    clear.onclick = () => { notice.hidden = true; reset(); };
    form.onsubmit = event => { event.preventDefault(); check(); };
  }

  return { show };
})();
