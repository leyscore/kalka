# Figma's rules

Behavior that no document describes, observed in Figma with small files made for it. If Figma
disagrees with a line, believe Figma and correct it.
The tests that hold Kalka to them are mostly in
`packages/core/tests/canvas/instance-scale.test.ts` and
`packages/core/tests/io/formats/fig/export/`.

## The sample

`tests/fixtures/nested-binding-ownership-records.json` has twelve records saved by Figma: a
component with a padding bound to a token, shown at 0.5 in a second component, itself shown at
0.5. The first table is what Figma gives for the padding of the inner instance.

| The binding is made by                | Token | Padding | Multiplied by |
| ------------------------------------- | ----: | ------: | ------------- |
| the inner component                   |    20 |       5 | 0.5 × 0.5     |
| the outer instance, for the inner one |     8 |       4 | 0.5           |
| the same, once the token changes      |    12 |       6 | 0.5           |

## Bindings

- The scale of a binding is that of its author, as above. Scaling the component later changes
  what is inherited and leaves an instance's own binding alone: at a token of 12 it stays at 3 in
  an instance at 0.25, while the inherited padding beside it goes from 2.5 to 5.
- An instance that binds one side of a padding still follows its component for the others.
- What an enlarged instance inherits is saved as `MULTIPLY(0.5, alias)`, already in its own
  units: do not apply its scale again. The plugin API does not list such a binding in
  `boundVariables`, though it follows the token.

## Sizes in instances

- A layer in an instance cannot be resized. `resize()` does nothing, `rescale()` throws "This
  property cannot be overridden in an instance: size", even by 1. In a component both work.
- A `size` claimed for such a layer is ignored on opening. In the kits we have, only nested
  instances have one, and it repeats their own size. Kalka allows the resize and reads its own
  claim back; Figma shows the layer at the component's size.
- Padding and spacing can be changed, and are saved in the component's units: 13 set on an
  instance at 0.5 is claimed as 26. The record of the instance itself says 13.

## Names, paths, components

- An instance that was never renamed shows the name of its component, or of its set. A name that
  is only in the record, without the claim, is lost on opening.
- Steps of a path may be GUIDs or override keys. One kit has a key in every step, another has 24
  among more than fifty thousand. Neither form shows that a file is newer.
- An instance of a deleted component stays, with no main component.
- After a swap, changes for layers of the old component stay in the file and do nothing.

## Text

- A hugging text is measured again on opening, with the version of Inter the file asks for.
  Expect the width of what hugs it to differ, by 20 px on a wide field we compared.
- `firstCharacter` tells where the characters of a glyph start. There may be fewer glyphs than
  characters, as a ligature draws several.
