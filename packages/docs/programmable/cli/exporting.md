---
title: Exporting
description: Turn a design into images, PDF, PowerPoint, .fig, HTML, an Astro or React site, a Shopify or WordPress theme, JSX or design tokens from a terminal.
---

# Exporting

`kalka export` writes one file from a design, or a folder for a site. `-f` picks the format, `-o` the place, and `--page` or `--node` a part of the document:

```sh
kalka export landing.fig                          # the first page as landing.png
kalka export landing.fig --node 1:23 -s 2         # one layer, twice as large
kalka export landing.fig -f webp -q 80 -o hero.webp
kalka export landing.fig -f pdf
kalka export landing.fig -f pptx                  # slides whose text can be edited
kalka export landing.fig -f fig --page Mobile     # that page as a .fig of its own
```

Components for a Storybook have [their own guide](./storybook).

## From the open document {#live-app-mode}

Without a file, the command exports from the desktop app: what is selected, `--page` for a page by name, `--page-id` by ID, or `--node` for a layer of any page. The app stays on the page it shows. This works for images, SVG and PDF; the other formats, and `--thumbnail`, need a file.

## Missing fonts {#font-substitution-policy}

An image or a PDF of a file is only faithful when its fonts are there. The command looks for them on the computer and in the web font catalogue, and `--font-policy` says what to do about the ones it does not find:

| Policy   | A font is missing                                                         |
| -------- | ------------------------------------------------------------------------- |
| `warn`   | The export goes on with a substitute and says which. This is the default. |
| `strict` | The export stops with an error, which suits a build.                      |
| `allow`  | The export goes on without a word.                                        |

