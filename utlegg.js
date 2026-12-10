// ── UTLEGG-MODUS ──────────────────────────────────────────────────
// Gjenbruker globale hjelpere fra app.js: on, processImage,
// showToast, todayISO, fmtDate, Calc.*, RECEIPT_MAX_PX, RECEIPT_QUALITY.

// pdf.js (vendet lokalt) – worker må være same-origin for offline-drift.
if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
}

// Hvert bilag: { id, dato, mottaker, beskrivelse, belop (string), kategori ('Bredde'|'Elite'), pages (JPEG-dataUrl[]) }
// pages: tom = ingen vedlegg; bilde = [dataUrl]; PDF = [side1, side2, …]
// kategori: Bredde (default) | Elite – settes PER bilag; split i totalen kun hvis begge finnes.
let bilagList = [];
let uid = 0;

function addBilag() {
  bilagList.push({ id: ++uid, dato: todayISO(), mottaker: '', beskrivelse: '', belop: '', kategori: 'Bredde', pages: [] });
  renderBilag();
}

// Rasteriserer hver side i en PDF til en JPEG-dataURL (skalert mot RECEIPT_MAX_PX).
async function pdfToImages(file) {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const out = [];
  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(3, Math.max(1, RECEIPT_MAX_PX / Math.max(base.width, base.height)));
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // hvit bakgrunn (PDF kan være transparent)
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      out.push(c.toDataURL('image/jpeg', RECEIPT_QUALITY));
    }
  } finally {
    pdf.destroy();
  }
  return out;
}

function isPdfFile(file) {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
}

function removeBilag(id) {
  bilagList = bilagList.filter(b => b.id !== id);
  renderBilag();
}

function bilagField(b, key, val) {
  const row = bilagList.find(x => x.id === b);
  if (row) row[key] = val;
  if (key === 'belop') updateTotal();
}

function updateTotal() {
  const sum = bilagList.reduce((a, b) => a + Calc.parseNOK(b.belop), 0);
  document.getElementById('bilag-total-sum').textContent = Calc.formatAmount(sum) + ' kr';
}

