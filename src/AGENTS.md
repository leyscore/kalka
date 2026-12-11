# App

Root Tauri/Vite app. Services and state live under `src/app/**`, views under `src/views/**`, UI under `src/components/**` (UI section below). Use `@/` for cross-directory imports. Detect desktop with `IS_TAURI`.

## Editor session

- `src/app/editor/session/create.ts` wraps Core: it creates reactive state, calls `createEditor()`, and assembles document I/O, autosave, export, vector edit, pen resume, flashes, profiler, and mobile clipboard. Tabs live in `src/app/tabs/`; active editor access in `src/app/editor/active-store/`.
- Use editor actions (`clearSelection()`, `select()`, `setTool()`), never direct state assignments (`packages/core/AGENTS.md`, Editor).
- CanvasKit loads on demand behind the DOM canvas: code that draws or computes with Skia awaits `store.loadCanvasKit()` (or `loadCanvasKit(editor)` from `@kalka/vue`) instead of reading `store.renderer`, which stays null until a feature asked for it (`packages/vue/src/canvas/surface/offscreen.ts`, `src/app/editor/canvas/booleans.ts`).
- File System Access APIs are browser APIs, not Tauri-only. Keep the Safari download fallback and defer `revokeObjectURL`.
- Vectorize provider clients, preferences, and lazy credential resolution live under `src/app/editor/vectorize/`; conversion itself is in Core.

## Settings, credentials, storage

- Reactive settings workflows live under the owning domain's `settings/` folder (for example `src/app/ai/models/settings/profile-editor/{use,selection,connection}.ts`), not a global composables bucket. `use.ts` orchestrates; focused siblings hold substantial sub-workflows. Persistence and external operations stay in domain services; pure option projections are ordinary functions. Return operation outcomes rather than importing dialogs, routers, or toasts into workflows. Guard async results against changed targets.
- Persistence outcomes (`saved`, `failed`, `partial`) stay in the domain: preferences and a native credential store cannot transact together. Preserve retryable drafts, reuse already-persisted identities on retries, and surface the partial-save warning. Never render raw credential backend errors or secrets.
- New explicit settings forms use headless VeeValidate v5 with native Valibot schemas and existing controlled UI components; form state lives in the owning settings domain. VeeValidate owns validation and submission state; domain workflows keep their own pending/lifecycle guards. Saved secrets and replacement-secret drafts stay outside form snapshots and devtools. A credential-store failure does not make the entered key invalid.
- Credential persistence lives under `src/app/settings/credentials/`. Settings components receive `CredentialManager` and may inspect status, replace, or clear; runtime adapters receive `CredentialResolver` and resolve secrets at operation time. Components must not read saved secrets or keep them in long-lived reactive refs; keep newly entered secrets short-lived. Non-secret provider preferences stay in normal settings storage.
- The desktop app stores secrets encrypted with Electron's `safeStorage` (`electron/src/handlers/credentials.ts`); browsers default to WebCrypto-encrypted IndexedDB and may explicitly opt out to session-only memory. Native failures must never silently fall back to browser or plaintext storage. New integration credentials use stable `CredentialRef` values and join the unified Settings surface rather than feature-local key forms.
- Storage-provider schemas and runtime adapters live under `src/app/integrations/storage/`; non-secret preferences and credential references stay separate. Local-first document caching and outbox synchronization live under `src/app/storage/`. A remote storage binding augments document source state and must not replace local file identity.
- IndexedDB binary rows are written in the form `binaryStorage()` returns, taken before the transaction opens, and read with `readStoredBinary()`. Chromium caps a single byte array at 127 MiB, and WebKit cannot store Blobs in private contexts (`tests/e2e/storage/binary.webkit.spec.ts`).
- A file opened by path shows the first view kept of it while it is read (`src/app/document/preview`, `src/app/storage/document-previews.ts`): the picture is keyed by path and valid only for the file's size and date, shown by `DocumentPreview.vue` where `fitViewport` will place the page, panned and zoomed there with the canvas's own wheel steps (`movePreview` hands the view to the document once it is open, `pickInPreview` the artboard clicked, found in the boxes the preview keeps), let go once the canvas reports `pictured`, and taken again from the scene's `overview` only while the document has no edit to undo. It is a cache: every read fails to nothing (`packages/vue/tests/canvas/dom-scene/overview.test.ts`).

## AI, ACP, automation, collaboration

