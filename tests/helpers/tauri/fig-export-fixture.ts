/**
 * Exports an empty document as the desktop app does, in a process of its own: the engine decides
 * once, when it loads, whether it runs there. Prints what the desktop shell was asked to pack.
 */
import { fakeDesktop } from './desktop'

const desktop = await fakeDesktop({ build_fig_file: Uint8Array.of(7, 8, 9).buffer })

const { exportFigFile } = await import('@kalka/core/io/formats/fig/export')
const { SceneGraph } = await import('@kalka/scene-graph')
const file = await exportFigFile(new SceneGraph())

process.stdout.write(JSON.stringify({ file: [...file], calls: desktop.calls }))
