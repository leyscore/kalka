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
  AI thinks in code, not pixels: your agent drafts in the HTML and CSS it already knows, you refine by hand, and nothing gets redrawn in code.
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
  <sub>macOS (Apple silicon or <a href="https://kalka.design/api/download/mac-x64">Intel</a>), Windows and Linux. Free and open source.</sub>
</p>

<p align="center">
  <a href="https://github.com/leyscore/kalka/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/leyscore/kalka?style=flat-square&labelColor=121214&color=2F5BEA&label=release"></a>
  <a href="https://github.com/leyscore/kalka/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/leyscore/kalka?style=flat-square&labelColor=121214&color=2F5BEA&logo=github"></a>
  <a href="LICENSE"><img alt="App license: MIT" src="https://img.shields.io/badge/app-MIT-2F5BEA?style=flat-square&labelColor=121214"></a>
  <a href="server/LICENSE"><img alt="Server license: AGPL-3.0" src="https://img.shields.io/badge/server-AGPL--3.0-2F5BEA?style=flat-square&labelColor=121214"></a>
  <a href="https://kalka.design/docs"><img alt="Docs in nine languages" src="https://img.shields.io/badge/docs-9%20languages-2F5BEA?style=flat-square&labelColor=121214"></a>
  <a href="https://x.com/bedleybuilds"><img alt="Follow on X" src="https://img.shields.io/badge/follow-@bedleybuilds-2F5BEA?style=flat-square&labelColor=121214&logo=x"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/editor-dark.webp">
    <img src="assets/readme/editor.webp" width="100%" alt="The Kalka editor: an agent named Pebble writes a furniture workshop’s home page section by section, then a word of its title and the color of its button are changed by hand">
  </picture>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="#the-app"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/card-app-dark.webp">
    <img src="assets/readme/card-app.webp" width="100%" alt="The app: design in real HTML, with your agent. Free, MIT.">
  </picture></a>
      <br /><a href="https://kalka.design/api/download/mac-arm64">Download</a> &nbsp; <a href="#the-app">How it works</a>
    </td>
    <td width="50%" valign="top">
      <a href="#the-server"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/card-server-dark.webp">
    <img src="assets/readme/card-server.webp" width="100%" alt="The server: your team edits together, on your own hosting. AGPL.">
  </picture></a>
      <br /><a href="https://deploy.workers.cloudflare.com/?url=https://github.com/leyscore/kalka/tree/main/server">Deploy in one click</a> &nbsp; <a href="./server/README.md">Server guide</a>
    </td>
  </tr>
</table>

<br />

<h2 id="the-app" align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/part-app-dark.webp">
    <img src="assets/readme/part-app.webp" width="100%" alt="The app. Design in real HTML: a desktop and web editor whose canvas is the browser itself. Your agent drafts, you finish, and the result is already code.">
  </picture>
</h2>


<br />

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/heading-canvas-dark.webp">
    <img src="assets/readme/heading-canvas.webp" width="422" alt="The canvas is the browser">
  </picture>
</p>

<p align="center">Every layer is an element the browser lays out and paints,<br />so flexbox, grid, fonts, shadows and blurs look on the canvas exactly as they will in production.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/states-dark.webp">
    <img src="assets/readme/states.webp" width="100%" alt="A button of the page selected: its real tag and class in the layers panel, its hover open on the canvas, and the hover’s background color in the Design panel">
  </picture>
</p>

<table>
  <tr>
    <td width="50%"><strong>The layers panel is the DOM.</strong><br />A layer can be an <code>h1</code>, <code>nav</code>, <code>a</code> or <code>button</code> and carry class names; changing a class restyles every layer that has it.</td>
    <td width="50%"><strong>Written once, kept as written.</strong><br />A page your agent writes keeps its own HTML and CSS. Moving, retyping or recoloring a layer edits that code, and that code is what you export.</td>
  </tr>
  <tr>
    <td><strong>Hovers and screen sizes.</strong><br />Open a layer’s hover, focus or pressed look, or its changes on a tablet or a phone, see it on the canvas and edit it there.</td>
    <td><strong>Real forms, tables and SVG.</strong><br />Type in a field or a cell, add a row, recolor one shape of an icon. The code stays a real form, a real table, a real SVG.</td>
  </tr>
  <tr>
    <td><strong>Tools where you expect them.</strong><br />Move, frame, shapes, pen, text and comment, in the same places as in Figma.</td>
    <td><strong>A complete editor.</strong><br />Components and variants, variables, auto layout, prototypes, live shaders, icon search and real-time collaboration.</td>
  </tr>
