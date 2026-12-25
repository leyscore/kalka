import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expectDefined } from '#cli-tests/helpers/assert'
import { canRender } from '#cli-tests/helpers/render-host'
import * as v from 'valibot'

import { RenderHost } from '#cli/render/host/session'

setDefaultTimeout(60_000)

const Snapshot = v.object({
  documents: v.tupleWithRest(
    [v.object({ layout: v.object({ bounds: v.array(v.array(v.number())) }) })],
    v.unknown()
  )
})

const dir = await mkdtemp(join(tmpdir(), 'kalka-host-'))
afterAll(() => rm(dir, { recursive: true, force: true }))

test.skipIf(!canRender)('a page too large for one window is laid out at its own size', async () => {
  const host = expectDefined(RenderHost.start(), 'render host')
  const [file, output] = [join(dir, 'page.html'), join(dir, 'page.json')]
  const side = 60_000
  await writeFile(
    file,
    `<!doctype html><body style="margin:0"><div style="height:${side}px"></div><p style="margin:0;height:20px"></p>`
  )
  try {
    // The window that stops the host does so as it draws, maybe after its first answer.
    for (let round = 0; round < 3; round++) {
      const page = { file, output, width: side, height: side, styles: ['display'] }
      expect(host.request({ type: 'snapshot', ...page }, 15_000)).toEqual({ result: 'written' })
      const [read] = v.parse(Snapshot, JSON.parse(await readFile(output, 'utf8'))).documents
      expect(read.layout.bounds).toContainEqual([0, side, side, 20])
    }
  } finally {
    host.close()
  }
})
