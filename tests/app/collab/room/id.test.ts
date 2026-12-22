import { describe, expect, test } from 'bun:test'

import { generateRoomId } from '@/app/collab/awareness'
import { parseRoomInput } from '@/app/collab/room/id'

const ROOM = 'abcdefghijklmnopqrstuvwxyz012345'

describe('room links and IDs', () => {
  test('reads the room ID from a bare ID or a share link, whatever surrounds it', () => {
    for (const input of [
      ROOM,
      `  ${ROOM}  `,
      `https://kalka.design/share/${ROOM}`,
      `https://kalka.design/share/${ROOM}/`,
      `https://kalka.design/share/${ROOM}?test#layers`,
      `kalka.localhost/share/${ROOM}#x`
    ]) {
      expect(parseRoomInput(input)).toBe(ROOM)
    }
  })

  test('a new room gets an ID of its own that its link can carry', () => {
    const rooms = Array.from({ length: 50 }, generateRoomId)
    expect(rooms.map(parseRoomInput)).toEqual(rooms)
    expect(new Set(rooms).size).toBe(rooms.length)
  })

  test('refuses text that is not a room ID, so it never joins a room nobody shared', () => {
    for (const input of [
      '',
      'e2e-collaboration-room',
      ROOM.slice(1),
      `${ROOM}0`,
      ROOM.toUpperCase(),
      `https://kalka.design/share/${ROOM.slice(0, 31)}!`,
      `https://kalka.design/demo`
    ]) {
      expect(parseRoomInput(input)).toBeNull()
    }
  })
})
