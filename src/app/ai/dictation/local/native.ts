import { until } from '@vueuse/core'

import { downloadedShare, speechDownload, startSpeechDownload } from '../download'
import type { SpeechDownload, SpeechModelID } from '../system'
import { localSpeech } from './state'

function show(download: SpeechDownload): void {
  localSpeech.status = 'downloading'
  localSpeech.progress = downloadedShare(download)
  localSpeech.totalMB = Math.round(download.total / 1_000_000)
}

/**
 * Downloads `id` for the desktop app's whisper.cpp, for a first dictation in `lang` on a
 * computer that has none, and resolves once it can transcribe. A model already on its way, from
 * the welcome or Settings, is waited for instead.
 */
export async function downloadLocalSpeech(
  id: SpeechModelID,
  lang: string,
  start = startSpeechDownload
): Promise<void> {
  localSpeech.status = 'downloading'
  localSpeech.progress = 0
  localSpeech.totalMB = 0
  try {
    await start(id, lang)
    const ended = await until(speechDownload).toMatch((download) => {
      if (download?.status === 'downloading') show(download)
      return download?.status !== 'downloading'
    })
    if (ended?.status !== 'done') throw new Error('The voice model did not arrive')
    localSpeech.status = 'ready'
    localSpeech.progress = 1
  } catch (error) {
    localSpeech.status = 'failed'
    throw error
  }
}
