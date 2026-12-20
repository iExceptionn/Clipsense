// Bepaalt waar de geïnstalleerde app naar updates zoekt:
// - GitHub Actions: de releases van de repo waarin de workflow draait.
// - CLIPSENSE_UPDATE_URL: een eigen (lokale) server, om updates te testen.
// - Geen van beide: een lokale build zonder updatebron.
function publishTarget() {
  if (process.env.CLIPSENSE_UPDATE_URL) {
    return { provider: 'generic', url: process.env.CLIPSENSE_UPDATE_URL };
  }
  if (process.env.GITHUB_REPOSITORY) {
    const [owner, repo] = process.env.GITHUB_REPOSITORY.split('/');
    return { provider: 'github', owner, repo };
  }
  return null;
}

module.exports = {
  // Niet wijzigen na de eerste release: Windows herkent de app hieraan.
  appId: 'com.clipsense.app',
  productName: 'Clipsense',
  // Van three.js is alleen het kant-en-klare bestand nodig; de rest is tientallen megabytes.
  files: ['src/**/*', 'package.json', '!node_modules/three/{src,examples}/**', '!node_modules/three/build/three.{tsl,webgpu,webgpu.nodes}.js'],
  directories: { output: 'dist' },
  win: { target: [{ target: 'nsis', arch: ['x64'] }] },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    installerLanguages: ['en_US', 'nl_NL'],
    displayLanguageSelector: true,
    // Vaste naam, zodat /releases/latest/download/Clipsense-Setup.exe blijft werken.
    artifactName: 'Clipsense-Setup.${ext}',
  },
  publish: publishTarget(),
};
