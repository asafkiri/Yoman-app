// The public files always contain a blank cover. Fill only the downloaded copy.
const ProjectBook = (() => {
  const fields = [['student1','מגיש ראשון'],['id1','מספר זהות של המגיש הראשון'],['student2','מגיש שני'],['id2','מספר זהות של המגיש השני'],['mentor','מנחה']];
  const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  function personalize(bytes, values) {
    const files = fflate.unzipSync(bytes);
    const name = 'word/document.xml';
    const xml = new DOMParser().parseFromString(fflate.strFromU8(files[name]), 'application/xml');
    const filled = new Set();
    for (const tag of xml.getElementsByTagNameNS(ns, 'tag')) {
      const key = tag.getAttributeNS(ns, 'val');
      if (!fields.some(([k]) => k === key)) continue;
      const text = tag.parentNode.parentNode.getElementsByTagNameNS(ns, 't')[0];
      if (values[key]) text.textContent = values[key];
      filled.add(key);
    }
    if (filled.size !== fields.length) throw Error('cover');
    files[name] = fflate.strToU8(new XMLSerializer().serializeToString(xml));
    return new Blob([fflate.zipSync(files,{level:4})],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  }

  function show(app, chapters, drawing, esc, icon, focus) {
    const statuses = {draft:'טיוטה',check:'לבדיקה',pending:'להשלמה'};
    app.innerHTML = `<section class="book">
      <header class="book-head">
        <p class="book-kicker">הנדסאי חשמל · פרויקט גמר</p>
        <h1>ספר הפרויקט</h1>
        <p>תכנון מערכת החשמל לאולם אירועים באשדוד</p>
        <div class="book-actions">
          <a class="btn" href="book/project.docx" download>${icon('download')}הורדת הספר ב־Word</a>
          <a class="btn ghost" href="book/project.pdf" download>${icon('download')}הורדת PDF להדפסה</a>
        </div>
        <p class="book-help">זוהי טיוטה. פרקים 6–11 ממתינים להשלמה. ב־Word אפשר לערוך את הטקסט, הטבלאות והנוסחאות. לאחר עריכה יש לעדכן את תוכן העניינים ב־Word.</p>
      </header>
      <details class="book-cover">
        <summary>הוספת שמות ומספרי זהות לעותק Word אישי</summary>
        <p>כל השדות לבחירתכם. הפרטים משולבים בקובץ במכשיר בלבד. הקבצים הציבוריים נשארים עם שער ריק למילוי.</p>
        <div class="cover-fields">${fields.map(([k,label])=>`<label>${label}<input data-cover="${k}" autocomplete="off" spellcheck="false" maxlength="${k.startsWith('id')?9:70}" ${k.startsWith('id')?'inputmode="numeric" dir="ltr"':''}></label>`).join('')}</div>
        <button type="button" class="btn" data-private>הכנת עותק אישי</button>
        <button type="button" class="btn ghost" data-clear>ניקוי פרטים</button>
        <p role="status"></p>
      </details>
      <h2>פרקי הספר</h2>
      <p>אפשר להוריד כל פרק בנפרד. בפרקים שמסומנים להשלמה תמצאו כותרת ופירוט העבודה שנותרה.</p>
      <ol class="book-list">${chapters.map(([title,about,status,source],i)=>{
        const n=i+1, href=n===13?drawing:source;
        return `<li id="chapter-${n}" class="book-row">
          <div><span class="book-state ${status}">${statuses[status]}</span>
          <h3>${n}. ${esc(title)}</h3><p>${esc(about)}</p>
          ${href && href!=='#/'?`<a class="book-source" href="${esc(href)}">פתיחת ${n===13?'השרטוט':'החומר'} באתר</a>`:''}</div>
          <a class="btn ghost" href="book/chapter-${String(n).padStart(2,'0')}.docx" download aria-label="הורדת פרק ${n} ב־Word">${icon('download')}Word</a></li>`;
      }).join('')}</ol>
      <p class="book-help">שינויים שתעשו בעותק שהורדתם נשארים בו. כדי שיופיעו גם במהדורה הבאה יש לעדכן את חומרי הפרויקט באתר.</p>
    </section>`;
    const panel=app.querySelector('.book-cover'), status=panel.querySelector('[role=status]');
    const button=panel.querySelector('[data-private]');
    let url=null;
    function clear() {
      panel.querySelectorAll('input').forEach(input=>{input.value='';});
      if(url) URL.revokeObjectURL(url);
      url=null; status.replaceChildren();
    }
    panel.querySelector('[data-clear]').onclick=clear;
    panel.addEventListener('input',()=>{if(url) URL.revokeObjectURL(url);url=null;status.replaceChildren();});
    const dispose=()=>{clear();window.removeEventListener('pagehide',dispose);window.removeEventListener('hashchange',dispose);};
    window.addEventListener('pagehide',dispose);
    window.addEventListener('hashchange',dispose);
    button.onclick=async()=>{
      button.disabled=true;
      status.textContent='מכין את עמוד השער…';
      try {
        const response=await fetch('book/project.docx',{cache:'no-cache'});
        if(!response.ok) throw Error('download');
        const bytes=new Uint8Array(await response.arrayBuffer());
        if(!panel.isConnected)return;
        const values=Object.fromEntries([...panel.querySelectorAll('input')].map(input=>[input.dataset.cover,input.value.trim()]));
        if(!Object.values(values).some(Boolean)){status.textContent='מלאו לפחות שדה אחד, או הורידו את הספר עם שער ריק.';return;}
        if(url) URL.revokeObjectURL(url);
        url=URL.createObjectURL(personalize(bytes,values));
        const a=document.createElement('a');a.href=url;a.download='project-personal.docx';
        a.className='btn';a.textContent='הורדת העותק האישי ב־Word';
        status.replaceChildren(a);a.focus();
      } catch {status.textContent='הכנת העותק לא הצליחה. אפשר להוריד את הספר ולמלא את השער ישירות ב־Word.';}
      finally {button.disabled=false;}
    };
    if(focus) document.getElementById('chapter-'+focus)?.scrollIntoView();
    else window.scrollTo(0,0);
  }
  return {show};
})();