- How a chat reply runs, ends, and reports undone edits to the model, and which file owns each step, is in `packages/docs/development/ai-chat.md`; keep it current when that flow changes.
- `src/app/ai/tools/index.ts` binds Core ToolDefs to the active editor's `FigmaAPI`. The chat and ACP prompt compose the Core authoring reference rather than copying it (`packages/core/AGENTS.md`, Tools).
- ACP transport lives under `src/app/ai/acp/**`; provider definitions in `packages/core/src/constants.ts`; profiles in `src/app/ai/models/**`. Keep provider connections, reusable profiles, and role assignments separate, and resolve credentials lazily. ACP process changes require checking `electron/capabilities/shell.json`.
- Browser-native WebMCP registration lives under `src/app/automation/webmcp/`, consumes per-tool exposure metadata, and is feature-detected through `document.modelContext`. App completion under `src/app/automation/execution/` loads fonts after commit.
- Collaboration lives under `src/app/collab/**` on Trystero, Yjs, and awareness; preserve crypto-safe room IDs and peer cleanup.
- A room is a document: every room tab owns its session (`src/app/collab/rooms.ts`, `session.ts`), joining always opens a new tab, and only Share binds an existing document; the collaboration UI reads the active tab's room through `useCollab()` and publishes cursors through the canvas's own tab (`tests/app/collab/session.test.ts`, `tests/e2e/collab/rooms.spec.ts`).
- A shared document records each layer's parent history, order key and page, never `parentId` or `childIds`, and only Share or a room's conversion sets its root in `meta`; local edits are written by `writeLocalPlacement` and remote changes applied by `applySharedTree` in `src/app/collab/shared-tree/sync.ts`, which resolve the tree with `LayerTree` from `src/app/collab/tree/` (`tests/app/collab/random-edits.test.ts`).
- Remote agents reach the local MCP server only through the relay in `src/app/automation/remote/`: the Kalka server carries requests (`server/src/agents/`), the app replays them to its own MCP server, rewrites returned file links to the server and strips elicitation and sampling from `initialize`, since the relay answers each request whole (`tests/app/automation/remote/relay.test.ts`, `server/test/agents.mjs`).
- Every agent at work, the built-in chat's and each MCP session's (`src/app/automation/agents.ts`), is registered with `addAgent` in `src/app/presence/registry.ts`, and presence cursors reach the editor only through `showCursors` in `src/app/presence/cursor-motion.ts`, which glides them; never assign `presenceCursors` directly (`tests/app/presence/registry.test.ts`).
- Agent presence in awareness is metadata only. The one content an agent shares is its streamed `render` JSX, published through `publishAgentPreview` (`src/app/presence/preview-stream.ts`) and sent on the room's `agent-preview` channel by `shareAgentPreviews` (`src/app/collab/agent-preview.ts`), which validates and bounds what peers send and draws it with the chat run's canvas preview; never put prompts or other tool arguments in either (`tests/app/collab/agent-preview.test.ts`).
- An agent's edits replay on the canvas only through `showAgentEdit` (`src/app/presence/edit-effect.ts`), which queues them per agent, and previews of what it still writes reach the DOM scene only through `showScenePreview` (`src/app/presence/canvas-scene.ts`); both are visual, never touch the graph or history, and never delay a tool's result (`tests/app/presence/edit-effect.test.ts`, `tests/e2e/canvas/agent/edits.spec.ts`).
- Which agent last read and wrote each layer, and the layers it is still building, live in `src/app/presence/activity.ts`: presence, never graph data or history. Working layers travel only as the bounded `working` field of an agent's presence, are released by `finish_working_on_nodes`, a quiet spell, or the end of the reply or session, and new layers stay hidden until their reveal only through `holdAgentCreations`, which shows them by itself after a few seconds (`tests/app/presence/activity.test.ts`).
- Comment threads and frame reviews live on the document root (`packages/scene-graph/src/comments.ts`, `frame-reviews.ts`), saved with the document and changed outside the undo history; comment mode and the open thread are app state in `src/app/comments/service.ts`, and requests to agents reach the chat through `queueChatPrompt` and MCP agents in their tool results (`tests/e2e/comments/`).
- Changing how a shared document records data bumps `TREE_FORMAT` and `COLLAB_APP_ID` together, so mismatched builds never meet, and converts saved rooms in `src/app/collab/shared-tree/migration.ts` (`tests/app/collab/shared-tree/migration.test.ts`).

## Browser baseline

