import { describe, expect, test } from 'bun:test'

import { deriveRoomStatus, type RoomStatus, type RoomStatusInput } from '@/app/collab/room/status'

const discoveryMs = 12_000
const unreachableMs = 20_000

/** A tab just opened on a room, on a device that has no copy of it. */
const OPENED: RoomStatusInput = {
  ...{ discoveryMs, unreachableMs },
  hasDocument: false,
  savedCopyLoaded: true,
  openFor: 0,
  connectedFor: null,
  peerCount: 0,
  peersWithFile: 0
}
const server = { loaded: false, settling: false, gone: false, signInNeeded: false }
const loaded = { ...server, loaded: true }
const withSharer = { peerCount: 1, peersWithFile: 1 }

type Row = [when: string, room: Partial<RoomStatusInput>, status: RoomStatus]

describe('a live room', () => {
  test.each<Row>([
    [
      'its copy is still being read',
      { savedCopyLoaded: false, connectedFor: 30_000 },
      'connecting'
    ],
    ['nothing answers yet', { openFor: unreachableMs - 1 }, 'connecting'],
    ['nothing answered in time', { openFor: unreachableMs }, 'unreachable'],
    ['it is late but was just reached', { openFor: 30_000, connectedFor: 0 }, 'looking'],
    ['some may still be on their way', { connectedFor: discoveryMs - 1 }, 'looking'],
    ['nobody came', { connectedFor: discoveryMs }, 'waiting'],
    ['only people without the file came', { connectedFor: discoveryMs, peerCount: 2 }, 'waiting'],
    ['someone has the file', { ...withSharer, connectedFor: 0 }, 'receiving'],
    ['the file is long to come', { ...withSharer, connectedFor: 90_000 }, 'receiving'],
    ['the file is open with others', { hasDocument: true, peerCount: 2 }, 'live'],
    ['the file is open from this device', { hasDocument: true }, 'alone']
  ])('when %s', (_, room, status) => {
    expect(deriveRoomStatus({ ...OPENED, ...room })).toBe(status)
  })
})

describe('a document kept on a server', () => {
  test.each<Row>([
    // The server has it, so there is nobody to look for, however long it takes.
    ['it is on its way', { server, connectedFor: 90_000 }, 'connecting'],
    ['the server does not answer', { server, openFor: unreachableMs }, 'unreachable'],
    ['it has nothing in it', { server: loaded, connectedFor: 0 }, 'empty'],
    ['only someone here has it', { server: loaded, ...withSharer }, 'receiving'],
    [
      'a version is being put in',
      { server: { ...loaded, settling: true }, connectedFor: 0 },
      'connecting'
    ],
    ['the person has to sign in', { server: { ...server, signInNeeded: true } }, 'signed-out'],
    ['it is gone', { server: { ...server, gone: true } }, 'missing'],
    [
      'it is deleted while open',
      { server: { ...server, gone: true }, hasDocument: true, peerCount: 1 },
      'missing'
    ]
  ])('when %s', (_, room, status) => {
    expect(deriveRoomStatus({ ...OPENED, ...room })).toBe(status)
  })
})
