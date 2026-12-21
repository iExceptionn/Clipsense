# Overdracht: verder werken aan Clipsense

Voor de Claude die hier verdergaat. Stand van 21 december 2026: samengevoegd in `main` en uitgebracht als 0.9.0.

## Starten

Node.js LTS, dan `npm install` en `npm start`. Als Electron zelf ontbreekt: `node node_modules/electron/install.js`. Het is gewone JavaScript zonder bundler; teksten staan in het Engels en Nederlands, commentaar in het Nederlands.

## Wat er nieuw is

- **Opnieuw zoeken annuleren** laat de bestaande clips bewerkbaar (`src/clipper/jobs.js`).
- **AI-hulp op het profiel**: helemaal lokaal, licht, zwaar of volledig door AI, plus de keuze van het Claude- en ChatGPT-model (`src/ai-settings.js`, `src/settings.js`, `src/clipper/moments.js`, `src/animator/`).
- **Proef met gratis lokale AI** via Ollama voor titels, standaard uit (`src/local-ai/`, zie de README daar).
- **Uploaden naar TikTok** (`src/upload/`, zie de README daar). Clipsense vult de uploadpagina in Chrome of Edge in (keuze op het profiel), de gebruiker klikt zelf op Plaatsen. Gebruikt `playwright-core`.

`src/local-ai/` en `src/upload/` zijn weg te halen door de map te verwijderen. De koppelregels staan bij `PROEF` en `UPLOAD` in `src/main.js`, `src/preload.js` en `src/index.html`.

## Stand van uploaden (0.9.0, als beta uitgebracht)

Getest met echte Edge en Chrome en een nagebootste TikTok-pagina, nog nooit met een echt account. Het tabblad heeft daarom BETA.

- Geplaatst telt alleen na een klik op de knop om te plaatsen (`data-e2e="post_video_button"`, of de tekst Post/Plaatsen). Weggaan van de uploadpagina zonder die klik geeft `closed`/`upUnsure`.
- Venster dicht tijdens het invullen geeft `upClosedEarly`; het eerdere `upUnsure` daar kwam door de test.
- De status bleef in een nieuwe test 12 seconden op `waiting` staan; het eerder geziene wisselen is niet meer voorgekomen.
- Berichten naar een gesloten venster worden overgeslagen (was `Object has been destroyed`).
- `playwright-core` werkt in de ingepakte app (`app.asar`) met Edge en Chrome.

Nog te doen: een echte test met het TikTok-account van de gebruiker, en kijken of TikTok het bestuurde browservenster accepteert.

## Daarna

- YouTube via de officiële Data API v3: OAuth voor desktop met PKCE (S256) en een redirect naar 127.0.0.1, scopes `youtube.upload` en `youtube.readonly`, hervatbare upload in veelvouden van 256 KB, tokens versleuteld met `safeStorage`. Stuur altijd `privacyStatus` mee, standaard `private`. Vraag of de video voor kinderen is en laat `containsSyntheticMedia` bevestigen. De gebruiker maakt zelf het Google Cloud-project; test eerst met één privévideo.
- Nog niet getest: een echte YouTube- of Twitch-video, een echte animatie, en de modellenlijst van ChatGPT. Claude-aanroepen zijn nagebootst.
- Eerder gezien, niet opgelost: "Nu updaten" waarschuwt niet als er een animatie loopt, een mislukte Twitch-chat wordt leeg bewaard en nooit opnieuw opgehaald, en de repo heeft geen automatische tests.

## Afspraken van de gebruiker over uploaden

- Upload of plaats nooit iets dat de gebruiker niet heeft goedgekeurd.
- Zelf klikken blijft de standaard. Omzeil nooit een captcha en verberg de automatisering niet.
- Deel of commit nooit ingelogde browserprofielen, tokens, uploadgeschiedenis of het OAuth-bestand van Google. Deze repo is openbaar.
