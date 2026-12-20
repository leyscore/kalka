import { useIntervalFn } from '@vueuse/core'
import { reactive } from 'vue'

/** How many recent loudness readings a waveform draws, newest last. */
export const LEVEL_HISTORY = 28
/** How often a reading is taken while the microphone records. */
const SAMPLE_MS = 60

/**
 * How loud the microphone is while a recording dictation listens, for a field to draw as a
 * waveform. Engines that listen through the browser's recognizer expose no stream: `metered`
 * stays false and the field draws its idle wave instead.
 */
export const dictationLevel = reactive({
  metered: false,
  levels: Array.from({ length: LEVEL_HISTORY }, () => 0)
})

function reset(): void {
  dictationLevel.metered = false
  dictationLevel.levels = Array.from({ length: LEVEL_HISTORY }, () => 0)
}

/** Measures the stream's loudness until the returned function is called. */
export function meterStream(stream: MediaStream): () => void {
  let context: AudioContext
  try {
    context = new AudioContext()
  } catch {
    return () => undefined
  }
  const analyser = context.createAnalyser()
  analyser.fftSize = 512
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Uint8Array(analyser.fftSize)
  reset()
  dictationLevel.metered = true
  const timer = useIntervalFn(() => {
    analyser.getByteTimeDomainData(samples)
    let sum = 0
    for (const sample of samples) {
      const centred = (sample - 128) / 128
      sum += centred * centred
    }
    // Speech sits low on this scale: a gentle curve keeps quiet words visible.
    const level = Math.min(1, Math.sqrt(Math.sqrt(sum / samples.length)) * 1.6)
    dictationLevel.levels = [...dictationLevel.levels.slice(1), level]
  }, SAMPLE_MS)
  return () => {
    timer.pause()
    void context.close().catch(() => undefined)
    reset()
  }
}
