// ── UNG LEDER-MODUS ───────────────────────────────────────────────
// Honorarskjema for personer under 18. Fyller ut → får et PNG-bilde
// (mobil-først) som sendes til leder, som i tur bruker Utlegg for utbetaling.
// Gjenbruker globale hjelpere fra app.js: on, showToast, todayISO, fmtDate,
// Calc.*, createSignaturePad, imgToB64, getShared, setShared, LOGO_URL.

// ── PROFIL (delt navn/konto + egne adresse/postnr/kontakt) ────────
const UNG_ADDRESS_KEY = 'profile-address';
const UNG_ZIP_KEY     = 'profile-zip';
const UNG_CONTACT_KEY = 'profile-contact';

function ulVal(id) { return document.getElementById(id).value; }
function ulSet(id, val) { document.getElementById(id).value = val; }

function saveUngProfile() {
  setShared('name', ulVal('ul-name'));
  setShared('account', ulVal('ul-account'));
  localStorage.setItem(UNG_ADDRESS_KEY, ulVal('ul-address'));
  localStorage.setItem(UNG_ZIP_KEY, ulVal('ul-zip'));
  localStorage.setItem(UNG_CONTACT_KEY, ulVal('ul-contact'));
}
function loadUngProfile() {
  ulSet('ul-name', getShared('name'));
  ulSet('ul-account', getShared('account'));
  ulSet('ul-address', localStorage.getItem(UNG_ADDRESS_KEY) || '');
  ulSet('ul-zip', localStorage.getItem(UNG_ZIP_KEY) || '');
  ulSet('ul-contact', localStorage.getItem(UNG_CONTACT_KEY) || '');
  const d = document.getElementById('ul-date');
  if (d && !d.value) d.value = fmtDate(todayISO());
}

// ── SIGNATUR (lazy: canvas må være i DOM) ────────────────────────
function ensureUngSig() {
  if (!window.sigUng) {
    window.sigUng = createSignaturePad(
      document.getElementById('ul-sig-canvas'),
      document.getElementById('ul-sig-wrapper')
    );
  }
  return window.sigUng;
}
function clearUngSig() { ensureUngSig().clear(); }

// Nullstiller Ung leder-skjemaet; profilen (navn/adresse/postnr/konto/kontakt) røres ikke.
function resetUngLeder() {
  ['ul-oppgave', 'ul-lag', 'ul-periode', 'ul-honorar'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  document.getElementById('ul-date').value = fmtDate(todayISO());
  ULFIELDS.forEach(id => setUlErr(id, false));
  ensureUngSig().clear();
}

// ── VALIDERING ───────────────────────────────────────────────────
const ULFIELDS = ['ul-oppgave', 'ul-lag', 'ul-periode', 'ul-name', 'ul-address',
  'ul-zip', 'ul-account', 'ul-contact', 'ul-honorar', 'ul-date'];

function setUlErr(inputId, isOn) {
  const el = document.getElementById(inputId);
  if (!el) return;
  const field = el.closest('.field');
  el.classList.toggle('invalid', isOn);
  if (field) field.classList.toggle('show-error', isOn);
}

function validateUngLeder() {
  let firstBad = null;
  const v = id => document.getElementById(id).value.trim();
  const fail = id => { setUlErr(id, true); if (!firstBad) firstBad = document.getElementById(id); };

  ULFIELDS.forEach(id => setUlErr(id, false));

  if (!v('ul-oppgave')) fail('ul-oppgave');
  if (!v('ul-lag')) fail('ul-lag');
  if (!v('ul-periode')) fail('ul-periode');
  if (!v('ul-name')) fail('ul-name');
  if (!v('ul-address')) fail('ul-address');
  if (!v('ul-zip')) fail('ul-zip');
  if (!Calc.validAccount(v('ul-account'))) fail('ul-account');
  if (!v('ul-contact')) fail('ul-contact');
  if (Calc.parseNOK(v('ul-honorar')) <= 0) fail('ul-honorar');
  if (!v('ul-date')) fail('ul-date');

  const sig = ensureUngSig();
  sig.clearInvalid();
  if (!sig.hasSignature()) {
    sig.markInvalid();
    if (!firstBad) firstBad = document.getElementById('ul-sig-wrapper');
  }

  if (firstBad) {
    firstBad.scrollIntoView({ behavior: 'smooth', block: 'center' });
    showToast('Sjekk de markerte feltene', true);
    return false;
  }
  return true;
}

// ── PNG-GENERERING ───────────────────────────────────────────────
function ungLoadImg(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });
}

