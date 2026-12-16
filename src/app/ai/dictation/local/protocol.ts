/**
 * Messages between the dictation page and the worker that runs Whisper on the device. Audio goes
 * in as 16 kHz mono samples; text comes back. The model downloads once, then works offline.
 */

/** Whisper base: multilingual, about 80 MB once quantized, quick enough for a few sentences. */
export const LOCAL_SPEECH_MODEL = 'onnx-community/whisper-base'
/** The rate Whisper hears at. */
export const SAMPLE_RATE = 16_000

export type WorkerRequest =
  | { type: 'load'; wasm: { wasm: string; mjs: string } }
  | { type: 'transcribe'; id: number; audio: Float32Array; language: string | null }

export type WorkerReply =
  /** Bytes fetched so far over all of the model's files, while it downloads. */
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; device: 'webgpu' | 'wasm' }
  | { type: 'load-failed'; message: string }
  | { type: 'text'; id: number; text: string }
  | { type: 'transcribe-failed'; id: number; message: string }

/** Whisper's name for a language, from a tag such as `fr-FR`; null lets it detect the language. */
export function whisperLanguage(tag: string): string | null {
  const code = tag.toLowerCase().split(/[-_]/)[0]
  return code && /^[a-z]{2,3}$/.test(code) ? code : null
}