function renderBilag() {
  const host = document.getElementById('bilag-list');
  host.textContent = '';
  bilagList.forEach((b, i) => {
    const card = document.createElement('div');
    card.className = 'bilag-card';
    card.id = 'bilag-' + b.id;
    // Bilagsnr = posisjon + 1 (renummereres alltid ved render)
    card.innerHTML = [
      '<div class="bilag-card-head">',
      '  <span class="bilag-no">Bilag ', (i + 1), '</span>',
      '  <button type="button" class="bilag-remove" title="Fjern">✕</button>',
      '</div>',
      '<div class="bilag-grid">',
      '  <div class="field"><label>Dato</label><input type="date" class="b-dato"></div>',
      '  <div class="field"><label>Beløp</label><input type="text" inputmode="decimal" class="b-belop" placeholder="0,00"></div>',
      '  <div class="field full"><label>Leverandør/mottaker</label><input type="text" class="b-mottaker" placeholder="f.eks. Rema"></div>',
      '  <div class="field full"><label>Beskrivelse</label><input type="text" class="b-besk" placeholder="f.eks. kiosk varer"></div>',
      '  <div class="field full"><label>Type</label><div class="segmented b-kat">',
      '    <button type="button" class="seg-opt" data-val="Bredde">Bredde</button>',
      '    <button type="button" class="seg-opt" data-val="Elite">Elite</button>',
      '  </div></div>',
      '</div>',
      '<div class="bilag-upload"><div class="upload-slot b-slot">',
      '  <input type="file" accept="image/*,application/pdf">',
      '  <div class="upload-icon">📎</div>',
      '  <div class="upload-lbl">Kvittering – bilde eller PDF (valgfritt)</div>',
      '  <span class="pdf-badge" hidden></span>',
      '  <button class="remove-img" type="button">✕</button>',
      '</div></div>',
    ].join('');
    host.appendChild(card);

    // Verdier + lyttere (addEventListener – unngår inline for dynamiske felt)
    const q = sel => card.querySelector(sel);
    q('.b-dato').value = b.dato;
    q('.b-belop').value = b.belop;
    q('.b-mottaker').value = b.mottaker;
    q('.b-besk').value = b.beskrivelse;

    on(q('.bilag-remove'), 'click', () => removeBilag(b.id));
    on(q('.b-dato'), 'input', e => bilagField(b.id, 'dato', e.target.value));
    on(q('.b-belop'), 'input', e => bilagField(b.id, 'belop', e.target.value));
    on(q('.b-mottaker'), 'input', e => bilagField(b.id, 'mottaker', e.target.value));
    on(q('.b-besk'), 'input', e => bilagField(b.id, 'beskrivelse', e.target.value));

    // Type-toggle per bilag (segmentert, gjenbruker .segmented/.seg-opt)
    const katWrap = q('.b-kat');
    katWrap.querySelectorAll('.seg-opt').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.val === b.kategori);
      on(btn, 'click', () => {
        b.kategori = btn.dataset.val;
        katWrap.querySelectorAll('.seg-opt').forEach(x => x.classList.toggle('active', x.dataset.val === b.kategori));
      });
    });

    const slot = q('.b-slot');
    // Tegner slottens tilstand fra b.pages (thumbnail = første side + ev. sider-merkelapp)
    const paintSlot = () => {
      const badge = slot.querySelector('.pdf-badge');
      let im = slot.querySelector('img');
      if (b.pages.length) {
        if (!im) { im = document.createElement('img'); slot.insertBefore(im, badge); }
        im.src = b.pages[0];
        slot.classList.add('has-img');
        badge.textContent = b.pages.length + ' sider';
        badge.hidden = b.pages.length <= 1;
      } else {
        if (im) im.remove();
        slot.classList.remove('has-img');
        badge.hidden = true;
      }
    };

    on(slot.querySelector('input[type=file]'), 'change', async e => {
      const file = e.target.files[0]; if (!file) return;
      slot.classList.add('busy');
      try {
        b.pages = isPdfFile(file) ? await pdfToImages(file) : [await processImage(file)];
        paintSlot();
      } catch (err) { showToast('Kunne ikke lese filen', true); }
      finally { slot.classList.remove('busy'); }
    });
    on(slot.querySelector('.remove-img'), 'click', ev => {
      ev.stopPropagation(); ev.preventDefault();
      b.pages = [];
      slot.querySelector('input[type=file]').value = '';
      paintSlot();
    });

    paintSlot();
  });
  updateTotal();
}

// ── PROFIL (delt navn/konto + egen mail) ─────────────────────────
function saveUtleggProfile() {
  setShared('name', document.getElementById('u-name').value);
  setShared('account', document.getElementById('u-account').value);
  setShared('mail', document.getElementById('u-mail').value);
}
function loadUtleggProfile() {
  document.getElementById('u-name').value = getShared('name');
  document.getElementById('u-account').value = getShared('account');
  document.getElementById('u-mail').value = getShared('mail');
}

// ── SIGNATUR (lazy: canvas må være i DOM) ────────────────────────
function ensureUtleggSig() {
  if (!window.sigUtlegg) {
    window.sigUtlegg = createSignaturePad(
      document.getElementById('u-sig-canvas'),
      document.getElementById('u-sig-wrapper')
    );
  }
  return window.sigUtlegg;
}
function clearUtleggSig() { ensureUtleggSig().clear(); }

// Nullstiller Utlegg-skjemaet; profilen (navn/konto/mail) røres ikke.
function resetUtlegg() {
  document.getElementById('u-purpose').value = '';
  ['u-name', 'u-account', 'u-mail', 'u-purpose'].forEach(id => setUErr(id, false));
  bilagList = [];
  addBilag();                 // ett tomt bilag som utgangspunkt
  ensureUtleggSig().clear();
}

// ── VALIDERING ───────────────────────────────────────────────────
function setUErr(inputId, isOn) {
  const el = document.getElementById(inputId);
  if (!el) return;
  const field = el.closest('.field');
  el.classList.toggle('invalid', isOn);
  if (field) field.classList.toggle('show-error', isOn);
}

