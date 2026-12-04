/* Pictures of the site's pages, for saving and printing (the partners asked for it): an SVG the site draws, made into
   a PNG of 300 dots an inch, and handed over: the share sheet on an iPhone or iPad (save the image, print it), a
   download anywhere else. Nothing comes from the server: the picture is made in the page a moment before.
   Used by assets/app.js (the document pages) and by the drawing pages in שרטוטים/. */
window.pictures = (function () {
  'use strict';

  const DPI = 300;

  // svg: the text of a whole SVG, with xmlns, width and height; drawn on a canvas of W × H pixels
  async function png(svg, W, H) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      await new Promise(r => setTimeout(r, 150));   // a moment for the fonts inside the picture
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, 0, 0, W, H);
      const blob = await new Promise((ok, fail) => canvas.toBlob(b => (b ? ok(b) : fail(new Error('png'))), 'image/png'));
      canvas.width = canvas.height = 0;
      return withDpi(blob);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // marks a PNG as 300 dots an inch, so that it prints at its size: a pHYs chunk after the header
  async function withDpi(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const type = at => String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    for (let at = 8; at < bytes.length && type(at) !== 'IDAT'; at += 12 + view.getUint32(at)) {
      if (type(at) === 'pHYs') return blob;
    }
    const ppm = Math.round(DPI / 0.0254), chunk = new Uint8Array(21), out = new DataView(chunk.buffer);
    out.setUint32(0, 9);
    chunk.set([0x70, 0x48, 0x59, 0x73], 4);
    out.setUint32(8, ppm);
    out.setUint32(12, ppm);
    chunk[16] = 1;
    out.setUint32(17, crc32(chunk.subarray(4, 17)));
    return new Blob([bytes.subarray(0, 33), chunk, bytes.subarray(33)], { type: 'image/png' });
  }
  let table = null;
  function crc32(bytes) {
    if (!table) {
      table = Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
      });
    }
    let c = 0xffffffff;
    for (const x of bytes) c = table[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // An iPhone or iPad gets the share sheet, anything else downloads. False when the share sheet needs a fresh
  // tap: making the pictures took longer than a tap lets a page open it.
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  async function deliver(files) {
    if (apple && navigator.canShare && navigator.canShare({ files })) {
      try {
        await navigator.share({ files });
      } catch (e) {
        if (e.name === 'NotAllowedError') return false;
        if (e.name !== 'AbortError') throw e;
      }
      return true;
    }
    for (let i = 0; i < files.length; i++) {
      if (i) await new Promise(r => setTimeout(r, 600));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(files[i]);
      a.download = files[i].name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
    return true;
  }

  // A button that saves pictures. make(say) gives the files; say(text) shows how it goes on the button, and say()
  // brings back its own words. When the share sheet needs a fresh tap, the next tap hands the pictures over.
  async function save(b, make, say) {
    if (b.ready) {
      const files = b.ready;
      b.ready = null;
      say();
      deliver(files).catch(() => {});
      return;
    }
    b.disabled = true;
    try {
      const files = await make(say);
      b.disabled = false;
      if (await deliver(files)) say();
      else {
        b.ready = files;
        say(files.length > 1 ? 'התמונות מוכנות: הקישו כדי לשמור' : 'התמונה מוכנה: הקישו כדי לשמור');
      }
    } catch (_) {
      b.disabled = false;
      say('השמירה לא הצליחה. אפשר לנסות שוב.');
      setTimeout(() => { if (!b.ready) say(); }, 5000);
    }
  }

  return { DPI, png, save };
})();