</table>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/phone-dark.webp">
    <img src="assets/readme/phone.webp" width="100%" alt="The same page twice on the canvas: as wide as a desktop, and 390 pixels wide, where its photographs stack in one column">
  </picture>
</p>

<p align="center">The phone version of a page is the same page, narrower. Its own <code>@media</code> rules decide what changes.</p>

<br />

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/heading-agent-dark.webp">
    <img src="assets/readme/heading-agent.webp" width="462" alt="Your agent drafts. You finish.">
  </picture>
</p>

<p align="center">Agents write HTML onto the canvas as layers you can edit, look at the picture of what they drew,<br />and read what you changed by hand before their next edit.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/team-dark.webp">
    <img src="assets/readme/team.webp" width="100%" alt="Three agents, each with its own name and color, writing a page each of the same website on a full-screen canvas">
  </picture>
</p>

- **An agent beside the canvas.** Use the coding agent already on your computer (Claude Code, Codex, Gemini CLI or Pi) in one click, or your own API key, including local models through Ollama or LM Studio.
- **Several at once.** Two to six agents work in the same file, each on its own screens, with its own name, model and rights. Automatic ones start when a frame is ready, every morning or when you ask.
- **The next step under each screen.** Select one to ask for three versions, its empty, loading or error state, realistic examples or a review.
- **You set the limits.** Look only, ask first, auto or full access, with or without the Internet.
- **Design skills built in.** Eight skills steer agents away from generic, AI-looking pages: `/direction`, `/design-system`, `/landing-page`, `/copy`, `/critique`, `/responsive`, `/polish` and `/anti-slop`. Add your own, and give each project its rules and reference documents.
- **References before drawing.** Agents can look for real screens in Inspo, Mobbin or Refero, and bring in specs or data from the other MCP servers you connect.

