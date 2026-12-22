import { expect, test } from 'bun:test'

import { speechDownload } from '@/app/ai/dictation/download'
import { downloadLocalSpeech } from '@/app/ai/dictation/local/native'
import { localSpeech } from '@/app/ai/dictation/local/state'
import type { SpeechDownload } from '@/app/ai/dictation/system'

const arriving: SpeechDownload = {
  id: 'whisper-base',
  received: 15_000_000,
  total: 60_000_000,
  status: 'downloading'
}

/** A first dictation whose model is a quarter of the way here. */
function firstDictation(): Promise<void> {
  return downloadLocalSpeech('whisper-base', 'fr-FR', async () => {
    speechDownload.value = arriving
  })
}

test('a first dictation follows its model’s download, and is ready once it arrived', async () => {
  const ready = firstDictation()
  await Bun.sleep(0)
  expect(localSpeech).toMatchObject({ status: 'downloading', progress: 0.25, totalMB: 60 })
  speechDownload.value = { ...arriving, received: arriving.total, status: 'done' }
  await ready
  expect(localSpeech.status).toBe('ready')
})

test('a download that fails says so, and the next dictation tries again', async () => {
  const failing = firstDictation()
  await Bun.sleep(0)
  speechDownload.value = { ...arriving, status: 'failed' }
  await expect(failing).rejects.toThrow()
  expect(localSpeech.status).toBe('failed')
  const again = firstDictation()
  await Bun.sleep(0)
  speechDownload.value = { ...arriving, status: 'done' }
  await again
  expect(localSpeech.status).toBe('ready')
})
