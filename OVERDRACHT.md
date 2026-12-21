# Overdracht: verder werken aan Clipsense

Voor de Claude die hier verdergaat. Stand van 21 december 2026, branch `ai-hulp-en-uploaden`, gemaakt vanaf `main` op 0.8.1. Het versienummer is nog niet opgehoogd en er is niets uitgebracht.

## Starten

Node.js LTS, dan `npm install` en `npm start`. Als Electron zelf ontbreekt: `node node_modules/electron/install.js`. Het is gewone JavaScript zonder bundler; teksten staan in het Engels en Nederlands, commentaar in het Nederlands.

## Wat er nieuw is

- **Opnieuw zoeken annuleren** laat de bestaande clips bewerkbaar (`src/clipper/jobs.js`).
- **AI-hulp op het profiel**: helemaal lokaal, licht, zwaar of volledig door AI, plus de keuze van het Claude- en ChatGPT-model (`src/ai-settings.js`, `src/settings.js`, `src/clipper/moments.js`, `src/animator/`).
- **Proef met gratis lokale AI** via Ollama voor titels, standaard uit (`src/local-ai/`, zie de README daar).
- **Uploaden naar TikTok** (`src/upload/`, zie de README daar). Clipsense vult de uploadpagina in Edge in, de gebruiker klikt zelf op Plaatsen. Gebruikt `playwright-core`.

`src/local-ai/` en `src/upload/` zijn weg te halen door de map te verwijderen. De koppelregels staan bij `PROEF` en `UPLOAD` in `src/main.js`, `src/preload.js` en `src/index.html`.

## Uploaden is nog niet af

Alleen getest met echte Edge en een nagebootste TikTok-pagina, nooit met een echt account. 17 van de 19 controles slaagden, waaronder inlogvenster afwachten, invullen, geplaatst herkennen, niet ingelogd herkennen, dubbele uploads weigeren en gewijzigde bestanden weigeren.

Nog uitzoeken:

1. **Status verandert tijdens het wachten op de klik.** Een video stond op `waiting`/`upClickPost`, maar 2,5 seconde later niet meer, terwijl niemand klikte. De oorzaak is onbekend: het kan de test zijn of een fout in de wachtlus van `src/upload/tiktok.js`. Los dit op voordat het uitkomt.
2. **Venster gesloten vóór het invullen** gaf `closed`/`upUnsure` in plaats van `failed`/`upClosedEarly`. Waarschijnlijk was de testpagina al ingevuld voordat het venster dichtging, maar dat is niet bevestigd.
3. Een herhaling van de test brak vroegtijdig af met `Object has been destroyed`; daarna is er niet meer getest.
4. Verlaat de gebruiker de uploadpagina binnen TikTok Studio zonder te plaatsen, dan ziet `isPosted` dat als geplaatst.
5. Niet getest: het tabblad op beeld nagekeken, de app zonder de map `src/upload`, en `playwright-core` in de ingepakte app.

## Daarna

- Uploaden toevoegen aan 0.9.0 in `src/changelog.js` (en + nl).
- YouTube via de officiële Data API v3: OAuth voor desktop met PKCE (S256) en een redirect naar 127.0.0.1, scopes `youtube.upload` en `youtube.readonly`, hervatbare upload in veelvouden van 256 KB, tokens versleuteld met `safeStorage`. Stuur altijd `privacyStatus` mee, standaard `private`. Vraag of de video voor kinderen is en laat `containsSyntheticMedia` bevestigen. De gebruiker maakt zelf het Google Cloud-project; test eerst met één privévideo.
- Nog niet getest: een echte YouTube- of Twitch-video, een echte animatie, en de modellenlijst van ChatGPT. Claude-aanroepen zijn nagebootst.
- Eerder gezien, niet opgelost: "Nu updaten" waarschuwt niet als er een animatie loopt, een mislukte Twitch-chat wordt leeg bewaard en nooit opnieuw opgehaald, en de repo heeft geen automatische tests.

## Afspraken van de gebruiker over uploaden

- Upload of plaats nooit iets dat de gebruiker niet heeft goedgekeurd.
- Zelf klikken blijft de standaard. Omzeil nooit een captcha en verberg de automatisering niet.
- Deel of commit nooit ingelogde Edge-profielen, tokens, uploadgeschiedenis of het OAuth-bestand van Google. Deze repo is openbaar.
