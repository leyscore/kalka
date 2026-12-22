import { expect, test } from 'bun:test'

import { SpeechKeyError, transcribeWithService } from '@/app/ai/dictation/services/transcribe'

const audio = new Blob(['sound'], { type: 'audio/webm;codecs=opus' })

/** Answers every request the same way and keeps the last one. */
function service(status: number, body: string) {
  const asked: Request[] = []
  return {
    asked,
    send: async (input: RequestInfo | URL, init?: RequestInit) => {
      asked.push(new Request(input, init))
      return new Response(body, { status })
    }
  }
}

test('sends the recording to ElevenLabs with the key, the language and the format', async () => {
  const { asked, send } = service(200, '{"text":" Bonjour "}')
  expect(await transcribeWithService('elevenlabs', audio, 'fr-FR', 'secret', send)).toBe('Bonjour')
  expect(asked[0]?.url).toBe('https://api.elevenlabs.io/v1/speech-to-text')
  expect(asked[0]?.headers.get('xi-api-key')).toBe('secret')
  const form = await asked[0]?.formData()
  expect(form?.get('model_id')).toBe('scribe_v2')
  expect(form?.get('language_code')).toBe('fr')
  expect(form?.get('file')).toMatchObject({ name: 'dictation.webm' })
})

test('sends the recording to Groq as OpenAI would take it', async () => {
  const { asked, send } = service(200, '{"text":"Hello"}')
  expect(await transcribeWithService('groq', audio, 'en-US', 'secret', send)).toBe('Hello')
  expect(asked[0]?.headers.get('authorization')).toBe('Bearer secret')
  const form = await asked[0]?.formData()
  expect(form?.get('model')).toBe('whisper-large-v3-turbo')
  expect(form?.get('language')).toBe('en')
})

test('tells a refused key from any other failure', async () => {
  const refused = transcribeWithService('groq', audio, 'en', 'old', service(401, '{}').send)
  await expect(refused).rejects.toBeInstanceOf(SpeechKeyError)
  const down = transcribeWithService('groq', audio, 'en', 'good', service(503, '').send)
  await expect(down).rejects.toThrow('groq answered 503')
})
