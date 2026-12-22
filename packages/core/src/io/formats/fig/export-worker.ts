import { writeFigArchive, type WriteFigArchiveInput } from '@kalka/fig'

/** Packs the one `.fig` it is sent; `packFigArchive` starts it and stops it. */
self.addEventListener('message', ({ data }: MessageEvent<WriteFigArchiveInput>) => {
  const archive = writeFigArchive(data)
  self.postMessage(archive, { transfer: [archive.buffer] })
})
