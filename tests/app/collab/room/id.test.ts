import { expect, test } from 'bun:test'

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
