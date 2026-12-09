// ── UTLEGG-MODUS ──────────────────────────────────────────────────
// Gjenbruker globale hjelpere fra app.js: on, processImage,
// showToast, todayISO, fmtDate, Calc.*.

// Hvert bilag: { id, dato, mottaker, beskrivelse, belop (string), img (dataUrl|null) }
let bilagList = [];
let uid = 0;

function addBilag() {
  bilagList.push({ id: ++uid, dato: todayISO(), mottaker: '', beskrivelse: '', belop: '', img: null });
  renderBilag();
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
      '</div>',
      '<div class="bilag-upload"><div class="upload-slot b-slot">',
      '  <input type="file" accept="image/*">',
      '  <div class="upload-icon">📷</div>',
      '  <div class="upload-lbl">Kvittering (valgfritt)</div>',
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

    const slot = q('.b-slot');
    on(slot.querySelector('input[type=file]'), 'change', async e => {
      const file = e.target.files[0]; if (!file) return;
      slot.classList.add('busy');
      try {
        const dataUrl = await processImage(file);
        b.img = dataUrl;
        let im = slot.querySelector('img');
        if (!im) { im = document.createElement('img'); slot.appendChild(im); }
        im.src = dataUrl;
        slot.classList.add('has-img');
      } catch (err) { showToast('Kunne ikke lese bildet', true); }
      finally { slot.classList.remove('busy'); }
    });
    on(slot.querySelector('.remove-img'), 'click', ev => {
      ev.stopPropagation(); ev.preventDefault();
      b.img = null;
      const im = slot.querySelector('img'); if (im) im.remove();
      slot.classList.remove('has-img');
      slot.querySelector('input[type=file]').value = '';
    });

    if (b.img) {
      const im = document.createElement('img'); im.src = b.img;
      slot.appendChild(im); slot.classList.add('has-img');
    }
  });
  updateTotal();
}
