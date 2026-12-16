import mjsURL from '#onnx-wasm/ort-wasm-simd-threaded.asyncify.mjs?url'
import wasmURL from '#onnx-wasm/ort-wasm-simd-threaded.asyncify.wasm?url'

import { SAMPLE_RATE, type WorkerReply, type WorkerRequest } from './protocol'
import { downloaded, localSpeech } from './state'

/** A download that brings nothing for this long has stalled, as behind a proxy that holds it. */
const STALL_MS = 20_000

let worker: Worker | null = null
let ready: Promise<void> | null = null
let nextID = 0
const pending = new Map<
  number,
  { resolve: (text: string) => void; reject: (error: Error) => void }
>()

function send(message: WorkerRequest, transfer: Transferable[] = []): void {
  worker?.postMessage(message, transfer)
}

/**
 * Loads the model, downloading it the first time, and resolves once it can transcribe. Calls
 * after the first share the same load.
 */
export function prepareLocalSpeech(): Promise<void> {
  if (ready) return ready
  localSpeech.status = downloaded.value ? 'loading' : 'downloading'
  localSpeech.progress = 0
  ready = new Promise<void>((resolve, reject) => {
    let stall: ReturnType<typeof setTimeout> | undefined
    const fail = (reason: string) => {
      clearTimeout(stall)
      localSpeech.status = 'failed'
      ready = null
      worker?.terminate()
      worker = null
      reject(new Error(reason))
    }
    const watch = () => {
      clearTimeout(stall)
      stall = setTimeout(() => fail('The voice model stopped downloading'), STALL_MS)
    }
    watch()
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.addEventListener('message', (event: MessageEvent<WorkerReply>) => {
      const message = event.data
      switch (message.type) {
        case 'progress':
          watch()
          if (message.total > 0) {
            localSpeech.progress = message.loaded / message.total
            localSpeech.totalMB = Math.round(message.total / 1_000_000)
          }
          break
        case 'ready':
          clearTimeout(stall)
          downloaded.value = true
          localSpeech.status = 'ready'
          localSpeech.progress = 1
          resolve()
          break
        case 'load-failed':
          fail(message.message)
          break
        case 'text':
          pending.get(message.id)?.resolve(message.text)
          pending.delete(message.id)
          break
        case 'transcribe-failed':
          pending.get(message.id)?.reject(new Error(message.message))
          pending.delete(message.id)
          break
      }
    })
    send({
      type: 'load',
      wasm: { wasm: new URL(wasmURL, location.href).href, mjs: new URL(mjsURL, location.href).href }
    })
  })
  return ready
}

/** Speech as Whisper hears it: one channel at 16 kHz. */
export async function decodeSpeech(audio: Blob): Promise<Float32Array> {
  const context = new AudioContext({ sampleRate: SAMPLE_RATE })
  try {
    const buffer = await context.decodeAudioData(await audio.arrayBuffer())
    if (buffer.numberOfChannels === 1) return buffer.getChannelData(0)
    const mixed = new Float32Array(buffer.length)
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel)
      for (let index = 0; index < samples.length; index++) {
        mixed[index] += samples[index] / buffer.numberOfChannels
      }
    }
    return mixed
  } finally {
    void context.close()
  }
}

/** Transcribes a recording on this device; the audio never leaves it. */
export async function transcribeLocally(audio: Blob, language: string | null): Promise<string> {
  await prepareLocalSpeech()
  const samples = await decodeSpeech(audio)
  const id = ++nextID
  return new Promise<string>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    send({ type: 'transcribe', id, audio: samples, language }, [samples.buffer])
  })
}
