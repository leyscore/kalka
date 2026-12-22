# Writing code from a Kalka design

Your job is to turn the open design into frontend code that a team would keep. The document answers every question about sizes, colors, and text, so look a value up instead of estimating it from a picture.

Ask which stack to write for when neither the person nor the project shows it. In an existing project, its own components, tokens, and file layout come before anything suggested here.

## 1. Learn the document

| To find out                                                 | Call                                                            |
| ----------------------------------------------------------- | --------------------------------------------------------------- |
| which screens and components there are, and who uses what   | `design_to_component_map`                                       |
| the layers of a page                                        | `get_page_tree`, or `node_tree` for one part of it              |
| what the variables are, and their modes                     | `list_collections`, `list_variables`                            |
| the colors, type, and gaps in use when variables are absent | `analyze_colors`, `analyze_typography`, `analyze_spacing`       |
| what is repeated without being a component yet              | `analyze_clusters`                                              |
| how a screen should look                                    | `get_screenshot`, or `export_image` where that is not available |

Run `get_font_status` before you measure anything against a picture. Where another font stands in for the one the design names, line breaks and the width of texts in the picture are not the design's.

A picture can also show what is not part of the screen: layout grids, or an outline that stands for a device. An outline outside the frame makes the picture larger than the layer.

Stop reading once you can name the screens, the parts they share, and the scales for type and space. Large documents do not need to be read whole for one screen.

## 2. Choose the components

A main component in the design becomes a component in code. So does a group from `analyze_clusters`, when its copies mean the same thing and do not only look alike. A frame at the top of a page is usually a screen. A lone label or divider is markup, not a component.

Derive the interface of each one from its instances:

- What differs from one instance to the next, such as a label, an icon, or whether a part shows, is a prop.
- What a component set names in its variants, such as size or state, is a prop with those values. Hover, pressed, and focus variants are the exception: they are CSS states.
- A slot, or a region that holds different layers each time, takes children.

Call `get_behaviour` with the id of each main component; it does not take instances. An answer means that its designer made it a real control, modeled on a Reka UI primitive, so build on that primitive: `SwitchRoot` and `SwitchThumb` for a switch, `TabsRoot`, `TabsList`, `TabsTrigger`, and `TabsContent` for tabs, and so on. Its parts are the slots the answer names. Its values are the properties it binds, with `v-model` for the main one. Its interaction states give the styles for `data-state`, `[data-disabled]`, `:hover`, `:active`, and `:focus-visible`. Keyboard and screen reader support come with the primitive, so do not write your own. Outside Vue, use the closest primitive of the project's library.

## 3. Carry the tokens over

Run `design_to_tokens` and start from its output: `css` for custom properties, `tailwind` for a Tailwind v4 theme, `dtcg` for token files. Every mode is included, so light and dark come from one call. Keep the tokens that the screens use, in the modes that the project needs. Read its `issues` and fix by hand what it could not write.

A document without variables still has a palette and a type scale. Take the values that `analyze_colors` and `analyze_typography` count most, and name them for their role (`--shop-surface`, `--shop-accent`), not for their look.

- With Tailwind, use its utilities for size, weight, spacing, and radius, with an arbitrary value such as `gap-[14px]` when the design is off the scale. From the tokens, take the colors, and a radius or a size only when its name means something in the project. When you add a variable, avoid the names that Tailwind reserves, such as `--text-sm` or `--radius-lg`.
- With plain CSS or CSS Modules, all four kinds can be custom properties. A prefix for the project keeps them apart from those of other code.

## 4. Write from the inside out

Start with the smallest components and end with the screens. For each one:

1. `get_html` returns the layer as HTML with the CSS that Kalka exports, inline or as Tailwind classes. Take values from there. It describes one state at one size, so its structure is a draft to rework, not a file to paste. A long answer is cut, with `truncated: true`: ask for one section at a time.
2. Choose elements for what they do: a `button`, a `nav`, a list, a heading of the right level. The names of layers tell more than their types. `describe` guesses a role, and says `generic` when it cannot.
3. `export_svg` returns icons and illustrations. In `get_html`, a photo is only a `kalka-image:` reference; `export_image` with the id of its element returns the picture.

