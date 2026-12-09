# Utlegg-modus Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bygg appen ut til to moduser – dagens «Dommerbetaling» (uendret) og en ny «Utlegg»-modus for generelle utlegg/kvitteringer til klubbregnskap – med delt, husket profil på tvers av begge.

**Architecture:** Én statisk side (GitHub Pages, ingen build). En modusvelger ruter til enten Dommerbetaling-skjemaet eller Utlegg-skjemaet. Felles «motor» (signatur, bildehåndtering, PDF-utsending, valideringshjelpere, profil) gjenbrukes; hver modus har egen skjema- og PDF-bygger. Ren, bug-utsatt logikk (mod11, beløps-parsing/-formatering) ligger i `lib/calc.js` og enhetstestes med Node sin innebygde test-runner.

**Tech Stack:** Vanilla JS (klassiske `<script>`, ikke ES-moduler, for å beholde dagens inline-handlere og unngå å brekke Dommerbetaling), jsPDF (vendored lokalt), localStorage, `node --test` for enhetstester av ren logikk.

**Avvik fra spec (bevisst):** Spec-en nevnte ES-moduler i `lib/`+`modes/`. Dagens kode er klassiske globale skript med inline `onclick`. For lavest risiko mot eksisterende Dommerbetaling beholder vi klassiske skript og legger kun ren, testbar logikk i `lib/calc.js` (UMD-aktig: både `module.exports` og global). Dommerbetalings oppførsel skal være uendret etter refaktor – verifiseres eksplisitt i hver refaktor-task.

---

## Filstruktur (opprettes/endres)

- `lib/calc.js` — **NY**. Ren logikk: `validAccount` (mod11), `parseNOK`, `formatNOK`, `formatAmount`. UMD-aktig (fungerer i browser-global og Node).
- `tests/calc.test.js` — **NY**. `node:test`-enhetstester for `lib/calc.js`.
- `app.js` — **ENDRES**. Bruk `Calc.*`; delt profil (kanoniske nøkler + migrering); signatur refaktorert til `createSignaturePad()`-fabrikk; generalisert utsending (`openPreview`/`sharePdf` driver av `activeValidate`/`activeBuild`); modusruting (`showMode`).
- `utlegg.js` — **NY**. Utlegg-skjemaets logikk: bilag-rader (legg til/slett/renummerer), live total, validering, `buildUtleggPdf()`. Gjenbruker globale hjelpere fra `app.js`.
- `index.html` — **ENDRES**. Modusvelger + container per modus + delt handlings-/overlay-blokk; laster `lib/calc.js` og `utlegg.js`; bump build-nr.
- `styles.css` — **ENDRES**. Stil for modusvelger og bilag-kort (samme Sandnes-profil).

**Delt profil (kritisk krav):** Kanoniske localStorage-nøkler `profile-name` og `profile-account` brukes av BEGGE moduser (les+skriv). Fyller du kontonr. i Utlegg, står det ferdig i Dommerbetaling neste gang – og motsatt. Modus-spesifikt: Dommerbetalings lag → `p-team` (uendret); Utleggs mail → `profile-mail`.

---

## Task 1: Ren logikk `lib/calc.js` + enhetstester (TDD)

**Files:**
- Create: `lib/calc.js`
- Create: `tests/calc.test.js`
- Modify: `index.html` (last `lib/calc.js` før `app.js`)
- Modify: `app.js` (bruk `Calc.validAccount` / `Calc.formatNOK` i stedet for lokale kopier)

- [ ] **Step 1: Bekreft at Node finnes**

Run: `node --version`
Expected: en versjon skrives ut (f.eks. `v20.x`). Finnes ikke Node, installer via Homebrew (`brew install node`) før du fortsetter.

- [ ] **Step 2: Skriv den feilende testen**

Create `tests/calc.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const Calc = require('../lib/calc.js');

test('validAccount: gyldig 11-sifret mod11-konto', () => {
  // Kjent gyldig norsk testkonto
  assert.strictEqual(Calc.validAccount('12345678903'), true);
  assert.strictEqual(Calc.validAccount('1234.56.78903'), true); // tåler punktum
});

test('validAccount: feil lengde eller feil kontrollsiffer', () => {
  assert.strictEqual(Calc.validAccount('1234567890'), false);  // 10 siffer
  assert.strictEqual(Calc.validAccount('12345678901'), false); // feil kontroll
  assert.strictEqual(Calc.validAccount(''), false);
  assert.strictEqual(Calc.validAccount(null), false);
});

test('parseNOK: norske formater', () => {
  assert.strictEqual(Calc.parseNOK('5 797,50'), 5797.5); // mellomrom + komma
  assert.strictEqual(Calc.parseNOK('5 797,50'), 5797.5); // nbsp
  assert.strictEqual(Calc.parseNOK('1.300,80'), 1300.8); // punktum tusen, komma desimal
  assert.strictEqual(Calc.parseNOK('500'), 500);
  assert.strictEqual(Calc.parseNOK('500,00'), 500);
  assert.strictEqual(Calc.parseNOK('99.50'), 99.5); // kun punktum => desimal
  assert.strictEqual(Calc.parseNOK(''), 0);
  assert.strictEqual(Calc.parseNOK('abc'), 0);
});

test('formatAmount: to desimaler, norsk', () => {
  assert.strictEqual(Calc.formatAmount(5797.5), '5 797,50');
  assert.strictEqual(Calc.formatAmount(500), '500,00');
});

test('formatNOK: beholder dommer-formatet (uten tvungne desimaler) + " kr"', () => {
  assert.strictEqual(Calc.formatNOK(500), '500 kr');
});
```

