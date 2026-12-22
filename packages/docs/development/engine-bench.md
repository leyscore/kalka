---
title: Engine Bench
description: Measure opening .fig documents and the Kalka folder headless, by stage, and compare a branch with main.
---

# Engine bench

`bun run bench:engine` measures the document engine without the app: how long a `.fig` takes to open, where that time goes, how much memory each layer holds once it is open, and how long the document takes to write and read as a Kalka folder. It is the referee of the engine rewrite: every pull request that changes how documents are read, converted, or held states its figures against `main` from this tool. It lives in `tools/dev/engine-bench`; the [app benchmark](./app-benchmark.md) measures the whole desktop app instead.

## Run it

```sh
bun install && bun run build:packages
bun run bench:engine                                   # generated-20k and generated-100k, 3 runs each
bun run bench:engine --fig ~/Documents/showcase-100k.fig --doc none
```

To compare a branch with `main` on the same machine, check `main` out next to it and pass it as the base:

```sh
git worktree add ../kalka-main origin/main
(cd ../kalka-main && bun install && bun run build:packages)
bun run bench:engine --base ../kalka-main
```

The **Engine bench** workflow does the same on a GitHub runner from its *Run workflow* button, with the branch to measure and the base to compare with; the comparison lands in the job summary and the reports in its artifact.

| Option           | Meaning                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------- |
| `--doc LIST`     | Generated documents, comma-separated: `generated-20k`, `generated-100k`. Default both; `none` for none.     |
| `--fig PATH`     | A real `.fig` to measure too, named after its file. Repeat for several.                                     |
| `--runs N`       | Cold runs per figure. Default 3; the median is reported.                                                    |
| `--only LIST`    | `open`, `stages`, `kalka`, comma-separated.                                                                 |
| `--base DIR`     | Another checkout, installed and built, measured first the same way; the report compares with it.           |
| `--baseline FILE`| A `report.json` saved earlier to compare with instead.                                                      |
| `--output DIR`   | Where `report.json`, `report.md` and the generated documents go. Default `.cache/engine-bench`.            |
| `--label TEXT`   | The run's name in the report. Default the current branch.                                                   |

## What it measures

Every figure comes from a fresh Bun process, so each open is cold, as it is when a person opens a file: no warm JIT, no cached schema. The worker (`src/worker.ts`) uses only public package exports, which is what lets `--base` run it from a checkout that predates the tool: the CLI copies it into that checkout's `scratch/engine-bench/`, where its imports resolve to that checkout's packages.

- **Open**: `createFigDocumentSession` and a `loadPage` of every page a person can open, as the reader worker does. Median and best of the runs.
- **Heap per layer**: the JavaScript heap after a full garbage collection, with the graph held, minus the heap before the open, divided by the layers the graph holds. Bun runs JavaScriptCore, so this is the engine's own cost, not the app's: it compares between commits, not with Chromium's figures.
- **Stages**: one more open under Bun's `--cpu-prof`. Each sample taken under `createFigDocumentSession` or `loadPage` counts for the deepest frame of its stack that belongs to a known module: `fflate` is *zip*, `fzstd` *zstd*, `packages/kiwi` *kiwi*, `packages/scene-graph` *graph*, `packages/fig`, `packages/core` and `crates` *conversion*; samples with none of them are *other*. Builtins and the garbage collector count for the code that called them. The profiler slows the run down, so stage times add up to more than the open time; read them as shares. The report also lists the busiest files.
- **.kalka write and read**: `writeKalkaFolder` on the opened graph, then `readKalkaFolder` on the files it wrote, in memory, without the disk; the run fails if the folder reads back a different number of layers.

## Reading a comparison

Two runs of the same commit on a 4-core cloud container differed by up to 10 to 20 % per figure, in either direction, and the CI runners are shared too. A change smaller than that is noise: repeat with `--runs 5` or more, compare on a quiet machine, and look at the stage that the change targets rather than the total alone. The heap and the folder size are deterministic and move only when the code does.

## Documents

`generated-20k` and `generated-100k` are built with the app benchmark's generator (cards of text, rectangles and ellipses) at 20,000 and 100,000 leaf layers over 165 and 825 artboards, the sizes of the showcase files of the stress tests. They are written once into the output folder; delete it after changing the generator. Real files, such as the showcase documents themselves, come in through `--fig`; generated documents do not exercise components, instances, variables or images, so a change to those paths needs a real file too.
