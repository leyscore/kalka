# How Kalka reads and writes `.fig` files

For whoever changes `packages/fig`, or meets a file that opens wrong. Start with the page that
matches the question:

| You want to know                                                      | Read                              |
| --------------------------------------------------------------------- | --------------------------------- |
| what is in a file, and how a page of it becomes layers                | [Reading](./reading.md)           |
| why a layer of an instance has the value it has                       | [Instances](./instances.md)       |
| what happens while a document is open: pages on demand, workers, undo | [Open documents](./sessions.md)   |
| what a save writes, and which GUIDs, sizes and glyphs it gives        | [Saving](./saving.md)             |
| what Figma itself does, as measured in it                             | [Figma's rules](./figma-rules.md) |
| how to compare Kalka with Figma                                       | [Checking](./checking.md)         |

The way through the code, and back:

```text
bytes ── archive.ts ──► records ── document/read.ts ──► occurrences ── document/page-builder.ts ──► layers
                                                                                                      │
bytes ◄── archive.ts, record-patch/ ◄── records ◄── node-change/export/ ◄─────────────────────────────┘
```

Words used throughout:

- **Record**: one entry of the file, a `NodeChange`. Its GUID is written `session:local`, as `1:42`.
- **Occurrence**: a record as it shows in one place. The label of a button is one record, and one
  occurrence in every instance of the button.
- **Claim**: a value an instance sets on a layer in it. It counts as set even when it equals what
  the component has.
- **Layer**: a node of the scene graph, which the editor changes.

Numbers from one run, file keys and open problems go in the pull request. A fixture says next to
itself where it came from.