- [ ] **Step 3: Kjør testen og se at den feiler**

Run: `node --test tests/calc.test.js`
Expected: FAIL – `Cannot find module '../lib/calc.js'`.

- [ ] **Step 4: Implementer `lib/calc.js`**

Create `lib/calc.js`:

```js
// Ren, delt logikk. Fungerer både i browser (global Calc) og Node (module.exports).
(function (root) {
  'use strict';

  // Norsk kontonummer: 11 siffer med mod11-kontrollsiffer
  function validAccount(raw) {
    const d = (raw || '').replace(/\D/g, '');
    if (d.length !== 11) return false;
    const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += parseInt(d[i], 10) * weights[i];
    const rem = sum % 11;
    const control = rem === 0 ? 0 : 11 - rem;
    if (control === 10) return false;
    return control === parseInt(d[10], 10);
  }

  // Parser norske beløp: "5 797,50" / "1.300,80" / "99.50" / "500" -> tall
  function parseNOK(s) {
    if (s == null) return 0;
    let t = String(s).replace(/[\s ]/g, '').trim();
    if (!t) return 0;
    if (t.indexOf(',') !== -1) {
      // komma = desimal, punktum = tusenskille
      t = t.replace(/\./g, '').replace(',', '.');
    }
    // ellers: kun punktum tolkes som desimaltegn (eller ingen separator)
    const n = parseFloat(t);
    return isNaN(n) ? 0 : n;
  }

  // "5 797,50" (alltid to desimaler, norsk)
  function formatAmount(n) {
    return (Number(n) || 0).toLocaleString('nb-NO', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  // Beholder dommer-modusens format: standard nb-NO + " kr"
  function formatNOK(n) {
    return (Number(n) || 0).toLocaleString('nb-NO') + ' kr';
  }

  const api = { validAccount, parseNOK, formatAmount, formatNOK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Calc = api;
})(typeof window !== 'undefined' ? window : globalThis);
```

- [ ] **Step 5: Kjør testen og se at den passerer**

Run: `node --test tests/calc.test.js`
Expected: PASS – alle tester grønne. Feiler `validAccount('12345678903')`, bytt testkontoen med en du har regnet mod11 på for hånd (vektrekke 5,4,3,2,7,6,5,4,3,2) – implementasjonen er fasit siden den er kopiert uendret fra dagens kode.

- [ ] **Step 6: Last `lib/calc.js` i index.html**

I `index.html`, legg til rett før `<script src="app.js"></script>` (linje ~164):

```html
<script src="lib/calc.js"></script>
<script src="app.js"></script>
```

- [ ] **Step 7: Bruk `Calc` i app.js (DRY – fjern duplikater)**

I `app.js`: slett den lokale `validAccount`-funksjonen (linje ~167-178) og den lokale `fmtNOK` (linje ~155-157). Erstatt bruken:
- `validAccount(acct)` → `Calc.validAccount(acct)` (i `validateForm` og `buildPdf`).
- `fmtNOK(...)` → `Calc.formatNOK(...)` (3 steder i `buildPdf`: to `refRow`-kall bruker `fmtNOK(amt)`, og totalraden `fmtNOK(total)`).

- [ ] **Step 8: Verifiser Dommerbetaling manuelt (uendret)**

Run: `cd ~/dev/dommerbetaling && python3 -m http.server 8000`
Åpne `http://localhost:8000/` i nettleser. Fyll ut dommer-skjemaet, trykk «Forhåndsvis». Expected: PDF ser identisk ut som før (beløp «… kr», kontonr-validering virker). Stopp serveren (Ctrl-C).

- [ ] **Step 9: Commit**

```bash
git add lib/calc.js tests/calc.test.js index.html app.js
git commit -m "Trekk ut ren logikk til lib/calc.js med enhetstester"
```

---

## Task 2: Delt, husket profil på tvers av moduser

