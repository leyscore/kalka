---
title: Navigation Performance
description: Record a trackpad gesture, replay it, and compare how smoothly two versions of Kalka follow it.
---

# Navigation Performance

This benchmark replays a recorded pan or pinch and measures how the canvas follows. Use it when you touch wheel handling, the view, or the way artboards come and go. For the app as a whole, see [App Benchmark](./app-benchmark).

## Replaying a gesture

Build the app and serve it, then run the benchmark from another terminal:

```sh
bun run build && bun run preview -- --port 1420

bun run benchmark:navigation \
  --url http://localhost:1420/ \
  --gesture tests/fixtures/navigation/gestures/synthetic-pinch-reversal.json \
  --scenario large-flat \
  --output artifacts/navigation-benchmark/mine
```

| Option           | Choices                                                                                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `--scenario`     | `light`, 80 shapes. `large-flat`, 5,000. `raster-stress`, 1,000, some with shadows. `current-document`, a file of yours, given by `--document` |
| `--mode`         | `cdp` sends the gesture as the browser would receive it. `dom` sends events inside the page, which repeats more exactly                        |
| `--no-trace`     | Measures without recording a trace, which costs a little                                                                                       |
| `--cpu-profile`  | Samples the code too. This slows what you measure, so use it to find a cause and not to compare                                                |
| `--software-gpu` | Allows a computer with no graphics card. Those times say nothing about a real one                                                              |

To see what an edit costs, add `--mutate-node` with a layer's id and `--mutate-opacity` with a value. With `--replay-after-mutation` the gesture plays again before the canvas has settled.

## Reading the result

| File               | What is in it                                                           |
| ------------------ | ----------------------------------------------------------------------- |
| `metrics.json`     | The numbers                                                             |
| `recording.json`   | Each input and what the view did                                        |
| `environment.json` | The browser, the graphics card, the document                            |
| `trace.json.gz`    | A trace for [Perfetto](https://ui.perfetto.dev). Search it for `kalka:` |

Look at the slow end first. The time between frames is given as a median, 95th and 99th percentiles and a maximum, with how many frames came later than 8, 16, 33 and 50 ms. An average hides the one long pause that people feel. The other numbers are the delay from the wheel to the screen, and two that should be close to zero: how far the point under the pointer drifts during a zoom, and how far the view jumps between two frames.

## Comparing two versions

```sh
bun tools/dev/navigation-benchmark/src/cli.ts compare \
  --baseline artifacts/navigation-benchmark/before/metrics.json \
  --candidate artifacts/navigation-benchmark/mine/metrics.json
```

Take both on the same computer, plugged in, each version in a folder of its own. Go back and forth between them, five times each, after one run that you throw away. Times from two computers cannot be compared, and shared CI machines vary too much to fail a pull request on.

## Recording a gesture

The gestures in the repository are generated. One from a real trackpad says more, especially one that felt wrong:

1. Open `http://localhost:1420/?test&no-chrome&no-rulers&navigation-benchmark`.
2. In the console: `kalka.test.navigation.startRecording('fast-pinch')`.
3. Make one gesture, and wait for the canvas to be sharp.
4. In the console: `copy(JSON.stringify(kalka.test.navigation.stopRecording(), null, 2))`.
5. Save it in `tests/fixtures/navigation/gestures`, with `source` set to `macos-trackpad`. Leave the numbers as they are, and take out the name of the document if it is private.

A replay never proves that a real trackpad feels right. Before a release that changes navigation, try it by hand in the built desktop app.
