# `export-contract.json`

A small document made in Figma and saved with Save local copy, cut down to eight records and the
eleven glyph outlines they use. `ids` names the records, and `expected` has what the plugin API
said of them.

- A text style, Inter Medium 14 on 20.
- A component with a property that shows or hides its text.
- An instance of it, renamed, 240 × 80, with the text hidden.
- Another at 75%, so 150 × 45.

It has properties in the form Figma writes now: values in `varValue`, and a `PROP_REF` in
`parameterConsumptionMap` for the layer that follows one. Blob indexes are those of the fixture,
and font digests are lists of numbers. `expected` may hold more than
[the tests](./export-contract.test.ts) check.