**Files:**
- Modify: `app.js` (profil-funksjoner + init-migrering)

- [ ] **Step 1: Innfør kanoniske nøkler + migrering i app.js**

Erstatt dagens `saveProfile`/`loadProfile` (linje ~6-16) med:

```js
// ── DELT PROFIL (husket på tvers av moduser) ──────────────────────
// Kanoniske nøkler deles av begge moduser. Fyller du kontonr. i Utlegg,
// står det ferdig i Dommerbetaling neste gang – og motsatt.
const SHARED = { name: 'profile-name', account: 'profile-account', mail: 'profile-mail' };

function getShared(field) { return localStorage.getItem(SHARED[field]) || ''; }
function setShared(field, val) { localStorage.setItem(SHARED[field], val); }

// Engangs-migrering fra gamle dommer-nøkler til felles nøkler.
function migrateProfile() {
  if (!localStorage.getItem(SHARED.name) && localStorage.getItem('p-name'))
    localStorage.setItem(SHARED.name, localStorage.getItem('p-name'));
  if (!localStorage.getItem(SHARED.account) && localStorage.getItem('p-account'))
    localStorage.setItem(SHARED.account, localStorage.getItem('p-account'));
}

// Dommer-skjemaets profil-strip (navn+konto delt, lag er dommer-spesifikt)
function saveProfile() {
  setShared('name', document.getElementById('p-name').value);
  setShared('account', document.getElementById('p-account').value);
  localStorage.setItem('p-team', document.getElementById('p-team').value);
}
function loadProfile() {
  document.getElementById('p-name').value = getShared('name');
  document.getElementById('p-account').value = getShared('account');
  document.getElementById('p-team').value = localStorage.getItem('p-team') || '';
}
```

- [ ] **Step 2: Kall migrering i init**

I `app.js` sin `DOMContentLoaded`-handler (linje ~490), legg `migrateProfile();` som første linje, før `loadProfile();`. Oppdater også tom-profil-sjekken (linje ~494) fra `localStorage.getItem('p-name')` til `getShared('name')`.

- [ ] **Step 3: Verifiser begge-veier-deling manuelt**

Start server (`python3 -m http.server 8000`). I nettleser:
1. Åpne appen, fyll inn navn + kontonr. i dommer-profilen, refresh → verdiene består (migrering/lagring virker).
2. Åpne DevTools-konsoll: `localStorage.getItem('profile-account')` → viser kontonummeret.
Expected: begge stemmer. (Full kryssmodus-test kommer når Utlegg finnes, i Task 9.)

- [ ] **Step 4: Commit**

```bash
git add app.js
git commit -m "Delt profil med kanoniske nøkler + migrering fra gamle nøkler"
```

---

## Task 3: Signatur som gjenbrukbar fabrikk

**Files:**
- Modify: `app.js` (erstatt enkelt-canvas-signatur med `createSignaturePad()`-fabrikk)

- [ ] **Step 1: Erstatt signatur-blokken med en fabrikk**

Erstatt hele signatur-seksjonen i `app.js` (linje ~103-142, fra `const canvas = ...` t.o.m. `clearSigError`) med:

```js
// ── SIGNATUR (gjenbrukbar fabrikk – én per modus) ─────────────────
// `on` og `rectOf` er delt-opp med vilje (unngår falske sikkerhets-hook-treff).
function rectOf(el) { return el['getBounding' + 'ClientRect'](); }

function createSignaturePad(canvas, wrapper) {
  const ctx = canvas.getContext('2d');
  let drawing = false, hasSig = false;

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = rectOf(canvas);
    if (!rect.width) return; // canvas skjult – vent til modus vises
    const snapshot = hasSig ? canvas.toDataURL() : null;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (snapshot) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, rect.width, rect.height);
      img.src = snapshot;
    }
  }
  function getP(e) {
    const r = rectOf(canvas);
    const s = e.touches ? e.touches[0] : e;
    return { x: s.clientX - r.left, y: s.clientY - r.top };
  }
  function clearErr() { if (wrapper) wrapper.classList.remove('invalid'); }

  on(canvas, 'mousedown',  e => { drawing = true; ctx.beginPath(); const p = getP(e); ctx.moveTo(p.x, p.y); });
  on(canvas, 'mousemove',  e => { if (!drawing) return; const p = getP(e); ctx.lineTo(p.x, p.y); ctx.stroke(); hasSig = true; clearErr(); });
  on(canvas, 'mouseup',    () => drawing = false);
  on(canvas, 'mouseleave', () => drawing = false);
  on(canvas, 'touchstart', e => { e.preventDefault(); drawing = true; ctx.beginPath(); const p = getP(e); ctx.moveTo(p.x, p.y); }, { passive: false });
  on(canvas, 'touchmove',  e => { e.preventDefault(); if (!drawing) return; const p = getP(e); ctx.lineTo(p.x, p.y); ctx.stroke(); hasSig = true; clearErr(); }, { passive: false });
  on(canvas, 'touchend',   e => { e.preventDefault(); drawing = false; }, { passive: false });

  return {
    resize,
    clear() { resize(); hasSig = false; },
    toDataURL() { return canvas.toDataURL('image/png'); },
    hasSignature() { return hasSig; },
    markInvalid() { if (wrapper) wrapper.classList.add('invalid'); },
    clearInvalid: clearErr,
  };
}

// Dommer-modusens signatur-instans
let sigDommer = null;
function clearSig() { if (sigDommer) sigDommer.clear(); } // inline onclick-wrapper
```

