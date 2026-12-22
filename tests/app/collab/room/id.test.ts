import { expect, test } from 'bun:test'

import { generateRoomId } from '@/app/collab/awareness'
import { parseRoomInput } from '@/app/collab/room/id'

const ROOM = 'abcdefghijklmnopqrstuvwxyz012345'
const LINK = `https://kalka.design/share/${ROOM}`

test.each([
  ROOM,
  `\n ${ROOM}  `,
  LINK,
  `${LINK}/`,
  `${LINK}?test#layers`,
  `localhost/share/${ROOM}#x`
])('%p is the way to a room', (pasted) => {
  expect(parseRoomInput(pasted)).toBe(ROOM)
})

// Any other text would open a room that nobody shared.
test.each([
  '',
  'the design room',
  ROOM.slice(1),
  `${ROOM}0`,
  ROOM.toUpperCase(),
  `${LINK.slice(0, -1)}!`,
  'https://kalka.design/demo'
])('%p is not', (pasted) => {
  expect(parseRoomInput(pasted)).toBeNull()
})

test('a new room has a name no other has, which its link can carry', () => {
  const rooms = Array.from({ length: 50 }, generateRoomId)
  expect(rooms.map(parseRoomInput)).toEqual(rooms)
  expect(new Set(rooms).size).toBe(50)
})
