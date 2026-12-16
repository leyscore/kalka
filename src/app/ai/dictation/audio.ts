import { SAMPLE_RATE } from './local/protocol'

/** Speech as the speech models hear it: one channel at 16 kHz. */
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
