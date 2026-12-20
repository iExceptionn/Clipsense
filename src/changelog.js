// Nieuwste versie bovenaan. Elke release heeft hier een blokje nodig; scripts/check-changelog.js
// controleert dat voordat npm het versienummer ophoogt.
const CHANGELOG = [
  {
    version: '0.4.1',
    date: '2026-12-20',
    title: { en: 'A calmer timeline', nl: 'Een rustigere tijdlijn' },
    changes: {
      en: ['The timeline now moves in one calm, smooth wave.'],
      nl: ['De tijdlijn beweegt nu in één rustige, vloeiende golf.'],
    },
  },
  {
    version: '0.4.0',
    date: '2026-12-20',
    title: { en: 'See what is new', nl: 'Zie wat er nieuw is' },
    changes: {
      en: [
        'The latest update now has its own place on the home page.',
        'Open an earlier version to read what changed.',
        'The timeline keeps moving and reacts when you hover over it.',
      ],
      nl: [
        'De nieuwste update heeft nu een eigen plek op het startscherm.',
        'Open een eerdere versie om te lezen wat er is veranderd.',
        'De tijdlijn blijft bewegen en reageert als je eroverheen gaat.',
      ],
    },
  },
  {
    version: '0.3.0',
    date: '2026-12-20',
    title: { en: 'Connect your Claude', nl: 'Koppel je Claude' },
    changes: {
      en: [
        'Connect Claude with your own subscription or an API key.',
        'The navigation bar now stands apart from the page.',
      ],
      nl: [
        'Koppel Claude met je eigen abonnement of een API-sleutel.',
        'De navigatiebalk staat nu los van de pagina.',
      ],
    },
  },
  {
    version: '0.2.0',
    date: '2026-12-20',
    title: { en: 'A whole new look', nl: 'Een compleet nieuw uiterlijk' },
    changes: {
      en: [
        'Bold new design, with dark and light mode.',
        'Choose the install folder, your name and your language during setup.',
        'A loading screen that installs updates and welcomes you back.',
        'A profile page for your name, language and video folder.',
      ],
      nl: [
        'Een vet nieuw ontwerp, met donkere en lichte modus.',
        'Kies bij het installeren zelf de map, je naam en je taal.',
        'Een laadscherm dat updates installeert en je welkom heet.',
        'Een profielpagina voor je naam, taal en videomap.',
      ],
    },
  },
  {
    version: '0.1.1',
    date: '2026-12-20',
    title: { en: 'The first version', nl: 'De eerste versie' },
    changes: {
      en: ['Clipsense installs on your PC and keeps itself up to date.'],
      nl: ['Clipsense staat op je pc en houdt zichzelf bijgewerkt.'],
    },
  },
];

if (typeof module !== 'undefined') module.exports = CHANGELOG;