The supported browser baseline lives in `src/app/shell/support/baseline.ts` and feeds the Vite `build.target`, the startup gate, and the documented system requirements; change all three together. Vite lowers syntax but never polyfills APIs, so two data-driven checks enforce the baseline: the app and browser-shipped packages pin TypeScript `lib` to ES2023 (the last edition those engines implement fully), so newer built-ins fail type-checking, and `compat/compat` (`eslint-plugin-compat` under oxlint, fed the same browsers from `settings.browsers`) rejects Web APIs they lack. Do not raise the lib to `ESNext` in those tsconfigs; use `createDeferred()` from `src/app/runtime/deferred.ts` instead of `Promise.withResolvers()`. Node-only packages (`cli`, `mcp`, `harness`) are exempt from both. `tests/app/shell/support/baseline.test.ts` keeps the tsconfigs and oxlint browsers in step with the baseline. `src/main.ts` must stay a tiny gate that only dynamically imports `src/boot.ts`, so an unsupported engine can still render `src/app/shell/support/` guidance.

## Shell

- Browser and native menus share `src/app/shell/menu/schema.ts`; handle IDs in `use.ts` or editor commands, and regenerate `electron/generated/menu.json` with `bun run generate:tauri-menu`.
- Motion policy lives in `src/app/shell/motion/`: resolve the persisted System/Off preference and OS reduction once. The root `data-motion` attribute and the Tailwind `motion-safe`/`motion-reduce` variants represent the effective policy, including portalled content. Use the policy-aware Motion adapters rather than repeating preference conditionals in components.
- Effects policy lives in `src/app/shell/effects/`: without a GPU or with the system's reduced transparency the root takes `data-effects="reduced"`, and `src/app.css` drops backdrop blur and makes glass nearly opaque; new blurred surfaces need no rule of their own, but never animate a blur or put one over moving content (`tests/app/shell/effects/detect.test.ts`).
- Canvas shortcuts stop while a dialog, menu, or listbox is open. A dialog that edits the document listens for undo and redo on its own content with `useDocumentShortcuts`, so keys in menus it portals never reach it; there is one history, the editor's (`src/app/shell/keyboard/document.ts`, `src/components/variables/VariablesDialog.vue`).
- The address bar follows the active tab and history entries remember their tab: switching tabs, joining a room or renaming a server document writes the address, and back, forward or a typed address switch to that tab or open it. Only `src/app/shell/address/` writes document routes (`tests/app/shell/address/path.test.ts`, `tests/e2e/collab/rooms.spec.ts`).
- Keep the app manifest in `vite/pwa.ts`; use `BrandMark` for in-app branding; never symlink web assets to desktop icons (`tools/AGENTS.md`, Brand assets).

## UI

`src/components/ui/**` is generic, store-free design-system code grouped by family: `{button,input,select,toggle,dialog,panel,binding,feedback,overlay,menu,paint}/`. Do not create a folder named after a single component. Feature controls stay in their domain. Theme families mirror these under `src/theme/`; feature themes stay separate. Use explicit imports without old-path forwarding shims.

### Building blocks

- Use Reka UI primitives and typed Tailwind Variants themes under `src/theme/**`; merge per-instance `ui` slot overrides, expose `class` for single-root components, and do not add one-off class props. Use `UI` casing in type names. App wrappers around SDK primitives use shared UI helpers rather than scattered raw classes.
- Tailwind 4 and `tw-animate-css`; no static inline styling or component `<style>` blocks. Dynamic `:style` bindings are allowed for runtime geometry and CSS variables.
- Bind visual state through semantic `data-*` attributes. Steiger rejects template-time `use*UI()`, visual-state utility branches, and raw SVG app icons.
- `Tip`, not native `title`; Hugeicons components through Iconify (`icon-hugeicons-*`, `~icons/hugeicons/*`), not raw SVG or Unicode icons; `e.code`, not `e.key`, for modified shortcuts.
- App dialogs compose the Reka-backed components under `src/components/ui/dialog/` and the typed theme in `src/theme/dialog.ts`. Do not repeat portal, overlay, content, header, or footer infrastructure in feature dialogs.
- SDK property primitives, binding fields, commands, and i18n: `packages/vue/AGENTS.md`.

### Layout

- Lay a component out by the space it is given, not the window: panels, dialogs, and inspectors appear in docks, split views, and phones alike. Restyle with named Tailwind container queries (`@container/name`, `@2xl/name:`) on the element whose width matters, which for a list beside an inspector is the list itself (`src/theme/tokens-panel.ts`).
- When the width changes structure, such as a side inspector becoming a drill-in, measure the container with VueUse `useElementSize` and keep the threshold beside the theme (`TOKENS_PANEL_COMPACT_WIDTH`).
- Viewport breakpoints (`md:`, `useViewportKind`) are for app-shell decisions only: dock placement, sheets versus popovers, full-screen dialogs (`src/theme/dialog/index.ts`).
- Stories for adaptive components render fixed container widths as separate stories rather than relying on the viewport toolbar (`src/components/variables/TokensPanel.stories.ts`).

