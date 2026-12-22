<!-- Generated from design-jsx reference and renderer metadata. Do not edit; run bun run generate:authoring-reference. -->

# Kalka design authoring

This reference describes scene creation, not React DOM output. Use the `render` tool for JSX strings, or import `Frame`, `Text`, and other authoring exports from `@kalka/design-jsx` and render them with `renderTree` from `@kalka/core/design-jsx` in library code. Library exports are not automatically globals in agent `eval`; use only the bindings exposed by that execution environment.

## Composition and layout

- Give a frame `flex="row"` or `flex="col"`, and it lays its children out. Do so for everything people read or use, and keep `x`, `y` and `position="absolute"` for drawings and for what sits on top on purpose. Without a layout, every child starts at the top left corner.
- `w` and `h` take pixels, `"hug"` to follow the content, or `"fill"` to take the room the parent has left, when that parent has a layout. A card, a note or a long page hugs its height: do not guess one. A screen and a drawing have a real size, so write it.
- `gap` is the space between children. Padding is `p`, then `px` and `py`, then `pt`, `pr`, `pb` and `pl`, the narrower one winning. Margins do not exist.
- `justify="start"|"end"|"center"|"between"` controls the primary axis; `items="start"|"end"|"center"|"stretch"|"baseline"` controls the cross axis; `baseline` lines a row's children up on their first text baseline. Distribution needs available space: `between` cannot create extra room in a Hug container.
- `grow` shares the room left among the children that have it, so they need no width. A child that fills a parent that hugs has nothing to fill. For a child to stretch, each frame above it must stretch too.
- In a column, text that may take several lines has `w="fill"`. With a width in pixels, add `textAutoResize="height"`. `maxLines` and `truncate` cut text on purpose; when text overflows by accident, fix the layout.
- `wrap` and `rowGap` enable wrapped flex rows. `grid`, `columns`, and `rows` enable grid (for example `columns="1fr 200px 1fr"` or `columns="repeat(7, 1fr)"`); tracks are `fr`, pixel lengths, `auto`, `repeat()`, and `minmax()`, which grows like its maximum. Grid children use `colStart`, `rowStart`, `colSpan`, and `rowSpan`, and `justifySelf` / `alignSelf` (`"start"`, `"center"`, `"end"`, and `"stretch"` for `alignSelf`) to place themselves in their cell. On any layout frame, `reverseZIndex` draws earlier children over later ones (Figma's "first on top") and `strokesInLayout` makes strokes take space in the layout. The current grid `gap` shorthand takes precedence over `columnGap` and `rowGap`.
- `flow="auto"|"ltr"|"rtl"` is the side a frame starts laying out from, and `dir` on text the way it is read. One does not set the other.
- A child without a layout around it, or with `position="absolute"`, follows a parent that changes size by `constraints={{ horizontal, vertical }}`: `"min"`, `"center"`, `"max"`, `"stretch"` or `"scale"`, which are Figma's names in lowercase. `minW`, `maxW`, `minH` and `maxH` limit a size, `visible={false}` hides, `locked` locks.
- To place several artboards, read their real bounds and call the `arrange` tool. Inside one, let the layout place things. Compute positions in JavaScript only for real geometry, such as the marks of a dial.

## Paint, text, and artwork

- `bg` / `fill`, `stroke`, and text `color` accept colors and supported variable references. Set colors explicitly for predictable contrast. `fills` accepts structured paints; gradient helpers include `linearGradient`, `radialGradient`, `angularGradient`, and `diamondGradient`, each taking an array of stops and optional `{ opacity, transform }`: `fills={[linearGradient([['#3b82f6', 0], ['#8b5cf6', 1]])]}`. Without a `transform` a linear gradient runs left to right and the others are centred; `transform` is Figma's `gradientTransform`, mapping the layer's unit square onto gradient space.
- `stroke` describes one stroke, refined by `strokeWidth`, `strokeAlign` (`"inside"`, `"center"`, `"outside"`), `strokeDash`, `strokeCap`, and `strokeJoin`. `strokes` takes several, as objects with `color`, `weight`, `align`, `dash`, `cap`, `join`, and `visible`; `strokeWeights={{ top, right, bottom, left }}` sets per-side widths. `dashPattern` sets the node's own dash pattern, separate from the per-stroke `strokeDash`. On a `Line` or a vector, `strokeWidthProfile={[{ position: 0, width: 1 }, { position: 1, width: 0.05 }]}` thickens and thins the stroke along its path (`width` in stroke weights, or `ascent` and `descent` for each side), and `strokeBrush={{ type: "SCATTER", id: "stars" }}` draws it with a brush (stretch brushes `calligraphy`, `ink`, `ribbon`, `strands`; scatter brushes `dots`, `stars`, `leaves`, `confetti`).
- Corners take `rounded`, or `roundedTL`, `roundedTR`, `roundedBL` and `roundedBR`. `strokeWidth`, `opacity`, `rotate` and `blendMode` do as they say. `overflow="hidden"` cuts what sticks out of a frame; it is no cure for text that is too long.
- `effects` accepts structured effects such as `dropShadow`, `innerShadow`, `layerBlur`, `backgroundBlur`, `noise`, `texture`, and `glass`; a blur takes `blurType: 'PROGRESSIVE'` with `startRadius`, `startOffset`, and `endOffset` (in the layer's unit box) to grow across the layer. `shadow` takes a CSS `box-shadow` list, such as `shadow="0 4 8 #0002, inset 0 1 0 #fff"`, and `blur` a layer blur radius; both are convenient shorthands. Effect helpers take `radius`, as Figma's effects do; when a JSX string is rendered, an option a paint or effect helper does not support is reported as a warning.
- Text content belongs inside `Text`. Use `size`, `font`, `weight` (a number such as `{600}`, or `"normal"`, `"medium"`, `"bold"`; any other name draws as normal), `italic`, `lineHeight`, `letterSpacing`, `textAlign`, `textAlignVertical`, `textDecoration`, and `textCase`. Verify fonts actually load before judging dimensions; do not assume every font is available. Add a family the computer may lack to the document first with `add_font` (or `kalka.addFont`), which downloads an open-licence family from the free catalogue.
- `Icon` takes an Iconify `name`, a `size` and a `color`, and gives clean vectors, which an emoji does not. An image is a fill: put it on a layer without children, or it may cover them.
- Only the props listed at the end exist. A few carry their CSS name, but nothing here reads classes, HTML elements or stylesheets.

## Variables and components

- Make the variables first, then use them with `designVar('id-or-name')`. `defineVars` only gathers such references under short names; it adds nothing to the document.
- A color variable goes wherever a paint does. A number variable goes in `w`, `h`, `gap`, `columnGap`, `rowGap`, padding, corners, `strokeWidth`, `opacity`, `size` or `fontSize`, `lineHeight` and `letterSpacing`; in a grid, `gap` wins over the two others. These props take a number or a variable, never a string with a unit.
- The layer stays bound to the variable. Numbers are read in the mode of the parent at the moment of drawing, so set the mode first; if it changes later, do not count on the layout following, and look at sizes as well as colors. A number variable that does not exist, or has another type, is an error.
- For a field that no prop covers, `bind` takes the path of the field and a variable. Use the variables of the document by what they mean, and make none that nothing uses.
- A JSX string is one expression. Build repeated or computed content with JavaScript inside `{}` rather than writing each item out: `{days.map((day) => <Text>{day}</Text>)}`, `{Array.from({ length: 35 }, (_, i) => <Frame>…</Frame>)}`, and conditionals. For longer logic, call an arrow function in place: `{(() => { const weeks = …; return weeks.map(…) })()}`; statements outside an expression do not run.
- A JavaScript function that returns JSX draws copies. For something people can edit in one place, use `Component` or `ComponentSet`, then `Instance`.
- `Instance` finds its component by `of`, `component` or `componentId`. In a component set, a child named `variant=Primary` is a variant, and the instance picks it with `variant="Primary"`.
- `properties` on a `Component` or a `ComponentSet` declares what an instance may change, as a list of `{ id, name, type, defaultValue }`. The instance then sets text, yes-or-no and swap properties by name, like variants: `<Instance of="Note" State="Done" Message="Updated review" Pinned={false} />`. When a name cannot be a prop, or is already one, such as `name`, give the instance `properties` with names or ids as keys. Prefer names: a `.fig` file gives its own ids to properties. Other layers take no `properties`.
- Inside the component, `propertyRefs` says which layer a property changes, as `[{ propertyId: 'message', field: 'TEXT' }]`. The field is `TEXT` on a text, `INSTANCE_SWAP` on an instance, or `VISIBLE` on anything. The name of the layer does not matter.
- Values are strings, `'true'` and `'false'` for yes-or-no and the id of a component for a swap; a prop also takes `true` and `false`. They stay when the component changes. A property that does not exist, or a value it cannot take, stops the render. Variants are picked by their own props, not through `properties`.
- Look for a component in the document and its libraries before drawing one. When you make one, give a property to each text, icon or part that will differ, so that nobody edits the inside of an instance.
- An instance has the size rules of its component until you give it `w` or `h`, each on its own axis, and those stay when the component changes. Try it in a narrow parent and read its real bounds. If it does not fit, correct the rule, not the height, and do not clip or push its neighbors.

## Controls

- A component can work as a real control in preview and in exported code. Write it with the names of Reka UI: `Switch.Root` is the component, or the set when its children are variants, and each part, such as `Switch.Thumb`, `Slider.Track`, `Slider.Range`, `Progress.Indicator`, `Tabs.List`, `Collapsible.Trigger` or `NumberField.Increment`, is a slot that you draw. The same part in two variants is one slot.
- On the root, `modelValue` (`open` for `Collapsible.Root`), `disabled` and, for text fields, `filled` say which variant or yes-or-no property holds that value. Give its name, or `{ property, on, off }` when its values are not called something like On and Off. `states` names the variant property for default, hover, pressed, focus and disabled. Sliders, progress bars and number fields also take `min`, `max`, `step` and `defaultValue`.
- `TextField.Input`, `Textarea.Input` and `NumberField.Input` are texts, and what they say becomes a property. Put `Tabs.Trigger` in `Tabs.List`, and `Tabs.Content` in `Tabs.Root`, where the first one shows. A part that has children but no size and no layout stacks them in a column and hugs them.
- In a group, draw the item as a component of its own (`RadioGroup.Item`, `ToggleGroup.Item`, or `Accordion.Item` with `Accordion.Trigger` and `Accordion.Content`). The root then uses it: `<RadioGroup.Item of={radioId} />`.

```tsx
<Switch.Root name="Sound" modelValue="Sound" states="State">
  <Component name="Sound=Off, State=Default" w={48} h={28} rounded={14} bg="#C9CED6">
    <Switch.Thumb x={3} y={3} w={22} h={22} rounded={11} bg="#FFFFFF" />
  </Component>
  <Component name="Sound=On, State=Default" w={48} h={28} rounded={14} bg="#2F5BEA">
    <Switch.Thumb x={23} y={3} w={22} h={22} rounded={11} bg="#FFFFFF" />
  </Component>
</Switch.Root>
```

## Prototype interactions

- `interactions` sets a layer's prototype interactions: `[{ trigger, delay, keys, at, actions }]`, with Figma's trigger names (`ON_CLICK` by default, `ON_HOVER`, `ON_PRESS`, `ON_DRAG`, `AFTER_TIMEOUT` with `delay` in seconds, `ON_KEY_DOWN` with `keys` as key codes, `ON_MEDIA_HIT` with `at` in seconds, `ON_MEDIA_END`, `MOUSE_ENTER`…).
- Actions name what they go to by layer name: `{ navigate: 'Details' }`, `{ overlay: 'Menu', position: { x, y } }`, `{ swap }`, `{ scrollTo }`, `{ changeTo: 'State=On' }`, each with an optional `transition: { type: 'SMART_ANIMATE', direction, duration, easing }` (seconds, Figma's easing names). Also `{ back: true }`, `{ close: true }`, `{ url, newTab }`, `{ set: 'count', to: 'count + 1' }`, `{ mode: 'Dark', collection: 'Theme' }`, `{ conditional: [{ if: 'count > 2', actions }, { actions }] }`, and `{ media: 'PLAY', target, seconds }`.
- Names are looked up once the whole JSX has rendered, so a button can go to a frame written after it; the layers just rendered come first, then the page, then the document. A name that matches nothing leaves that action without a destination and returns a warning. Variables and modes must exist before the render.

```tsx
<Frame name="Flow" flex="row" gap={40}>
  <Frame name="Home" w={240} h={160} bg="#FFFFFF">
    <Rectangle
      name="Open"
      w={96}
      h={32}
      bg="#3B6CF6"
      interactions={[{ actions: [{ navigate: 'Details', transition: { type: 'DISSOLVE' } }] }]}
    />
  </Frame>
  <Frame name="Details" w={240} h={160} bg="#F4F5F7" />
</Frame>
```

## Verification

Look at the picture, not only at the tree: a right number of layers, or a clean `describe`, does not make a design that looks right. Try a longer text, a narrower frame, each mode, and a change to a component. Correct what overflows or is hard to read where it comes from. Creation tools return ids: keep them rather than searching again.

The tests of Kalka render the examples below. The second one needs its variables to exist.

## A card as tall as its text

```jsx
<Frame name="Reminder" flex="col" w={280} h="hug" px={20} py={16} gap={6} rounded={12} bg="#F4F5F7">
<Text name="Title" w="fill" size={15} weight="bold" color="#121214">Train at 9:40</Text>
<Text name="Detail" w="fill" size={13} lineHeight={19} color="#5B616B">Platform 4. The café by the entrance opens at eight.</Text>
</Frame>
```

## The same, with the variables of the document

```jsx
<Frame name="Reminder" flex="col" w={280} h="hug" p={designVar('Space/medium')} gap={designVar('Space/small')} bg="#F4F5F7">
<Text name="Detail" w="fill" size={designVar('Type/body')} lineHeight={designVar('Type/body-leading')} letterSpacing={designVar('Type/body-tracking')} color="#5B616B">Platform 4. The café by the entrance opens at eight.</Text>
</Frame>
```

## Everything there is

These lists come from the renderer. Another prop is ignored, with a warning.

**Elements:** `Frame`, `Text`, `Rectangle`, `Ellipse`, `Line`, `Star`, `Polygon`, `Vector`, `Group`, `Section`, `Component`, `ComponentSet`, `Instance`, `View`, `Rect`, `Icon`.

**Controls:** `Button.Root`, `Toggle.Root`, `Switch.Root`, `Switch.Thumb`, `Checkbox.Root`, `Checkbox.Indicator`, `RadioGroup.Root`, `RadioGroup.Item`, `RadioGroup.Indicator`, `ToggleGroup.Root`, `ToggleGroup.Item`, `Slider.Root`, `Slider.Track`, `Slider.Range`, `Slider.Thumb`, `Progress.Root`, `Progress.Track`, `Progress.Indicator`, `Tabs.Root`, `Tabs.List`, `Tabs.Trigger`, `Tabs.Content`, `Collapsible.Root`, `Collapsible.Trigger`, `Collapsible.Content`, `Accordion.Root`, `Accordion.Item`, `Accordion.Header`, `Accordion.Trigger`, `Accordion.Content`, `NumberField.Root`, `NumberField.Input`, `NumberField.Increment`, `NumberField.Decrement`, `TextField.Root`, `TextField.Input`, `Textarea.Root`, `Textarea.Input`.

**Helpers:** `solid`, `gradient`, `linearGradient`, `radialGradient`, `angularGradient`, `diamondGradient`, `dropShadow`, `innerShadow`, `layerBlur`, `backgroundBlur`, `foregroundBlur`, `noise`, `texture`, `glass`, `designVar`, `defineVars`.

**Properties:** `name`, `key`, `flex`, `flow`, `dir`, `gap`, `wrap`, `rowGap`, `columnGap`, `justify`, `justifyContent`, `items`, `align`, `alignItems`, `grow`, `w`, `h`, `width`, `height`, `minW`, `maxW`, `minH`, `maxH`, `x`, `y`, `top`, `left`, `position`, `constraints`, `p`, `padding`, `px`, `py`, `pt`, `pr`, `pb`, `pl`, `bg`, `fill`, `fills`, `background`, `backgroundColor`, `stroke`, `border`, `borderColor`, `strokeWidth`, `borderWidth`, `strokeAlign`, `strokeDash`, `strokeCap`, `strokeJoin`, `dashPattern`, `strokes`, `strokeWeights`, `strokeWidthProfile`, `strokeBrush`, `rounded`, `borderRadius`, `roundedTL`, `roundedTR`, `roundedBL`, `roundedBR`, `cornerRadius`, `cornerSmoothing`, `opacity`, `blendMode`, `rotate`, `rotation`, `overflow`, `mask`, `visible`, `locked`, `shadow`, `blur`, `effects`, `size`, `fontSize`, `font`, `fontFamily`, `weight`, `fontWeight`, `italic`, `color`, `text`, `characters`, `content`, `value`, `title`, `textAlign`, `textAlignHorizontal`, `textHorizontalAlignment`, `textAlignVertical`, `textVerticalAlignment`, `textAutoResize`, `lineHeight`, `letterSpacing`, `textDecoration`, `textCase`, `maxLines`, `truncate`, `grid`, `columns`, `rows`, `colStart`, `rowStart`, `col`, `row`, `colSpan`, `rowSpan`, `justifySelf`, `alignSelf`, `reverseZIndex`, `strokesInLayout`, `points`, `pointCount`, `innerRadius`, `label`, `style`, `bind`, `component`, `componentId`, `properties`, `propertyRefs`, `of`, `interactions`, `modelValue`, `open`, `disabled`, `filled`, `states`, `min`, `max`, `step`, `defaultValue`.