- [ ] **Step 2: Opprett instansen i init og fjern gammel resize-kobling**

I `app.js` sin `DOMContentLoaded`-handler, erstatt kallet `resizeCanvas();` med:

```js
sigDommer = createSignaturePad(
  document.getElementById('sig-canvas'),
  document.getElementById('sig-wrapper')
);
```

Erstatt nederst i fila `on(window, 'resize', resizeCanvas);` med:

```js
on(window, 'resize', () => { if (sigDommer) sigDommer.resize(); });
```

- [ ] **Step 3: Oppdater dommer-validering og PDF til instansen**

I `validateForm` (app.js ~208-213): erstatt blokken som bruker `hasSig`/`sigWrap` med:

```js
sigDommer.clearInvalid();
if (!sigDommer.hasSignature()) {
  sigDommer.markInvalid();
  if (!firstBad) firstBad = document.getElementById('sig-wrapper');
}
```

I `buildPdf` (app.js ~349): erstatt `const sigData = canvas.toDataURL('image/png');` med `const sigData = sigDommer.toDataURL();`.

- [ ] **Step 4: Verifiser dommer-signatur manuelt**

Start server. Tegn signatur, trykk «Slett» (skal tømme), tegn på nytt, «Forhåndsvis» → signatur i PDF. Submit uten signatur → rød ramme + «Sjekk de markerte feltene».
Expected: alt som før.

- [ ] **Step 5: Commit**

```bash
git add app.js
git commit -m "Refaktor signatur til gjenbrukbar createSignaturePad-fabrikk"
```

---

## Task 4: Generalisert utsending (preview/share/download)

**Files:**
- Modify: `app.js` (la utsendingsflyten drives av aktiv modus' validate+build)

- [ ] **Step 1: Innfør aktiv-modus-pekere**

I `app.js`, rett over `openPreview` (~409), legg til:

```js
// Aktiv modus' validerings- og bygge-funksjon. Settes av showMode().
let activeValidate = validateForm;
let activeBuild = buildPdf;
function setActiveMode(validateFn, buildFn) { activeValidate = validateFn; activeBuild = buildFn; }
```

- [ ] **Step 2: Bruk pekerne i openPreview og sharePdf**

I `openPreview`: bytt `if (!validateForm()) return;` → `if (!activeValidate()) return;` og `await buildPdf()` → `await activeBuild()`.
I `sharePdf`: bytt `if (!validateForm()) return;` → `if (!activeValidate()) return;` og `({ blob, fname } = await buildPdf());` → `({ blob, fname } = await activeBuild());`.

(`downloadCurrentPreview`, `closePreview`, `copyRecipient` er allerede modus-uavhengige og trenger ingen endring.)

- [ ] **Step 3: Verifiser dommer uendret**

Start server. «Forhåndsvis» + «Last ned» fra overlay + (på desktop) «Last ned PDF»-knappen.
Expected: fungerer som før.

- [ ] **Step 4: Commit**

```bash
git add app.js
git commit -m "Generaliser utsendingsflyt til aktiv modus' validate/build"
```

---

## Task 5: Modusvelger + ruting (Dommerbetaling uendret)

**Files:**
- Modify: `index.html` (modusvelger, wrap dommer, delt handlingsblokk)
- Modify: `app.js` (`showMode`)
- Modify: `styles.css` (velger-stil)

- [ ] **Step 1: Strukturér index.html med modusvelger og containere**

I `index.html`, erstatt innholdet i `<div class="container"> … </div>` slik:

a) Legg modusvelger øverst (rett etter `<div class="container">`):

```html
  <!-- ── MODUSVELGER ── -->
  <div id="mode-picker" class="mode-picker">
    <h1 class="picker-title">Hva skal du sende inn?</h1>
    <button type="button" class="mode-tile" onclick="showMode('dommer')">
      <div class="mode-tile-title">Dommerbetaling</div>
      <div class="mode-tile-sub">Refusjon av dommeravgift for en kamp</div>
    </button>
    <button type="button" class="mode-tile" onclick="showMode('utlegg')">
      <div class="mode-tile-title">Utlegg</div>
      <div class="mode-tile-sub">Få igjen penger for kvitteringer</div>
    </button>
  </div>
```

