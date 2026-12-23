# DOM/CSS

Layers to web code, and web code to layers. The folders follow the direction:

- `src/import/` — HTML, CSS, JSX, and Tailwind to SceneGraph, including the `jsx-runtime` entries and CSS value parsing. `src/import/layers.ts` is the browser-safe `./import` entry: one element's CSS read back onto a layer the way the projection writes it, which Core's Kalka folder format reads pages with (`tests/import/layer.test.ts`). HTML, JSX, and Tailwind share one pipeline (`pipeline.ts`), and `layer-builder.ts` turns its elements into layers.
- `src/export/` — SceneGraph to HTML, Tailwind JSX, and Storybook: `src/export/index.ts` is the `./export` entry.
  - `projector.ts` turns layers into DOM elements, `tidy/` and `sharing/` make those what a developer would keep, and `html.ts` or `tailwind-jsx.ts` writes them.
  - `utilities/` writes a page kept as HTML from its own code: `cascade.ts` turns the rules an element matches into utilities, `variants.ts` its states, `leftovers.ts` keeps what no utility says, and `layer.ts` is the way in from a layer. Compare with a browser when changing it: Tailwind's preflight and utility order both differ from what the page was written for.
  - `page/` puts HTML in a bundle: a standalone page or a fragment, with its stylesheet and fonts.
  - `components/` reads a component set as a `ComponentModel` (`model.ts`), which `react.ts` and `vue.ts` write. What a kind of control is made of in every framework is one row in `kinds.ts`.
  - `storybook/` writes a story file per entry (`entries.ts`): `component-stories.ts` for a generated component, `variant-stories.ts` for drawn variants.
- `src/behaviours/` — how a component that works as a control is made in HTML: which layer is which part, the props of its stories, and the CSS of each state, worked out from the variants. Preview and export both read it, from `./export`.
- `src/runtime/` — browser and headless CSS runtimes. `src/runtime/measure/` is what the browser one reads back from a rendered page.
- `src/tokens/` — variables as CSS custom properties and Tailwind theme names (`twirlwind`), with their units, for both directions. Also in `./export`.
- `src/names.ts` — identifiers made of names in a document, and telling them apart.

Rules:

- Depend only on `@kalka/scene-graph` and `@kalka/emit`. Engine services such as web-font resolution come in as options; Core registers the HTML and Tailwind JSX formats (`packages/core/AGENTS.md`).
- The app loads `./export` in the browser. Import `node:*` and the CSS reader for Node inside the function that needs them, never at the top of a file.
- Build generated code as syntax trees with `@kalka/emit` (`es` for TypeScript modules, `jsx` for JSX, `vue` for single-file components), not string fragments.
- Layer fields map to CSS through the table in `@kalka/scene-graph/css-model` (`packages/scene-graph/AGENTS.md`); this package adds only what the DOM itself says, such as an `<img>`'s source (`src/import/image.ts`).
- What is imported may come from anyone. Test Base64 with `isValid` of `js-base64` before decoding it.
