import { computed, type ComputedRef } from 'vue'

import { useRoomView } from '@/app/collab/context'
import { serverAccount } from '@/app/collab/server/account'
import { isServerRoom } from '@/app/collab/server/documents'

/**
 * Whether the active document is open read-only: a Kalka server file this person may only view,
 * by their account's role or because it is shared to view. The server drops what a viewer sends;
 * the editor shows it and keeps its editing controls off. A live room has no access control, so
 * nobody in one is read-only.
 */
export function useDocumentViewOnly(): ComputedRef<boolean> {
  const room = useRoomView()
  return computed(() => {
    const { roomId, serverRole } = room.value
    if (roomId === null || !isServerRoom(roomId)) return false
    return (serverRole ?? serverAccount.value?.user.role) === 'viewer'
  })
}
