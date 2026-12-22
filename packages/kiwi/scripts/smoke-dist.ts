import { deepStrictEqual } from 'node:assert/strict'

import {
  createNodeChangesMessage,
  encodeMessage,
  getSchemaBytes,
  initCodec
} from '../dist/fig/codec.js'
import { buildFigKiwi } from '../dist/fig/container.js'
import { stringToGuid } from '../dist/fig/guid.js'
import { decodeFigKiwiCanvas } from '../dist/fig/parse.js'
import { figmaSchema, NODE_TYPES } from '../dist/index.js'
import { expectEnumValue } from '../dist/schema-runtime.js'

/** Writes a file and opens it again with every entry point of the built package. */
await initCodec()
expectEnumValue(figmaSchema, 'NodeType', 'FRAME', NODE_TYPES.FRAME)

const record = { guid: stringToGuid('1:2'), type: 'FRAME', name: 'Smoke' }
const message = encodeMessage(createNodeChangesMessage(1, 0, [record]))
const { nodeChanges } = decodeFigKiwiCanvas(
  buildFigKiwi(Bun.deflateSync(getSchemaBytes()), message)
)
deepStrictEqual(nodeChanges, [record])
