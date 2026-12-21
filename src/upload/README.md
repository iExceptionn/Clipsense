# Uploaden naar TikTok en YouTube

Clipsense opent TikTok in de Chrome of Edge die al op de pc staat (keuze op het profiel, `browser` in `src/settings.js`), kiest de video en vult de tekst in. De gebruiker klikt zelf op Plaatsen; automatisch klikken zit er bewust niet in.

- `browser.js`: de browser kiezen, het inlogvenster en het bestuurde venster (gedeeld)
- `tiktok.js`: het invullen van de uploadpagina van TikTok
- `youtube.js`: het invullen van het uploadvenster van YouTube Studio. De eerste regel van de tekst wordt de titel, de rest de beschrijving. De gebruiker beantwoordt zelf de vragen van YouTube en klikt zelf op Publiceren. YouTube zet de video al als privé concept klaar zodra hij gekozen is.
- `index.js`: accounts (met `platform`: `tiktok` of `youtube`), goedgekeurde video's en de wachtrij
- `page.js`, `upload.css`: het tabblad

Elk account heeft per browser een eigen profiel, in de mappen `upload/profiles` (Edge) en `upload/profiles-chrome` bij de gegevens van Clipsense. Daar staat de inlog in, dus deel die map nooit.

Past TikTok de uploadpagina aan, dan moeten in `tiktok.js` waarschijnlijk `input[type="file"]`, `div[contenteditable="true"]` of `isPosted` worden bijgewerkt. Testen zonder TikTok kan met een nagebootste pagina: zet het adres daarvan in `CLIPSENSE_TIKTOK_URL`.

## Weghalen

Verwijder deze map. Clipsense werkt dan door zonder het tabblad. Zoek op `UPLOAD` in `src/main.js`, `src/preload.js` en `src/index.html` voor de laatste regels, en voer `npm uninstall playwright-core` uit.

Past YouTube Studio het uploadvenster aan, kijk dan in `youtube.js` naar `#title-textarea`, `#description-textarea` en `#done-button`.
