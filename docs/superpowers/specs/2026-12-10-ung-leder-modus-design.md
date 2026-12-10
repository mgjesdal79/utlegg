# Design: Modus «Ung leder» (honorarskjema for under 18) – Refusjoner (Sandnes IBK)

**Dato:** 2026-12-10
**Status:** Godkjent design (muntlig «ser greit ut»), klar for implementasjon

## Bakgrunn og mål

Appen har i dag to moduser: **Dommerbetaling** og **Utlegg**, begge produserer en
PDF. Ny tredje modus **«Ung leder»** er for personer **under 18 år** som har hatt et
oppdrag for klubben. Ungdommen fyller ut et honorarskjema og får ut et **PNG-bilde**
(primært for mobil) som sendes videre til sin leder. Lederen bruker så **Utlegg** for å
betale ut honoraret til ungdommen.

Utdata er bevisst et **bilde**, ikke PDF: det er enklest å dele videre fra en mobil
(Snap/SMS/Messenger/AirDrop), og mottaker er **åpen** – ingen fast e-postadresse.

## Krav

1. Tredje flis i modusvelgeren: tittel **«Ung leder»**, undertekst
   **«Tilbakebetaling til deg som Ung leder»**.
2. Skjema med feltene fra den offisielle malen (se under).
3. **Dato = åpent tekstfelt** (uavklart om det skal være fast format; fritekst nå).
4. Ungdommen **signerer selv** som utsteder (canvas, som i de andre modusene).
5. Utdata = **ett PNG-bilde**, portrett, mobil-først, Sandnes IBK sort/gul profil.
6. **Åpen deling** (Web Share på touch / nedlasting på PC). Ingen mottakerlinje.
7. Alle felt er **påkrevd** (mod11 på kontonr., honorar > 0, signatur).
8. Profil huskes på enheten; Navn + Bankkontonr. deles med de andre modusene.
9. «Nytt skjema»-knappen nullstiller modusen, men beholder profilen.
10. Alt forblir self-contained / offline (ingen nye eksterne avhengigheter).

## Skjemafelt (fra malen)

**Oppdraget** (per innsending, huskes ikke):
- Oppgave / Rolle (`ul-oppgave`)
- Lag (`ul-lag`)
- Tidsperiode (`ul-periode`) – åpent tekstfelt

**Om deg** (profil, huskes):
- Navn (`ul-name`) – delt nøkkel `profile-name`
- Adresse (`ul-address`) – ny nøkkel `profile-address`
- Postnr. / sted (`ul-zip`) – ny nøkkel `profile-zip`
- Bankkontonr. (`ul-account`) – delt nøkkel `profile-account`, mod11
- E-post / mobilnr (`ul-contact`) – **egen** nøkkel `profile-contact`

**Honorar** (per innsending):
- Honorar kr. (`ul-honorar`) – norsk beløp (`Calc.parseNOK`)
- Dato (`ul-date`) – åpent tekstfelt (forhåndsutfylt med dagens dato dd.mm.åååå)

**Underskrift**: ungdommens signatur-canvas (`ul-sig-canvas` / `ul-sig-wrapper`),
merket «Utsteders underskrift».

### Hvorfor egen nøkkel for E-post/mobilnr

Utleggs e-postfelt (`profile-mail`) valideres strengt som e-post. Ung leder-feltet
godtar **e-post eller mobilnr**, så det får sin egen nøkkel `profile-contact` og deles
**ikke** med Utlegg (unngår å forurense Utleggs e-post med et telefonnummer).

## Arkitektur

Ren statisk side, ingen build (som i dag). Ny modul `ungleder.js` speiler `utlegg.js`.

### Generalisering av utdata-flyten (app.js)

Byggefunksjonene returnerer nå `{ blob, fname, type }` der `type ∈ {'pdf','png'}`:
- `buildPdf` og `buildUtleggPdf` får `type: 'pdf'`.
- `buildUngLederImage` returnerer `type: 'png'`.

- `activeModeName` (ny global) settes av `showMode` og styrer delings-metadata
  (`MODE_SHARE`) + knapp-/mottaker-UI.
- **Forhåndsvisning**: overlay får et `<img id="preview-img">` ved siden av
  `<iframe id="preview-frame">`. `openPreview()` viser riktig element etter `type`;
  `closePreview()` nullstiller begge.
- **Deling** (`sharePdf`, type-bevisst): File får riktig MIME (`image/png` eller
  `application/pdf`); tittel/tekst hentes per modus fra `MODE_SHARE` (fikser samtidig
  at delings-teksten tidligere alltid sa «dommerutgifter»).
- **Knapp-/mottaker-UI** (`updateActionUI()`): for Ung leder skjules mottakerlinja og
  primærknapp blir **«Del bilde»** (touch) / **«Last ned bilde»** (PC). For de andre
  er oppførselen uendret.

### PNG-generering (`buildUngLederImage`, ungleder.js)

Direkte canvas-rendering (ikke jsPDF):

- `await document.fonts.ready` (hvis tilgjengelig) så Barlow er lastet før tegning.
- Forhåndslast logo (`LOGO_URL`) og signatur-dataURL som `Image`.
- Tegn på et romslig canvas ved 2× supersampling (logisk bredde 720 px), spor sluttpunkt
  `y`, og kopier den brukte høyden til et nytt canvas med eksakt høyde → `toBlob('image/png')`.
- Layout: sort header-bar + logo + «SANDNES INNEBANDYKLUBB» / «HONORARSKJEMA – UNG
  LEDER», gul linje, felt-rader (label grå + verdi mørk + underlinje), honorar i gul
  boks, signaturbilde + linje + navn + «Dato: …».
- Filnavn: `Honorar_<navn>_<i dag>.png`.

## Nullstilling / validering

- `validateUngLeder()`: alle felt påkrevd, mod11 på kontonr., honorar > 0, signatur;
  rød ramme + scroll til første feil (samme mønster som de andre modusene).
- `resetUngLeder()`: tømmer oppdrag-/honorar-/dato-felt (dato → i dag), nullstiller
  feilmarkering, `ensureUngSig().clear()`. Profilfeltene røres ikke.

## Filer

- **Ny:** `ungleder.js` – profil, signatur, validering, `buildUngLederImage`, reset.
- **Endres:** `index.html` (flis, `#mode-ung`-view, `<img id="preview-img">`,
  `<script src="ungleder.js">`, build-nr), `app.js` (type-bevisst utdata-flyt,
  `activeModeName`, `MODE_SHARE`, `updateActionUI`, ruting i `showMode`),
  `styles.css` (legg `#ul-sig-canvas` til fast-høyde-regelen, stil for `#preview-img`).

## Build-nr

`APP_VERSION` → `6` (Utlegg Bredde/Elite tok `5`); `APP_BUILD` = `2026-12-10`.

## Avgrensninger (YAGNI)

- Ingen fast mottaker / e-postutsending (åpen deling).
- Ingen PDF for denne modusen (kun PNG).
- Ingen vedlegg/opplasting (rent skjema).
- Dato som fritekst (ikke datovelger).

## Risiko / fallgruver

- **Pipelock** kan gi falske token-treff ved skriving av `ungleder.js` → skriv i
  mindre biter / omformulér, ikke omgå hooken.
- `git add -A` er blokkert (dcg) → stage spesifikke filer.
- Web-font i canvas: `document.fonts.ready` før tegning; Arial-fallback ellers.
- Signatur-canvas må ha fast CSS-høyde (ellers vokser den – kjent feil) → `#ul-sig-canvas`
  inn i samme regel som de andre.
