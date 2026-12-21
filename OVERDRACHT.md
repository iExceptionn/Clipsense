# Overdracht: verder werken aan Clipsense

Voor de Claude die hier verdergaat. Stand van 21 december 2026: 0.9.1 is uitgebracht, 0.10.0 (stemmen, ondertitels, minder tokens) staat klaar.

## Starten

Node.js LTS, dan `npm install` en `npm start`. Als Electron zelf ontbreekt: `node node_modules/electron/install.js`. Het is gewone JavaScript zonder bundler; teksten staan in het Engels en Nederlands, commentaar in het Nederlands.

## Wat er nieuw is

- **Opnieuw zoeken annuleren** laat de bestaande clips bewerkbaar (`src/clipper/jobs.js`).
- **AI-hulp op het profiel**: helemaal lokaal, licht, zwaar of volledig door AI, plus de keuze van het Claude- en ChatGPT-model (`src/ai-settings.js`, `src/settings.js`, `src/clipper/moments.js`, `src/animator/`).
- **Proef met gratis lokale AI** via Ollama voor titels, standaard uit (`src/local-ai/`, zie de README daar).
- **Uploaden naar TikTok** (`src/upload/`, zie de README daar). Clipsense vult de uploadpagina in Chrome of Edge in (keuze op het profiel), de gebruiker klikt zelf op Plaatsen. Gebruikt `playwright-core`.

### Animaties (0.10.0)

- **Stem**: Kokoro via `sherpa-onnx-node` (Apache 2.0), op de processor. Het model (132 MB) komt bij eerste gebruik in `userData/tools/kokoro` (`src/clipper/tools.js`). In Electron moet `generateAsync` `enableExternalBuffer: false` krijgen, en een lege extra woordenlijst laat de stem na één woord stoppen (`src/animator/voice.js`). De addon staat via `asarUnpack` buiten `app.asar`.
- **Natuurlijke stemmen (0.11.0)**: Qwen3-TTS (Apache 2.0) op een NVIDIA-videokaart vanaf 6 GB (`src/animator/qwen.js`, `qwen/worker.py`). Bij installeren haalt `uv` een eigen Python 3.12 met torch cu128 en `qwen-tts` op in `userData/tools/qwen` (ongeveer 9 GB met het model; 0.6B-model onder 7,5 GB videogeheugen). De worker praat via regels JSON (`@@` op stdout). Een stem is een referentieopname plus tekst (`REF_TEXT` in `voice.js`): de zes ingebouwde staan in `src/voices`, eigen stemmen worden met het VoiceDesign-model gemaakt (nog eens 4,3 GB, pas bij eerste gebruik). Direct na de installatie kan Windows `python.exe` even op slot houden (EPERM); daarom wordt het opnieuw geprobeerd.
- **Ondertitels** tekent `src/animator/stage/stage.js` zelf boven op de animatie. De plek moet gelijk blijven aan `captionBand` in `writer.js`.
- **Opnieuw opnemen zonder AI** (`revoice` in `src/animator/index.js`): dezelfde code, nieuwe tekst, stem of ondertitels.
- **Minder tokens**: de regels gaan als systeemprompt mee (bij Claude Code via `--system-prompt-file`, dat vervangt de grote prompt van Claude Code). Aanpassen, repareren en nakijken geven `edits` (zoeken/vervangen) terug; passen die niet, dan wordt één keer de hele module gevraagd.
- **Bouwstenen**: `kit` en `addons` in `stage.js`. electron-builder laat mappen met de naam `examples` in node_modules altijd weg, daarom komen de addons via een FileSet in `three-addons/`. Het 3D-lettertype maak je met `scripts/make-font3d.py`.

`src/local-ai/` en `src/upload/` zijn weg te halen door de map te verwijderen. De koppelregels staan bij `PROEF` en `UPLOAD` in `src/main.js`, `src/preload.js` en `src/index.html`.

## Stand van uploaden (0.9.0, als beta uitgebracht)

Getest met echte Edge en Chrome en een nagebootste TikTok-pagina, nog nooit met een echt account. Het tabblad heeft daarom BETA.

- Geplaatst telt alleen na een klik op de knop om te plaatsen (`data-e2e="post_video_button"`, of de tekst Post/Plaatsen). Weggaan van de uploadpagina zonder die klik geeft `closed`/`upUnsure`.
- Venster dicht tijdens het invullen geeft `upClosedEarly`; het eerdere `upUnsure` daar kwam door de test.
- De status bleef in een nieuwe test 12 seconden op `waiting` staan; het eerder geziene wisselen is niet meer voorgekomen.
- Berichten naar een gesloten venster worden overgeslagen (was `Object has been destroyed`).
- `playwright-core` werkt in de ingepakte app (`app.asar`) met Edge en Chrome.

Nog te doen: een echte test met het TikTok-account van de gebruiker, en kijken of TikTok het bestuurde browservenster accepteert.

Sinds 0.12.0 kan een account ook van YouTube zijn (keuze bij Account toevoegen, logo achter de naam). YouTube gaat net als TikTok via de browser, via YouTube Studio (`youtube.js`), niet via de Data API; zo is geen Google Cloud-project nodig. Nog nooit getest met een echt YouTube-account. Als Google het bestuurde venster weigert, is de Data API hieronder het alternatief.

## Daarna

- YouTube via de officiële Data API v3: OAuth voor desktop met PKCE (S256) en een redirect naar 127.0.0.1, scopes `youtube.upload` en `youtube.readonly`, hervatbare upload in veelvouden van 256 KB, tokens versleuteld met `safeStorage`. Stuur altijd `privacyStatus` mee, standaard `private`. Vraag of de video voor kinderen is en laat `containsSyntheticMedia` bevestigen. De gebruiker maakt zelf het Google Cloud-project; test eerst met één privévideo.
- Nog niet getest: een echte YouTube- of Twitch-video, een echte animatie, en de modellenlijst van ChatGPT. Claude-aanroepen zijn nagebootst.
- Eerder gezien, niet opgelost: "Nu updaten" waarschuwt niet als er een animatie loopt, een mislukte Twitch-chat wordt leeg bewaard en nooit opnieuw opgehaald, en de repo heeft geen automatische tests.

## Afspraken van de gebruiker over uploaden

- Upload of plaats nooit iets dat de gebruiker niet heeft goedgekeurd.
- Zelf klikken blijft de standaard. Omzeil nooit een captcha en verberg de automatisering niet.
- Deel of commit nooit ingelogde browserprofielen, tokens, uploadgeschiedenis of het OAuth-bestand van Google. Deze repo is openbaar.
