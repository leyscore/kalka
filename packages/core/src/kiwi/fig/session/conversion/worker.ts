import { openPlainLayers } from '@kalka/fig'

import type {
  ConversionRequest,
  ConversionResponse,
  ConversionSource
} from '#core/kiwi/fig/session/conversion/protocol'

type Convert = (request: ConversionRequest) => Extract<ConversionResponse, { type: 'converted' }>

function open({ schema, message, blobs: joined, blobLengths }: ConversionSource): Convert {
  let end = 0
  const blobs = Array.from(blobLengths, (length) => joined.subarray(end, (end += length)))
  const indexes = new Map(blobs.map((blob, index) => [blob, index]))
  const reader = openPlainLayers({ schema, message, blobs })
  if (!reader) throw new Error('The engine cannot run here')
  return ({ graphPageId, places }) => {
    const { batch, failed } = reader.layers(graphPageId, places)
    return {
      type: 'converted',
      keys: batch.keys,
      blobs: batch.blobs.map((blob) => indexes.get(blob) ?? -1),
      layers: batch.layers,
      failed
    }
  }
}

let convert: Convert | undefined

self.onmessage = ({ data }: MessageEvent<ConversionSource | ConversionRequest>) => {
  try {
    if ('schema' in data) {
      convert = open(data)
      return
    }
    if (!convert) throw new Error('Nothing to convert layers from')
    const converted = convert(data)
    self.postMessage(converted, { transfer: [converted.layers.buffer] })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const failed: ConversionResponse = { type: 'failed', error: message }
    self.postMessage(failed, { transfer: [] })
  }
}
