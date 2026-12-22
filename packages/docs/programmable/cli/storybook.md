---
title: Storybook
description: Generate Storybook stories, and Vue or React components, from the components of a design.
---

# Storybook

`-f storybook` writes a story file for each component set or component of a document:

```sh
kalka export controls.fig -f storybook --framework vue -o src/stories
kalka export controls.fig -f storybook -o src/stories --watch       # again at every save
kalka export 'src/**/*.kalka' -f storybook --beside                 # next to each design
```

Commit the `.kalka-stories.json` it leaves in the folder. It records which document and page each file came from, so the next export replaces its own files, removes those of components that are gone, and refuses to touch anything else before it has changed a thing.

## Static stories

With `--framework html`, a story shows the component as HTML. Vue and React exports do the same for components grouped by a slash and those a rule sets `generate` to `false` for. Each variant is a story and each variant property a control. A set that [works as a control](/development/behaviours-and-preview) has that control's props instead, such as `checked` for a switch. Components named with slashes, `Button/Primary` and `Button/Secondary`, share one file and a `Variant` control. Asking for variants the design does not have shows an error that names them.

The stories need nothing from Kalka. Fonts and variables are written once in `kalka/<document>/` and imported by each story, so text appears in the right font from the start. `--fonts none` leaves the fonts out.

## Generated components

With `--framework react`, the default, or `vue`, each component becomes a real one: `Switch.vue` or `Switch.tsx`, with a CSS module.

- **Variants** are props, set as `data-*` attributes that the stylesheet reads.
- **Text properties** are string props with the design's words as defaults, **boolean properties** show or hide their layers, and **slots** take content: a named slot in Vue, a `ReactNode` in React.
- **Controls** are built on [Reka UI](https://reka-ui.com) in Vue and [Radix UI](https://www.radix-ui.com) in React. Their hover, focus, disabled and checked variants become styles for those states. The value is a `v-model` in Vue, and the props of the Radix root in React.
- **Tabs** name each tab by its words, and open the first. **Radio groups, toggle groups and accordions** give two components, the group and its item. **Sliders, progress bars and number fields** hold a number within the range the design sets. **Text fields** draw a native `input` or `textarea`, with the words of the empty design as placeholder.
- **Instances** of a component in the same export import it, as long as they only change its properties. One that is changed in other ways draws its own layers, so the story still looks like the design.
- **Icons** placed from a set use Iconify's component.

The project then needs `reka-ui` or `radix-ui`, and `@iconify/vue` or `@iconify/react` if there are icons. The stories include a test that clicks the control and checks its state.

## Which stories, under which title {#stories-and-titles-by-rule}

Every file starts with a `Default` story, the design at rest. The others are tagged `variant`, and each file is tagged with its page, such as `page:icons`. Storybook can hide a tag at first:

```ts
export default {
  tags: { variant: { defaultFilterSelection: 'exclude' } }
}
```

For more, put rules in `kalka.stories.json`, or in the file `--rules` names:

```json
{
  "rules": [
    { "match": "**", "title": "Kit/{page}/{name}" },
    { "match": "Icons/**", "stories": "gallery", "generate": false },
    { "match": "**/_*", "stories": "none" }
  ]
}
```

`match` is a glob on `<page>/<component>`, as the document names them. All the rules that match apply, a later one winning field by field:

| Field      | Values                                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `stories`  | `variants` for all of them, `single` for `Default` alone, `gallery` for `Default` and one story with every variant, `none` for no file |
| `title`    | The title, where `{document}`, `{page}`, `{name}` and `{path}` are filled in                                                           |
| `generate` | `false` for static stories where a component would be generated                                                                        |

## Next to the code {#designs-next-to-their-stories}

`--beside` writes the stories in the folder of each design, so a component, its design and its stories live together. It takes several documents, or a glob in quotes, which needs Node.js 22. When one document fails, the others are still exported and the command ends with an error. `--watch` follows the documents that exist when it starts.

## Comparing with the design

Each story also has a PNG of its variant for the Design panel of [`@storybook/addon-designs`](https://github.com/storybookjs/addon-designs), so you can lay your own component over it. When the document is inside the working directory, the panel has a link that opens the component in the desktop app, unless another layer has the same name. `--no-design-images` skips the pictures.
