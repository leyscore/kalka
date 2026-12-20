import { prepareDictation } from '@/app/ai/dictation/prepare'
import { startSpeechDictation } from '@/app/ai/dictation/speech'
import type { DictationFailure } from '@/app/ai/dictation/types'

/**
 * Speech cut into pieces while it is recorded: each `cut` closes what was said so far and starts
 * the next piece, without the microphone stopping in between. A recording engine records one clip
 * per piece on the same microphone stream and transcribes them at the end; the browser's
 * recognizer hears everything at once, and its words are shared out at the points the cuts fell.
 */
export interface SegmentedSpeech {
  cut: () => void
  /** Ends the recording and resolves with the text of every piece, in order. */
  stop: () => Promise<string[]>
  cancel: () => void
}

export interface SegmentedSpeechOptions {
  lang: string
  /** The model this device uses is downloading or loading before the first word. */
  onPreparing: () => void
  /** The level of the microphone, 0 to 1, many times a second, for a meter. */
  onLevel?: (level: number) => void
}

export type SegmentedSpeechStart =
  | { ok: true; speech: SegmentedSpeech }
  | { ok: false; failure: DictationFailure | 'unavailable' }

/** Follows the microphone's loudness for a meter; returns what stops following it. */
function followLevel(stream: MediaStream, onLevel: (level: number) => void): () => void {
  const context = new AudioContext()
  const analyser = context.createAnalyser()
  analyser.fftSize = 512
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Uint8Array(analyser.fftSize)
  let frame = 0
  const tick = () => {
    analyser.getByteTimeDomainData(samples)
    let sum = 0
    for (const sample of samples) sum += ((sample - 128) / 128) ** 2
    onLevel(Math.min(1, Math.sqrt(sum / samples.length) * 4))
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  return () => {
    cancelAnimationFrame(frame)
    void context.close()
  }
}

/** One clip of the recording: its recorder and the audio it ends with. */
function recordClip(stream: MediaStream): { stop: () => Promise<Blob> } {
  const recorder = new MediaRecorder(stream)
  const chunks: Blob[] = []
  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  })
  const ended = new Promise<Blob>((resolve) => {
    recorder.addEventListener('stop', () =>
      resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }))
    )
  })
  recorder.start()
  return {
    stop: () => {
      if (recorder.state === 'recording') recorder.stop()
      return ended
    }
  }
}

/** Words of `text` cut where the recognizer had heard `counts[i]` words. */
export function shareWords(text: string, counts: readonly number[]): string[] {
  const words = text.split(/\s+/).filter((word) => word.length > 0)
  const pieces: string[] = []
  let from = 0
  for (const count of counts) {
    const to = Math.min(Math.max(count, from), words.length)
    pieces.push(words.slice(from, to).join(' '))
    from = to
  }
  pieces.push(words.slice(from).join(' '))
  return pieces
}

function countWords(text: string): number {
  return text.split(/\s+/).filter((word) => word.length > 0).length
}

/** Starts listening; the first piece begins at once. */
export async function startSegmentedSpeech(
  options: SegmentedSpeechOptions
): Promise<SegmentedSpeechStart> {
  let runner
  try {
    runner = await prepareDictation(options.lang, options.onPreparing)
  } catch {
    return { ok: false, failure: 'model' }
  }
  if (!runner) return { ok: false, failure: 'unavailable' }

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    return { ok: false, failure: 'denied' }
  }
  const stopLevel = options.onLevel ? followLevel(stream, options.onLevel) : () => undefined
  const release = () => {
    stopLevel()
    for (const track of stream.getTracks()) track.stop()
  }

  if (runner.kind === 'recorded') {
    const { transcribe } = runner
    const clips: Promise<Blob>[] = []
    let current = recordClip(stream)
    return {
      ok: true,
      speech: {
        cut: () => {
          clips.push(current.stop())
          current = recordClip(stream)
        },
        stop: async () => {
          clips.push(current.stop())
          const audio = await Promise.all(clips)
          release()
          const texts: string[] = []
          // One at a time: a model on this device transcribes one clip at once anyway.
          for (const clip of audio) {
            texts.push(clip.size > 0 ? (await transcribe(clip).catch(() => '')).trim() : '')
          }
          return texts
        },
        cancel: () => {
          void current.stop()
          release()
        }
      }
    }
  }

  // The recognizer listens on its own; the stream above only feeds the meter.
  let heard = ''
  const counts: number[] = []
  let ended: ((text: string) => void) | null = null
  const finished = new Promise<string>((resolve) => {
    ended = resolve
  })
  const session = startSpeechDictation(runner.recognizer, options.lang, runner.onDevice, {
    onText: (text) => {
      heard = text
    },
    onEnd: (text) => ended?.(text),
    onError: () => ended?.(heard)
  })
  return {
    ok: true,
    speech: {
      cut: () => counts.push(countWords(heard)),
      stop: async () => {
        session.stop()
        const text = await finished
        release()
        return shareWords(text, counts)
      },
      cancel: () => {
        session.cancel()
        release()
      }
    }
  }
}
