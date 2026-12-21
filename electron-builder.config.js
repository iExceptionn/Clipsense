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
  // Van three.js zijn alleen het kant-en-klare bestand en een paar addons nodig; de rest is tientallen megabytes.
  files: ['src/**/*', 'package.json', '!node_modules/three/src/**',
    '!node_modules/three/build/three.{tsl,webgpu,webgpu.nodes}.js',
    // De addons die een animatie kan gebruiken. electron-builder laat mappen met de naam examples in node_modules altijd weg,
    // dus ze krijgen een eigen plek; recorder.js zoekt daar eerst.
    { from: 'node_modules/three/examples/jsm', to: 'three-addons', filter: ['{postprocessing,shaders,environments,geometries,loaders,utils}/**/*.js'] }],
  // Het stemmodel draait via een eigen programmabestand met DLL's; die moeten buiten app.asar staan.
  asarUnpack: ['node_modules/sherpa-onnx-node/**', 'node_modules/sherpa-onnx-win-x64/**'],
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
