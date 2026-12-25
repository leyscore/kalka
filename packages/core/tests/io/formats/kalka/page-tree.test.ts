import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { FIXTURES } from '#core-tests/helpers/paths'

import { engineAvailable } from '@kalka/engine'

import { parseFigFile } from '#core/io/formats/fig'
import { writeKalkaFolder } from '#core/io/formats/kalka'
import { parsePage } from '#core/io/formats/kalka/page-tree'
import { initCodec } from '#core/kiwi'

import { sampleDocument } from './sample'

setDefaultTimeout(120_000)

const FIGS = ['gold-preview', 'circle-text', 'slots', 'variable-override-precedence']

/** Markup a person may write in a page, where parsers part ways if any do. */
const HAND_WRITTEN = [
  '<!doctype html><html><head><meta charset="utf-8"><!-- a note --><title>T</title></head><body></body></html>',
  '<body><div data-kalka-id="1" style="WIDTH:10PX;color:red!important;--Brand:Blue;a:url(\'x;y\');b:c/*;*/">x</div></body>',
  '<body><p>One <b>two</b><br>three &amp; &nbsp;four</p><!-- after --><span>run</span></body>',
  '<body><svg viewbox="0 0 10 10" xlink:href="#a"><lineargradient id="g"/><foreignobject><div>x</div></foreignobject><path d="M0 0"/></svg></body>',
  '<body><template data-kalka-children-of="1"><div data-kalka-id="2"></div><!-- c --></template><template><b>kept</b></template></body>',
  '<body><my-widget a="&quot;<>">x</my-widget><script>if (a < b && c) {}</script><style>a > b {}</style><noscript><p>no</p></noscript></body>',
  '<body><div data-kalka-type="rounded-rectangle"></div><div data-kalka-type="nope"><i>kept</i></div></body>',
  '<body><table><tr><td>cell</td></tr><div>foster</div></table><p><div>closes p</div></body>',
  '\uFEFF<body><textarea>\nkeeps</textarea><pre>\n\nline</pre>\u00A0\u2028x</body>',
  'no head and no body at all',
  '<html><head></head><body data-kalka-page="0:1">\r\n  <div\tdata-kalka-id="x" hidden data-kalka-locked></div>\r\n</body></html>'
]

beforeAll(async () => {
  await initCodec()
})

describe('Kalka page parsed by the engine', () => {
  test('the engine runs here', () => {
    expect(engineAvailable()).toBe(true)
  })

  for (const [index, html] of HAND_WRITTEN.entries()) {
    test(`hand-written page ${index + 1} reads as parse5 reads it`, () => {
      expect(parsePage(html)).toEqual(parsePage(html, false))
    })
  }

  test('pages Kalka writes read as parse5 reads them', async () => {
    const graphs = [sampleDocument()]
    for (const name of FIGS) {
      const bytes = readFileSync(join(FIXTURES, `${name}.fig`))
      graphs.push(
        await parseFigFile(
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
          { populate: 'all' }
        )
      )
    }
    for (const graph of graphs) {
      for (const file of await writeKalkaFolder(graph)) {
        if (!file.path.endsWith('.html')) continue
        expect(parsePage(file.content)).toEqual(parsePage(file.content, false))
      }
    }
  })
})