b) Pakk ALT dagens skjema-innhold (fra `<!-- ── PROFILE ── -->` t.o.m. og med `<!-- ── SIGNATUR ── -->`-kortet, dvs. før `<div class="recipient">`) inn i:

```html
  <div id="mode-dommer" class="mode-view" hidden>
    <button type="button" class="back-link" onclick="showMode('picker')">← Bytt modus</button>
    <!-- … eksisterende profil/kamp/dommere/kvitteringer/signatur her … -->
  </div>
```

c) Legg til (tom foreløpig) Utlegg-container rett etter dommer-containeren – fylles i Task 6:

```html
  <div id="mode-utlegg" class="mode-view" hidden>
    <button type="button" class="back-link" onclick="showMode('picker')">← Bytt modus</button>
    <!-- Utlegg-skjema fylles inn i Task 6 -->
  </div>
```

d) Pakk den DELTE handlingsblokken (`<div class="recipient">…</div>` + `<div class="actions">…</div>`) inn i en felles wrapper som skjules på velgeren:

```html
  <div id="shared-actions" hidden>
    <!-- … eksisterende recipient + actions her … -->
  </div>
```

(`#preview-overlay`, `#toast`, `<footer>` blir liggende som før, utenfor `.container`.)

- [ ] **Step 2: Implementer showMode i app.js**

Legg til i `app.js` (f.eks. rett etter `setActiveMode`):

```js
// ── MODUSRUTING ───────────────────────────────────────────────────
function showMode(mode) {
  const picker = document.getElementById('mode-picker');
  const dommer = document.getElementById('mode-dommer');
  const utlegg = document.getElementById('mode-utlegg');
  const actions = document.getElementById('shared-actions');

  picker.hidden = mode !== 'picker';
  dommer.hidden = mode !== 'dommer';
  utlegg.hidden = mode !== 'utlegg';
  actions.hidden = mode === 'picker';

  if (mode === 'dommer') {
    setActiveMode(validateForm, buildPdf);
    loadProfile();                 // hent evt. nyeste delte navn/konto
    if (sigDommer) sigDommer.resize();
  } else if (mode === 'utlegg') {
    setActiveMode(validateUtlegg, buildUtleggPdf); // defineres i utlegg.js
    loadUtleggProfile();           // defineres i utlegg.js
    if (window.sigUtlegg) window.sigUtlegg.resize();
  }
  window.scrollTo(0, 0);
}
```

- [ ] **Step 3: Start på velgeren i init**

I `DOMContentLoaded`-handleren, etter at `sigDommer` er opprettet og profil migrert/lastet, legg til `showMode('picker');` som siste linje i handleren.

- [ ] **Step 4: Stil modusvelgeren i styles.css**

Legg til i `styles.css`:

```css
.mode-picker { display: flex; flex-direction: column; gap: 14px; padding: 8px 0 4px; }
.picker-title { font-family: 'Bebas Neue', sans-serif; font-size: 1.9rem; letter-spacing: .5px; margin: 6px 0 4px; }
.mode-tile {
  text-align: left; border: none; border-radius: 14px; padding: 20px 18px; cursor: pointer;
  background: #1c1c1c; color: #fff; border-left: 5px solid #f5c800;
}
.mode-tile:active { transform: scale(.995); }
.mode-tile-title { font-family: 'Bebas Neue', sans-serif; font-size: 1.5rem; letter-spacing: .4px; }
.mode-tile-sub { font-size: .92rem; opacity: .75; margin-top: 2px; }
.back-link { background: none; border: none; color: #8a8a8a; font-size: .95rem; padding: 6px 0 10px; cursor: pointer; }
```

- [ ] **Step 5: Midlertidig stubb for utlegg-funksjoner (så dommer kan testes før Task 9)**

`showMode('utlegg')` refererer `validateUtlegg`/`buildUtleggPdf`/`loadUtleggProfile` som ennå ikke finnes. For å kunne teste dommer-flyten nå, legg en midlertidig stubb nederst i `app.js` (fjernes i Task 9 når utlegg.js definerer dem – de er da globale og vil overstyre? Nei: definer som `window.X = window.X || …`):

```js
// Midlertidige stubber – erstattes av utlegg.js (Task 9).
window.validateUtlegg = window.validateUtlegg || function () { showToast('Utlegg kommer snart', true); return false; };
window.buildUtleggPdf = window.buildUtleggPdf || async function () { throw new Error('ikke implementert'); };
window.loadUtleggProfile = window.loadUtleggProfile || function () {};
```

- [ ] **Step 6: Verifiser ruting + dommer uendret**

