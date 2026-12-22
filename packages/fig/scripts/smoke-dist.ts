/** Checks that the built package loads, and that each of its entries has what others import. */
const entries = {
  index: ['effectiveFigmaRawNodeFields', 'parseFigBuffer', 'writeFigArchive'],
  'instance-overrides': ['interpretInstance'],
  'node-change': ['convertLineHeight', 'writeLayer']
}

for (const [entry, functions] of Object.entries(entries)) {
  const built: Record<string, unknown> = await import(`../dist/${entry}.js`)
  const missing = functions.filter((name) => typeof built[name] !== 'function')
  if (missing.length > 0) throw new Error(`@kalka/fig, ${entry}: no function ${missing.join(', ')}`)
}

const { readFigContainer, writeFigContainer } = await import('../dist/index.js')

const written = { schemaDeflated: Uint8Array.of(1), dataRaw: Uint8Array.of(2) }
if (readFigContainer(writeFigContainer(written)).dataRaw[0] !== 2)
  throw new Error('@kalka/fig does not read back the container it writes')
