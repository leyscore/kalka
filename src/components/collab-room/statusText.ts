import type { useCollaborationMessages } from '@kalka/vue'

import type { RoomStatus } from '@/app/collab/room/status'

type Messages = ReturnType<typeof useCollaborationMessages>['value']

/**
 * How a room is doing, in one line. A document on a server (`server`, its name) is saved as it
 * changes, so alone there it says where the file is rather than that others may still come.
 */
export function roomStatusText(
  messages: Messages,
  status: RoomStatus,
  peerCount: number,
  server: string | null = null
): string {
  if (status === 'live') {
    const count = peerCount + 1
    return server === null
      ? messages.statusLive({ count })
      : messages.serverStatusLive({ count, server })
  }
  const lines: Record<Exclude<RoomStatus, 'live'>, string> = {
    alone: server === null ? messages.statusAlone : messages.serverRoomSaved({ server }),
    connecting: messages.joiningTitle,
    looking: messages.joiningTitle,
    receiving: messages.joiningTitle,
    'signed-out': messages.joiningTitle,
    waiting: messages.waitingTitle,
    unreachable: messages.unreachableTitle,
    missing: messages.serverMissingTitle,
    empty: messages.serverEmptyTitle
  }
  return lines[status]
}