function validateUtlegg() {
  let firstBad = null;
  const fail = el => { if (!firstBad) firstBad = el; };

  ['u-name', 'u-account', 'u-mail', 'u-purpose'].forEach(id => setUErr(id, false));

  const name = document.getElementById('u-name').value.trim();
  const acct = document.getElementById('u-account').value.trim();
  const mail = document.getElementById('u-mail').value.trim();
  const purpose = document.getElementById('u-purpose').value.trim();

  if (!name) { setUErr('u-name', true); fail(document.getElementById('u-name')); }
  if (!Calc.validAccount(acct)) { setUErr('u-account', true); fail(document.getElementById('u-account')); }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { setUErr('u-mail', true); fail(document.getElementById('u-mail')); }
  if (!purpose) { setUErr('u-purpose', true); fail(document.getElementById('u-purpose')); }

  // Minst ett bilag, hver rad: dato + mottaker + beskrivelse + beløp > 0 (bilde valgfritt)
  let badRow = null;
  if (bilagList.length === 0) {
    showToast('Legg til minst ett bilag', true);
    addBilag();
    return false;
  }
  bilagList.forEach((b, i) => {
    const card = document.getElementById('bilag-' + b.id);
    const ok = b.dato && b.mottaker.trim() && b.beskrivelse.trim() && Calc.parseNOK(b.belop) > 0;
    if (card) card.classList.toggle('invalid-card', !ok);
    if (!ok && !badRow) badRow = card;
  });

  const sig = ensureUtleggSig();
  sig.clearInvalid();
  if (!sig.hasSignature()) { sig.markInvalid(); fail(document.getElementById('u-sig-wrapper')); }

  const target = firstBad || badRow;
  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    showToast('Sjekk de markerte feltene', true);
    return false;
  }
  return true;
}

