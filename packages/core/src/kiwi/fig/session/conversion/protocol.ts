import type { PlainLayerGroup, PlainLayerSource } from '@kalka/fig'

/** What a conversion worker converts layers from: the first message it is sent. */
export interface ConversionSource extends Pick<PlainLayerSource, 'schema' | 'message'> {
  /** Every blob end to end, which posts far faster than one array each. */
  blobs: Uint8Array
  blobLengths: Uint32Array
}

/** A group of layers to convert, for the page the graph has as `graphPageId`. */
export interface ConversionRequest {
  graphPageId: string
  places: PlainLayerGroup['places']
}

/** The answers to the requests, in the order they were sent. */
export type ConversionResponse =
  | {
      type: 'converted'
      keys: string[]
      /** The blobs the layers share, by their index in the source. */
      blobs: number[]
      layers: Uint8Array<ArrayBuffer>
      failed: number[]
    }
  | { type: 'failed'; error: string }
