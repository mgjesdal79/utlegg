# Design: Utlegg-modus (generell bilag/refusjon) i Refusjoner – Sandnes IBK

**Dato:** 2026-12-09
**Status:** Godkjent design, klar for implementasjonsplan

## Bakgrunn og mål

Dagens app (`mgjesdal79/dommerbetaling`, live på GitHub Pages) lager én PDF for
refusjon av dommerpenger. Klubben håndterer i tillegg generelle utlegg via
Excel-skjema som må printes og signeres på papir før det går til regnskap
(TripleTex). Det er unødig tidsbruk.

Målet er å bygge appen ut til å **også** støtte generelle utlegg/bilag, slik at
hele flyten blir digital (inkl. tegne-signatur på skjerm, som allerede finnes og
fjerner behovet for print). Appen får to moduser som brukeren velger mellom.

Referanse: dagens papir-/Excel-skjema har struktur:
- Personblokk: Navn, Adresse, Postnr/sted, Bankkontonr., Mailadresse
- «Formål/Arrangement» (fritekst for hele innsendingen)
- «Spesifikasjon av utlegg»: tabell med rader `Dato | Bilagsnr | Leverandør/mottaker | Formål | Beløp`, med «TOTALT UTLEGG» nederst
- Bunn: Dato + håndsignatur

## Navn og moduser

- **App-tittel:** «Refusjoner – Sandnes IBK»
- **Modus 1 – «Dommerbetaling»:** uendret funksjonalitet fra i dag.
- **Modus 2 – «Utlegg»**, undertekst «Få igjen penger for kvitteringer».

Appen åpner på en **modusvelger** med to fliser (Sandnes IBK-profil). Valg av
flis viser riktig skjema; en «bytt modus»-lenke tar brukeren tilbake til
velgeren.

## Arkitektur (tilnærming A: én side, felles motor)

Ingen build-steg. Ren statisk side på GitHub Pages, ES-moduler servert rått.
Alt offline/same-origin som i dag (lokal jsPDF, same-origin logo).

Dagens monolittiske `app.js` (~20 KB) refaktoreres til delte moduler + én fil
per modus:

```
index.html            modusvelger + containere for begge skjema (skjul/vis)
styles.css            utvides (modusvelger, bilag-kort/tabell) – samme profil
app.js                oppstart + ruting: modusvelger ↔ Dommerbetaling ↔ Utlegg
lib/
  storage.js          profil i localStorage (delt + utvidet)
  signature.js        canvas-signatur (touch) – gjenbrukt uendret
  image.js            EXIF-rotasjon + nedskalering (maks 1600px) + JPEG 0.82
  pdf.js              jsPDF-init, logo, header, footer m/ build-nr
  validate.js         mod11 kontonr, feltmarkering (rød ramme) + scroll til feil
  money.js            parse/format norske beløp ("5 797,50" ↔ tall)
modes/
  dommer.js           dagens skjema + PDF (flyttet fra app.js, uendret oppførsel)
  utlegg.js           nytt skjema + PDF
vendor/jspdf.umd.min.js, assets/logo.png   som i dag
```

Refaktoren skal ikke endre Dommerbetaling-modusens oppførsel; eksisterende
funksjoner (profil-autolagring, signatur, bildehåndtering, mod11, signeringsdato,
preview/e-post/nedlasting, build-nr) gjenbrukes via de delte modulene.

### Delt profil (localStorage) – VIKTIG KRAV

De «statiske» personfeltene skal huskes i nettleseren (som i dagens
Dommerbetaling) OG **deles begge veier** mellom de to modusene. Eksempel:
fyller brukeren inn kontonummer i Utlegg-modus, skal det samme kontonummeret
stå ferdig utfylt i kontonummer-feltet i Dommerbetaling neste gang – og motsatt.

- **Felles, kanoniske nøkler** brukes for feltene som finnes i begge moduser:
  - Navn → felles nøkkel
  - Bankkontonr. → felles nøkkel
  Begge moduser LESER og SKRIVER disse samme nøklene. Endring i én modus slår
  umiddelbart gjennom i den andre.
- Modus-spesifikke felt får egne nøkler:
  - Dommerbetaling: lag/team
  - Utlegg: mailadresse
- **Migrering:** dagens nøkler (`p-name`/`p-team`/`p-account`) migreres til de
  felles nøklene ved første last, så eksisterende brukere ikke mister lagret
  navn/kontonummer. `p-team` beholdes som Dommerbetalings lag-felt.