**Already have an agent?** Kalka ships its own MCP server. **Settings › MCP** connects Claude Desktop, Claude Code, Cursor, VS Code, Windsurf, Codex, Gemini CLI, Antigravity, Kiro, Zed, LM Studio or opencode, or copies the configuration for any other client. An agent looks with `get_selection` and `get_page_tree`, draws with `write_html`, adjusts with `update_styles`, and the last write returns the picture of the screen with its problems. Every tool is listed [on Glama](https://glama.ai/mcp/servers/leyscore/kalka).

<br />

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/heading-files-dark.webp">
    <img src="assets/readme/heading-files.webp" width="226" alt="Files you own">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/files-dark.webp">
    <img src="assets/readme/files.webp" width="100%" alt="A Kalka document is a folder: project.json, a pages folder with website.html, styles.css, design-system with tokens.json, and assets/images, next to an excerpt of styles.css">
  </picture>
</p>

<p align="center">A Kalka document can be a folder: an HTML file per page, <code>styles.css</code>, design tokens, images and fonts.<br />Open it in a code editor or from the Folder panel, and keep its versions with Git from the History panel.</p>

<br />

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/heading-figma-dark.webp">
    <img src="assets/readme/heading-figma.webp" width="355" alt="Bring your Figma files">
  </picture>
</p>

- **Open what you have.** Figma `.fig` files, saved back as `.fig`, Pencil `.pen` files, HTML pasted from a code editor, or a web page from its address.
- **Export what you drew.** HTML with plain CSS or Tailwind, React with Tailwind, Storybook stories, PNG, JPG, WebP, SVG, PDF and PowerPoint, from the app or the `kalka` command line.

<br />

<br />

<h2 id="the-server" align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/part-server-dark.webp">
    <img src="assets/readme/part-server.webp" width="100%" alt="The server. Your team, on your own hosting: keep your files in one place and edit them together in real time.">
  </picture>
</h2>

<p align="center">
  <a href="https://deploy.workers.cloudflare.com/?url=https://github.com/leyscore/kalka/tree/main/server"><img src="https://deploy.workers.cloudflare.com/button" height="32" alt="Deploy to Cloudflare"></a>
</p>

<p align="center"><sub>One click on Cloudflare's free plan, or a template for your host:</sub></p>

<p align="center">
  <a href="server/README.md#run-with-docker"><img alt="Docker" src="https://img.shields.io/badge/Docker-ghcr.io%2Fleyscore%2Fkalka--server-2496ED?style=flat-square&logo=docker&logoColor=white"></a>
  <a href="server/docker-compose.yml"><img alt="Docker Compose" src="https://img.shields.io/badge/Docker%20Compose-one%20file-1D63ED?style=flat-square&logo=docker&logoColor=white"></a>
  <a href="server/deploy/coolify/kalka.yaml"><img alt="Coolify" src="https://img.shields.io/badge/Coolify-template-6B16ED?style=flat-square"></a>
  <a href="server/deploy/dokploy"><img alt="Dokploy" src="https://img.shields.io/badge/Dokploy-template-0F172A?style=flat-square"></a>
  <a href="server/README.md#one-click-platforms"><img alt="Railway" src="https://img.shields.io/badge/Railway-from%20repo-0B0D0E?style=flat-square&logo=railway&logoColor=white"></a>
  <a href="server/render.yaml"><img alt="Render" src="https://img.shields.io/badge/Render-blueprint-46E3B7?style=flat-square&logo=render&logoColor=black"></a>
  <a href="server/fly.toml"><img alt="Fly.io" src="https://img.shields.io/badge/Fly.io-fly%20launch-7B3BE2?style=flat-square&logo=flydotio&logoColor=white"></a>
  <a href="server/README.md#one-click-platforms"><img alt="Hostinger VPS and other Docker hosts" src="https://img.shields.io/badge/Hostinger%20VPS-docker%20compose-673DE6?style=flat-square&logo=hostinger&logoColor=white"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/server-console-dark.webp">
    <img src="assets/readme/server-console.webp" width="100%" alt="The server console: the People page, with each member’s role and the invitations waiting">
  </picture>
</p>

<table>
  <tr>
    <td width="50%"><strong>Real-time collaboration.</strong><br />Edit together, even when the person who shared a file is offline. Kalka keeps a copy on each computer, so files open without a connection.</td>
    <td width="50%"><strong>Single sign-on.</strong><br />Google Workspace, Microsoft Entra ID, Keycloak, Authentik, Authelia or any OpenID Connect provider, free for up to five people.</td>
  </tr>
  <tr>
    <td><strong>Files, not a database.</strong><br />WebDAV for Nextcloud and sync clients, and an export of every file as <code>.kalka</code>.</td>
    <td><strong>No telemetry.</strong><br />Configured with environment variables; the server never calls home.</td>
  </tr>
</table>

<p align="center">Then open <strong>Settings › Account</strong> in Kalka and enter the address of your server. The <a href="./server/README.md">server guide</a> covers every host; plans for larger teams are on <a href="https://kalka.design/pricing">kalka.design/pricing</a>.</p>

<br />

## Install

Download the latest build for your system with the buttons above, or from [Releases](https://github.com/leyscore/kalka/releases): the `.dmg` on macOS, the `.exe` installer on Windows, the `.AppImage` on Linux. The app updates itself from the same page.

The macOS app is signed and notarized by Apple, so it opens with a double-click. The Windows installer is not signed yet:

- **Windows:** in the SmartScreen window, choose **More info**, then **Run anyway**.
- **Linux:** make the file executable (`chmod +x Kalka-*.AppImage`) and run it.

Open the sample document on the home screen to learn the basics on a page of real layers. To build the app from source instead:

```sh
bun install
bun run package:desktop   # DMG and ZIP on macOS, installer on Windows, AppImage on Linux
```

<br />

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/heading-hood-dark.webp">
    <img src="assets/readme/heading-hood.webp" width="256" alt="Under the hood">
  </picture>
</p>

| Layer         | Tech                                                         |
| ------------- | ------------------------------------------------------------ |
| Canvas        | Browser DOM and CSS; CanvasKit (Skia WASM) for raster export |
| Engine        | Rust compiled to WebAssembly, in `packages/engine`           |
| UI            | Vue 3, Reka UI, Tailwind CSS 4                               |
| File formats  | Kalka folder (HTML, CSS, JSON), `.fig` (Kiwi + Zstd + ZIP)   |
| Collaboration | Trystero (WebRTC P2P) + Yjs (CRDT)                           |
| Desktop       | Electron                                                     |
| AI and MCP    | Vercel AI SDK (bring your own key), MCP SDK, Hono            |

```sh
bun install
bun run dev           # Web editor at http://localhost:1420
bun run dev:desktop   # Desktop app (Electron) with hot reload
bun run check         # Build, lint, types, architecture and docs checks
bun run test:unit     # Engine and unit tests
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers setup, quality gates, pull requests and commits. [AGENTS.md](AGENTS.md) maps the repository and links the guide inside each package. The command line runs from a checkout with `bun kalka --help`.

<br />

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/heading-answers-dark.webp">
    <img src="assets/readme/heading-answers.webp" width="282" alt="Straight answers">
  </picture>
</p>

<details>
<summary><strong>Is it free?</strong></summary>
<br />
Yes. The desktop app and its local MCP server are free and MIT licensed, and the self-hosted server is free and AGPL licensed, with single sign-on for up to five people. Larger teams can buy a Business plan for their own server, or use the hosted [Kalka Cloud](https://app.kalka.design), where paid plans include monthly Kalka AI credits; nothing in the app depends on either.
</details>

<details>
<summary><strong>Do I need Figma?</strong></summary>
<br />
No. Kalka is its own app. It opens <code>.fig</code> files if you want to bring existing work.
</details>

<details>
<summary><strong>Why not let the agent write the code directly?</strong></summary>
<br />
It does: what the agent writes is HTML and CSS. Kalka adds a canvas where you see it, fix the last details by hand, and hand your changes back to the agent, instead of prompting until it is right.
</details>

<details>
<summary><strong>Is my work locked in?</strong></summary>
<br />
No. A document can be a folder of HTML, CSS and JSON on your disk, which any code editor opens and Git versions. You can also keep documents in your own S3-compatible bucket: AWS S3, Cloudflare R2, Backblaze B2 or a self-hosted MinIO.
</details>

<details>
<summary><strong>Why Electron?</strong></summary>
<br />
The canvas is laid out by a real browser engine, and Electron ships the same engine on macOS, Windows and Linux, so a design looks the same everywhere.
</details>

<details>
<summary><strong>What is not there yet?</strong></summary>
<br />
The Windows installer is not signed, macOS is the most tested platform, and complex <code>.fig</code> files can still import with differences. <a href="https://github.com/leyscore/kalka/issues">Tell us what breaks.</a>
</details>

<br />

## In this repository

| Folder | What it is | License |
| --- | --- | --- |
| [`src/`](./src), [`packages/`](./packages), [`electron/`](./electron) | The Kalka app: desktop, web and the local MCP server | MIT |
| [`server/`](./server) | The self-hosted Kalka server | AGPL-3.0 |
| [`packages/docs/`](./packages/docs) | Contributor documentation | MIT |

User documentation, in nine languages, lives at [kalka.design/docs](https://kalka.design/docs). Kalka Cloud, the hosted version, is at [app.kalka.design](https://app.kalka.design).

## Credits

Kalka is a fork of [OpenPencil](https://github.com/open-pencil/open-pencil) by Danila Poyarkov and its contributors, taken on 9 October 2026. Most of the code in this repository is theirs. Here is what each side brought.

**From OpenPencil**

- The editor: tools, selection, undo, layers and properties panels, components, variables, auto layout.
- The scene graph and the file formats: `.fig` reading and writing with the Kiwi codec, the Figma clipboard, `.pen`.
- The CanvasKit renderer, which Kalka still uses for image export and thumbnails.
- The HTML, CSS, JSX and Tailwind projection of a design, and Design JSX.
- The CLI, the MCP server and its tools, the AI chat with local coding agents, and real-time collaboration.
- The Vue SDK, the test suites and the repository's tooling.

**Added or changed in Kalka**

- The canvas is the web page: each artboard is real HTML and CSS that the browser lays out and paints, in place of a canvas drawn with CanvasKit. OpenPencil could export a design to HTML; Kalka edits the HTML itself.
- Layers have an HTML tag and class names, styles are shared through CSS classes, and artboards have breakpoints.
- Documents are saved as a folder of HTML pages, a stylesheet, design tokens and images, or as one `.kalka` file.
- HTML export reads as written by hand, with images as files, and the Code panel shows a selection's HTML and CSS.
- A folder panel with the document's files and its versions in Git.
- The desktop app runs on Electron instead of Tauri.
- The interface: top bar, icon rail, Home, welcome, and the Kalka name and brand.

Thank you to everyone who built OpenPencil.

## License

Kalka's desktop app and local MCP server are licensed under the [MIT License](./LICENSE). The self-hosted server in [`server/`](./server) is licensed under the [GNU Affero General Public License v3](./server/LICENSE).

<br />

<p align="center">
  <a href="https://kalka.design"><img src="assets/readme/footer.webp" width="100%" alt="kalka, made by Pixelers"></a>
</p>