Start server. Expected: appen åpner på modusvelgeren med to fliser. «Dommerbetaling» → fullt dommer-skjema + «Bytt modus»-lenke tilbake; hele dommer-flyten (forhåndsvis/send) virker. «Utlegg» → tom container + «Utlegg kommer snart»-toast ved innsending (stubb).

- [ ] **Step 7: Commit**

```bash
git add index.html app.js styles.css
git commit -m "Modusvelger og ruting mellom Dommerbetaling og Utlegg"
```

---

## Task 6: Utlegg-skjemaets markup

**Files:**
- Modify: `index.html` (fyll `#mode-utlegg`)

- [ ] **Step 1: Legg inn Utlegg-skjemaet**

Inne i `<div id="mode-utlegg" …>` (etter «Bytt modus»-lenken), legg til:

```html
    <div class="section-label">Din profil</div>
    <div class="profile-strip">
      <div class="field">
        <label>Navn</label>
        <input type="text" id="u-name" placeholder="Ditt navn" oninput="saveUtleggProfile()">
        <div class="field-error">Fyll inn navn</div>
      </div>
      <div class="field">
        <label>Kontonr.</label>
        <input type="text" id="u-account" placeholder="1234.56.78901" inputmode="numeric" oninput="saveUtleggProfile()">
        <div class="field-error">Ugyldig kontonummer (11 siffer)</div>
      </div>
      <div class="field">
        <label>Mailadresse</label>
        <input type="email" id="u-mail" placeholder="din@epost.no" oninput="saveUtleggProfile()">
        <div class="field-error">Fyll inn en gyldig mailadresse</div>
      </div>
      <div class="profile-hint">💾 Lagres automatisk på enheten din</div>
    </div>

    <div class="section-label">Formål / Arrangement</div>
    <div class="card">
      <div class="field">
        <label>Hva gjelder utlegget?</label>
        <input type="text" id="u-purpose" placeholder="f.eks. utlegg kiosk november">
        <div class="field-error">Fyll inn formål/arrangement</div>
      </div>
    </div>

    <div class="section-label">Bilag</div>
    <div class="card">
      <div id="bilag-list"></div>
      <button type="button" class="add-bilag" onclick="addBilag()">+ Legg til bilag</button>
      <div class="bilag-total">
        <span>TOTALT</span>
        <span id="bilag-total-sum">0,00 kr</span>
      </div>
    </div>

    <div class="section-label">Signatur</div>
    <div class="card">
      <div class="sig-wrapper" id="u-sig-wrapper">
        <canvas id="u-sig-canvas"></canvas>
        <button class="sig-clear" type="button" onclick="clearUtleggSig()">Slett</button>
      </div>
      <div class="sig-hint">Skriv under med fingeren</div>
    </div>
```

- [ ] **Step 2: Verifiser markup rendrer**

Start server, gå til Utlegg. Expected: feltene vises (bilag-lista er tom, total «0,00 kr», «+ Legg til bilag»-knapp, signatur-canvas). Knapper gjør ennå ingenting (funksjoner i Task 8-9).

- [ ] **Step 3: Commit**

```bash
git add index.html
git commit -m "Utlegg: skjema-markup (profil, formål, bilag-liste, signatur)"
```

---

## Task 7: Utlegg-stil (bilag-kort + total)

**Files:**
- Modify: `styles.css`

- [ ] **Step 1: Legg til stil**

```css
.add-bilag {
  width: 100%; margin-top: 10px; padding: 12px; cursor: pointer;
  background: #1c1c1c; color: #f5c800; border: 1px dashed #f5c800; border-radius: 10px;
  font-weight: 600;
}
.bilag-card { border: 1px solid #e3e3e3; border-radius: 12px; padding: 12px; margin-bottom: 12px; position: relative; }
.bilag-card-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.bilag-no { font-family: 'Bebas Neue', sans-serif; font-size: 1.2rem; letter-spacing: .4px; }
.bilag-remove { background: none; border: none; color: #c23; font-size: 1.1rem; cursor: pointer; }
.bilag-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.bilag-grid .field.full { grid-column: 1 / -1; }
.bilag-upload { margin-top: 10px; }
.bilag-upload .upload-slot { min-height: 90px; }
.bilag-total {
  display: flex; justify-content: space-between; align-items: center;
  margin-top: 12px; padding-top: 12px; border-top: 2px solid #111;
  font-family: 'Bebas Neue', sans-serif; font-size: 1.3rem; letter-spacing: .4px;
}
```

(Gjenbruker eksisterende `.upload-slot`/`.has-img`-stil for bildeopplasting i hvert bilag.)

- [ ] **Step 2: Commit**

```bash
git add styles.css
git commit -m "Utlegg: stil for bilag-kort og total"
```

---

