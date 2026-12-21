# Clipsense

Vindt de beste virale momenten in YouTube-video's en Twitch-streams. In ontwikkeling.

## Installeren

Download [Clipsense-Setup.exe](https://github.com/iExceptionn/Clipsense/releases/latest/download/Clipsense-Setup.exe) (Windows, 64-bit). Daarna houdt Clipsense zichzelf bijgewerkt.

## Ontwikkelen

```
npm install
npm start
```

## Hoe het clippen werkt

De code staat in `src/clipper/`. Bij de eerste video haalt Clipsense [yt-dlp](https://github.com/yt-dlp/yt-dlp) en [ffmpeg](https://ffmpeg.org) op, met controle van het SHA-256-controlegetal. ffmpeg wordt overgeslagen als het al op de pc staat. Hoeveel Claude daarna doet, kiest de gebruiker bij AI-hulp (`aiHelp` in `src/settings.js`): `local` kiest zonder AI op basis van kijkers en geluid, bij `light` kiest Claude uit die lokale kandidaten, bij `heavy` zoekt hij zelf in de kijkpieken, reacties, hoofdstukken, harde momenten en ondertitels, en bij `full` vergelijkt hij de kandidaten in een tweede ronde ook met beelden en de tekst per zin. `taste.js` geeft eerdere keuzes van de gebruiker mee als voorbeeld.

Projecten staan in `%APPDATA%\Clipsense\projects`. Gedownloade video's en geëxporteerde clips staan in de videomap van de gebruiker.

## Nieuwe versie uitbrengen

Zet de wijzigingen van de nieuwe versie bovenaan in `src/changelog.js` (bij een kleine versie zoals 0.6.1 mag dat ook weg), commit alles en voer dan uit:

```
npm run release:patch
```

Gebruik `release:minor` voor grotere updates. GitHub Actions bouwt de installer en publiceert de release. Geïnstalleerde apps installeren de update bij het opstarten. Draait de app al, dan zoekt hij elke vier uur en verschijnt er een updateknop.
