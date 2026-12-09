# Design: PDF-opplasting av bilag + «Nytt skjema» – Refusjoner (Sandnes IBK)

**Dato:** 2026-12-09
**Status:** Godkjent design (muntlig «bare kjør på»), klar for implementasjon

## Bakgrunn og mål

Utlegg-modus lar i dag hvert bilag ha et **kvitteringsbilde** (valgfritt). Mange
kvitteringer/fakturaer kommer som **PDF**. Målet er å la et bilag være enten et
bilde *eller* en PDF, uten å endre resten av flyten – utdata skal fortsatt være
**én samlet refusjons-PDF** (oppsummeringsside + sider med vedlegg) bygget med
jsPDF.

I tillegg ønskes en **«Nytt skjema»**-knapp for å nullstille skjemaet til en
frisk innsending, uten å miste den lagrede profilen.

## Krav

1. Et bilag kan ha enten et bilde eller en PDF som vedlegg (fortsatt valgfritt).
2. PDF rasteriseres til bilder med **pdf.js** (vendet lokalt → offline).
3. **Alle sider** i en flersiders-PDF tas med (hver som egen side i utdata-PDF-en).
4. «Nytt skjema»-knapp nullstiller aktiv modus, men **beholder profilen**
   (navn / kontonr. / mail / lag).
5. Dommerbetaling-modus og eksisterende Utlegg-oppførsel ellers er uendret.
6. Alt forblir self-contained / offline (ingen CDN i drift).

## Arkitektur

Ren statisk side, ingen build (som i dag). Nytt bibliotek vendes lokalt.

### Nytt vendet bibliotek

- `vendor/pdf.min.js` – pdf.js 3.11.174 **UMD**-build → eksponerer `window.pdfjsLib`
  (klassisk `<script>`, fungerer i mobile/eldre Safari).
- `vendor/pdf.worker.min.js` – worker, samme versjon, same-origin.
- Lastet ned med `curl` (ikke skrevet via editor → unngår pipelock-fallgruva på
  lange minifiserte filer).
- `index.html` laster `vendor/pdf.min.js` før `utlegg.js`.
- `utlegg.js` setter `pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'`
  (same-origin → ingen nett).

### Datamodell (kun i minnet, ikke persistert)

Dagens bilag `{ id, dato, mottaker, beskrivelse, belop, img }` endres:
`img` (én dataURL|null) → **`pages`** (array av JPEG-dataURL-er, tom = ingen
vedlegg). Bilde ⇒ `pages = [dataUrl]`; PDF ⇒ `pages = [side1, side2, …]`.
Ingen migrering trengs (bilag lagres ikke i localStorage).

## Utlegg: opplasting (`renderBilag`, `.b-slot`)

- `<input type="file" accept="image/*,application/pdf">`, label «Kvittering – bilde
  eller PDF (valgfritt)».
- Ved valg:
  - MIME/endelse PDF ⇒ `pdfToImages(file)` (ny fn).
  - ellers ⇒ `processImage(file)` (eksisterende) → `[dataUrl]`.
- Mens behandling pågår: slotten får `busy` (viser «Behandler…»). Feiler parsing:
  `showToast('Kunne ikke lese filen', true)`, bilaget beholdes uten vedlegg.
- Kort-thumbnail viser **første side** (`pages[0]`). Når `pages.length > 1` vises
  en liten merkelapp «N sider».
- «✕» fjerner vedlegget: `b.pages = []`, fjerner `img`/merkelapp, nullstiller
  file-input.

### `pdfToImages(file)` (ny)

```
async function pdfToImages(file) {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const out = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(3, Math.max(1, RECEIPT_MAX_PX / Math.max(base.width, base.height)));
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // hvit bakgrunn
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    out.push(c.toDataURL('image/jpeg', RECEIPT_QUALITY));
  }
  return out;
}
```

Gjenbruker `RECEIPT_MAX_PX` (1600) og `RECEIPT_QUALITY` (0.82) fra app.js.

## Utlegg: PDF-utdata (`buildUtleggPdf`)

Siste løkke endres fra én side per `b.img` til én side per element i `b.pages`:

- Overskrift per side: `«BILAG n – MOTTAKER»`; ved flersiders:
  `«BILAG n (side k/N) – MOTTAKER»`. Bilagsnr `n` følger rad-rekkefølgen
  (tabellens nr), uendret.
- Hver side legges inn som `'JPEG'` (alle `pages` er JPEG-dataURL-er).

Validering uendret (vedlegg fortsatt valgfritt). Tabell/sum/signatur uendret.

## «Nytt skjema» (begge moduser)

- Ny knapp i `#shared-actions` (tertiær stil), `onclick="newForm()"`.
- `newForm()`: `if (!confirm('Tøm skjemaet og start på nytt? Profilen beholdes.')) return;`
  → kaller `activeReset()`.
- Ny `activeReset` ved siden av `activeValidate`/`activeBuild`; `setActiveMode`
  utvides med tredje param; `showMode` setter riktig reset-fn per modus.
- **`resetDommer()`** (app.js): nullstill kampdato→i dag, motstander,
  dommer 1/2 navn+beløp, `ref1-covers2`=false + `toggleRef2()`, `imgs.slot1/slot2`
  + DOM/`has-img`, `sigDommer.clear()`. Profil (`p-name`/`p-team`/`p-account`)
  røres ikke.
- **`resetUtlegg()`** (utlegg.js): `u-purpose`='', `bilagList=[]` → `addBilag()`
  (ett tomt), `ensureUtleggSig().clear()`, fjern evt. `invalid`/`invalid-card`.
  Profil (`u-name`/`u-account`/`u-mail`) røres ikke.

## Build-nr

`APP_VERSION` `2` → `3`; `APP_BUILD` = `2026-12-09`.

## Avgrensninger (YAGNI)

- Ingen tekst-/vektorbevaring (bevisst valgt bort – rasterisering).
- Ingen passordbeskyttede PDF-er (feiler pent med toast).
- Ingen sidevalg (alle sider tas med).
- Ingen persistering av bilag/vedlegg (som i dag).

## Risiko / fallgruver

- **Pipelock** kan gi falske token-treff på store minifiserte filer → vendes med
  `curl`, ikke editor. Ikke omgå hooken.
- `git add -A` er blokkert (dcg) → stage spesifikke filer.
- Store flersiders-PDF-er gir større utdata-PDF; akseptabelt for kvitteringer.
- pdf.js worker må være same-origin (`vendor/…`) for offline-drift.
