# @kalka/dom-css

Turns [Kalka](https://kalka.design) layers into HTML, CSS, Tailwind, React, Vue and Storybook, and HTML, JSX and Tailwind into layers. The app uses it to export, to import a page, and to show working controls in preview.

This package is not on npm yet: use it from a clone of the [repository](https://github.com/leyscore/kalka), after `bun install` and `bun run build:packages`.

## HTML to layers

```ts
import { htmlToSceneGraph } from '@kalka/dom-css'

const graph = await htmlToSceneGraph('<p class="note">Back at noon</p>', {
  cssText: '.note { display: flex; width: 240px; padding: 12px }'
})
```

What reads the CSS depends on where this runs. On a page it is the browser, inside a frame that the styles of your app do not reach, so everything the browser knows works. In Bun or Node it is a small reader of our own: it knows common selectors, inheritance, shorthands, variables and simple `calc()`, and it measures nothing. For a page that comes from elsewhere, use a browser.

To decide yourself, pass a `runtime` made with `createBrowserCSSRuntime()` or `createHeadlessCSSRuntime()`. On a page, import from `@kalka/dom-css/browser`, whose functions start with `browser` and leave the reader for Node out of your bundle. `htmlToDesignDocument` stops halfway, at elements with their styles worked out.

## Tailwind

Every import takes `tailwind`, with the classes to compile. Tailwind itself runs on them, and what it writes comes before `cssText`:

```ts
const graph = await htmlToSceneGraph('<p class="w-60 p-3">Back at noon</p>', {
  tailwind: { classes: ['w-60', 'p-3'] }
})
```

In Bun and Node it finds the installed `tailwindcss`. A browser has no files to look in, so there either add `css` and a `loadStylesheet` that fetches what it imports, or compile the stylesheet when you build your app and give it as `cssText`.

## JSX

Set `@jsxImportSource @kalka/dom-css` and write elements with `class` and `style`; `jsxToSceneGraph` takes them where `htmlToSceneGraph` takes a string. Components are functions, called once. There is no state.

## Layers to code

`@kalka/dom-css/export` has the way back: a page or a fragment of HTML, components for React and Vue, and stories. The [export page](https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/cli/exporting.md) shows what each gives, through the command line that calls them.

## Working on it

`bun run check`, in this folder, checks the types, runs the tests, builds, and loads the build. What needs a real browser is tested in `tests/e2e/dom-css` at the root. `AGENTS.md` says what each folder holds.
