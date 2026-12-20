// Draait via "preversion" in package.json: stopt de release als het blokje voor de nieuwe versie ontbreekt.
const CHANGELOG = require('../src/changelog');

const version = process.env.npm_new_version;
const entry = CHANGELOG[0];
if (entry.version !== version || !entry.title?.en || !entry.title?.nl || !entry.changes.en?.length || !entry.changes.nl?.length) {
  console.error(`Zet eerst de titel en wijzigingen van versie ${version} bovenaan in src/changelog.js (Engels en Nederlands).`);
  process.exit(1);
}
