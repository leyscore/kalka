import { computed, ref, shallowRef, type Ref } from 'vue'

import { speechDownload, startSpeechDownload } from '@/app/ai/dictation/download'
import { computerSpeech, type ComputerSpeech, type SpeechModelID } from '@/app/ai/dictation/system'
import { IS_TAURI } from '@/constants'

/**
 * What the welcome's voice step offers, from what this computer already has: macOS's own model,
 * a model another dictation app installed, or a choice of three to download. In the browser the
 * chat dictates with its own small model, so there is nothing to choose.
 */
export type WelcomeVoice =
  | { kind: 'looking' }
  | { kind: 'system'; installed: boolean }
  | { kind: 'installed'; app: string; model: string }
  | { kind: 'choose'; models: SpeechModelID[] }
  | { kind: 'web' }

export function welcomeVoice(status: ComputerSpeech | null, desktop = IS_TAURI): WelcomeVoice {
  if (!desktop) return { kind: 'web' }
  if (!status) return { kind: 'looking' }
  if (status.system.available) return { kind: 'system', installed: status.system.installed }
  if (status.installed) return { kind: 'installed', ...status.installed }
  if (status.catalog.length > 0) return { kind: 'choose', models: status.catalog }
  return { kind: 'web' }
}

/** The voice step's state for the person's language, and the download it can start. */
export function useWelcomeVoice(language: Ref<string>) {
  const status = shallowRef<ComputerSpeech | null>(null)
  const chosen = ref<SpeechModelID | null>(null)

  async function look(): Promise<void> {
    status.value = await computerSpeech(language.value)
    chosen.value ??= status.value.catalog[0] ?? null
  }

  const voice = computed(() => welcomeVoice(status.value))

  function download(): Promise<void> {
    const id = chosen.value
    return id ? startSpeechDownload(id, language.value) : Promise.resolve()
  }

  return { voice, chosen, look, download, progress: speechDownload }
}
