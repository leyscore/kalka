import { browserLayoutPage } from '@kalka/cli/layout'
import { BrowserLayoutEngine, installLayoutEngine } from '@kalka/core/layout'

import { buildFixture } from './build.ts'

/**
 * Writes the fixture where its argument says, laid out by Chromium in the render host of the
 * desktop app, as the canvas lays it out. Without that host the CLI says so, and layers keep the
 * geometry that they were drawn with.
 *
 * The CLI could install the engine by itself, but in the Core that it was built with; this
 * document is drawn with another one, from the sources.
 */
const [output] = process.argv.slice(2)
if (!output) throw new Error('Usage: bun write.ts <output.fig>')
const page = browserLayoutPage()
if (page) installLayoutEngine(new BrowserLayoutEngine(page, { laysOutCode: true }))
await Bun.write(output, await buildFixture())
