# DOM/CSS

DOM, CSS, HTML, JSX, and Tailwind projection between documents and SceneGraph, with browser and headless CSS runtimes. Sources are grouped by direction:

- `src/import/` — HTML, CSS, JSX, and Tailwind to SceneGraph, including the `jsx-runtime` entries and CSS value parsing. `src/import/layers.ts` is the browser-safe `./import` entry: one element's CSS read back onto a layer the way the projection writes it, which Core's Kalka folder format reads pages with (`tests/import/layer.test.ts`). HTML, JSX, and Tailwind share one pipeline (`pipeline.ts`), and `layer-builder.ts` turns its elements into layers.
- `src/export/` — SceneGraph to HTML, Tailwind JSX, and Storybook: `src/export/index.ts` is the `./export` entry.
  - `projector.ts` turns layers into DOM elements, `tidy/` and `sharing/` make those what a developer would keep, and `html.ts` or `tailwind-jsx.ts` writes them.
  - `utilities/` writes a page kept as HTML from its own code: `cascade.ts` turns the rules an element matches into utilities, `variants.ts` its states, `leftovers.ts` keeps what no utility says, and `layer.ts` is the way in from a layer. Compare with a browser when changing it: Tailwind's preflight and utility order both differ from what the page was written for.
  - `page/` puts HTML in a bundle: a standalone page or a fragment, with its stylesheet and fonts.
  - `components/` reads a component set as a `ComponentModel` (`model.ts`), which `react.ts` and `vue.ts` write. What a kind of control is made of in every framework is one row in `kinds.ts`.
  - `storybook/` writes a story file per entry (`entries.ts`): `component-stories.ts` for a generated component, `variant-stories.ts` for drawn variants.
- `src/behaviours/` — what a behaviour means in the DOM, shared by preview and export: controls and layer roles, story props, and state styles compiled from variants. Exported from `./export`.
- `src/runtime/` — browser and headless CSS runtimes. `src/runtime/measure/` is what the browser one reads back from a rendered page.
- `src/tokens/` — variables as design tokens: CSS custom property names, Tailwind namespaces from `twirlwind`, and units. Shared by both directions and exported from `./export`.
- `src/names.ts` — identifiers made of names in a document, and telling them apart.

Rules:

- Depend only on `@kalka/scene-graph` and `@kalka/emit`. Engine services such as web-font resolution come in as options; Core registers the HTML and Tailwind JSX formats (`packages/core/AGENTS.md`).
- Keep the `./export` entry browser-safe: load `node:*` modules and the headless CSS object model lazily inside the functions that need them, so the app never bundles them.
- Build generated code as syntax trees with `@kalka/emit` (`es` for TypeScript modules, `jsx` for JSX, `vue` for single-file components), not string fragments.
- Layer fields map to CSS through the table in `@kalka/scene-graph/css-model` (`packages/scene-graph/AGENTS.md`); this package adds only what the DOM itself says, such as an `<img>`'s source (`src/import/image.ts`).
- Imported documents are untrusted: check Base64 with `js-base64`'s `isValid` before decoding.