[`kalka fonts`](./inspecting#font-diagnostics) tells beforehand, though from the computer's fonts alone. The policy has no effect on the other formats or on exports from the app.

## HTML

```sh
kalka export card.fig -f html                                 # a fragment to paste in a page
kalka export card.fig -f html --html standalone               # a page that opens by itself
kalka export card.fig -f html --css tailwind                  # Tailwind classes in place of CSS
kalka export card.fig -f html --html standalone --assets inline   # everything in one file
```

The markup is meant to be read. CSS that several layers share becomes a class named after them, after their text style (`text-14-semibold`) or after their role (`row`, `link`), at the start of a fragment or in the page's stylesheet. Lengths are rounded where the browser draws the same thing, defaults are left out, and children of a plain frame that already stand in a row or a column are laid out with flex.

Images go in `card.assets/images/`, named by a hash of their content, so an image used five times is one file and a second export gives the same names. A standalone page puts its CSS beside them, in `card.assets/kalka.css`. Move the page and its `.assets` folder together and it still opens. `--fonts assets` adds the font files the text needs, with their `@font-face` rules.

Tailwind classes in a standalone page are compiled while exporting; the page loads nothing from Tailwind.

## Astro

`-f astro` writes the whole document as an [Astro](https://astro.build) project, ready to run:

```sh
kalka export site.kalka -f astro              # a folder, site-astro
kalka export site.kalka -f astro -o site.zip  # the same as one archive
cd site-astro && npm install && npm run dev
```

Each large frame is a page, at an address made of its name: `Pricing` is `/pricing`. The home page is the frame the prototype starts at, or else the one called Home, or the first one. A frame only called Desktop takes the name of its canvas page. `--page` keeps to the screens of one canvas page, and `--node` to one frame.

- What all pages have around them, such as the header and the footer, goes in `src/layouts/Layout.astro`, with the link to the page itself marked on each page.
- The components of the document become Astro components, with props for what differs between their instances. So do the cards and rows a page repeats, and each section has its file.
- Prototype links become links between the pages. A frame that opens over a screen, such as a menu or a dialog, becomes a popover of the page, not a page of its own.
- Components with a [behaviour](../../development/behaviours-and-preview) work: switches, checkboxes, radios, toggles, tabs, accordions, sliders and fields are the HTML elements they stand for, and look as their variants do when hovered, focused, pressed or on. One small script, `src/scripts/controls.js`, runs them, and only sites that need it have it.
- The CSS all pages share is in `src/styles/global.css`, and the rest in a file for each page. Images go in `public/images`, and fonts in `src/styles/fonts` unless `--fonts none` leaves them out.

A folder that already has files is left alone unless you pass `--overwrite`, which replaces the files of the export and keeps the others. In the app, pick Astro in the Export section: the frames selected, or those of the page, come as one zip.

### Titles, descriptions and pictures {#launch-details}

What people read of a site before they open it is kept in the document, and all four kinds of site have it in their code. Write it in the app, in **File › Prepare for launch**, or with the `set_launch_details` tool:

- Each page has its title and its description. Without a title, it takes the name of the frame and that of the site.
- A page with a title or a description of its own has a picture for shared links, `share/share-<page>.png`, of 1200 × 630 px: the layer you picked, or the top of the page.
- The icon of the site is drawn in `favicon.png` and `apple-touch-icon.png`.
- Images have the description given in the Design panel, and those that only decorate are hidden from screen readers.
- Once the site has an address, an Astro or a React project also has the canonical address of each page, `sitemap.xml` and `robots.txt`. Shopify and WordPress write their own.

`kalka tool call get_launch_details site.kalka` tells what is still missing.

## React {#react-export}

`-f react` writes the same site as a [React](https://react.dev) project on [TanStack Start](https://tanstack.com/start), in TypeScript:

```sh
kalka export site.kalka -f react              # a folder, site-react
kalka export site.kalka -f react -o site.zip  # the same as one archive
cd site-react && npm install && npm run dev
```

Pages, links, styles, images and fonts are found and named as for Astro. Each page is a route in `src/routes`, what they share is in `src/routes/__root.tsx`, and components are in `src/components`, their props typed. `npm run build` writes every page as HTML.

- React keeps only the spaces that JSX is told to. Those that draw nothing are left out, and `{" "}` stands where one shows.
- A script of the page runs once React has taken over, through `src/lib/page-script.tsx`. Code in an attribute such as `onclick` goes through `src/lib/inline-events.ts`. A project has these files only when it needs them.
- Components with a behaviour and frames that open over a screen work as they do for Astro. The script that runs them is `public/scripts/controls.js`.
- Links between pages are plain `<a href>`, so each page loads with its own styles and scripts.

To go on in Lovable, choose Import project and give it the zip. v0 takes the zip too, or the repository from GitHub.

## Shopify

`-f shopify` writes the whole document as a theme for a [Shopify](https://www.shopify.com) store:

```sh
kalka export site.kalka -f shopify -o theme.zip  # to upload under Online Store > Themes
kalka export site.kalka -f shopify               # a folder, site-shopify
cd site-shopify && shopify theme dev
```

Screens become pages as they do for Astro, at `/pages/pricing` for `Pricing`. A theme cannot hold pages, only what they look like, so each one but the home page has to be created in the Shopify admin. The `README.md` of the theme lists them, with the handle and the template of each.

- The parts of a page are sections. Their words, links and pictures are settings of the theme editor, up to 40 for each section.
- A component or a card that is repeated side by side becomes blocks, which a merchant can add, move and remove.
- Sections that are deep inside a page stay where the design has them: they can be changed, but not moved. So does a page whose CSS depends on what is beside each part.
- Tabs, accordions, menus and the other controls work as they do in an Astro site, run by `assets/controls.js` when the design has any.
- Products, collections, the cart, the blog and search have plain templates to start from, in the type of the design and styled in `assets/store.css`. They show the store's own products, not the ones drawn in the design.

`--page`, `--node`, `--fonts` and `--overwrite` work as for Astro.

## WordPress

`-f wordpress` writes the whole document as a block theme:

```sh
kalka export site.kalka -f wordpress -o site.zip  # to upload in Appearance > Themes
kalka export site.kalka -f wordpress              # a folder, for wp-content/themes
```

Frames become pages as they do for [Astro](#astro). Activating the theme makes these pages in WordPress and has the home page of the design be that of the site, unless you had chosen one. A page you already have at the same address stays as it is, and the one of the design waits as a draft.

- Texts, links and images are edited in Pages, right on the design. What no block can edit, such as drawings, videos, tables and the fields of forms, is an HTML block.
- The blocks are those of WordPress where these draw the design exactly: groups, headings, paragraphs and lists. An element with styles or a link of its own is a block of the theme, which saves plain HTML, so it stays on the site if you change themes.
- The header, the footer and whatever else all pages share are template parts, edited once in Appearance > Editor. The link to the page shown is marked on each page.
- Every section of a page is a pattern, to use again in other pages.
- Tabs, accordions, switches, sliders, menus and dialogs work as they do in an Astro site. The editor shows all panels at once, to write in each.
- Posts, archives and the page for a wrong address have plain templates inside the same header and footer.

Forms are drawn but sent nowhere: that takes a plugin or code of yours. The theme asks for WordPress 6.7 and PHP 7.4.

## JSX {#jsx-export}

`-f tailwind-jsx` writes React elements with Tailwind classes:

```html
<div className="flex flex-col gap-2 rounded-lg bg-white p-4">
  <p className="text-lg font-semibold">Invoice sent</p>
</div>
```

`-f jsx` writes [design JSX](../jsx-renderer) instead, which Kalka can turn back into layers.

## Tokens {#design-tokens}

In exported HTML and Tailwind JSX, a property bound to a variable names it: `var(--color-primary)`, or the class `bg-primary`. A layer set to another mode carries the mode's attribute, such as `data-theme="dark"`. The value itself is written where CSS could not give the same result: the layer no longer draws the variable's value, a length has no unit, or only a condition such as `@media` could select the mode.

A standalone page brings the variables it needs. For fragments and JSX, `kalka tokens` writes them:

```sh
kalka tokens landing.fig > tokens.css
kalka tokens landing.fig --format tailwind > theme.css
kalka tokens landing.fig --format dtcg --out tokens/
```

**CSS** puts the default mode of each collection in `:root`, and what other modes change under their own condition:

```css
:root {
  --color-ink: #17171a;
  --color-text: var(--color-ink);
}

[data-theme='dark'] {
  --color-text: #f4f4f5;
}
```

A mode named after a selector or an `@media` query uses that as its condition. A token is named by its code syntax when that is a CSS custom property, and by its name otherwise: the color `Blue/500` is `--color-blue-500`.

**Tailwind** writes a v4 `@theme` for the tokens Tailwind has a namespace for, so `bg-text` and `rounded-card` exist, and a variant for each mode, so `dark:bg-text` does too. Import it after Tailwind.

**DTCG** writes the [W3C format](https://www.designtokens.org/tr/2025.10/format/): a file per mode in the form Figma imports, the text and effect styles in `styles.tokens.json`, and `tokens.resolver.json`, which tells tools such as Style Dictionary how the files combine. What the format has no field for, such as a `rem` unit or a mode's condition, is kept under `$extensions["design.kalka"]`.

Tokens that a format cannot express, such as booleans in CSS, are named on stderr and left out.

The way back is the `import_design_tokens` tool. It reads those files, or a Tokens Studio file, updates what has the same name, adds the rest and deletes nothing:

```sh
kalka tool call import_design_tokens landing.fig --args-file tokens.json --write
```
