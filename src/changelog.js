// Nieuwste versie bovenaan. Elke release heeft hier een blokje nodig, behalve kleine zoals 0.6.1; scripts/check-changelog.js
// controleert dat voordat npm het versienummer ophoogt.
const CHANGELOG = [
  {
    version: '0.13.0',
    date: '2026-12-22',
    title: { en: 'Your own style per channel', nl: 'Je eigen stijl per kanaal' },
    changes: {
      en: [
        'Choose the look of an animation: fourteen styles, from comic book and pixel art to cinematic and chalkboard. Or let Clipsense surprise you.',
        'Pick the colours and the music yourself, from lo-fi and jazz to chiptune, or only sound effects or silence.',
        'Save your choices as a theme, for example one per channel, with fixed wishes such as a mascot or your channel name.',
        'Animations can now also be 30 seconds or a minute long.',
      ],
      nl: [
        'Kies de uitstraling van een animatie: veertien stijlen, van stripboek en pixel-art tot filmisch en krijtbord. Of laat Clipsense je verrassen.',
        'Kies zelf de kleuren en de muziek, van lo-fi en jazz tot chiptune, of alleen geluidseffecten of stilte.',
        'Bewaar je keuzes als thema, bijvoorbeeld één per kanaal, met vaste wensen zoals een mascotte of je kanaalnaam.',
        'Animaties kunnen nu ook 30 seconden of een minuut duren.',
      ],
    },
  },
  {
    version: '0.12.0',
    date: '2026-12-21',
    title: { en: 'Post to YouTube too', nl: 'Ook plaatsen op YouTube' },
    changes: {
      en: [
        'Add YouTube accounts next to TikTok. Every account shows its logo behind the name.',
        'Clipsense fills in YouTube Studio for you: the first line becomes the title, the rest the description. You click Publish yourself.',
        'The Animations form is split into clear cards instead of one long list.',
        'Automatic now also finds Chrome when it is installed somewhere other than the usual place.',
      ],
      nl: [
        'Voeg naast TikTok ook YouTube-accounts toe. Elk account heeft het logo achter de naam.',
        'Clipsense vult YouTube Studio voor je in: de eerste regel wordt de titel, de rest de beschrijving. Op Publiceren klik je zelf.',
        'Het formulier bij Animaties is verdeeld over overzichtelijke kaarten in plaats van één lange lijst.',
        'Automatisch vindt Chrome nu ook als die niet op de gewone plek staat.',
      ],
    },
  },
  {
    version: '0.11.0',
    date: '2026-12-21',
    title: { en: 'Natural voices, and your own', nl: 'Natuurlijke stemmen, en je eigen' },
    changes: {
      en: [
        'Six natural voices that sound like real narrators, made free on your own NVIDIA graphics card.',
        'Make your own voice: describe it, listen, and use it in every animation.',
        'The light voices for PCs without a graphics card sound better and are faster.',
      ],
      nl: [
        'Zes natuurlijke stemmen die klinken als echte vertellers, gratis gemaakt op je eigen NVIDIA-videokaart.',
        'Maak je eigen stem: beschrijf hem, luister, en gebruik hem in elke animatie.',
        'De lichte stemmen voor pc\'s zonder videokaart klinken beter en zijn sneller.',
      ],
    },
  },
  {
    version: '0.10.0',
    date: '2026-12-21',
    title: { en: 'Animations that talk', nl: 'Animaties die praten' },
    changes: {
      en: [
        'Add an English voice-over to your animation. Six natural voices that run free on your own PC, no graphics card needed.',
        'Captions that light up word by word, on or off as you like.',
        'Change the voice-over, the voice or the captions afterwards without AI, so it costs no tokens.',
        'Choose per animation whether ChatGPT or Claude makes it.',
        'Animations use far fewer tokens: changes and reviews now only send what changes.',
        'More for the AI to build with: 3D text, glow, depth of field, reflections and smooth camera shake.',
      ],
      nl: [
        'Zet een Engelse voice-over onder je animatie. Zes natuurlijke stemmen die gratis op je eigen pc draaien, zonder videokaart.',
        'Ondertitels die woord voor woord oplichten, aan of uit zoals jij wilt.',
        'Pas de voice-over, de stem of de ondertitels achteraf aan zonder AI, dus zonder tokens.',
        'Kies per animatie of ChatGPT of Claude hem maakt.',
        'Animaties gebruiken veel minder tokens: bij aanpassen en nakijken gaat alleen nog mee wat verandert.',
        'Meer bouwstenen voor de AI: 3D-tekst, gloed, scherptediepte, reflecties en soepele camerabewegingen.',
      ],
    },
  },
  {
    version: '0.9.0',
    date: '2026-12-21',
    title: { en: 'You decide how much AI helps, and post to TikTok', nl: 'Jij bepaalt hoeveel AI helpt, en plaats op TikTok' },
    changes: {
      en: [
        'Choose on your profile how much AI helps: fully local, light, heavy or fully by AI.',
        'Fully local finds clips without using any of your Claude limit.',
        'Choose which version of Claude and ChatGPT you use.',
        'If you cancel searching again, your clips stay where they are.',
        'New, in beta: post your videos to TikTok. Clipsense fills in the upload page, you click Post yourself.',
        'Animations show which AI is working, and you choose right there how much it may do. Light help uses far less of your limit.',
        'Test: titles from a free AI on your own PC with Ollama, for fully local.',
      ],
      nl: [
        'Kies op je profiel hoeveel AI helpt: helemaal lokaal, licht, zwaar of volledig door AI.',
        'Helemaal lokaal vindt clips zonder iets van je Claude-limiet te gebruiken.',
        'Kies welke versie van Claude en ChatGPT je gebruikt.',
        'Annuleer je opnieuw zoeken, dan blijven je clips gewoon staan.',
        'Nieuw, in beta: plaats je video\'s op TikTok. Clipsense vult de uploadpagina in, op Plaatsen klik je zelf.',
        'Animaties laten zien welke AI bezig is, en je kiest daar meteen hoeveel hij mag doen. Lichte hulp gebruikt veel minder van je limiet.',
        'Proef: titels van een gratis AI op je eigen pc met Ollama, bij helemaal lokaal.',
      ],
    },
  },
  {
    version: '0.8.1',
    date: '2026-12-21',
    title: { en: 'Animations with sound', nl: 'Animaties met geluid' },
    changes: {
      en: [
        'Animations now come with music and sound effects.',
        'If you connected ChatGPT, it makes your animations. If that does not work, Claude takes over.',
        'See how much of your plan each animation used.',
      ],
      nl: [
        'Animaties hebben nu muziek en geluidseffecten.',
        'Heb je ChatGPT gekoppeld, dan maakt die je animaties. Lukt dat niet, dan neemt Claude het over.',
        'Zie bij elke animatie hoeveel van je abonnement die gebruikte.',
      ],
    },
  },
  {
    version: '0.8.0',
    date: '2026-12-20',
    title: { en: 'Animations (beta)', nl: 'Animaties (beta)' },
    changes: {
      en: [
        'Describe a video and Claude makes an animation of it, from cartoon characters in 3D to explainers.',
        'Not quite right? Say what should be different. Earlier versions are kept.',
        'Add your own logo or photo.',
        'This is a test: making one takes 5 to 15 minutes, uses quite a lot of your Claude limit and has no sound yet.',
      ],
      nl: [
        'Beschrijf een video en Claude maakt er een animatie van, van tekenfilmfiguren in 3D tot uitleg.',
        'Nog niet goed? Zeg wat er anders moet. Eerdere versies blijven bewaard.',
        'Voeg je eigen logo of foto toe.',
        'Dit is een test: een video maken duurt 5 tot 15 minuten, gebruikt best veel van je Claude-limiet en heeft nog geen geluid.',
      ],
    },
  },
  {
    version: '0.7.0',
    date: '2026-12-20',
    title: { en: 'Now with Twitch', nl: 'Nu ook Twitch' },
    changes: {
      en: [
        'Paste the link to a past Twitch stream and Claude finds the best moments.',
        'It uses the clips viewers made themselves and the moments when the chat got busy.',
        'The line on the timeline shows how busy the chat was.',
      ],
      nl: [
        'Plak de link naar een afgelopen stream op Twitch en Claude zoekt de beste momenten.',
        'Daarvoor gebruikt hij de clips die kijkers zelf maakten en de momenten waarop de chat druk werd.',
        'De lijn op de tijdbalk laat zien hoe druk de chat was.',
      ],
    },
  },
  {
    version: '0.6.2',
    date: '2026-12-20',
    title: { en: 'Connect ChatGPT', nl: 'Koppel ChatGPT' },
    changes: {
      en: [
        'Sign in with your ChatGPT account on your profile. Clipsense will use it for animation videos, which come later.',
        'See how much of your Claude limit you have used, on every page. Drag it wherever you like, or fold it away.',
        'ChatGPT gets its own button above it, with a shortcut to your usage.',
        'Clipsense has more colour, and every clip has its own.',
      ],
      nl: [
        "Log op je profiel in met je ChatGPT-account. Clipsense gaat het gebruiken voor animatievideo's, die later komen.",
        'Zie op elke pagina hoeveel van je Claude-limiet je hebt gebruikt. Sleep het waar je wilt, of klap het in.',
        'ChatGPT krijgt daarboven een eigen knop, waarmee je snel bij je verbruik komt.',
        'Clipsense heeft meer kleur, en elke clip heeft een eigen kleur.',
      ],
    },
  },
  {
    version: '0.6.0',
    date: '2026-12-20',
    title: { en: 'Claude watches along', nl: 'Claude kijkt mee' },
    changes: {
      en: [
        'Claude now looks at the picture too, and compares the best candidates before choosing.',
        'Clips start and end neatly between two sentences.',
        'Every clip gets a score for its opening, its payoff and how easy it is to follow.',
        'Clipsense learns from the clips you export and delete.',
      ],
      nl: [
        'Claude bekijkt nu ook het beeld en vergelijkt de beste kandidaten voordat hij kiest.',
        'Clips beginnen en eindigen netjes tussen twee zinnen.',
        'Elke clip krijgt een score voor het begin, de clou en hoe goed hij te volgen is.',
        'Clipsense leert van de clips die je exporteert en verwijdert.',
      ],
    },
  },
  {
    version: '0.5.0',
    date: '2026-12-20',
    title: { en: 'The Clipper is here', nl: 'De Clipper is er' },
    changes: {
      en: [
        'Paste a YouTube link and Claude finds the best moments, using replays, comments and what is said.',
        'Queue up a list of videos and follow the progress of each one.',
        'Make clips longer or shorter on the timeline, delete them or add your own, with text on screen.',
        'Export in portrait, square or landscape.',
        'Go back to earlier videos, and archive, lock or delete them.',
      ],
      nl: [
        'Plak een YouTube-link en Claude zoekt de beste momenten, met kijkpieken, reacties en wat er gezegd wordt.',
        'Zet een hele rij video\'s klaar en volg de voortgang van elke video.',
        'Maak clips langer of korter op de tijdbalk, verwijder ze of voeg ze zelf toe, met tekst in beeld.',
        'Exporteer staand, vierkant of liggend.',
        "Ga verder met eerdere video's, en archiveer, vergrendel of verwijder ze.",
      ],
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
