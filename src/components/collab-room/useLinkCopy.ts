import { useClipboard } from '@vueuse/core'

import { useNotificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

/** Puts a link on the clipboard and says so; `copied` holds long enough for a button to show it. */
export function useLinkCopy() {
  const { copy, copied } = useClipboard({ copiedDuring: 2000 })
  const notifications = useNotificationMessages()
  return {
    copied,
    copyLink: (link: string, note: string = notifications.value.linkCopied): void => {
      void copy(link)
      toast.info(note)
    }
  }
}
