# DOM/CSS

Layers to web code, and web code to layers. The folders follow the direction:

- `src/import/` — HTML, CSS, JSX, and Tailwind to SceneGraph, including the `jsx-runtime` entries and CSS value parsing. `src/import/layers.ts` is the browser-safe `./import` entry: one element's CSS read back onto a layer the way the projection writes it, which Core's Kalka folder format reads pages with (`tests/import/layer.test.ts`). HTML, JSX, and Tailwind share one pipeline (`pipeline.ts`), and `layer-builder.ts` turns its elements into layers.
- `src/export/` — SceneGraph to HTML, Tailwind JSX, and Storybook: `src/export/index.ts` is the `./export` entry.
  - `projector.ts` turns layers into DOM elements, `tidy/` and `sharing/` make those what a developer would keep, and `html.ts` or `tailwind-jsx.ts` writes them.
  - `utilities/` writes a page kept as HTML from its own code: `cascade.ts` turns the rules an element matches into utilities, `variants.ts` its states, `leftovers.ts` keeps what no utility says, and `layer.ts` is the way in from a layer. Compare with a browser when changing it: Tailwind's preflight and utility order both differ from what the page was written for.
  - `page/` puts HTML in a bundle: a standalone page or a fragment, with its stylesheet and fonts.
  - `components/` reads a component set as a `ComponentModel` (`model.ts`), which `react.ts` and `vue.ts` write. What a kind of control is made of in every framework is one row in `kinds.ts`.
  - `project/` puts the screens of a document together as a site. `index.ts` makes a `SiteProject` of pages, a layout and components that says nothing of a framework, and a folder for each framework writes it, as `astro/`, `react/`, `shopify/` and `wordpress/`. One without components draws them out first (`expand.ts`). The PHP and JavaScript of a WordPress theme that no design changes are files in `wordpress/theme/`; what depends on the design is in the theme's `site.json`, never in its PHP. React has no word for some of HTML: `react/spaces.ts` finds the spaces that draw something, and `react/lib.ts` runs what a page has as scripts. A component is found by comparing what the pages draw (`unify.ts`), so each use draws exactly what was there: test a change by drawing the pages again (`tests/export/project/rebuilt.ts`, and `storefront.ts` for a theme, which stands in for a Shopify store), and compare a built site with the design in a browser.
  - `live/` makes the controls of a screen work on its page, whatever the framework. Core draws the screen with its controls in each state (`drawings.ts`); `trees.ts` and `merge.ts` turn what differs into rules of `data-state`, `:hover` and `:focus`, `wire.ts` makes buttons and inputs of the layers, and `script.ts` runs them in the browser (`tests/e2e/export/site-controls.spec.ts`).
  - `storybook/` writes a story file per entry (`entries.ts`): `component-stories.ts` for a generated component, `variant-stories.ts` for drawn variants.
- `src/behaviours/` — how a component that works as a control is made in HTML: which layer is which part, the props of its stories, and the CSS of each state, worked out from the variants. Preview and export both read it, from `./export`.
- `src/runtime/` — browser and headless CSS runtimes. `src/runtime/measure/` is what the browser one reads back from a rendered page.
- `src/tokens/` — variables as CSS custom properties and Tailwind theme names (`twirlwind`), with their units, for both directions. Also in `./export`.
- `src/names.ts` — identifiers made of names in a document, and telling them apart.

Rules:

- `@kalka/scene-graph` and `@kalka/emit` are the only packages it may import. Whatever needs an engine, such as finding a web font, is an option the caller fills in. The HTML and Tailwind JSX formats are registered by Core (`packages/core/AGENTS.md`).
- The app loads `./export` in the browser. Import `node:*` and the CSS reader for Node inside the function that needs them, never at the top of a file.
- Code is generated as a syntax tree, never by joining strings. `@kalka/emit` has `es` for TypeScript modules, `jsx` for JSX, `vue` for single-file components `astro` for Astro ones and `liquid` for Shopify's templates.
- Layer fields map to CSS through the table in `@kalka/scene-graph/css-model` (`packages/scene-graph/AGENTS.md`); this package adds only what the DOM itself says, such as an `<img>`'s source (`src/import/image.ts`).
- What is imported may come from anyone. Test Base64 with `isValid` of `js-base64` before decoding it.
