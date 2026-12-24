import { readFigFile } from '@kalka/core/io/formats/fig'

import { layerConversionWorkers } from '@/app/editor/session/idle-nodes'

export function readFigDocument(file: File, signal?: AbortSignal) {
  return readFigFile(file, {
    populate: 'first-layers',
    conversionWorkers: layerConversionWorkers(),
    signal
  })
}
