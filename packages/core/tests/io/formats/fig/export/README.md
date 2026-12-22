# The `export-contract.json` fixture

A small document made in Figma and copied out of it, to check that Kalka reads and writes component properties as Figma does. [The tests](./export-contract.test.ts) use it.

It has one component and two instances:

- **Oracle Card**, a component. A boolean property shows or hides its label, whose text style is Inter Medium, 14 px on 20 px lines.
- **Custom card**, an instance under another name, 240 by 80, with the label hidden.
- An instance that keeps the component's name, scaled to 75%, so 150 by 45.

In the file, `records` holds the eight records that are left and `blobs` the eleven glyph outlines they point to, in base64. `ids` tells which record is which, and `expected` what Figma's plugin API answered for the instances.

What makes it worth keeping is the recent form of two values: the property's default is in `varValue`, and the label follows the property through a `PROP_REF`.

Three things differ from the original copy. Blobs that nothing used are gone, so the others have new indexes. Font digests are arrays of bytes, where JSON would have written objects with numbered keys. The page and the style made only for the capture were deleted in Figma afterwards.

The tests do not cover all of `expected`, and the fixture says nothing about other parts of the format.
