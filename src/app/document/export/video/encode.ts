import type { VideoFormat } from './formats'

/** Takes a canvas frame after frame, and gives the file they make. */
export interface FrameEncoder {
  add(frame: number): Promise<void>
  finish(): Promise<Uint8Array<ArrayBuffer>>
  /** Lets go of what was encoded so far. */
  cancel(): Promise<void>
}

interface EncodedVideo {
  canvas: HTMLCanvasElement
  context: CanvasRenderingContext2D
  /** Frames a second. */
  rate: number
}

const GIF_COLORS = 256

async function gifEncoder({ canvas, context, rate }: EncodedVideo): Promise<FrameEncoder> {
  const { applyPalette, GIFEncoder, quantize } = await import('gifenc')
  const gif = GIFEncoder()
  const { width, height } = canvas
  return {
    add: async () => {
      const { data } = context.getImageData(0, 0, width, height)
      const palette = quantize(data, GIF_COLORS)
      gif.writeFrame(applyPalette(data, palette), width, height, { palette, delay: 1000 / rate })
    },
    finish: async () => {
      gif.finish()
      return gif.bytes()
    },
    cancel: async () => undefined
  }
}

/** The codecs to try for each container, the one that plays in most places first. */
const CODECS = { mp4: ['avc', 'hevc', 'av1', 'vp9'], webm: ['vp9', 'vp8', 'av1'] } as const

async function videoEncoder(
  format: 'mp4' | 'webm',
  { canvas, rate }: EncodedVideo
): Promise<FrameEncoder | null> {
  const video = await import('mediabunny')
  const { width, height } = canvas
  const codec = await video.getFirstEncodableVideoCodec([...CODECS[format]], { width, height })
  if (!codec) return null
  const target = new video.BufferTarget()
  const output = new video.Output({
    format:
      format === 'mp4'
        ? new video.Mp4OutputFormat({ fastStart: 'in-memory' })
        : new video.WebMOutputFormat(),
    target
  })
  const source = new video.CanvasSource(canvas, { codec, bitrate: video.QUALITY_VERY_HIGH })
  output.addVideoTrack(source, { frameRate: rate })
  await output.start()
  return {
    add: (frame) => source.add(frame / rate, 1 / rate),
    finish: async () => {
      await output.finalize()
      if (!target.buffer) throw new Error('The video came out empty')
      return new Uint8Array(target.buffer)
    },
    cancel: () => output.cancel()
  }
}

/** What encodes a canvas in this format, or null when the browser cannot. */
export function frameEncoder(
  format: VideoFormat,
  video: EncodedVideo
): Promise<FrameEncoder | null> {
  return format === 'gif' ? gifEncoder(video) : videoEncoder(format, video)
}

/** Which formats this browser can write at a size. */
export async function writableFormats(size: {
  width: number
  height: number
}): Promise<VideoFormat[]> {
  const { getFirstEncodableVideoCodec } = await import('mediabunny')
  const writes = async (format: 'mp4' | 'webm') =>
    (await getFirstEncodableVideoCodec([...CODECS[format]], size)) !== null
  const [mp4, webm] = await Promise.all([writes('mp4'), writes('webm')])
  return [...(mp4 ? ['mp4' as const] : []), ...(webm ? ['webm' as const] : []), 'gif']
}