### Settings

- Settings is a page at `/settings/<section>`: open it with `openSettings(section)` and close it with `closeSettings()`, and `src/app/settings/route.ts` keeps the address in step. A Settings action that leaves for another page navigates and lets the route close Settings (`tests/e2e/settings/address.spec.ts`).
- Compose Settings sections with `SettingsSection` and its `title`, `description`, `actions`, and default content slots. It owns heading association and internal spacing; `SettingsGroup` owns bordered row grouping. Do not repeat section, header, or spacing markup per feature.
- Settings components own layout, translated copy, confirmation visibility, and emits; small presentation-only computed bindings may stay in components. Workflows, persistence, and credentials: `src/AGENTS.md`.
- `SettingsSaveFeedback` maps domain outcomes (`saved`, `failed`, `partial`) to `AppAlert`. `SettingsLink` owns external-link styling, the icon, and native opening for provider key pages and setup guides; keep arrow glyphs out of translated labels.

### Feedback and forms

- `AppAlert` (`src/components/ui/feedback/AppAlert.vue`, theme `src/theme/feedback/alert.ts`) for persistent contextual errors, warnings, recovery guidance, and informative results, with translated `heading`/`description` and an `actions` slot. Do not hand-roll alert markup or colored error paragraphs. Alerts announce changes without taking keyboard focus.
- The toast service is for transient confirmations such as copying or completing an action after its view closes. Never show a toast and an alert for the same event; partial saves and actionable failures must not disappear in a toast.
- Field validation stays inline in the shared field component with `aria-invalid`, error text before hints, and first-invalid-field focus.
- Ordinary labels such as Running/Stopped remain status text or badges. Destructive confirmation belongs in the shared confirmation dialog.

### Animations

- Tailwind transitions and `tw-animate-css` for simple state changes and enter/exit; the existing `motion-v` dependency for gesture-driven motion, coordinated layout changes, and springs. Do not add another animation library.
- Store-free presets live in `src/theme/motion/` and compose into owning themes; keep what moves, geometry, and feature-specific spring values local. Share repeated duration and easing values. Policy resolution: Shell above.
- Collapsibles use Reka state attributes and measured CSS variables with `animate-collapsible-down` / `animate-collapsible-up`; keep padding and borders inside the animated height wrapper.
- Respect `prefers-reduced-motion` in CSS and Motion; simplify nonessential motion while preserving state changes and feedback. Verify opening, closing, interrupted transitions, reduced motion, and scroll behavior. Expanding historical chat content must not force the transcript to the bottom.

### Storybook

- A new reusable component, under `src/components/ui/` or a shared app piece such as the brand sky or a presence mark, arrives with its story, and a new state or prop of one gets a named story; screens wired to the editor store are covered by e2e tests instead (`src/components/brand/PixelSky.stories.ts`, `src/components/ui/select/SegmentedControl.stories.ts`).
- Colocate `ComponentName.stories.ts` with `ComponentName.vue`; multipart compositions may use a descriptive family name. Preserve explicit titles and exported story names during moves. Default playgrounds stay static; interaction flows get named stories. Prefer inline story fixtures for small app-local states; use colocated `examples/<Variant>.vue` SFCs for substantial templates or fixtures that need SFC template/slot typing, including app-only fixtures (shared SDK examples follow `packages/vue/AGENTS.md`, Documentation). Story templates compile at runtime, so they must be plain JavaScript with no TypeScript syntax, and `icon-hugeicons-*` tags do not resolve there; import icons from `~icons/...` and register them.
- Titles mirror ownership in Title Case: `Design System/<Family>/<Component>` for `src/components/ui/<family>`, `App/<Area>/…` for app components, `Vue SDK/…` for SDK primitives. Two files share a title only to keep a heavy example out of the docs page (`packages/vue/src/primitives/BindableValue/BindableValueModeEdit.stories.ts`); the sidebar order lives in `.storybook/preview.ts`.
- Every story must render, pass its play function, and pass axe in the dark and light themes: `tests/e2e/storybook/stories.spec.ts` runs them all in `bun run test:storybook`, so a play function asserts behavior that stays true, not copy or obsolete markup. Exempt an axe rule only for third-party markup or a deliberate demo state, scoped as narrowly as axe allows and explained where it is set (`.storybook/preview.ts`, `src/components/chat/ChatMarkdown.stories.ts`).
- Isolated visual states of feedback components belong in stories, not Playwright application screenshots. Do not add automated tests or snapshot baselines for CSS-only changes (spacing, sizing, colors, breakpoints); verify those visually. Settings E2E covers integration behavior: feedback appearance, validation and focus, retained drafts, successful retries.