// ── PDF ──────────────────────────────────────────────────────────
async function buildUtleggPdf() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, M = 18;

  const name = document.getElementById('u-name').value.trim();
  const acct = document.getElementById('u-account').value.trim();
  const mail = document.getElementById('u-mail').value.trim();
  const purpose = document.getElementById('u-purpose').value.trim();
  const signDate = todayISO();
  const total = bilagList.reduce((a, b) => a + Calc.parseNOK(b.belop), 0);
  const sumBredde = bilagList.filter(b => (b.kategori || 'Bredde') === 'Bredde').reduce((a, b) => a + Calc.parseNOK(b.belop), 0);
  const sumElite = bilagList.filter(b => b.kategori === 'Elite').reduce((a, b) => a + Calc.parseNOK(b.belop), 0);

  // Header
  doc.setFillColor(10, 10, 10); doc.rect(0, 0, W, 32, 'F');
  doc.setFillColor(245, 200, 0); doc.rect(0, 29, W, 3, 'F');
  try {
    const logo = await imgToB64(LOGO_URL);
    const lw = 20, lh = lw * (logo.h / logo.w);
    doc.addImage(logo.data, 'PNG', M, (29 - lh) / 2, lw, lh);
  } catch (e) {}
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
  doc.text('SANDNES INNEBANDYKLUBB', M + 24, 16);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
  doc.setTextColor(245, 200, 0);
  doc.text('REFUSJON AV UTLEGG', M + 24, 23);

  const drawField = (lbl, val, x, y, w) => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(160, 160, 160);
    doc.text(lbl.toUpperCase(), x, y);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(20, 20, 20);
    doc.text(val || '–', x, y + 5.5);
    doc.setDrawColor(215, 215, 215); doc.line(x, y + 7.5, x + w, y + 7.5);
  };

  let y = 44;
  drawField('Navn', name, M, y, 80);
  drawField('Kontonummer', acct, M + 88, y, 86);
  y += 21;
  drawField('Mailadresse', mail, M, y, 80);
  drawField('Formål / Arrangement', purpose, M + 88, y, 86);

  // Tabell-header
  y += 20;
  doc.setFillColor(245, 200, 0); doc.rect(M, y, W - M * 2, 8, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(20, 20, 20);
  doc.text('DATO', M + 2, y + 5.5);
  doc.text('NR', M + 23, y + 5.5);
  doc.text('MOTTAKER', M + 30, y + 5.5);
  doc.text('FORMÅL', M + 82, y + 5.5);
  doc.text('TYPE', M + 120, y + 5.5);
  doc.text('BELØP', W - M - 2, y + 5.5, { align: 'right' });
  y += 8;

  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(20, 20, 20);
  bilagList.forEach((b, i) => {
    if (y > 250) { doc.addPage(); y = 20; } // ny side ved lang tabell
    doc.setDrawColor(215, 215, 215); doc.rect(M, y, W - M * 2, 9);
    doc.text(fmtDate(b.dato), M + 2, y + 6);
    doc.text(String(i + 1), M + 23, y + 6);
    doc.text(b.mottaker || '–', M + 30, y + 6, { maxWidth: 50 });
    doc.text(b.beskrivelse || '–', M + 82, y + 6, { maxWidth: 36 });
    doc.text(b.kategori || 'Bredde', M + 120, y + 6, { maxWidth: 24 });
    doc.text(Calc.formatAmount(Calc.parseNOK(b.belop)), W - M - 2, y + 6, { align: 'right' });
    y += 9;
  });

  // Total
  doc.setFillColor(20, 20, 20); doc.rect(M, y, W - M * 2, 10, 'F');
  doc.setTextColor(245, 200, 0); doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
  doc.text('TOTALT UTLEGG', M + 2, y + 6.8);
  doc.text(Calc.formatAmount(total) + ' kr', W - M - 2, y + 6.8, { align: 'right' });
  y += 10;

  // Herav-fordeling (Bredde/Elite) – vises alltid, under hverandre, i grått
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(90, 90, 90);
  y += 6;
  doc.text('Herav Bredde', M + 2, y);
  doc.text(Calc.formatAmount(sumBredde) + ' kr', W - M - 2, y, { align: 'right' });
  y += 6;
  doc.text('Herav Elite', M + 2, y);
  doc.text(Calc.formatAmount(sumElite) + ' kr', W - M - 2, y, { align: 'right' });

  // Signatur
  y += 14;
  if (y > 240) { doc.addPage(); y = 24; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(120, 120, 120);
  doc.text('UNDERSKRIFT', M, y);
  y += 4;
  doc.addImage(ensureUtleggSig().toDataURL(), 'PNG', M, y, 74, 25);
  doc.setDrawColor(200, 200, 200); doc.rect(M, y, 74, 25);
  y += 29;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(130, 130, 130);
  doc.line(M, y, M + 72, y); doc.line(M + 82, y, M + 118, y);
  doc.text(name, M, y + 4); doc.text(fmtDate(signDate), M + 82, y + 4);
  doc.setFontSize(7);
  doc.text('Underskrift', M, y + 8); doc.text('Signert dato', M + 82, y + 8);

  // Én side per vedleggsside (bilde = 1 side; PDF = alle sider)
  bilagList.forEach((b, i) => {
    const pages = b.pages || [];
    pages.forEach((imgData, pi) => {
      doc.addPage();
      doc.setFillColor(10, 10, 10); doc.rect(0, 0, W, 14, 'F');
      doc.setFillColor(245, 200, 0); doc.rect(0, 11, W, 3, 'F');
      doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
      const sideTxt = pages.length > 1 ? ' (side ' + (pi + 1) + '/' + pages.length + ')' : '';
      doc.text('BILAG ' + (i + 1) + sideTxt + ' – ' + (b.mottaker || '').toUpperCase(), M, 9);
      try {
        const pr = doc.getImageProperties(imgData);
        const mw = W - M * 2, mh = 240;
        const ratio = Math.min(mw / pr.width, mh / pr.height);
        doc.addImage(imgData, 'JPEG', M, 22, pr.width * ratio, pr.height * ratio);
      } catch (e) {}
    });
  });

  const safe = (name || 'utlegg').replace(/[^\w\-]+/g, '_');
  const fname = `Refusjon_Utlegg_${safe}_${todayISO()}.pdf`;
  return { blob: doc.output('blob'), fname, type: 'pdf' };
}
