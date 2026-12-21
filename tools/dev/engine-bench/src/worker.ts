/**
 * One measurement in a fresh Bun process, so every run opens cold as the app does. The CLI runs
 * this file from the checkout it measures: from this tool for the current one, and copied into
 * `scratch/engine-bench/` of another checkout for `--base`. It therefore imports only public
 * package exports and prints one JSON line on stdout.
 *
 * Usage: bun worker.ts <open|kalka> <file.fig>
 */
import { writeKalkaFolder, readKalkaFolder } from '@kalka/core/io/formats/kalka'
import { createFigDocumentSession } from '@kalka/fig'

/** Every page a person can open, loaded as the reader worker does when it opens a file. */
function openFig(bytes: ArrayBuffer) {
  const session = createFigDocumentSession(bytes)
  for (const page of session.pages) if (!page.internalOnly) session.loadPage(page.id)
  return session.graph
}

function heapUsed(): number {
  Bun.gc(true)
  return process.memoryUsage().heapUsed
}

const [mode, path] = process.argv.slice(2)
if (!path || (mode !== 'open' && mode !== 'kalka'))
  throw new Error('Usage: bun worker.ts <open|kalka> <file.fig>')
const bytes = await Bun.file(path).arrayBuffer()

if (mode === 'open') {
  const before = heapUsed()
  const started = performance.now()
  const graph = openFig(bytes)
  const openMs = performance.now() - started
  const heapBytes = heapUsed() - before
  console.log(JSON.stringify({ openMs, heapBytes, layers: graph.nodes.size }))
} else {
  const graph = openFig(bytes)
  let started = performance.now()
  const files = await writeKalkaFolder(graph)
  const writeMs = performance.now() - started
  const folder = new Map(files.map((file) => [file.path, file.content]))
  started = performance.now()
  const read = readKalkaFolder(folder)
  const readMs = performance.now() - started
  const folderBytes = files.reduce((sum, file) => sum + file.content.byteLength, 0)
  console.log(
    JSON.stringify({
      writeMs,
      readMs,
      folderBytes,
      files: files.length,
      layers: graph.nodes.size,
      readLayers: read.nodes.size
    })
  )
}
