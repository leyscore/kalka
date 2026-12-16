import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'

import { LOCAL_SPEECH_MODEL, type WorkerReply, type WorkerRequest } from './protocol'

// The model comes from the Hugging Face Hub once and stays in the browser cache after that.
env.allowLocalModels = false
env.useBrowserCache = true

let recognizer: Promise<AutomaticSpeechRecognitionPipeline> | null = null
const files = new Map<string, { loaded: number; total: number }>()

async function hasWebGPU(): Promise<boolean> {
  if (!('gpu' in navigator)) return false
  try {
    return (await navigator.gpu.requestAdapter()) !== null
  } catch {
    return false
  }
}

async function load(wasm: {
  wasm: string
  mjs: string
}): Promise<AutomaticSpeechRecognitionPipeline> {
  const runtime = env.backends.onnx.wasm
  if (runtime) runtime.wasmPaths = wasm
  const device = (await hasWebGPU()) ? 'webgpu' : 'wasm'
  const asr = await pipeline('automatic-speech-recognition', LOCAL_SPEECH_MODEL, {
    device,
    // On the GPU the encoder keeps full precision, which Whisper needs to stay accurate.
    dtype: device === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
    progress_callback: (event) => {
      if (event.status !== 'progress') return
      files.set(event.file, { loaded: event.loaded, total: event.total })
      let loaded = 0
      let total = 0
      for (const file of files.values()) {
        loaded += file.loaded
        total += file.total
      }
      postMessage({ type: 'progress', loaded, total } satisfies WorkerReply)
    }
  })
  postMessage({ type: 'ready', device } satisfies WorkerReply)
  return asr
}

addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const request = event.data
  if (request.type === 'load') {
    recognizer ??= load(request.wasm)
    recognizer.catch((error: unknown) => {
      recognizer = null
      postMessage({
        type: 'load-failed',
        message: error instanceof Error ? error.message : String(error)
      } satisfies WorkerReply)
    })
    return
  }
  const { id, audio, language } = request
  void (async () => {
    try {
      if (!recognizer) throw new Error('The speech model is not loaded')
      const asr = await recognizer
      const output = await asr(audio, {
        ...(language ? { language } : {}),
        task: 'transcribe',
        chunk_length_s: 30,
        stride_length_s: 5
      })
      const text = (Array.isArray(output) ? output.map((part) => part.text).join(' ') : output.text)
        .replace(/\s+/g, ' ')
        .trim()
      postMessage({ type: 'text', id, text } satisfies WorkerReply)
    } catch (error) {
      postMessage({
        type: 'transcribe-failed',
        id,
        message: error instanceof Error ? error.message : String(error)
      } satisfies WorkerReply)
    }
  })()
})
