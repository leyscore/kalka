import type { Router } from 'vue-router'

import { collaborationMessages } from '@kalka/vue'

import { bindDesktopRoomLinks } from '@/app/collab/room/links'
import { bindDesktopServerLinks } from '@/app/collab/server/links'
import { toast } from '@/app/shell/ui'
import { isTauri } from '@/app/tauri/env'
import { IS_BROWSER } from '@/constants'

import { openFirstScreen, type JoinRoom } from './first-tab'
import { holdForOpenedFiles } from './open-with'
import { followWebLinks, offerServer } from './web-links'

export { openDesign } from './first-tab'

/** Binds one kind of link; one that cannot be bound leaves the others working. */
async function bindLinks(label: string, bind: () => Promise<() => void>): Promise<() => void> {
  try {
    return await bind()
  } catch (error) {
    console.error(`[${label}]`, error)
    return () => undefined
  }
}

/**
 * Starts the window: its first tab at once, then, from the returned function, what it was opened
 * with. Files come first, then the links to rooms and servers, one after the other so each finds
 * the tabs the last one opened. The function it returns stops listening for more.
 */
export function startWindow(router: Router, joinRoom: JoinRoom): () => () => void {
  const start = openFirstScreen(router.currentRoute.value, joinRoom)
  const openFiles = holdForOpenedFiles()

  function openRoom(room: string): void {
    if (!joinRoom(room)) toast.error(collaborationMessages.get().invalidRoomLink)
  }

  return () => {
    const listening: Array<() => void> = []
    let left = false
    const keep = (stop: () => void) => {
      if (left) stop()
      else listening.push(stop)
    }

    async function openAll(): Promise<void> {
      keep(await openFiles())
      keep(await bindLinks('Room link', () => bindDesktopRoomLinks(openRoom)))
      keep(await bindLinks('Server link', () => bindDesktopServerLinks(offerServer)))
      if (IS_BROWSER && !isTauri()) await followWebLinks(router, start)
    }

    void openAll()
    return () => {
      left = true
      for (const stop of listening.splice(0)) stop()
    }
  }
}
