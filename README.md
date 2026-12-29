<p align="center">
  <a href="https://kalka.design">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/readme/hero-dark.webp">
      <img src="assets/readme/hero.webp" width="100%" alt="Kalka: design in real HTML. Your agent drafts it, you make it yours.">
    </picture>
  </a>
</p>

<p align="center">
  <strong>An open source design tool, an alternative to Figma, where every layer is real HTML and CSS.</strong><br />
  Your agent drafts in the HTML and CSS it already knows, you refine by hand, and nothing gets redrawn in code.
</p>

<p align="center">
  <a href="https://kalka.design/api/download/mac-arm64"><img src="assets/readme/button-mac.webp" height="43" alt="Download for Mac"></a>
  <a href="https://kalka.design/api/download/windows"><img src="assets/readme/button-windows.webp" height="43" alt="Download for Windows"></a>
  <a href="https://kalka.design/api/download/linux"><img src="assets/readme/button-linux.webp" height="43" alt="Download for Linux"></a>
  <a href="https://kalka.design">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/readme/button-site-dark.webp">
      <img src="assets/readme/button-site.webp" height="45" alt="kalka.design">
    </picture>
  </a>
</p>

<p align="center">
  <sub>macOS 15 or later (Apple silicon or <a href="https://kalka.design/api/download/mac-x64">Intel</a>), Windows and Linux. Free and open source.</sub>
</p>

<p align="center">
  <a href="https://github.com/leyscore/kalka/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/leyscore/kalka?style=flat-square&labelColor=121214&color=2F5BEA&label=release"></a>
  <a href="https://github.com/leyscore/kalka/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/leyscore/kalka?style=flat-square&labelColor=121214&color=2F5BEA&logo=github"></a>
  <a href="LICENSE"><img alt="App license: MPL-2.0" src="https://img.shields.io/badge/app-MPL--2.0-2F5BEA?style=flat-square&labelColor=121214"></a>
  <a href="server/LICENSE"><img alt="Server license: AGPL-3.0" src="https://img.shields.io/badge/server-AGPL--3.0-2F5BEA?style=flat-square&labelColor=121214"></a>
  <a href="https://kalka.design/docs"><img alt="Docs in nine languages" src="https://img.shields.io/badge/docs-9%20languages-2F5BEA?style=flat-square&labelColor=121214"></a>
  <a href="https://x.com/bedleybuilds"><img alt="Follow on X" src="https://img.shields.io/badge/follow-@bedleybuilds-2F5BEA?style=flat-square&labelColor=121214&logo=x"></a>
</p>

<p align="center">
  <img src="assets/readme/editor.webp" width="100%" alt="The Kalka editor with a site of six screens, the layers on the left, its colors and fonts on the right">
</p>

## The app

Since 0.3.3 Kalka is a native app written in Rust, with [its own HTML and CSS engine](./engine). There is no browser in it.

- **Every layer is an element.** A layer can be an `h1`, a `nav` or a `button`, with its classes. What you see on the canvas is the code you export.
- **Design** has frames, auto layout, components and variants, variables, prototypes, a timeline, live shaders, 3D objects and comments, with the tools where Figma has them.
- **Build** opens a site that already exists: WordPress, Webflow, a GitHub project or a folder of code. You change its real pages, look at the list of changes, then send them.
- **Your agent works beside you.** Claude Code, Codex, Gemini CLI, Pi or a model with your own key write on the canvas, and any MCP client can connect to the open app.
- **Your files are yours.** A document is a folder of HTML, CSS and JSON, or one `.kalka` file. Kalka opens `.fig`, Sketch, Penpot, Adobe XD and `.pen` files, and exports HTML, React, Astro, SVG, PDF, PNG, MP4 and more.

Everything it does is in the [documentation](https://kalka.design/docs), in nine languages. What changed is in the [changelog](./CHANGELOG.md).

## The server

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/part-server-dark.webp">
    <img src="assets/readme/part-server.webp" width="100%" alt="The server. Your team, on your own hosting: keep your files in one place and edit them together in real time. One click on Cloudflare’s free plan, or one Docker container.">
  </picture>
</p>

[Deploy it in one click](https://deploy.workers.cloudflare.com/?url=https://github.com/leyscore/kalka/tree/main/server), or read the [server guide](./server/README.md). Kalka Cloud, the hosted version, is at [app.kalka.design](https://app.kalka.design).

## Install

Take the version of your system with the buttons above, or from [Releases](https://github.com/leyscore/kalka/releases): the `.dmg` on macOS, the `.exe` on Windows, the `.AppImage` on Linux. The app updates itself from the same page.

The macOS app is signed and notarized by Apple. The Windows installer is not signed yet: in the SmartScreen window, choose **More info**, then **Run anyway**. On Linux, make the file executable (`chmod +x Kalka-*.AppImage`) and run it.

## Build it from source

You need [Rust](https://rustup.rs); the version is in `rust-toolchain.toml`.

```sh
cargo run --release -p kalka-app --bin kalka
```

[CONTRIBUTING.md](./CONTRIBUTING.md) says how to test and send a change.

## In this repository

| Folder | What it is | License |
| --- | --- | --- |
| [`crates/`](./crates) | The Kalka app | MPL-2.0 |
| [`engine/`](./engine) | Kalka Engine, HTML and CSS to pixels | MIT |
| [`browser/`](./browser) | The app in a page of a browser | MPL-2.0 |
| [`wordpress/`](./wordpress) | The WordPress plugin that Build talks to | MPL-2.0 |
| [`server/`](./server) | The self-hosted Kalka server | AGPL-3.0 |
| [`plugins/`](./plugins), [`extension/`](./extension) | The Claude plugin and the browser extension | MIT |

The app made with Electron, up to 0.3.2, stays under MIT in the branch [`electron`](https://github.com/leyscore/kalka/tree/electron), with the sources of the `@kalka-design` packages on npm.

## License

The app is under the [Mozilla Public License 2.0](./LICENSE), its engine under [MIT](./engine/LICENSE), and the self-hosted server under the [GNU Affero General Public License v3](./server/LICENSE). The work of others that goes with the app is listed in [THIRD-PARTY.txt](./THIRD-PARTY.txt), and where things come from in [docs/ORIGINS.md](./docs/ORIGINS.md). Dictation is done by [blood-stt](https://github.com/forktheseguys/blood-stt), a separate program under the GNU GPL v3 or later.

Kalka began in October 2026 as a fork of [OpenPencil](https://github.com/open-pencil/open-pencil). The app was written anew in Rust in December 2026.
