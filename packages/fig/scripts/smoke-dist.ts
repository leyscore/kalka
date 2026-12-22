/** Checks that the built package loads, and that each of its entries has what others import. */
const entries = {
  index: ['effectiveFigmaRawNodeFields', 'parseFigBuffer', 'writeFigArchive'],
  'instance-overrides': ['interpretInstance'],
  'node-change': ['convertLineHeight', 'sceneNodeToKiwi']
}

for (const [entry, functions] of Object.entries(entries)) {
  const built: Record<string, unknown> = await import(`../dist/${entry}.js`)
  const missing = functions.filter((name) => typeof built[name] !== 'function')
  if (missing.length > 0) throw new Error(`@kalka/fig, ${entry}: no function ${missing.join(', ')}`)
}

const { FIG_PACKAGE_STATUS, readFigContainer, writeFigContainer } = await import('../dist/index.js')
if (FIG_PACKAGE_STATUS !== 'document-reader')
  throw new Error('@kalka/fig is not the document reader')

const written = { schemaDeflated: Uint8Array.of(1), dataRaw: Uint8Array.of(2) }
if (readFigContainer(writeFigContainer(written)).dataRaw[0] !== 2)
  throw new Error('@kalka/fig does not read back the container it writes')
