# Checking against Figma

A file that Kalka writes and reads back proves that Kalka agrees with itself. The same mistake on
both sides passes. A change to what is read or written needs Figma's word for it.

| To find out whether                       | Do this                                                             |
| ----------------------------------------- | ------------------------------------------------------------------- |
| an instance is read right                 | compare its values with the same file open in Figma                 |
| it is drawn right                         | draw it beside Figma's own image of it                              |
| a saved file is right                     | open it in Figma, compare, then use it: a property, a token, a swap |
| a change of the reader breaks other files | compare a digest of a whole kit before and after                    |

## Commands

They talk to the Figma desktop app through `figma-use`, and read the document in front. Run them
from the root of the repository:

```sh
oracles="bun tools/generate/visual-oracles/src/cli.ts"

# Values of a layer and all in it, against Figma. Fails on any difference.
$oracles compare interpreted-document --file kit.fig --node 1:3461 --figma-key KEY --output /tmp/values

# Our image of an instance, and Figma's beside it.
$oracles interpret-instance --file kit.fig --node 1:3503 --figma-key KEY --output /tmp/images

# A whole file before and after a change of the reader. Needs no Figma.
$oracles compare digest --file kit.fig --out /tmp/before.json
$oracles compare digest --file kit.fig --out /tmp/after.json --baseline /tmp/before.json

# The tab to read, when several are open.
$oracles activate-tab --title "Name of the tab"
```

To check a save, drag the file onto Figma's drafts, and give the first command that file and the
key of the import. Differences in values or layers are ours. Those in geometry alone may be
Figma's own layout at work: see [text](./figma-rules.md#text).

## So that the comparison means something

- Make the same edit in Figma, and compare the two results. An edited file does not match the
  original.
- Compare images at one scale, 2 or more, without resizing either. Look at them too: a wrong icon
  is few pixels.
- Include hidden layers in values. They show when someone turns a property on.
- Check the fonts first. A missing one explains most of what differs in a text.
- Work on a copy of the document, and delete it after.
- One file does not make a rule. Find a second one that has the case before writing it down in
  [Figma's rules](./figma-rules.md).

## Tests

What is read and written goes in `packages/fig/tests`, what sessions and saves do in
`packages/core/tests/io/formats/fig`, and pixels in `packages/core/tests/canvas` or in the
Playwright tests of `tests/e2e/canvas`. Prefer a file cut down to the records that matter, with a
note of where it came from. The large kits under `tests/fixtures` are for what only shows at
their size.
