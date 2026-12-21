# Proef: gratis AI op deze pc

Bij "Helemaal lokaal" bedenkt een model in [Ollama](https://ollama.com) titels voor clips waarin gesproken wordt. De proef staat standaard uit; je zet hem aan op het profiel, onder AI-hulp.

## Weghalen

Verwijder deze map (`src/local-ai`). Clipsense werkt dan gewoon door zonder de proef.

Wil je ook de laatste resten weg, zoek dan op `PROEF local-ai` en haal die stukjes weg:

- `src/main.js`: het starten van de proef
- `src/preload.js`: `localAi`
- `src/index.html`: het script `local-ai/page.js`
- `src/ai-settings.js`: twee regels met `localAiPage`
- `src/clipper/jobs.js`: `hooks`

De keuze van de gebruiker staat in `%APPDATA%\Clipsense\local-ai.json`.
