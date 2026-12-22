import type * as Source from '../src'

// What npm installs is the build, so this prints with it rather than with the source.
const { es, jsx }: typeof Source = await import(`${import.meta.dir}/../dist/index.js`)

const printed = {
  markup: jsx.printJSX(jsx.element('Tab', [], [jsx.text('Say "hi"')], 'inline')),
  module: es.printModule(es.parseModule("export const kind = 'tab'"))
}
const expected = { markup: '<Tab>Say "hi"</Tab>', module: "export const kind = 'tab';" }

if (!Bun.deepEquals(printed, expected)) {
  throw new Error(`The built emit package printed ${JSON.stringify(printed)}`)
}