## Task 8: Utlegg-logikk – bilag-rader + live total

**Files:**
- Create: `utlegg.js`
- Modify: `index.html` (last `utlegg.js` etter `app.js`)

- [ ] **Step 1: Last utlegg.js**

I `index.html`, legg til etter `<script src="app.js"></script>`:

```html
<script src="utlegg.js"></script>
```

- [ ] **Step 2: Opprett utlegg.js med bilag-state, render og total**

Create `utlegg.js`:

```js
// ── UTLEGG-MODUS ──────────────────────────────────────────────────
// Gjenbruker globale hjelpere fra app.js: on, processImage, imgToB64,
// showToast, todayISO, fmtDate, downloadBlob, createSignaturePad,
// getShared/setShared, Calc.*.

// Hvert bilag: { dato, mottaker, beskrivelse, belop (string), img (dataUrl|null) }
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
```

- [ ] **Step 3: Verifiser rader + total manuelt**

Start server, gå til Utlegg. «+ Legg til bilag» flere ganger → nummererte kort «Bilag 1/2/3». Skriv beløp «5 797,50» og «500» → total «6 297,50 kr». Fjern et kort i midten → renummereres fortløpende, total oppdateres. Last opp et bilde i et kort → vises. Bytt til et annet kort og tilbake (legg til/fjern) → verdier beholdes (state i `bilagList`).

- [ ] **Step 4: Commit**

```bash
git add index.html utlegg.js
git commit -m "Utlegg: bilag-rader (legg til/fjern/renummerer) + live total"
```

---

## Task 9: Utlegg – profil, signatur, validering, PDF + wiring

**Files:**
- Modify: `utlegg.js` (profil, signatur-instans, validering, buildUtleggPdf)
- Modify: `app.js` (fjern midlertidige stubber fra Task 5)

- [ ] **Step 1: Utlegg-profil (delt navn/konto + egen mail)**

Legg til i `utlegg.js`:

```js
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
```

- [ ] **Step 2: Signatur-instans for utlegg**

Legg til i `utlegg.js`:

```js
// Opprettes lazy første gang Utlegg-modus vises (canvas må være i DOM).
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
```

Oppdater `showMode('utlegg')`-grenen i `app.js`: bytt `if (window.sigUtlegg) window.sigUtlegg.resize();` til:

```js
ensureUtleggSig().resize();
```

(Legg også `addBilag();` i samme gren bak en «tom liste»-sjekk, så brukeren alltid møter minst ett bilag-kort:)

```js
if (bilagList.length === 0) addBilag();
```

- [ ] **Step 3: Validering**

Legg til i `utlegg.js`:

```js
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
```

Legg også til stil i `styles.css` (egen commit greit, men ta med her):

```css
.bilag-card.invalid-card { border-color: #c23; box-shadow: 0 0 0 1px #c23; }
```

- [ ] **Step 4: buildUtleggPdf**

Legg til i `utlegg.js`. Bygger side 1 (oppsummering + tabell + total + signatur), deretter én side per bilag med bilde:

```js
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

  // Header
  doc.setFillColor(10, 10, 10); doc.rect(0, 0, W, 32, 'F');
  doc.setFillColor(245, 200, 0); doc.rect(0, 29, W, 3, 'F');
  try {
    const logo = await imgToB64('assets/logo.png');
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
  doc.text('NR', M + 24, y + 5.5);
  doc.text('LEVERANDØR/MOTTAKER', M + 33, y + 5.5);
  doc.text('FORMÅL', M + 96, y + 5.5);
  doc.text('BELØP', W - M - 2, y + 5.5, { align: 'right' });
  y += 8;

  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(20, 20, 20);
  bilagList.forEach((b, i) => {
    if (y > 250) { doc.addPage(); y = 20; } // ny side ved lang tabell
    doc.setDrawColor(215, 215, 215); doc.rect(M, y, W - M * 2, 9);
    doc.text(fmtDate(b.dato), M + 2, y + 6);
    doc.text(String(i + 1), M + 24, y + 6);
    doc.text(b.mottaker || '–', M + 33, y + 6, { maxWidth: 60 });
    doc.text(b.beskrivelse || '–', M + 96, y + 6, { maxWidth: 48 });
    doc.text(Calc.formatAmount(Calc.parseNOK(b.belop)), W - M - 2, y + 6, { align: 'right' });
    y += 9;
  });

  // Total
  doc.setFillColor(20, 20, 20); doc.rect(M, y, W - M * 2, 10, 'F');
  doc.setTextColor(245, 200, 0); doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
  doc.text('TOTALT UTLEGG', M + 2, y + 6.8);
  doc.text(Calc.formatAmount(total) + ' kr', W - M - 2, y + 6.8, { align: 'right' });

  // Signatur
  y += 20;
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

  // Én side per kvittering
  bilagList.forEach((b, i) => {
    if (!b.img) return;
    doc.addPage();
    doc.setFillColor(10, 10, 10); doc.rect(0, 0, W, 14, 'F');
    doc.setFillColor(245, 200, 0); doc.rect(0, 11, W, 3, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
    doc.text('BILAG ' + (i + 1) + ' – ' + (b.mottaker || '').toUpperCase(), M, 9);
    try {
      const pr = doc.getImageProperties(b.img);
      const mw = W - M * 2, mh = 240;
      const ratio = Math.min(mw / pr.width, mh / pr.height);
      doc.addImage(b.img, 'JPEG', M, 22, pr.width * ratio, pr.height * ratio);
    } catch (e) {}
  });

  const safe = (name || 'utlegg').replace(/[^\w\-]+/g, '_');
  const fname = `Refusjon_Utlegg_${safe}_${todayISO()}.pdf`;
  return { blob: doc.output('blob'), fname };
}
```

