# Clipsense

Vindt de beste virale momenten in YouTube-video's en Twitch-streams. In ontwikkeling.

## Installeren

Download [Clipsense-Setup.exe](https://github.com/iExceptionn/Clipsense/releases/latest/download/Clipsense-Setup.exe) (Windows, 64-bit). Daarna houdt Clipsense zichzelf bijgewerkt.

## Ontwikkelen

```
npm install
npm start
```

## Nieuwe versie uitbrengen

Zet de wijzigingen van de nieuwe versie bovenaan in `src/changelog.js`, commit alles en voer dan uit:

```
npm run release:patch
```

Gebruik `release:minor` voor grotere updates. GitHub Actions bouwt de installer en publiceert de release. Geïnstalleerde apps installeren de update bij het opstarten. Draait de app al, dan zoekt hij elke vier uur en verschijnt er een updateknop.