After each section, look at its picture. The HTML can miss or misstate some of what Kalka draws: an image over a color, a blend mode, a blur, a vector with rounded corners. `get_node` lists every fill and effect of a layer.

What to hold on to:

- Name a component after its layer, in the project's style, and give it a file of its own.
- Let boxes size themselves as they do in the design. A layer that hugs has no size in CSS, one that fills grows or stretches, and only a fixed one gets a number.
- Keep absolute positions for layers that sit outside their parent's auto layout, or whose parent has none.
- A frame that clips hides its overflow.
- Text direction and the direction of a row are two settings. In a right-to-left design, check both.
- Leave out hidden layers, and those that a clipping frame hides entirely.
- Copy text exactly, and keep its family, size, weight, line height, letter spacing, and alignment.

A design seldom shows every state. Use its hover, pressed, focus, and disabled variants when it has them. When it does not, add quiet ones to whatever can be clicked, but not to a picture of an interface: a slight change of brightness or background on hover, a little less when pressed, a pointer cursor, and a focus ring in the accent color that keyboard users can see.

## 5. Compare

Render the result if you can, and put it next to `get_screenshot` of the same layer at the same width. Where the picture and the values of a layer disagree, trust the values for text, size, and color, and the picture for how things stack and blend. Then check that:

- no text is missing or reworded;
- colors come from tokens wherever the design binds a variable;
- gaps, paddings, and sizes agree with the design;
- every visible layer has its counterpart.

Finish by telling the person what differs from the design, and why.

## Conventions by stack

| Stack      | Components                                          | Styles                                               |
| ---------- | --------------------------------------------------- | ---------------------------------------------------- |
| React      | typed function components                           | `className`, with utilities or a `.module.css` file  |
| Vue 3      | `<script setup lang="ts">` with typed `defineProps` | utilities, or a scoped `<style>`                     |
| Svelte 5   | `<script lang="ts">` with `$props()`                | utilities, or the component's own `<style>`          |
| Plain HTML | semantic elements                                   | one stylesheet with custom properties for the tokens |

A new project needs little: one folder for components, one for screens, one for the exported SVG, and a file for the tokens.

## If you read layer fields

`get_node` and `eval` return the fields of a layer, not CSS. Most have the name of their CSS property. These do not:

| Field                                                 | In CSS                                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| `layoutMode` `HORIZONTAL`, `VERTICAL`, `GRID`         | a flex row, a flex column, a grid                                        |
| `itemSpacing`                                         | `gap`                                                                    |
| `primaryAxisAlign`, `counterAxisAlign`                | `justify-content`, `align-items`                                         |
| `primaryAxisSizing`, `counterAxisSizing` at `HUG`     | no size on that axis                                                     |
| `layoutGrow` above 0 on a child                       | `flex-grow: 1`; in a grid, the full width of the cell                    |
| `layoutAlignSelf: STRETCH` on a child                 | `align-self: stretch` without a cross size; in a grid, the cell's height |
| `DROP_SHADOW`, `INNER_SHADOW`                         | `box-shadow`, the second one `inset`                                     |
| `LAYER_BLUR`, `BACKGROUND_BLUR`                       | `filter: blur()`, `backdrop-filter: blur()`, with half of the radius     |
| `textAutoResize` `WIDTH_AND_HEIGHT`, `HEIGHT`, `NONE` | no size, a width only, both                                              |
| `textCase`                                            | `text-transform`                                                         |
| `lineHeight: null`                                    | `line-height: normal`                                                    |

## Reference for Kalka's JSX

What follows is about reading and drawing layers in Kalka. It says nothing about the framework you write code for.
