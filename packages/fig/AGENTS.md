# Fig and Kiwi

How reading and saving work is in `packages/fig/docs/`. Read the page on what you change first.

Where things go:

- `@kalka/kiwi`: the binary format, its schema and its containers. It knows nothing of layers. Leave its runtime as it is, and put what Kalka needs in the wrappers around it.
- `@kalka/fig`: everything about `.fig` files and Figma's clipboard. No workers, no fonts, no system clipboard.
- `packages/core/src/kiwi/fig/` and `packages/core/src/io/formats/fig/`: workers, fonts, open documents and saves. The app and Electron reach the system clipboard.

Rules:

- There is one reader. Opening, later pages, recovery, saving and pasting all go through `packages/fig/src/document/`; never add a second way in. What it left out is in `readerDiagnostics(graph)`.
- A save of an opened file writes only the fields edits changed. The tracker counts every change outside page loads and `applyDerivedLayoutDuring`, so wrap layout that comes from the file or its fonts in that. Layout caused by an edit does count. Tests: `packages/core/tests/io/formats/fig/patch/`.
- A rule about how Figma reads overrides or bindings needs two different files that show it, and a look in Figma itself. Rules that fitted one file have been wrong for the next. Then write it in `docs/figma-rules.md`.
- After a change to reading, compare a whole kit before and after with `compare digest`, and explain every layer it lists. After a change to writing, open a saved file in Figma. Commands: `docs/checking.md`.
- The browser compresses with fflate, the desktop app with Node's zstd (`electron/src/handlers/fig.ts`). A change to how archives are packed has to hold for both.
- The bytes of vector networks were worked out by hand, not documented by Figma: codecs in `packages/core/src/vector/`, types in Scene Graph.
- `tests/fixtures/*.fig` are in Git LFS. A push that has none of them can skip its hook with `--no-verify`.
- In tests, import `#fig/*` for the source and `#fig-tests/*` for helpers. Both are registered in `tools/checks/architecture/src/tree.ts`.
