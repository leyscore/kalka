import { LAYER_ID_ATTR, mediaURL } from '@kalka/dom-css/export'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { videoType } from '@kalka/scene-graph/images'

/**
 * The clips of pages written as HTML, where a page is drawn as a picture: that loads no clip, so
 * the first frame stands in its place.
 */

const REFERENCE = /kalka-image:([0-9A-Za-z_-]+)/g

/** How long a clip may take to show its first frame before it is pictured without one. */
const FRAME_PATIENCE_MS = 3000

/** The first frame of each clip read so far, by the address pages load it from. */
const frames = new Map<string, string>()
const reading = new Map<string, Promise<void>>()

async function readFrame(url: string): Promise<void> {
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  const isShown = await new Promise<boolean>((resolve) => {
    setTimeout(() => resolve(false), FRAME_PATIENCE_MS)
    video.addEventListener('loadeddata', () => resolve(true), { once: true })
    video.addEventListener('error', () => resolve(false), { once: true })
    video.src = url
  })
  if (isShown && video.videoWidth > 0) {
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0)
    frames.set(url, canvas.toDataURL('image/jpeg', 0.9))
  }
  video.removeAttribute('src')
  video.load()
}

/** Reads the first frame of the clips in artboards; null when there is nothing to wait for. */
export function readClipFrames(
  graph: SceneGraph,
  artboards: readonly (SceneNode | undefined)[]
): Promise<unknown> | null {
  const waiting: Promise<void>[] = []
  for (const artboard of artboards)
    for (const [, hash] of artboard?.written?.html.matchAll(REFERENCE) ?? []) {
      const bytes = graph.images.get(hash)
      if (!bytes || !videoType(bytes)) continue
      const url = mediaURL(bytes)
      let read = reading.get(url)
      if (!read) reading.set(url, (read = readFrame(url)))
      if (!frames.has(url)) waiting.push(read)
    }
  return waiting.length > 0 ? Promise.all(waiting) : null
}

const FITS: Readonly<Record<string, string>> = { cover: 'cover', fill: '100% 100%', none: 'auto' }

/** Puts a picture where each clip of a page is, in the box its layer has. */
export function stillClips(page: Document, graph: SceneGraph): void {
  for (const video of page.querySelectorAll('video')) {
    const layer = graph.getNode(video.getAttribute(LAYER_ID_ATTR) ?? '')
    const sources = [video, ...video.querySelectorAll('source')]
    const played = sources.map((it) => frames.get(it.getAttribute('src') ?? '')).find(Boolean)
    const frame = video.getAttribute('poster') || played
    for (const source of sources) source.removeAttribute('src')
    video.removeAttribute('controls')
    if (layer) {
      const { width, height } = layer
      video.style.cssText += `;box-sizing:border-box;width:${width}px;height:${height}px`
    }
    if (!frame) continue
    const fit = layer?.style['object-fit'] ?? video.style.objectFit
    video.style.background = `url("${frame}") center/${FITS[fit] ?? 'contain'} no-repeat`
  }
}

/** Starts the clips of a page that start with it, and gives them. */
export function playClips(page: ParentNode): HTMLVideoElement[] {
  const clips = [...page.querySelectorAll<HTMLVideoElement>('video[autoplay]')]
  for (const clip of clips) playClip(clip)
  return clips
}

/** Starts a clip if it starts by itself. */
export function playClip(clip: HTMLVideoElement): void {
  // Read in a document of its own, a clip does not take this from its attribute.
  clip.muted = clip.hasAttribute('muted')
  if (clip.autoplay) void clip.play().catch(() => undefined)
}

/** Resolves when a clip has played to its end; never for one that starts over. */
export function clipEnd(clip: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    clip.addEventListener('ended', () => resolve(), { once: true })
    clip.addEventListener('error', () => resolve(), { once: true })
  })
}
