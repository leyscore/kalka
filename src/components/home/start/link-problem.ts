import type { useI18n } from '@kalka/vue'

import {
  RemoteFileNotPageError,
  RemoteFileStatusError,
  RemoteFileUnreachableError
} from '@/app/shell/menu/files'
import { IS_TAURI } from '@/constants'

type WelcomeWords = ReturnType<typeof useI18n>['welcome']['value']

/** Why a link did not open, in words: the browser's own network error is "Failed to fetch". */
export function linkProblem(failure: unknown, words: WelcomeWords): string | null {
  if (failure instanceof RemoteFileNotPageError) return words.openURLNotPage
  if (failure instanceof RemoteFileStatusError)
    return words.openURLStatus({ status: String(failure.status) })
  if (failure instanceof RemoteFileUnreachableError) {
    // The desktop app reads any page, so there the site itself is silent; the web app knows that
    // only when its page reader found it so.
    const silent = IS_TAURI || failure.reachable === false
    return silent ? words.openURLNotReached : words.openURLUnreachable
  }
  return null
}
