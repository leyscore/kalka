import type { FileType } from '../deliver'

export const VIDEO_FORMATS = ['mp4', 'webm', 'gif'] as const
export type VideoFormat = (typeof VIDEO_FORMATS)[number]

export const VIDEO_FILES: Record<VideoFormat, FileType> = {
  mp4: { label: 'MP4', extension: 'mp4', mime: 'video/mp4' },
  webm: { label: 'WebM', extension: 'webm', mime: 'video/webm' },
  gif: { label: 'GIF', extension: 'gif', mime: 'image/gif' }
}

/** Frames a second each format can have. A GIF counts in hundredths of a second, up to 50. */
export const FRAME_RATES: Record<VideoFormat, readonly number[]> = {
  mp4: [24, 30, 60],
  webm: [24, 30, 60],
  gif: [10, 20, 25]
}

/** The rate a format starts with. */
export const USUAL_RATE: Record<VideoFormat, number> = { mp4: 30, webm: 30, gif: 20 }

export const VIDEO_SCALES = [0.5, 1, 2] as const

/** The longest video, in milliseconds: every frame of it is drawn one by one. */
export const LONGEST_VIDEO = 60_000

/** The size of a video of a frame; the codecs take only even sides. */
export function videoSize(
  { width, height }: { width: number; height: number },
  scale: number
): { width: number; height: number } {
  const even = (side: number) => Math.max(2, Math.round((side * scale) / 2) * 2)
  return { width: even(width), height: even(height) }
}