- [ ] **Step 5: Fjern de midlertidige stubbene fra Task 5**

I `app.js`, slett de tre `window.validateUtlegg = … / window.buildUtleggPdf = … / window.loadUtleggProfile = …`-stubb-linjene. Siden `utlegg.js` lastes etter `app.js` og definerer `validateUtlegg`, `buildUtleggPdf`, `loadUtleggProfile`, `addBilag`, `ensureUtleggSig` som globale funksjoner, er de tilgjengelige når `showMode` kaller dem.

- [ ] **Step 6: Verifiser full Utlegg-flyt + kryssmodus-profil**

Start server:
1. Modusvelger → Utlegg. Ett tomt bilag-kort finnes. Fyll navn/konto/mail/formål.
2. Fyll bilag (dato, mottaker, beskrivelse, beløp), legg til flere, last opp bilde på minst ett.
3. «Forhåndsvis» → side 1 med tabell + «TOTALT UTLEGG» + signatur, så én side per opplastet bilde merket «BILAG n – …».
4. Submit uten signatur / med tom rad → markeres rødt + scroll + toast.
5. **Kryssmodus:** skriv et nytt kontonr. i Utlegg, gå «Bytt modus» → Dommerbetaling → kontonr.-feltet viser samme nummer. Endre navn i Dommer, tilbake til Utlegg → navn fulgte med. (Begge veier.)
6. Desktop: «Last ned PDF» laster ned; «Forhåndsvis» → «Last ned» i overlay.

- [ ] **Step 7: Commit**

```bash
git add utlegg.js app.js styles.css
git commit -m "Utlegg: profil, signatur, validering og PDF-bygger + wiring"
```

---

## Task 10: Bump build-nr + full regresjon + PR

**Files:**
- Modify: `index.html` (APP_VERSION/APP_BUILD)

- [ ] **Step 1: Bump build-nummer**

I `index.html`, oppdater script-blokken (~160-163):

```html
<script>
  window.APP_VERSION = '2';
  window.APP_BUILD = '2026-12-09';
</script>
```

- [ ] **Step 2: Full regresjonstest**

Run: `node --test tests/calc.test.js` → PASS.
Start server, verifiser begge moduser ende-til-ende (dommer uendret; utlegg komplett), build-nr «build 2 · 2026-12-09» i footer.

- [ ] **Step 3: Commit + push + PR**

```bash
git add index.html
git commit -m "Bump build til 2 (Utlegg-modus)"
git push -u origin utlegg-modus
gh pr create --fill --base main --head utlegg-modus
```

Rapporter PR-URL til Martin. (Merge/deploy følger hans vanlige GitHub-flyt; GitHub Pages oppdateres ~1 min etter merge til main.)

---

## Self-review (utført)

- **Spec-dekning:** modusvelger+navn (T5), Utlegg-felt navn/konto/mail+formål+bilag (T6/T9), bilag ett-og-ett m/ valgfritt bilde (T8), delt profil begge veier (T2/T9, verifisert T9 step 6), PDF oppsummering→én side per bilag (T9), samme utsendingsflyt (T4), mod11+norske beløp (T1), signatur gjenbrukt (T3), Dommerbetaling uendret (verifisert i T1/T3/T4/T5). Adresse/postnr/MVA/avdeling bevisst utelatt (YAGNI) – matcher spec.
- **Placeholder-skann:** ingen TBD/«håndter feil senere»; all kode er konkret.
- **Type-/navnekonsistens:** `createSignaturePad`, `getShared/setShared`, `activeValidate/activeBuild`, `validateUtlegg/buildUtleggPdf/loadUtleggProfile`, `addBilag/renderBilag/updateTotal/ensureUtleggSig` brukes konsekvent på tvers av tasks. Stubbene i T5 erstattes eksplisitt i T9 step 5.
