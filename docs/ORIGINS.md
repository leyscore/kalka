# Where things come from

Kalka began in October 2026 as a fork of [OpenPencil](https://github.com/open-pencil/open-pencil) (MIT). The app in Rust
is written anew, from what the former app did. The few lists found to be the same in both are in "The same as in
OpenPencil" below, and the notice of OpenPencil goes with Kalka, in `THIRD-PARTY.txt`. This list says what was not written
for this repository, for the check that comes
before the app replaces the official one. **Add a line in the commit that brings something in**: a file, a test, a table,
a picture, an idea followed closely enough to be recognised. What is not listed was written here.

## Licences

Kalka in Rust is under the Mozilla Public License 2.0 (`LICENSE`), since 25 December 2026. Its engine,
Kalka Engine (`engine/`), is under the MIT licence, since 26 December 2026: `engine/LICENSE` and
`engine/THIRD-PARTY.md` stay with it, and the notice of the MPL never goes in its files.
`sh tools/license.sh` puts the notice at the top of the files that lack it.

What comes from others is under licences that let it be shipped with ours (MIT, Apache 2.0, BSD, ISC, Zlib, Boost, Unicode,
CDLA-Permissive, OFL for the fonts), as long as their words go with it. `python3 tools/notices.py` gathers these words in
`THIRD-PARTY.txt`, for the libraries of the three systems and for the files listed below; it stops at a licence we do not
take. Run it when `Cargo.lock` changes. Each build must carry `THIRD-PARTY.txt`.

- The fonts stay under the OFL: they are shipped with the app, never sold alone. Bricolage Grotesque has no reserved name.
- `hypher` holds hyphenation patterns under MIT, BSD, MPL and LPPL, each said in its own file.
- The names and marks of services and models belong to their companies; no licence gives them.
- leyscore/kalka is under MIT, which asks only for its notice when code is taken. No code of it is here.

## Taken as it is

| What | Where | From | Licence |
| --- | --- | --- | --- |
| Geist, Geist Mono | `crates/gfx/fonts/geist*` | Vercel, by Kalka Blood | OFL 1.1 |
| Geist and Bricolage Grotesque of the WordPress plugin | `wordpress/kalka/assets/*.woff2` | the files of the two lines around this one, turned to WOFF2; their licences are beside them | OFL 1.1 |
| The page of the plugin in the directory of WordPress | `wordpress/directory/` | drawn for Kalka, with the clouds of its own site; the screenshots show WordPress and WooCommerce as they run | MPL 2.0 |
| Bricolage Grotesque | `crates/gfx/fonts/bricolage*` | npm `@fontsource-variable/bricolage-grotesque` 5.3.0 (the weights at the usual optical size), turned from WOFF2 to TTF; family name set back to the usual one | OFL 1.1 |
| Cormorant Garamond, medium | `crates/gfx/fonts/cormorant*` | npm `@fontsource/cormorant-garamond` 5.3.1, turned from WOFF2 to TTF; for the made-up page of the first launch | OFL 1.1 |
| The thirteen live backgrounds and their noise | `crates/gfx/src/ground.wgsl`, `crates/gfx/src/noise.bin` | Paper Shaders, written anew in WGSL as one shader; its notice is kept in `paper-shaders.NOTICE` | Apache 2.0 |
| Inter | `crates/canvas/fonts/` | npm `inter-ui` 4.1.1, turned from WOFF2 to TTF | OFL 1.1 |
| Noto Sans (Japanese, Chinese, Korean, Arabic, Hebrew, Thai, Devanagari), Noto Color Emoji | beside the page of the browser only, by `tools/letters.py` | npm `@fontsource-variable/noto-sans-*` and `@fontsource/noto-color-emoji` 6.0; each licence goes with its files | OFL 1.1 |
| Inter of the sites that are exported | `crates/export/fonts/` | the file of the line above, cut by characters with fontTools and turned to WOFF2; its licence goes with it in each site | OFL 1.1 |
| Lines of the 254 icons | `crates/ui/src/icons.rs` | Hugeicons' free set, by Kalka Blood | MIT |
| Marks of thirteen services | `crates/app/src/settings/brain_marks.rs` | npm `@lobehub/icons-static-svg` 1.107.0, flattened to points. The names and marks belong to their companies | MIT |
| Marks of Notion, Airtable, Linear, Sanity, Storyblok and Contentful | `crates/app/src/settings/brain_marks.rs` | npm `simple-icons` 16.41.0, flattened to points. The names and marks belong to their companies | CC0 |
| Marks of Wix, Squarespace and GitHub | `crates/app/src/settings/brain_marks.rs` | npm `simple-icons` 16.41.0, flattened to points. The names and marks belong to their companies | CC0 |
| Marks of Google (its four colours), ByteDance, Black Forest Labs, Ideogram, Nvidia and Cohere | `crates/app/src/settings/brain_marks.rs` | npm `@lobehub/icons-static-svg` 1.107.0, flattened to points. The names and marks belong to their companies | MIT |
| Mark of Quiver | `crates/app/src/settings/brain_marks.rs` | the logo of quiver.ai, 27 December 2026, flattened to points. The name and mark belong to their company | theirs |
| Mark of Telegram | `crates/app/src/settings/brain_marks.rs` | npm `simple-icons` 16.42.0, flattened to points. The name and mark belong to their company | CC0 |
| Marks of Pexels and Unsplash | `crates/app/src/settings/brain_marks.rs` | npm `simple-icons` 16.41.0, flattened to points. The names and marks belong to their companies | CC0 |
| Marks of Inspo, Mobbin and Refero | `crates/app/src/settings/brain_marks.rs` | drawn after the icons of their sites; the names and marks belong to their companies | theirs |
| The app's mark | `crates/ui/src/widgets.rs`, `mark` | Kalka | ours |
| The files that write down a voice, find where it speaks and guess its language: TinyASR, Silero VAD and tinylid | not shipped: fetched by the person who asks for it, one file for their language and two that all share, named in `crates/app/src/voice/files.txt` with their sums | huggingface.co/TelegramMessenger/TinyASR, version 7a22af6ecb5b. They are read only by `blood-stt`, a separate program with its own repository, licence and source, that Kalka starts and talks to by its input and output. No code of it, or of TinyASR, is in this repository | Apache 2.0, for the program since its version of 29 December 2026 and for the files, which their author put under it the same day; GPL 3.0 before |
| The larger models that write down a voice | not shipped: fetched by the person who chooses one, named in `crates/app/src/voice/models.txt` with their sums, read by `blood-stt` only | huggingface.co/handy-computer. Parakeet v2 and v3 and Canary 1B v2 by NVIDIA, Parakeet Ultra by Moondream; Whisper by OpenAI; Cohere Transcribe 2 Nano by Cohere | CC BY 4.0 for Parakeet and Canary; Apache 2.0 for Whisper base, small, medium and Cohere; MIT for Whisper large v3 turbo |
| The names of 74 languages in the nine languages of the interface, `crates/app/src/voice/languages.txt` | copied, by a script | Unicode CLDR 48 | Unicode 3.0 |
| Rust libraries | `Cargo.toml` | crates.io | each its own, listed by `cargo tree` |

## The same as in OpenPencil

Compared on 29 December 2026 with its version of 28 December:

- the sixteen colours and sixteen animals that make the name of a guest, `crates/app/src/person.rs`;
- the names of seventeen design checks, `crates/lint/src/rule.rs`; what each looks at and says is written here;
- the schema a `.fig` starts with, `crates/fig/src/write/schema.bin`: Figma's own fields, in the bytes the former app wrote;
- the numbers of the easings and springs, which are Figma's, `crates/proto/src/ease.rs`.

## From leyscore/kalka

| What | Where | Origin there | Checked |
| --- | --- | --- | --- |
| Colours, sizes and rules of the look | `crates/ui/src/theme.rs` | the finishing work of December 2026 (PR 618) | written after OpenPencil's code was replaced |
| Names of the file format: `project.json`, `data-kalka-*`, `kalka` | `crates/files`, `crates/doc/src/name.rs` | the `.kalka` folder, a format of Kalka's own | names only, no code |
| Words of the interface and their keys | `crates/app/src/commands.rs` | the official app's screens | short labels, not code |
| The document behind the first questions, Escale, a made-up fish cannery | `crates/app/src/welcome/escale.kalka` | drawn for Kalka by the thread that rewrites it; its two fonts are Big Shoulders Display and Instrument Sans | Kalka's own; the fonts under the SIL Open Font License 1.1 |
| The sound of the opening | `crates/app/src/welcome/opening.pcm` | the sound of the official app's `intro.mp4`, made for Kalka, as samples (`ffmpeg -vn -ar 32000 -ac 2 -f s16le`). The pictures are drawn by the app | Kalka's own |
| The questions of the first launch, the stops of the tour | `crates/app/src/welcome/` | the questions are new; the stops are those of the official app, watched on screen | words and behaviour only, no code |

No code and no test of leyscore/kalka is in this repository so far.

## From Kalka Blood

| What | Where |
| --- | --- |
| How a constraint, a turn, a mirror and a filled or hugged size are written in CSS; what an empty group does | `crates/edit/src/place.rs`, `flow.rs`, `turn.rs`, `nest.rs` |
| What a frame, a group and a section lose when one becomes another, and the look of a new section | `crates/edit/src/holder.rs`, `gesture.rs` |
| What a joined shape, a path's points, a stroke's outline, an offset and a simplified path are, and how each is worked out. The curve put through points is Schneider's (Graphics Gems, 1990) | `crates/vector` |
| What the pen, the pencil and the points of a path answer to the pointer and to its keys, how near it has to be | `crates/edit/src/pen.rs`, `points.rs` |
| How a joined shape and the layers it is made of are written in a file, which layer gives it its paint; what flatten, outline stroke and offset path leave | `crates/doc/src/html.rs`, `crates/edit/src/joined.rs`, `reshape.rs`, `crates/app/src/reshape.rs` |
| How a line, an arrow, a polygon and a star are written in a file | `crates/edit/src/drawing.rs` |
| What typing on the canvas does: all is chosen when a text opens, a text left empty goes, the place between two lines is the second's, an element goes with its last letter | `crates/edit/src/typing.rs`, `words.rs` |
| What is pulled on the canvas (corners, paddings, gaps, even layers), how near the pointer has to be, the colours | `crates/edit/src/knobs.rs`, `even.rs`, `crates/app/src/marks.rs` |
| How large the picture of rasterized layers is, and where the file says which frame is its thumbnail | `crates/app/src/export/raster.rs`, `crates/files/src/thumbnail.rs` |
| What a field, a table, a disclosure and a state of an element are in a page, and what a change of them writes; the 89 cases a table is checked with, whose results the official app gave | `crates/element`, `crates/element/tests/tables.txt` |
| How words along a path are kept, and how those of the official app are read | `crates/edit/src/along.rs` |
| Versions of a screen at other widths: what follows the wider one, what a narrower one keeps for itself, how a first tablet and phone are laid out | `crates/widths`, `crates/edit/src/fit.rs` |
| Strokes of several widths, the brushes and their shapes, the regions of the shape builder, and how the file holds them | `crates/vector/src/swell.rs`, `brush.rs`, `faces.rs`, `crates/edit/src/swell.rs`, `shaper.rs` |
| How lists, paragraphs with a space between them and links are written in a file, the steps of the Text menu | `crates/edit/src/rows.rs`, `steps.rs` |
| What the canvas starts from: which tags lose their margins, the base font | `crates/canvas/src/page.rs`, `CSS` |
| How the file says what a component, an instance, its changes, a property, a variant and a slot are, and what each does; the cases its tests look at | `crates/parts` |
| How `design-system/tokens.json` and the `variables` of `project.json` hold variables and modes, and the custom property each name gives | `crates/parts/src/variables/` |
| The makers of models, their addresses and their models; the models that draw | `crates/prefs/src/models.rs`, `crates/app/src/settings/media.rs` |
| The settings' short labels (one to four words) in eight languages, as on the official app's screens. The sentences are written here, in all nine | `crates/app/words/settings.txt` |
| The names of the eight skills, so that habits still work; their texts are written here | `crates/prefs/skills/` |
| Names of the agents' tools and of their arguments, so that skills and habits still work; no description, no code | `crates/agent/src/catalog.rs` |
| Short labels of the settings, sizes measured on the official screens | `crates/app/src/settings/` |
| The steps of a sign-in to an MCP server, how a command and its variables are read, the libraries of references | `crates/net/src/signin.rs`, `crates/prefs/src/links.rs` |
| What a Kalka server says of itself, how a member signs in to it, what it answers when it refuses, and what an administrator asks of it | `crates/net/src/server.rs`, `team.rs` |
| What the prototype does, its words in a file, the numbers of the `kalka-*` animations | `crates/proto` |
| Words that mean the same screen, in nine languages | `crates/proto/src/guess.rs` |
| The numbers of the easings and springs, those designers know from Figma. | `crates/proto/src/ease.rs` |
| The pixel creature, its colours and the names of guests, the same as the official app's so that people look the same in both. | `crates/app/src/person.rs` |
| How fills, strokes, effects, constraints and layout are written in a style, so that both apps read each other | `crates/style` |
| The filters of the glass, noise and texture effects | `crates/style/src/effect.rs` |
| What the sliders of an image do to its colours | `crates/app/src/design/pictures.rs` |
| What each section of the panel shows and when | `crates/app/src/design` |
| What a layout guide says of itself, its members in the file and what a new one is | `crates/style/src/guides.rs`, `crates/app/src/design/guides.rs` |
| How an exported page is laid out, the names Tailwind has for values, how React spells attributes | `crates/export` |
| Names and sizes of the frames proposed | `crates/app/src/design/presets.rs` |
| The list of a document's fonts, `fonts/fonts.json` and `fonts/fonts.css` | `crates/app/src/design/fonts.rs` |
| Which addresses of Fontsource give the free fonts, the licences taken, the scripts downloaded | `crates/app/src/design/catalogue.rs` |
| How a `.pen` file says its layers, components, themes and variables, and the CSS each gives | `crates/pen` |
| What the format 2.28 of pen.dev says, from the description of the format its maker publishes (`pen-schema.md` in `@pen.dev/cli` on npm); no code of it, and none of the design systems beside it, is here | `crates/pen/src/fresh.rs`, `crates/pen/src/css.rs` |
| How a `.sketch` file says its layers, symbols and styles, from the types its maker publishes (`@sketch-hq/sketch-file-format-ts` on npm, MIT) and the small files of `sketch-hq/sketch-reference-files` (MIT); no code and no file of either is here | `crates/sketch` |
| How a `.penpot` file says its layers, components and tokens, and how Penpot draws them, from the source of `penpot/penpot` (MPL 2.0) and the templates of `penpot/penpot-files`; no code and no file of either is here | `crates/penpot` |
| How a `.xd` file of Adobe XD says its layers, components, states and links, from files that people published with their projects on GitHub (`L2jLiga/xd2svg`, `kyubuns/AkyuiUnity`, `peterblazejewicz/bootstrap-grid-xd`, `60dd/bootstrap-xd`, `malaksadek/ui-designs`), each beside the picture it holds of itself; Adobe describes no format. No code of any and none of the files is here | `crates/xd` |
| What the Paper app answers over MCP and how it writes layers as React code, from the packages of others that speak to it: `@try-works/dsh-paper-design`, `pmirror`, `paper-remote-mcp` (MIT); the names, the order of colours and the scales of its shaders, from `@paper-design/shaders-react` (Apache 2.0). No code of any is here | `crates/paper` |
| What an export of Claude Design holds, what its components' markup means, the colours of its notes | `crates/web/src/design.rs`, `design.js` |
| The schema a `.fig` starts with: Figma's own fields and their numbers, the same bytes the official app writes. | `crates/fig/src/write/schema.bin` |
| How HTML and CSS are written as Figma's records | `crates/fig/src/write`, written anew from what the engine lays out, checked by reading its files again |
| How Figma's records read as HTML and CSS: which field gives which property, what an instance takes from its component | `crates/fig`, written anew around another design, checked to give the same documents |
| What a library's version holds: its components with their classes and variables written out, their keys, and how a document notes where one comes from | `crates/parts/src/library` |
| The names, the levels and the thresholds of the design checks.; their words are new | `crates/lint/src/rule.rs` |
| The sizes and languages of the automations of a ready frame, how they are kept in a file, and their short labels in nine languages, as in the official app; what the agent is told is new | `crates/notes/src/auto.rs`, `crates/app/words/people.txt` |
| How far an animated layer blurs, slides and turns: numbers chosen here. **To check beside the official app** | `crates/film/src/work.rs` |
| The names of the channels of a Kalka server's room and the shape of its frames | `crates/room/src/wire.rs` |
| What the page of a public link reads: the names of the fields and the limits, as the server checks them | `crates/app/src/people/share/client.rs`, `crates/net/src/share.rs` |
| How a document writes its comments, its notes for developers, the reviews of its frames and the links of a layer: the names of their members in `project.json`. The names of the usual categories and their colours | `crates/notes`, `crates/files/src/said.rs` |
| The marks of Shopify, WordPress, Webflow, Lovable and v0: Simple Icons (CC0) and lobe-icons (MIT), made flat; they stay marks of their owners | `crates/app/src/settings/brain_marks.rs` |
| Where a shop gives its products to anyone (`products.json` and `cart.js` of Shopify, the Store API of WooCommerce), from what those makers publish | `crates/sites/src/shopify.rs`, `woo.rs` |
| What "Fill with examples" and "Fill with your data" do, step by step, and what the official app takes 68 short texts for, compared once; the words are new | `crates/sample`, `crates/app/src/fill.rs` |
| The steps of an MCP client, from the public specification of the protocol | `crates/sites/src/mcp.rs` |
| How comments behave: the drop, its card, who is told of what | `crates/app/src/people`, from Kalka Blood |
| The pictures of the eight reactions | `crates/app/src/people/emoji`, from Noto Emoji, Apache 2.0 |
| The WordPress plugin: how blocks, templates and global styles are kept, from WordPress's public documentation and from what a running WordPress writes. It calls the functions of WordPress, Elementor, Advanced Custom Fields and Polylang and copies none; the MCP server and the sign-in follow their public specifications | `wordpress/kalka`, `crates/sites/src/wordpress.rs` |
| The Admin API of Shopify: questions written from Shopify's public documentation and checked against its published schema, which is not kept here | `crates/sites/src/shopify/` |
| How the MCP server of Webflow is asked: from what the server says of its own tools, Webflow's public documentation, and its answers for a trial site of ours | `crates/sites/src/webflow/`, `crates/sites/tests/webflow.rs`, `crates/sites/tests/webflow_pages.rs` |
| How Storyblok, Contentful and Sanity are asked and the marks they put in a page: from their public documentation; where a space of Storyblok is, by its number, from what `@storyblok/region-helper` says; the signs nobody sees in a text, from how `@vercel/stega` writes them. No code was copied | `crates/sites/src/headless/`, `crates/sites/tests/headless.rs` |
| How Wix is asked: from its public documentation, the types of its npm packages (`@wix/data`, `@wix/auto_sdk_blog_draft-posts`, `@wix/auto_sdk_stores_products-v-3` and others, MIT) and its `wix-manage` skill; Squarespace: from the public description of its Commerce APIs. No code was copied | `crates/sites/src/headless/wix.rs`, `crates/sites/src/headless/wix/`, `crates/sites/src/headless/squarespace.rs`, `crates/sites/tests/wix.rs`, `crates/sites/tests/squarespace.rs` |
| What Webflow puts in the clipboard: from elements copied from its Designer, on a trial site of ours and by people who made them public, and the few sizes and colours its page gives them; the packet Chrome keeps for pages: from what a running Chromium gives and takes. No code was copied | `crates/sites/src/webflow/clip.rs`, `crates/sys/src/browser.rs` |
| How an icon says its name in a page (`data-icon`) and what a change of set does; which sets are offered first | `crates/style/src/icon.rs`, `crates/app/src/design/icons.rs`, from Kalka Blood |
| The answers of the Iconify service, from its public documentation; the icons are not in the app, each set keeps its licence, that the picker shows | `crates/app/src/design/iconify.rs` |
| Which values can be a variable from their field, and what the list offers | `crates/app/src/design/bind.rs`, from Kalka Blood |
| What the tweaks of an artboard find, how far each slider goes and what it does to a size or a colour; the shape of their note, for the files of the official app | `crates/parts/src/tweaks.rs`, from Kalka Blood |
| The theme of the Shopify trials: ours, written for them. Dawn and Horizon (Shopify's licence) are only ever read from a folder outside this one, and `liquidjs` (MIT) is installed beside, not kept | `crates/sites/tests/shopify/theme/`, `draw.mjs` |
| The shapes Bolt, Replit and Base44 give a project (its folders, its settings, how it lists its pages): written for the trials after what public projects of theirs have in common; no project of anyone is kept | `crates/sites/tests/react/others/`, `others.sh` |
| Which settings a form field, a table and a collapsible content have in the panel; which states and properties are offered to a layer, and the value each starts from | `crates/app/src/design/element.rs`, `crates/app/src/design/states.rs`, from Kalka Blood |
| Four icons for the bar of a picture | `crates/ui/src/icons.rs`, Hugeicons' free set, MIT, as the others |
| Two icons for the timeline; how the keys of an animation are kept in the `animation` of a layer, for the files of the official app | `crates/ui/src/icons.rs`, Hugeicons' free set, MIT, as the others; `crates/proto/src/keys.rs`, read and written anew |
| Six icons for the rows and columns of tables | `crates/ui/src/icons.rs`, Hugeicons' free set, MIT, as the others |
| An icon for the tablet | `crates/ui/src/icons.rs`, Hugeicons' free set, MIT, as the others |
| Seven icons for what starts an interaction | `crates/ui/src/icons.rs`, Hugeicons' free set, MIT, as the others |
| Which files of other sites a page names, which of them are asked for, and when | `crates/web/src/far.rs`, `crates/app/src/design/far.rs`, from Kalka Blood |
| What each control does in a prototype (the pointer, the keys, Tab, groups, the look of each state), what conditions and expressions on variables are worth, and how they are typed | `crates/proto/src/control.rs`, `crates/proto/src/expr.rs`, `crates/proto/src/formula.rs`, from Kalka Blood |
| Who a preview is seen as, the names of a dark mode, how a screen is narrowed to a phone, the counts of a busy account | `crates/proto/src/persona.rs`, `crates/sample/src/fill.rs`, from Kalka Blood |
| How Astro writes its files and what its own tool says of a page as it draws it, from its public documentation and from what a running Astro (MIT) answers; none of it is copied. The example projects of the trials stay outside | `crates/sites/src/code/` |
| How Vue, Svelte and Solid write their files, from their public documentation; none of their code is copied. The site of the trials (`crates/sites/tests/islands/`) is ours, words and drawing included | `crates/sites/src/code/markup.rs`, `crates/sites/tests/islands/` |
| XXH64, written from its public specification and checked against the npm package `xxhash-wasm`: how Astro says which contents it read | `crates/sites/src/code/digest.rs` |
| How a brief said aloud goes: when a moment begins and which one counts as the same, its ten minutes, what is dropped and what can be corrected; the words of its bar and its card | `crates/app/src/people/brief.rs`, `crates/app/src/agent/brief.rs`, from Kalka |
| Which letters are emojis in colour and how a sequence of them is one, from Unicode's public tables (UTS 51); how a font keeps their pictures and shapes, from the public OpenType specification. The three small fonts of the tests are ours, made by `make.py` | `crates/gfx/src/emoji.rs`, `crates/gfx/tests/emoji/` |
| How TanStack Start, Next.js and Vite put a page together and say what went wrong, from their public documentation and from what they answer when they run (MIT); none of it is copied. The trials' site is ours; its buttons and cards are shadcn/ui's (MIT), fetched by `make.sh` and not kept here | `crates/sites/src/code/react.rs`, `crates/sites/tests/react/` |
| The questions one asks GitHub, from its public documentation and its description of its own interface (MIT), not kept here | `crates/sites/src/github.rs`, `crates/net/src/signin.rs` |
| Two documents written by the code of the official app (branch `claude/trial-last-features`, 827b61c), for the tests of what each app keeps of the other; the names and the shapes of what a design says of itself (`screenArrows`, `siteDetails`, `pageDetails`, `imageDescription`), read there | `crates/fig/tests/official/`, `crates/notes/src/about.rs`, `crates/fig/src/record.rs` |
| The way an arrow takes between two screens, how a page keeps its arrows and what a press on them does, from the newer code of the official app (branch `claude/trial-last-features`), written anew | `crates/app/src/screens/`, `crates/notes/src/arrows.rs` |
| What becomes of colours without a kind of cone: the numbers published by Machado, Oliveira and Fernandes in 2009, as the official app has them | `crates/gfx/src/vision.wgsl` |
| How MP4, H.264 (constrained baseline) and WebM are written, from the public standards (ISO 14496, ITU-T H.264, Matroska) and VP8 from RFC 6386; the tables of numbers of VP8 were read in `image-webp` (MIT or Apache 2.0), those of its motion in the RFC | `crates/video/src/` |
| How AAC-LC is written, from the public standard (ISO 14496-3); its code words were read in Symphonia (MPL-2.0), whose notice they keep. The head of an Opus stream, from RFC 7845 | `crates/sound/src/aac.rs`, `crates/sound/src/aac_tables.rs`, `crates/sound/src/opus.rs` |
| How the former app keeps what was set: the files of LevelDB and Snappy, from their public descriptions; how Chromium seals a key on each system, from its public documentation and from what a running Electron (MIT) writes; none of their code is copied. The folder of the tests was written by Electron with settings and keys made up for it. The names of its settings and keys, read in Kalka. How Chromium keeps IndexedDB in LevelDB and how V8 writes a value, from their public sources' comments and from what a running Electron writes, for its conversations; the names of the fields of a library's scene, read in Kalka. Neither's code is copied | `crates/prefs/src/former/`, `crates/prefs/tests/former/`, `crates/sys/src/former.rs` |