// Bygger honorarskjemaet som ett PNG-bilde og returnerer { blob, fname, type:'png' }.
async function buildUngLederImage() {
  const v = id => document.getElementById(id).value.trim();
  const oppgave = v('ul-oppgave'), lag = v('ul-lag'), periode = v('ul-periode');
  const navn = v('ul-name'), adresse = v('ul-address'), postnr = v('ul-zip');
  const konto = v('ul-account'), kontakt = v('ul-contact');
  const honorar = Calc.parseNOK(v('ul-honorar'));
  const dato = v('ul-date');

  if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }

  let logoImg = null, sigImg = null;
  try { logoImg = await ungLoadImg(LOGO_URL); } catch (e) {}
  try { sigImg = await ungLoadImg(ensureUngSig().toDataURL()); } catch (e) {}

  const S = 2, Wc = 720, M = 48;
  const big = document.createElement('canvas');
  big.width = Wc * S; big.height = 2200 * S;
  const ctx = big.getContext('2d');
  ctx.scale(S, S);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, Wc, 2200);
  ctx.textBaseline = 'alphabetic';

  // Header
  ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, Wc, 96);
  ctx.fillStyle = '#f5c800'; ctx.fillRect(0, 96, Wc, 6);
  if (logoImg && logoImg.naturalWidth) {
    const lw = 56, lh = lw * (logoImg.naturalHeight / logoImg.naturalWidth);
    ctx.drawImage(logoImg, M, (96 - lh) / 2, lw, lh);
  }
  ctx.fillStyle = '#fff';
  ctx.font = '700 25px Barlow, Arial, sans-serif';
  ctx.fillText('SANDNES INNEBANDYKLUBB', M + 72, 46);
  ctx.fillStyle = '#f5c800';
  ctx.font = '600 15px Barlow, Arial, sans-serif';
  ctx.fillText('HONORARSKJEMA – UNG LEDER', M + 72, 70);

  let y = 150;
  const field = (lbl, val) => {
    ctx.fillStyle = '#9a9a9a';
    ctx.font = '700 12px Barlow, Arial, sans-serif';
    ctx.fillText(lbl.toUpperCase(), M, y);
    ctx.fillStyle = '#141414';
    ctx.font = '400 20px Barlow, Arial, sans-serif';
    ctx.fillText(val || '–', M, y + 26);
    ctx.strokeStyle = '#dcdcdc'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(M, y + 36); ctx.lineTo(Wc - M, y + 36); ctx.stroke();
    y += 60;
  };

  field('Oppgave / Rolle', oppgave);
  field('Lag', lag);
  field('Tidsperiode', periode);
  y += 14;
  field('Navn', navn);
  field('Adresse', adresse);
  field('Postnr. / sted', postnr);
  field('Bankkontonr.', konto);
  field('E-post / mobilnr', kontakt);

  // Honorar-boks
  y += 8;
  ctx.fillStyle = '#fff7cc';
  ctx.fillRect(M, y, Wc - 2 * M, 72);
  ctx.strokeStyle = '#f5c800'; ctx.lineWidth = 2;
  ctx.strokeRect(M, y, Wc - 2 * M, 72);
  ctx.fillStyle = '#6b6b00';
  ctx.font = '700 14px Barlow, Arial, sans-serif';
  ctx.fillText('HONORAR', M + 20, y + 42);
  ctx.fillStyle = '#141414';
  ctx.font = '700 30px Barlow, Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(Calc.formatAmount(honorar) + ' kr', Wc - M - 20, y + 48);
  ctx.textAlign = 'left';
  y += 72 + 34;

  // Signatur
  ctx.fillStyle = '#9a9a9a';
  ctx.font = '700 12px Barlow, Arial, sans-serif';
  ctx.fillText('UTSTEDERS UNDERSKRIFT', M, y);
  y += 14;
  const sw = 300, sh = 120;
  ctx.strokeStyle = '#c8c8c8'; ctx.lineWidth = 1;
  ctx.strokeRect(M, y, sw, sh);
  if (sigImg && sigImg.naturalWidth) ctx.drawImage(sigImg, M, y, sw, sh);
  y += sh + 12;
  ctx.strokeStyle = '#bcbcbc';
  ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(M + sw, y); ctx.stroke();
  ctx.fillStyle = '#141414';
  ctx.font = '400 16px Barlow, Arial, sans-serif';
  ctx.fillText(navn || '–', M, y + 20);
  ctx.fillStyle = '#8a8a8a';
  ctx.font = '400 12px Barlow, Arial, sans-serif';
  ctx.fillText('Dato: ' + (dato || '–'), M, y + 38);
  y += 56;

  const H = Math.round(y + 10);
  const out = document.createElement('canvas');
  out.width = Wc * S; out.height = H * S;
  const octx = out.getContext('2d');
  octx.fillStyle = '#fff'; octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(big, 0, 0);

  const blob = await new Promise(res => out.toBlob(res, 'image/png'));
  const safe = (navn || 'ungleder').replace(/[^\w\-]+/g, '_');
  const fname = `Honorar_${safe}_${todayISO()}.png`;
  return { blob, fname, type: 'png' };
}
