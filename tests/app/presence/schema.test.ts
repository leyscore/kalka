import { describe, expect, test } from 'bun:test'

import { MAX_AGENTS_PER_PEER, MAX_NAME_LENGTH, MAX_OUTLINE, parsePeer } from '@/app/presence/schema'

const user = { name: 'Ana', color: { r: 1, g: 0, b: 0, a: 1 }, avatar: 'c0ffee12' }
const cursor = { x: 1, y: 2, pageId: '0:1' }
const box = { x: 0, y: 10, width: 120, height: 40 }
const agent = { id: 'a1', name: 'Fern', kind: 'chat', status: 'editing', cursor, outline: [box] }
const many = <T>(count: number, value: T) => Array.from({ length: count }, () => value)

test('a person is read with all they share', () => {
  expect(parsePeer(7, { user, cursor, agents: [agent], treeFormat: 2, hasFile: true })).toEqual({
    clientId: 7,
    name: 'Ana',
    color: user.color,
    avatarSeed: 'c0ffee12',
    cursor,
    agents: [agent],
    treeFormat: 2,
    hasFile: true
  } as never)
})

test.each([undefined, null, 'Ana', {}, { cursor }, { user: 'Ana' }])(
  'nobody is there when they do not say who: %p',
  (state) => {
    expect(parsePeer(7, state)).toBeNull()
  }
)

describe('what is malformed, or too much, is left out, and the rest kept', () => {
  test.each([
    ['cursor', { ...cursor, x: Number.NaN }],
    ['cursor', { x: 1, y: 2 }],
    ['selection', 'everything'],
    ['treeFormat', 'two'],
    ['treeFormat', 0]
  ])('%s: %p', (field, value) => {
    const peer = parsePeer(7, { user, cursor, treeFormat: 2, agents: [agent], [field]: value })
    expect(peer).toMatchObject({ name: 'Ana', agents: [{ name: 'Fern' }], [field]: undefined })
  })

  test.each([
    ['a color', { color: 'red' }, 'Ana'],
    ['a picture', { avatar: 42 }, 'Ana'],
    ['a name', { name: 42 }, 'Anonymous'],
    ['a long name', { name: 'x'.repeat(MAX_NAME_LENGTH + 1) }, 'Anonymous']
  ])('%s of the person', (_, broken, name) => {
    const peer = parsePeer(7, { user: { ...user, ...broken } })
    // Without a color of their own, they get one that is theirs all the same.
    expect(peer).toMatchObject({ name, color: { a: 1 } })
  })

  test('an agent, but not those beside it', () => {
    const agents = [{ ...agent, kind: 'spy' }, 42, agent]
    expect(parsePeer(7, { user, agents })?.agents.map(({ id }) => id)).toEqual(['a1'])
  })

  test('agents by the dozen', () => {
    const agentsOf = (count: number) => parsePeer(7, { user, agents: many(count, agent) })?.agents
    expect(agentsOf(MAX_AGENTS_PER_PEER)).toHaveLength(MAX_AGENTS_PER_PEER)
    expect(agentsOf(MAX_AGENTS_PER_PEER + 1)).toEqual([])
  })

  test.each([
    ['a size below nothing', [{ ...box, width: -5 }]],
    ['more than fit', many(MAX_OUTLINE + 1, box)]
  ])('what an agent is drawing, with %s', (_, outline) => {
    const peer = parsePeer(7, { user, agents: [{ ...agent, outline }] })
    expect(peer?.agents).toMatchObject([{ name: 'Fern', outline: undefined }])
  })
})
