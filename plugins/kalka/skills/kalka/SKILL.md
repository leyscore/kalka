---
name: kalka
description: Read, change and export designs in the Kalka editor or in .fig files. Lists and searches layers, reads design tokens, edits designs, and exports PNG, SVG, PDF or JSX. Use it when someone wants to open, inspect, analyze, edit or export a .fig file, or to control the Kalka app that is running.
---

# Kalka

Kalka is a design editor. You reach it in two ways: its MCP server, whose tools act in the open app, and the `kalka` command, which acts in the app too or on a file by itself.

A command that is given a file reads that file, and the app need not run. Without a file, it asks the app for the document in front:

```bash
kalka tree design.fig   # the file
kalka tree              # the open document
```

`kalka --help`, the help of each command and the schemas of the MCP tools say what the installed version can do. The current documentation is in the [CLI reference](https://github.com/leyscore/kalka/blob/main/packages/docs/reference/cli.md) and the [MCP guide](https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/mcp-server.md).

## Requirements

- The Kalka desktop app, from [kalka.design](https://kalka.design), open with a document.
- For headless work on `.fig` files and Kalka folders, the Kalka CLI, `npx @kalka-design/cli` (see the [CLI reference](https://github.com/leyscore/kalka/blob/main/packages/docs/reference/cli.md)).
- An MCP client connected to Kalka. In Claude Code and Claude Cowork, the Kalka plugin connects it. For other clients, follow the [MCP server guide](https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/mcp-server.md).

While it runs, the desktop app serves automation on this computer only:

- MCP over Streamable HTTP: `http://127.0.0.1:7600/mcp`
- The commands of `kalka`: a socket file, or port 7600 on Windows

## CLI Commands

| To                          | Use                                                                                                                                                                                                 |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Learn what is in a document | `info`, `pages`, `tree`, `fonts`, `variables`                                                                                                                                                       |
| Find and read layers        | `find` by name or type, `query` with XPath, `node` by ID, `selection` in the app                                                                                                                    |
| Judge a design              | `lint` for mistakes, `analyze` for the colors, type, spacing and groups that repeat                                                                                                                 |
| Take a design out           | `export` to an image, PDF, slides or code, `convert` to another document, `tokens` for the variables as CSS, Tailwind or W3C files (`--format dtcg --out <folder>`), `formats` for what is possible |
| Bring one in                | `import`, from HTML, CSS or Tailwind                                                                                                                                                                |
| Change it                   | `eval` runs a script, `tool` calls any MCP tool, `diff` compares and applies patches                                                                                                                |
| Drive the app               | `documents` for its tabs, `settings`, `undo` and `redo` for what automation did                                                                                                                     |
| Share components            | `libraries`, the catalogs of component libraries                                                                                                                                                    |

`--json` gives a result that a script can read.

### Inspect

```bash
kalka info design.fig
kalka tree design.fig
kalka tree --page "Components" --depth 3  # app mode
kalka pages design.fig
kalka node design.fig --id 1:23
kalka node --id 1:23  # app mode
kalka selection --json
kalka variables design.fig
kalka variables --collection "Colors" --type COLOR
kalka tokens design.fig --format tailwind > theme.css
kalka tokens design.fig --format dtcg --out tokens  # W3C design tokens; import_design_tokens reads them back
```

### Search and XPath query

```bash
kalka find design.fig --name "Button"
kalka find --type FRAME                          # app mode
kalka find design.fig --type TEXT --page "Home"
kalka find design.fig --name "Card" --type COMPONENT --limit 50

kalka query design.fig "//FRAME"
kalka query design.fig "//FRAME[@width < 300]"
kalka query design.fig "//TEXT[contains(@name, 'Button')]"
kalka query design.fig "//COMPONENT[@stackMode]"
kalka query design.fig "//COMPONENT//FRAME//TEXT"
kalka query "//FRAME[@width > 1000]"             # app mode
```

The types of layers have Figma's names, such as `FRAME`, `TEXT`, `VECTOR`, `COMPONENT_SET` or `INSTANCE`.

### Export and convert

```bash
kalka export design.fig -o hero.png
kalka export -o hero.png                         # app mode
kalka export design.fig --node 1:23 -s 2 -o button@2x.png
kalka export design.fig -f jpg -q 85 -o preview.jpg
kalka export design.fig -f svg --node 1:23 -o icon.svg
kalka export design.fig -f pdf -o page.pdf
kalka export design.fig -f fig -o roundtrip.fig
kalka export design.fig -f jsx -o component.jsx
kalka export design.fig -f jsx --style tailwind -o component.tsx
kalka export design.fig -f astro -o site    # every screen as a page of an Astro project, components included
kalka export design.fig -f shopify -o theme.zip  # every screen as a page of a Shopify theme
kalka export design.fig -f wordpress -o theme.zip  # the same as a WordPress block theme, to upload
kalka export design.pen -f storybook -o src/stories --watch  # stories + design images per component, re-exported on save
kalka export 'src/**/*.pen' -f storybook --beside  # stories next to each design file
kalka export design.fig --thumbnail --width 1920 --height 1080
kalka export --page "Components" -o components.png
kalka export design.fig -f html --html standalone -o page.html  # images in page.assets/; --assets inline for one file

kalka convert design.fig -o design.pen
kalka convert design.fig -f folder -o design   # Kalka folder of HTML pages, tokens, assets
kalka info design                              # a Kalka folder reads like any document
kalka formats
```

### Analyze and lint

```bash
kalka analyze colors design.fig
kalka analyze colors --similar --threshold 10     # app mode
kalka analyze typography design.fig --group-by size
kalka analyze spacing design.fig --grid 8
kalka analyze clusters design.fig --min-count 3
kalka lint design.fig
kalka lint design.fig --json
kalka lint design.fig --fix -o fixed.fig     # bind matching color variables, round to whole pixels
```

The `lint` tool gives each finding with a `fix`, when there is a safe one, and `suggestions`. `lint_fix` applies the safe ones; with `suggestions: true` it also takes the first suggestion of each.

### Prepare a launch

`get_launch_details` tells what people will read of a site before they open it: the title and description of each page, the site's name, address, language and tab icon, and the images with no description. `set_launch_details` writes them all in one call, and the site exports put them in the code. Write in the language of the page, and never invent an address.

### Eval (Figma Plugin API)

A script runs on a design file, and gets `figma`, which works like Figma's Plugin API on it. The installed app refuses scripts on its open document; change that one with its tools:

```bash
# How many texts a file has
kalka eval design.fig -c 'figma.currentPage.findAll(n => n.type === "TEXT").length'

# Round the cards of a file and save it
kalka eval design.fig -w -c '
  const cards = figma.currentPage.findAll(({ name }) => name === "Card");
  for (const card of cards) card.cornerRadius = 12;
  `${cards.length} cards`
'

# Change a file and save it
kalka eval design.fig -w -c '
  for (const text of figma.currentPage.findAllWithCriteria({ types: ["TEXT"] })) text.fontSize = 16;
'

# Save to a different file
kalka eval design.fig -o modified.fig -c '...'

# Read code from stdin
echo 'figma.currentPage.children.map(n => n.name)' | kalka eval design.fig --stdin
```

The script also gets `kalka`, for what Figma's API has no word for. For example, it makes a main component work as a Reka UI control, and you name the component's own properties and slots:

```bash
kalka eval design.fig -w -c '
  const toggle = figma.currentPage.findOne(({ type, name }) => type === "COMPONENT_SET" && name === "Switch");
  const control = kalka.setBehaviour(toggle, "switch");
  control.bindValue("value", "State");   // which variants mean on and off is guessed from their names
  control.bindPart("thumb", toggle.findOne(({ name }) => name === "Thumb"));   // makes it a slot
  control.states = "Interaction";
  control.missing                        // what the control still lacks
'
```

`kalka.behaviourKinds` has every kind of control, with its values and parts. `kalka.getBehaviour(node)` reads the behaviour of a component; for a variant, that of its set. `kalka.createSlot(frame)` turns a frame into a slot. Over MCP these are `set_behaviour`, `get_behaviour` and `create_slot`, and in design JSX a control is written with Reka's names, such as `Switch.Root` and `Switch.Thumb`.

When you pick a typeface, keep it with the document: `kalka.searchFonts("grotesk")` lists open-licence families of the free catalogue (Google Fonts and Fontsource), and `await kalka.addFont("Space Grotesk")` downloads one with its licence into the document, so it draws the same offline, for teammates and in exported HTML. Over MCP, `search_fonts` and `add_font` do the same.

Prototypes use the Plugin API's shapes: `node.reactions = [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "SET_VARIABLE", variableId: count.id, variableValue: { type: "EXPRESSION", value: { expressionFunction: "ADDITION", expressionArguments: [{ type: "VARIABLE_ALIAS", value: { type: "VARIABLE_ALIAS", id: count.id } }, { type: "FLOAT", value: 1 }] } } }] }]`, with `NODE` (navigate, overlay, swap, scroll to, change to), `BACK`, `CLOSE`, `URL`, `SET_VARIABLE_MODE` and `CONDITIONAL` actions too, and `figma.currentPage.flowStartingPoints` for flows; over MCP, `get_interactions`, `set_interactions` and `set_prototype_flows`.

To show how the pages of a site fit together, lay the screens out as a site map and link them over MCP with one `link_screens` call: `links: [{ from: "1:2", to: "1:9", label: "Sign in" }]`. It draws labelled arrows between them, which `get_screen_links` reads back. They are notes on the canvas: a click in the prototype does not follow them, and no export has them.

To animate a screen, set keys on its timeline over MCP with one `animate_layers` call for every layer that moves: `layers: [{ id: "1:4", tracks: [{ property: "opacity", keys: [{ time: 0, value: 0 }, { time: 500, value: 1 }] }, { property: "position", keys: [{ time: 0, value: [0, 24] }, { time: 500, value: [0, 0] }] }] }]`. Times are in milliseconds from when the screen appears, and `position` is how far the layer is from its place. `get_animations` reads them back. They play in Present and in exported pages, and the person can export them as an MP4, WebM or GIF from the timeline.

A vector's or line's stroke can taper along its path or be drawn with a brush: `kalka.setStrokeDraw(line, { widthProfile: "taper", brush: "SCATTER:stars" })`, with `kalka.strokeDrawCatalog` listing the presets and brushes; over MCP, `set_stroke_draw`.

### Diff

Compare two layers or two files, or carry a change from one to the other as a patch:

```bash
kalka diff create design.fig --from 1:23 --to 1:87       # JSX attribute patch
kalka diff jsx design.fig --from 1:23 --to 1:87          # JSX structure
kalka diff show 1:24 design.fig --attributes 'rounded={8}' > fix.diff
kalka diff apply fix.diff design.fig --dry-run           # fails on stale values
kalka diff apply fix.diff design.fig --write
kalka diff visual design.fig --from 1:23 --to 1:87 -o diff.png
kalka diff files before.fig after.fig                    # exit 1 when different
```

### Control the running app

```bash
kalka documents list --json                       # tab IDs, paths, pages
kalka documents open designs/landing.fig          # new tab; --json returns target.documentId
kalka documents new --path designs/draft.fig
kalka documents activate tab-123 --page-id 0:4    # bring a tab to the front
kalka documents save --document-id tab-123
kalka documents close --document-id tab-123 --save   # or --discard; fails on unsaved changes otherwise
kalka undo --document-id tab-123                  # also: redo
kalka settings list                               # every key, its value, accepted values
kalka settings get --json
kalka settings set editing.snapping.pixelGrid false
kalka settings set chat.followAgents false
kalka settings set ai.thinkingLevel high
```

What has no command of its own is a tool, and `tool` calls them all:

```bash
kalka tool list
kalka tool describe set_fill                      # JSON Schema for the arguments
kalka tool call set_fill --document-id tab-123 --args '{"id":"0:5","color":"#2563eb"}'
kalka tool call create_page design.fig --args '{"name":"Icons"}' --write   # headless
```

## MCP Server

### Connecting a client

In Claude Code and Claude Cowork, the Kalka plugin starts the server and connects it. Every other MCP client, over stdio or Streamable HTTP, is set up as the [MCP server guide](https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/mcp-server.md) describes, including its authentication and allowed web origins.

The server reads and writes files only inside its filesystem root. The guide explains how to set that root to an explicit, narrow folder; prefer that over the default (the home directory on Windows, the current working directory elsewhere).

### MCP workflow

1. **Choose the document.** `list_documents` gives the open tabs and their ids, `open_file { path }` opens a file under the folder the server may use, `new_document {}` starts one. Then name `document_id` and `page_id` in each call: the person may change tabs while you work. `activate_document { document_id }` shows a tab to them.
2. **Query** — `get_page_tree`, `find_nodes`, `query_nodes`, `get_node`, `list_pages`, `get_current_page`. Figma's Dev Mode tool names work too: `get_metadata { nodeId }` for an XML outline, `get_variable_defs { nodeId }` for the variables and styles a layer uses, and `search_design_system { query }` for components, variables, and styles; without `nodeId` they read the selection. Before a bulk restyle or token migration, `find_nodes` finds layers by CSS value or variable: `{ style: { property: 'background-color', value: '#2F5BEA' } }` matches that color in any notation, `{ variable: 'color/primary' }` lists the layers bound to it (aliases included), and `variable_match: 'unbound'` lists layers holding its value without the binding, each with the `field` to pass to `bind_variable`. Add `within: 'document'` to search every page.
3. **Look closer.** `describe` and `get_jsx` for one layer, `get_screenshot` or `export_image` for a picture, the `diff_…` tools for two versions.
4. **Modify** — `render`, `batch_update`, `update_node`, `set_fill`, `set_layout`, `create_shape`, `import_svg`, etc. Every call is a round trip the user waits for, so make independent calls together. A new page takes three turns. First `get_design_guide`, which also returns the state of the document, so nothing else needs reading. Then the whole page in one turn: a `write_html` with its frame, the shared classes in `<style>` and an empty placeholder per section named with `data-kalka-name`, and with it one `write_html` per section whose `replace_id` is its placeholder's name, so the person watches the page fill in. The last of them takes `done: true`: its result shows the finished screen, with the lint's errors and warnings and the layers with their ids, and ends your work on it, so neither `get_screenshot` nor `finish_working_on_nodes` is needed. Last, only if something is wrong, every fix in one `batch_update` (it takes CSS `styles` for many layers); look again with `get_screenshot` only when a fix moved the layout. Names, statuses, selection, zoom and plans are never calls of their own, and tablet or phone versions (`add_breakpoint`) are made only on request. Ask with `ask_user { questions }` only what the request leaves open: it shows each question in Kalka with suggested answers as buttons. When the look is open, `get_design_guide { topic: "styles" }` returns the colour procedure, palettes by domain and the style index, `read_style { name }` one style in full, and `find_references { query }` photos to offer as the `images` of a question, with screenshots from a design-reference MCP the person connected (Inspo, Mobbin, Refero) first. For a design system, `topic: "process"` says how to set up variables and components; screens then use instances: `<kalka-instance component="Button"></kalka-instance>` in `write_html`, or `create_instance { component_id, parent_id }`. Open the first HTML of a page with `<!-- style: … | reason: … | palette: ground / ink / accent -->`, which Kalka keeps and `read_style` without a name reads back. Classes from a `<style>` block stay document classes for later calls; `write_html` and `update_css_class` report under `class_css_not_kept` / `not_kept` the CSS a class cannot hold (sizes on a box class, type on a box class), which belongs on the layers. Small changes go through `edit_html { id, find, replace }`. Kalka Fresh, the built-in library of design-forward pieces (live shader grounds, headline effects, glass and paper cards, buttons, hero devices, separators), is an optional toolbox: once the direction is set, `search_library_components { query }` finds pieces by intent, `insert_library_component { library_id: "kalka-fresh", asset_key, parent_id, properties }` places one with its variant and text values, and its colours follow the variables `ground`, `ink`, `accent`, `muted` and `line`. Use one or two for the page's strong moment and adapt them (properties, variables, or your own HTML from `include_html: true`); never compose a page from them. People pin comments on layers; read them with `get_comments` (requests that wait for an agent also arrive under `comments_for_you` in your results), answer with `reply_to_comment`, and `resolve_comment` when done. `get_frame_reviews` says which frames are ready for development; mark one with `set_frame_review` only when the person asks. When Kalka gives you a review id and asks you to review frames, change nothing: pin each problem on its layer with `add_review_note { review_id, layer_id, severity, problem, fix }`, worst first, then end with `finish_review { review_id, score, summary }`. The state that `get_design_guide` returns holds the project memory; when you change a document you did not start without that guide, read `get_project_memory`: the brief, the rules every design there respects, the latest decisions and how each component is meant to be used; respect every rule. When the person tells you something that should last (a rule, a decision and why, how a component is used), write it with `update_project_memory`, never a rule they did not give. A Plugin API script written for Figma's `use_figma` runs unchanged as `use_figma { code }`: it returns `result`, `createdNodeIds`, `changedNodeIds`, `removedNodeIds`, and `logs`, and names any Plugin API member Kalka lacks, such as style creation or `createNodeFromJSXAsync`.
5. **Keep the result.** `save_file` saves the document; the `export_…` tools and `kalka export` write other files.
6. **Close** — `close_file { document_id, unsaved }` closes a document tab after the workflow. With unsaved changes and no `unsaved`, a client that supports MCP elicitation asks its user; otherwise the call fails unless `unsaved` is `"save"` or `"discard"`. Automation never prompts in the app. Omit `unsaved` when the user should decide; `list_documents` shows which documents have unsaved changes.

Each result that ran on a document ends with a `{"target": {...}}` block: its `documentId`, `documentName`, page, and `tokensHash`, a fingerprint of the variables. Check that it names the document you meant, and read the tokens again when `tokensHash` differs from the one you saw last. `get_screenshot`, `export_image`, `export_pdf`, and `diff_visual` return the file inline plus a short-lived `http://127.0.0.1:<port>/assets/...` link; pass `delivery: "url"` to get only the link, which keeps the response small and can be fetched with `curl` without a token. `get_html` names images `kalka-image:<hash>` instead of embedding them and lists their type and size under `images`; `export_image` on the element's `data-kalka-node-id` shows one, and `write_html` accepts the reference back as the same image.

Use `undo` / `redo { document_id }` to step back your own changes. They refuse when the newest step was made by the user in the editor; never work around that. `list_settings`, `get_settings`, and `update_settings { settings }` list, read, and change app preferences live, such as theme, language, snapping, Follow agents, the chat's model profile (`ai.designModel`) and thinking level (`ai.thinkingLevel`); they never expose credentials, model connections, or tool access.

### Tools inside a browser page (WebMCP)

A browser that supports WebMCP can give these tools to its own agent, straight from the page through `document.modelContext`, with no MCP server. It is off until the person turns it on in **Settings → MCP → WebMCP**: **Inspect** only reads, **Edit** also changes layers, their properties and variables that already exist, and each change can be undone. The settings of the local MCP server do not affect it. Look for these tools apart from the server's: none creates or deletes layers, runs JavaScript or JSX, loads files from elsewhere, or reaches the disk or credentials.

A call works on the document and page in front when it is made. Cancelling stops an edit that has not begun; one already made is taken back with the editor's undo. An atomic edit fails above 10,000 layers and variables together, and the limit is the same when the app's AI or MCP runs these tools. The [WebMCP guide](https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/mcp-server.md#webmcp) gives the browsers and the scope.

## Tool discovery

The person chooses which tools exist, separately for the local server (**Settings → MCP → Tool access → Local MCP**) and for the AI built into Kalka (**Built-in AI**). The first takes effect once the server restarts and stdio clients connect again, the second at the next message. ACP agents and Pi go by the local server's choice. Turning a tool off is not a sandbox: a scripting tool that is on can still do what the tool would have done.

A local client lists the few tools most designs need. `find_tools { query }` searches all the others and returns their arguments, and `run_tool { name, arguments }` runs one: a tool this skill names is there even when it is not listed. `KALKA_MCP_TOOL_LIST=full` on the server lists them all.

What the server offers depends on its version and settings, so trust the list and the schemas it gives over any list you remember. Numbers may come as numbers or as text.

> Some tools depend on how the server runs. `open_file`, `save_file` and the exports that write to disk stay inside the server's root folder; set it with `KALKA_MCP_ROOT`.

## Key tools for agents

- **`query_nodes`** finds layers with XPath. On a large page it costs far less than the whole tree.
- **`get_jsx`** writes a layer as the JSX that `render` reads, a good start for a variation.
- **`diff_jsx`** shows how two layers differ, line by line. **`diff_create`** gives the difference as a patch, **`diff_show`** the patch some attributes would make, and **`diff_apply`** applies one, unless the layer changed since.
- **`diff_visual`** compares two layers as pictures. Use it to see that nothing else moved.
- **`describe`** says what a layer seems to be, how it looks and is laid out, and what may be wrong.
- **`batch_update`** makes many changes in one call.
- **`export_image`**, **`export_svg`** and **`export_pdf`** give a picture to check, or a file to hand over.
- **`viewport_get`**, **`viewport_set`** and **`viewport_zoom_to_fit`** read and move what the person sees. Move it only when they ask to see something.
- **`get_codegen_prompt`** gives the guide to Kalka's JSX, as the installed version has it.
- **`undo`** and **`redo`** act on your last change, never on one the person made.

## JSX Rendering

Before writing JSX, read [Design authoring](references/design-authoring.md): the elements, the props, and what each takes. It comes from the code that draws, and the chat in Kalka is given the same.

`render` takes the JSX as text. A script in `eval` only has `figma` and `kalka`, not the elements. If the app is newer or older than this skill, `get_codegen_prompt` has the guide of its version.

## Design taste

`get_design_guide` sums up what to avoid. Read [Anti-slop](references/anti-slop.md) for a critique, or when a page reads as generic. It lists the signs that make a design look machine-made (stock gradients, glass everywhere, a coloured glow under buttons, three identical icon cards, middle dots between short phrases, fake 01 / 02 / 03 numbering, invented numbers and quotes), what replaces each, and how to check for them. The connected server returns the same catalogue as `get_design_guide { topic: "anti-slop" }`, so it matches the installed version. Photographs still to come are `<img data-photo="what the photo shows">`; Kalka draws them as a dashed placeholder with a person or a landscape and the description.

## Tips

- With no file in the command, you work on the document open in the app.
- Before changing a document, look at it with `info` or `get_page_tree`.
- A large file has too many layers to list. Stop early with `tree --depth 2`, or ask for what you need with `query_nodes`.
- `--node` exports one layer, which is quicker than the page.
- After changes, look at the result with `export_image`.
- People see your agent in the app, at the layers you work on, and their view follows you if they turned Follow agents on. Do not touch their selection or their view unless they ask.
- Layers you write stay marked with your agent's name until you call `finish_working_on_nodes { node_ids }` (or with no IDs for everything), you stay quiet for a minute, or the session ends.
- `analyze colors --similar` finds colors that are almost the same.
- An MCP tool that has no command is run by `kalka tool call`. For what no tool does, write a script for `eval` with Figma's Plugin API and run it on a file.
- Always give `eval` a file: without one it needs the open app to run the script, which the installed app refuses for security.
