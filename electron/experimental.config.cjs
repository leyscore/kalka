// electron-builder settings for Kalka Experimental: the `next` branch packaged as its own app, to
// install beside Kalka and try the rewrite without touching Kalka's documents, settings or updates.
// `bun run package:experimental` (at the root) builds it for this computer and publishes nothing.
//
// What sets it apart from Kalka, on top of the regular settings in `package.json`:
// - its own bundle id, name and icon, so macOS, Windows and Linux see a second app;
// - `kalkaEdition` in the packaged manifest, read by `src/edition.ts`: the app then names itself
//   Kalka Experimental (its `userData` folder follows the name), checks no update feed, leaves
//   `kalka://` links to Kalka and writes its MCP client entries as `kalka-experimental`;
// - no file types or link scheme claimed, no publish feed, and one installer for this machine's
//   architecture only.
const base = require('./package.json').build

const arch = [process.arch === 'x64' ? 'x64' : 'arm64']

module.exports = {
  ...base,
  appId: 'design.kalka.experimental',
  productName: 'Kalka Experimental',
  // Windows names the folder it installs into after the package, so sharing Kalka's name would
  // install over Kalka.
  extraMetadata: {
    name: 'kalka-experimental',
    productName: 'Kalka Experimental',
    kalkaEdition: 'experimental'
  },
  directories: { ...base.directories, output: 'release-experimental' },
  protocols: [],
  fileAssociations: [],
  publish: null,
  mac: {
    ...base.mac,
    icon: 'build/experimental/icon.png',
    target: [{ target: 'dmg', arch }]
  },
  win: { ...base.win, icon: 'build/experimental/icon.ico' },
  linux: {
    ...base.linux,
    icon: 'build/experimental/icon.png',
    executableName: 'kalka-experimental'
  }
}
