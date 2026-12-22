# Open documents

A document shows as soon as its first page is there. The others are read when someone goes to
them, or when something needs all of them. `FigDocumentSession` is what stays open meanwhile.

## Loading a page

`loadPage(id)` adds what is left of a page, and does nothing for one that is loaded.
`loadLayers(id, ids)` adds a few artboards, so that a large page fills in as it is read. The page
exists in the graph from the start, empty; `graphPageId` gives its id there.

Two things hold for every load:

- **It is not an edit.** It adds no undo step, clears no redo, and does not make the document
  count as changed. The graph is in `applyImportedStateDuring` while it runs.
- **It works or leaves no trace.** `loadPageTransaction` notes the layers it adds and copies those
  it may change. On an error it puts them back, the same objects with the same ids, and the graph's
  events, held back until then, are never sent. Once the load is in, a listener that throws undoes
  nothing: `CommittedGraphEventError` says so, and the page must not be loaded again for it.

## Pages read after an edit

Someone may have changed a component before the page with its instances is read. The file still
has the old one, so new instances then follow what the document says now: fields that were edited
and that no instance claims, layers that were added, deleted or moved, and components deleted
altogether (`live-component-edits.ts`, `source-children.ts`). Every other layer keeps the size
Figma saved, which laying it out again would only approach.

## In the app

A worker reads the file, and the app gets its layers in parts. For a later page the worker sends
a _delta_, what the load did to its own copy of the document, with a _checkpoint_, how far it got.

```text
app                                   worker
 │ ── page 3, please ───────────────►  │  loads it into its copy
 │ ◄── delta + checkpoint ───────────  │
 │
 ├─ nothing changed here meanwhile:   take both
 └─ something did, or no answer:      drop both, load the page here from the last checkpoint
```

A checkpoint says which layer each record became, which pages and artboards are in, and how the
layers of each component match its records, by path. It has no values: a session that goes on from
it reads those from the file again, and refuses a checkpoint that does not fit. The graph with the
edits is never replaced.

The worker, or the app once it is gone, holds the bytes until the document closes: a save copies
most of the file from them.

The code on the app's side is in `packages/core/src/kiwi/fig/session/` and `population/`.
`packages/core/tests/io/formats/fig/session/` has tests of each case above, among them edits made
before a load, undo across one, and workers that stall or stop.