- `storage.js` er eneste eier av lesing/skriving; begge `modes/*.js` går via den.

## Utlegg-modus: skjema

**Personinfo** (autolagres, forhåndsutfylt neste gang):
- Navn
- Bankkontonr. (mod11-validert)
- Mailadresse

(Adresse og Postnr/sted er bevisst utelatt i denne omgang; lett å legge til
senere om regnskap krever det.)

**Formål/Arrangement:** én fritekst for hele innsendingen (f.eks. «utlegg
November 26»).

**Bilag – legges inn ett og ett** via «+ Legg til bilag». Hvert bilag er et
kort/rad med:
- Dato
- Leverandør/mottaker
- Beskrivelse (tilsvarer «Formål» per rad på papirskjemaet)
- Beløp (norsk format)
- Kvitteringsbilde – **valgfritt, men anbefalt** (appen minner om det, blokkerer
  ikke innsending uten)

Bilagsnr (1, 2, 3 …) settes automatisk fra rekkefølgen. Hvert kort kan slettes;
nummerering renummereres da fortløpende. **TOTALT** summeres live nederst.

På mobil vises radene som stablede kort (ett bilde per rad er lett); på PC en
tettere tabell-lignende visning.

**Signatur:** tegne-signatur (canvas, touch) som i Dommerbetaling.
**Signeringsdato:** dagens dato, automatisk.

### Datamodell (per innsending, i minne)

```
{
  navn, bankkontonr, mail,
  formaalArrangement,
  bilag: [ { dato, leverandorMottaker, beskrivelse, belop (tall), bildeJpegDataUrl|null } ],
  signaturDataUrl,
  signeringsdato  // i dag
}
```
Bilagsnr = indeks + 1. Total = sum av `belop`.

## Utlegg-modus: PDF

**Side 1 – oppsummering** (ligner Excel-skjemaet):
- Header med logo + «Refusjon av utlegg – Sandnes IBK»
- Personinfo: Navn · Bankkontonr. · Mailadresse
- Formål/Arrangement
- Tabell: **Dato · Bilagsnr · Leverandør/mottaker · Formål · Beløp**, med
  **TOTALT UTLEGG** nederst. Lang tabell flyter naturlig til neste side før
  bilagene.
- Signaturbilde + signaturlinje + dato

**Deretter én side per kvitteringsbilde**, merket «Bilag 1 – Europris»,
«Bilag 2 – Rema» osv. slik at nummeret matcher tabellen. Rader uten bilde får
ingen bildeside, men står fortsatt i tabellen.

**Filnavn:** `Refusjon_Utlegg_<navn>_<dato>.pdf` (sanitert).

## Levering

Samme flyt som i dag: forhåndsvis + send på e-post (touch-enheter) / last ned
(PC). Build-nr i footer. Gjenbruker eksisterende leverings-/preview-kode.

## Validering (Utlegg)

Før PDF genereres:
- Navn påkrevd
- Bankkontonr. påkrevd + norsk mod11 kontrollsiffer (11 siffer)
- Mailadresse påkrevd + enkel formatsjekk
- Formål/Arrangement påkrevd
- Minst én bilag-rad, og hver rad må ha Dato + Leverandør/mottaker + Beskrivelse
  + gyldig Beløp (> 0). Bilde er valgfritt.
- Signatur påkrevd

Feil markeres med rød ramme + feilmelding og scroller til første feil (gjenbruk
av `validate.js`).

## Avgrensninger (YAGNI – ikke i denne omgang)

- Ingen direkte TripleTex-API-integrasjon; output er PDF som sendes/lastes ned
  som i dag.
- Ingen eget MVA-felt (regnskapsfører leser mva av kvitteringen).
- Ingen eget avdeling/lag/prosjekt-felt (dekkes av Formål/Arrangement +
  beskrivelse per rad).
- Ingen Adresse/Postnr-felt foreløpig.
- Ingen eksport/import av oppsett.

## Risiko / fallgruver

- **Pipelock-hooken** har tidligere gitt falske token-treff ved skriving av
  `app.js` (falsk «AWS Access ID»). Skriv store JS-filer i mindre biter / omskriv
  token-aktige mønstre. Ikke omgå hooken.
- Logo må forbli base64/same-origin i PDF (SVG-innliming trigger falsk SSN-treff).
- Norske beløp med komma-desimal og mellomrom som tusenskille må parses/formateres
  robust (`money.js`).
- Dommerbetaling-oppførsel må være uendret etter refaktor – verifiser eksplisitt.
