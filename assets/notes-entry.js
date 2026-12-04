// Convenience lock for ordinary site visitors. This is not server-side authorization.
const NotesEntry = (() => {
  'use strict';
  const digest = '1dd13fd307a5862111c47b5edec75cd5d65019ac3513ed79d87454543aafbf73';
  const key = 'yoman-app.notes-entry.v1';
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
        <form class="note-form">
          <label>קוד כניסה לתיקייה
            <input type="password" inputmode="numeric" autocomplete="off" maxlength="6" required dir="ltr">
          </label>
          <div class="note-actions"><button class="note-primary" type="submit">כניסה</button></div>
          <p class="note-warning" role="alert" hidden></p>
        </form>
      </section>`;
    const form = root.querySelector('form');
    const input = form.querySelector('input');
    const notice = form.querySelector('[role="alert"]');
    input.oninput = () => { notice.hidden = true; input.removeAttribute('aria-invalid'); };
    form.onsubmit = async event => {
      event.preventDefault();
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input.value.trim()));
        const submitted = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
        if (!form.isConnected) return;
        if (submitted !== digest) {
          input.setAttribute('aria-invalid', 'true');
          notice.textContent = 'הקוד שגוי. נסו שוב.';
          notice.hidden = false;
          input.select();
          return;
        }
        unlocked = true;
        try { sessionStorage.setItem(key, digest); } catch { /* The current tab is already unlocked. */ }
        onUnlock();
      } catch {
        notice.textContent = 'לא הצלחנו לבדוק את הקוד. רעננו את הדף ונסו שוב.';
        notice.hidden = false;
      } finally {
        button.disabled = false;
      }
    };
  }

  return { show };
})();
