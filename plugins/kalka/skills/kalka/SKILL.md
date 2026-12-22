---
name: kalka
description: Work with Figma .fig design files and the running Kalka editor — inspect structure, query nodes, analyze design tokens, export PNG/SVG/PDF/JSX, and modify designs programmatically. Use when asked to open, inspect, export, analyze, or edit .fig files, or to control the running Kalka app.
---

# Kalka

Kalka provides a CLI and MCP server for `.fig` design files and the running Kalka editor.

Use two modes:

- **App mode** — connect to the running Kalka editor by omitting the file argument.
- **Headless mode** — work with `.fig` files directly by passing a file path.

```bash
# App mode — operates on the document open in the editor
kalka tree

# Headless mode — operates on a .fig file
kalka tree design.fig
```

Use `kalka --help`, per-command help, and the connected MCP server’s tool schemas to check the installed version’s capabilities. See the [CLI reference](https://github.com/leyscore/kalka/blob/main/packages/docs/reference/cli.md) and [MCP guide](https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/mcp-server.md) for current documentation.

## Requirements

- The Kalka desktop app, from [kalka.design](https://kalka.design), open with a document.
- For headless work on `.fig` files and Kalka folders, the Kalka CLI, `npx kalka` (see the [CLI reference](https://github.com/leyscore/kalka/blob/main/packages/docs/reference/cli.md)).
- An MCP client connected to Kalka. In Claude Code and Claude Cowork, the Kalka plugin connects it. For other clients, follow the [MCP server guide](https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/mcp-server.md).

While it runs, the desktop app serves automation on this computer only:

- HTTP/RPC: `http://127.0.0.1:7600`
- WebSocket bridge: `ws://127.0.0.1:7601`
- MCP Streamable HTTP: `http://127.0.0.1:7600/mcp`

## CLI Commands

```bash
kalka --help
```

Common commands:

- `info` — document overview: pages, node counts, fonts
- `tree` — print hierarchy with types and sizes
- `pages` — list pages
- `node` — detailed node properties by ID
- `selection` — current selection from the running app
- `find` — find nodes by name/type
- `query` — XPath selectors for node search
- `variables` — list variables and collections
- `tokens` — variables as a CSS custom-property stylesheet, a Tailwind v4 theme, or W3C design token files (`--format dtcg --out <folder>`)
- `export` — export PNG/JPG/WEBP/SVG/PDF/JSX/.fig
- `convert` — convert between supported document formats
- `analyze` — colors, typography, spacing, repeated clusters
- `lint` — consistency, structure, and accessibility checks
- `formats` — supported document/export formats
- `eval` — execute JavaScript with the Figma Plugin API
- `tool` — list, describe, and call any MCP tool from the shell, in app or headless mode
- `documents` — list, open, create, save, close, and activate documents in the running app
- `undo` / `redo` — step back through your own (automation) changes in the running app
- `settings` — list, read, and change app settings (theme, snapping, Follow agents, AI model, thinking level, …) live in the running app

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

Common node types: `FRAME`, `TEXT`, `RECTANGLE`, `ELLIPSE`, `VECTOR`, `GROUP`, `COMPONENT`, `COMPONENT_SET`, `INSTANCE`, `SECTION`, `LINE`, `STAR`, `POLYGON`, `SLICE`, `BOOLEAN_OPERATION`.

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

In MCP and AI chat, `lint` lists findings with their `fix` and `suggestions`; `lint_fix` applies the safe fixes, and the first suggestion of each finding with `suggestions: true`.

### Eval (Figma Plugin API)

Execute JavaScript against the document using a Figma Plugin API-compatible runtime:

```bash
kalka eval design.fig -c 'figma.currentPage.findAll(n => n.type === "TEXT").length'

# App mode — modifies the live document in the editor
kalka eval -c '
  const buttons = figma.currentPage.findAll(n => n.name === "Button");
  buttons.forEach(b => { b.cornerRadius = 8 });
  buttons.length + " buttons updated"
'

# Modify and save to the same file
kalka eval design.fig -w -c '
  const texts = figma.currentPage.findAll(n => n.type === "TEXT");
  texts.forEach(t => { t.fontSize = 16 });
'

# Save to a different file
kalka eval design.fig -o modified.fig -c '...'

# Read code from stdin
echo 'figma.currentPage.children.map(n => n.name)' | kalka eval design.fig --stdin
```

Next to `figma`, scripts get `kalka`: what Kalka adds to the Figma API, in its style. A main component can behave as a Reka UI control, by its own property and slot names:

```bash
kalka eval design.fig -w -c '
  const set = figma.currentPage.findOne(n => n.type === "COMPONENT_SET" && n.name === "Switch");
  const thumb = set.findOne(n => n.name === "Thumb");
  const behaviour = kalka.setBehaviour(set, "switch")
    .bindValue("value", "State")      // On/Off guessed from the variant values
    .bindPart("thumb", thumb);        // the frame becomes a slot
  behaviour.states = "Interaction";
  behaviour.missing                    // [] when the control is complete
'
```

`kalka.behaviourKinds` lists every kind with its values and parts; `kalka.getBehaviour(node)` reads one (a variant reads its set's); `kalka.createSlot(frame)` makes a frame a slot. The `set_behaviour`, `get_behaviour`, and `create_slot` tools do the same over MCP, and design JSX writes controls with Reka's element names (`Switch.Root`, `Switch.Thumb`).

When you pick a typeface, keep it with the document: `kalka.searchFonts("grotesk")` lists open-licence families of the free catalogue (Google Fonts and Fontsource), and `await kalka.addFont("Space Grotesk")` downloads one with its licence into the document, so it draws the same offline, for teammates and in exported HTML. Over MCP, `search_fonts` and `add_font` do the same.

Prototypes use the Plugin API's shapes: `node.reactions = [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "SET_VARIABLE", variableId: count.id, variableValue: { type: "EXPRESSION", value: { expressionFunction: "ADDITION", expressionArguments: [{ type: "VARIABLE_ALIAS", value: { type: "VARIABLE_ALIAS", id: count.id } }, { type: "FLOAT", value: 1 }] } } }] }]`, with `NODE` (navigate, overlay, swap, scroll to, change to), `BACK`, `CLOSE`, `URL`, `SET_VARIABLE_MODE` and `CONDITIONAL` actions too, and `figma.currentPage.flowStartingPoints` for flows; over MCP, `get_interactions`, `set_interactions` and `set_prototype_flows`.

A vector's or line's stroke can taper along its path or be drawn with a brush: `kalka.setStrokeDraw(line, { widthProfile: "taper", brush: "SCATTER:stars" })`, with `kalka.strokeDrawCatalog` listing the presets and brushes; over MCP, `set_stroke_draw`.

### Diff

Compare nodes and documents, and apply patches:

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

`tool` exposes every MCP tool, so the CLI is never limited to its dedicated commands:

```bash
kalka tool list
kalka tool describe set_fill                      # JSON Schema for the arguments
kalka tool call set_fill --document-id tab-123 --args '{"id":"0:5","color":"#2563eb"}'
kalka tool call create_page design.fig --args '{"name":"Icons"}' --write   # headless
```

Every command that reports structured data supports `--json` when appropriate.

## MCP Server

### Connecting a client

In Claude Code and Claude Cowork, the Kalka plugin starts the server and connects it. Every other MCP client, over stdio or Streamable HTTP, is set up as the [MCP server guide](https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/mcp-server.md) describes, including its authentication and allowed web origins.

The server reads and writes files only inside its filesystem root. The guide explains how to set that root to an explicit, narrow folder; prefer that over the default (the home directory on Windows, the current working directory elsewhere).

### MCP workflow

1. **Find or open a document** — `list_documents` for open tabs and their IDs; `open_file { path }` within the effective filesystem root, or `new_document {}`. Pass `document_id` and `page_id` explicitly instead of relying on the active tab; `activate_document { document_id }` brings a tab to the front when the user should see it.
2. **Query** — `get_page_tree`, `find_nodes`, `query_nodes`, `get_node`, `list_pages`, `get_current_page`. Figma's Dev Mode tool names work too: `get_metadata { nodeId }` for an XML outline, `get_variable_defs { nodeId }` for the variables and styles a layer uses, and `search_design_system { query }` for components, variables, and styles; without `nodeId` they read the selection. Before a bulk restyle or token migration, `find_nodes` finds layers by CSS value or variable: `{ style: { property: 'background-color', value: '#2F5BEA' } }` matches that color in any notation, `{ variable: 'color/primary' }` lists the layers bound to it (aliases included), and `variable_match: 'unbound'` lists layers holding its value without the binding, each with the `field` to pass to `bind_variable`. Add `within: 'document'` to search every page.
3. **Inspect** — `get_jsx`, `diff_jsx`, `diff_create`, `diff_visual`, `describe`, `export_image`, `export_svg`, `export_pdf`.
4. **Modify** — `render`, `batch_update`, `update_node`, `set_fill`, `set_layout`, `create_shape`, `import_svg`, etc. Every call is a round trip the user waits for, so make independent calls together. A new page takes three turns. First `get_design_guide`, which also returns the state of the document, so nothing else needs reading. Then the whole page in one turn: a `write_html` with its frame, the shared classes in `<style>` and an empty placeholder per section named with `data-kalka-name`, and with it one `write_html` per section whose `replace_id` is its placeholder's name, so the person watches the page fill in. The last of them takes `done: true`: its result shows the finished screen, with the lint's errors and warnings and the layers with their ids, and ends your work on it, so neither `get_screenshot` nor `finish_working_on_nodes` is needed. Last, only if something is wrong, every fix in one `batch_update` (it takes CSS `styles` for many layers); look again with `get_screenshot` only when a fix moved the layout. Names, statuses, selection, zoom and plans are never calls of their own, and tablet or phone versions (`add_breakpoint`) are made only on request. Ask with `ask_user { questions }` only what the request leaves open: it shows each question in Kalka with suggested answers as buttons. When the look is open, `get_design_guide { topic: "styles" }` returns the colour procedure, palettes by domain and the style index, `read_style { name }` one style in full, and `find_references { query }` photos to offer as the `images` of a question, with screenshots from a design-reference MCP the person connected (Inspo, Mobbin, Refero) first. For a design system, `topic: "process"` says how to set up variables and components; screens then use instances: `<kalka-instance component="Button"></kalka-instance>` in `write_html`, or `create_instance { component_id, parent_id }`. Open the first HTML of a page with `<!-- style: … | reason: … | palette: ground / ink / accent -->`, which Kalka keeps and `read_style` without a name reads back. Classes from a `<style>` block stay document classes for later calls; `write_html` and `update_css_class` report under `class_css_not_kept` / `not_kept` the CSS a class cannot hold (sizes on a box class, type on a box class), which belongs on the layers. Small changes go through `edit_html { id, find, replace }`. Kalka Fresh, the built-in library of design-forward pieces (live shader grounds, headline effects, glass and paper cards, buttons, hero devices, separators), is an optional toolbox: once the direction is set, `search_library_components { query }` finds pieces by intent, `insert_library_component { library_id: "kalka-fresh", asset_key, parent_id, properties }` places one with its variant and text values, and its colours follow the variables `ground`, `ink`, `accent`, `muted` and `line`. Use one or two for the page's strong moment and adapt them (properties, variables, or your own HTML from `include_html: true`); never compose a page from them. People pin comments on layers; read them with `get_comments` (requests that wait for an agent also arrive under `comments_for_you` in your results), answer with `reply_to_comment`, and `resolve_comment` when done. `get_frame_reviews` says which frames are ready for development; mark one with `set_frame_review` only when the person asks. When Kalka gives you a review id and asks you to review frames, change nothing: pin each problem on its layer with `add_review_note { review_id, layer_id, severity, problem, fix }`, worst first, then end with `finish_review { review_id, score, summary }`. Before you design in a document you did not start, read `get_project_memory`: the brief, the rules every design there respects, the latest decisions and how each component is meant to be used; respect every rule. When the person tells you something that should last (a rule, a decision and why, how a component is used), write it with `update_project_memory`, never a rule they did not give. A Plugin API script written for Figma's `use_figma` runs unchanged as `use_figma { code }`: it returns `result`, `createdNodeIds`, `changedNodeIds`, `removedNodeIds`, and `logs`, and names any Plugin API member Kalka lacks, such as style creation or `createNodeFromJSXAsync`.
5. **Save/export** — `save_file`, `export_image`, `export_svg`, `export_pdf`, or CLI `export`.
6. **Close** — `close_file { document_id, unsaved }` closes a document tab after the workflow. With unsaved changes and no `unsaved`, a client that supports MCP elicitation asks its user; otherwise the call fails unless `unsaved` is `"save"` or `"discard"`. Automation never prompts in the app. Omit `unsaved` when the user should decide; `list_documents` shows which documents have unsaved changes.

Each result that ran on a document ends with a `{"target": {...}}` block: its `documentId`, `documentName`, page, and `tokensHash`, a fingerprint of the variables. Check that it names the document you meant, and read the tokens again when `tokensHash` differs from the one you saw last. `get_screenshot`, `export_image`, `export_pdf`, and `diff_visual` return the file inline plus a short-lived `http://127.0.0.1:<port>/assets/...` link; pass `delivery: "url"` to get only the link, which keeps the response small and can be fetched with `curl` without a token. `get_html` names images `kalka-image:<hash>` instead of embedding them and lists their type and size under `images`; `export_image` on the element's `data-kalka-node-id` shows one, and `write_html` accepts the reference back as the same image.

Use `undo` / `redo { document_id }` to step back your own changes. They refuse when the newest step was made by the user in the editor; never work around that. `list_settings`, `get_settings`, and `update_settings { settings }` list, read, and change app preferences live, such as theme, language, snapping, Follow agents, the chat's model profile (`ai.designModel`) and thinking level (`ai.thinkingLevel`); they never expose credentials, model connections, or tool access.

### Browser-native WebMCP (experimental)

WebMCP is off by default. In **Settings → MCP → WebMCP**, choose **Inspect** for read-only tools or **Edit** for scoped changes. These controls are independent of local MCP settings. Supporting browsers expose inspection and undoable existing-layer/property and variable edits directly from the Kalka workspace through `document.modelContext`, without an MCP server connection. Discover this browser surface separately: it excludes structural creation/deletion, arbitrary JS/JSX execution, external assets, filesystem operations, and credentials.

Calls capture the active document/page. Cancellation prevents an edit from starting but does not reverse an already committed edit; use editor undo instead. Atomic edits require at most 10,000 nodes and variables combined, including when these same tools run through app AI/MCP. See the [WebMCP guide](https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/mcp-server.md#webmcp) for scope and browser requirements.

## Tool discovery

Users configure local server tools in **Settings → MCP → Tool access** → **Local MCP**, independently from **Built-in AI** tool preferences. Local MCP changes require a server restart and stdio client reconnection; built-in AI changes apply to the next message. ACP and Pi agents use the MCP surface, not the direct-model AI tool selection. Tool switches are not a sandbox: enabled scripting tools can still perform operations whose dedicated tools are disabled.

A local client lists the few tools most designs need. `find_tools { query }` searches all the others and returns their arguments, and `run_tool { name, arguments }` runs one: a tool this skill names is there even when it is not listed. `KALKA_MCP_TOOL_LIST=full` on the server lists them all.

Discover available tools and their arguments from the connected server or browser; availability varies by version and mode. Each tool's schema and execution/exposure metadata are authoritative. Numeric inputs accept numbers or numeric strings consistently, but reject non-finite values. Do not rely on a fixed tool count or a copied inventory.

> Tool availability can depend on server mode. `open_file`, `save_file`, and disk-writing export paths are scoped to the effective filesystem root; set it explicitly with `KALKA_MCP_ROOT`.

## Key tools for agents

- **`query_nodes`** — XPath selectors to find specific nodes without fetching the full tree.
- **`get_jsx`** — inspect any node as JSX in the same format accepted by `render`.
- **`diff_jsx` / `diff_create`** — compare two nodes as a JSX line diff or as an appliable patch of JSX attributes; `diff_show` previews setting attributes and `diff_apply` applies a patch only if the nodes still match it.
- **`diff_visual`** — pixel diff between two rendered nodes; use it to confirm an edit changed only the intended region.
- **`describe`** — semantic analysis of role, visual style, layout, and design issues.
- **`batch_update`** — apply multiple node updates efficiently.
- **`export_image` / `export_svg` / `export_pdf`** — visual verification and deliverables.
- **`viewport_zoom_to_fit` / `viewport_set` / `viewport_get`** — move the user's view only when they ask to be shown something.
- **`get_codegen_prompt`** — retrieve Kalka's current JSX/codegen guidance.
- **`undo` / `redo`** — revert or reapply your newest change; they refuse to touch the user's edits.
- **`list_documents` / `activate_document`** — discover open tabs and show the one you worked on.

## JSX Rendering

Read [Design authoring](references/design-authoring.md) before creating or modifying JSX designs. This bundled reference is generated from Core's authoring guidance, tested examples, and renderer metadata—the same reference used by chat and codegen prompts.

Use the `render` tool for JSX strings. Use only the APIs exposed by the installed `eval` environment; native library exports are not automatically scripting globals. The connected server's `get_codegen_prompt` provides its version's codegen and authoring guidance.

## Design taste

`get_design_guide` sums up what to avoid. Read [Anti-slop](references/anti-slop.md) for a critique, or when a page reads as generic. It lists the signs that make a design look machine-made (stock gradients, glass everywhere, a coloured glow under buttons, three identical icon cards, middle dots between short phrases, fake 01 / 02 / 03 numbering, invented numbers and quotes), what replaces each, and how to check for them. The connected server returns the same catalogue as `get_design_guide { topic: "anti-slop" }`, so it matches the installed version. Photographs still to come are `<img data-photo="what the photo shows">`; Kalka draws them as a dashed placeholder with a person or a landscape and the description.

## Tips

- Omit the file path to work with the document open in the running Kalka editor.
- Start with `info` or `get_page_tree` to understand the document.
- Use `tree --depth 2` or `query_nodes` to avoid overwhelming output on large files.
- Export specific nodes with `--node` for faster visual checks.
- Use `export_image` after changes to verify visual quality.
- The running editor shows each MCP session as an agent at the layers its tools touch, and follows it while it works when the user has Follow agents on. Leave the user's selection and view alone unless they ask to be shown something.
- Layers you write stay marked with your agent's name until you call `finish_working_on_nodes { node_ids }` (or with no IDs for everything), you stay quiet for a minute, or the session ends.
- Use `analyze colors --similar` to find near-duplicate colors.
- Use `kalka tool call` for MCP tools without a dedicated CLI command, and `eval` for Figma Plugin API operations not covered by any tool.
- Use `--json` when piping CLI output to scripts.
- In app mode, `eval` and MCP modifications are reflected live in the editor.
