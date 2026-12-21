import * as v from 'valibot'

import { ROOM_ID_CHARS, ROOM_ID_LENGTH } from '@/constants'

const roomIdSchema = v.pipe(
  v.string(),
  v.length(ROOM_ID_LENGTH),
  v.regex(new RegExp(`^[${ROOM_ID_CHARS}]+$`))
)

export function isRoomId(value: string): boolean {
  return v.is(roomIdSchema, value)
}

/**
 * The room in what someone pasted: its id, or a share link with whatever follows the id in it.
 * Null for anything else, so a link typed wrong says so instead of opening another room.
 */
export function parseRoomInput(text: string): string | null {
  const linked = text.trim().split('/share/').at(-1) ?? ''
  const [path = ''] = linked.split(/[?#]/, 1)
  const roomId = path.replace(/\/+$/, '')
  return isRoomId(roomId) ? roomId : null
}
