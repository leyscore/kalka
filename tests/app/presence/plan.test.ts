import { describe, expect, test } from 'bun:test'

import { planGhosts, planHeight } from '@/app/presence/plan'

const start = { x: 2000, y: 100, width: 1440, height: 900 }
const plan = [
  { name: 'Hero', height: 700 },
  { name: 'Roasts', height: 500 },
  { name: 'Footer', height: 200 }
]

describe('section plan outlines', () => {
  test('stack where the page will be before the agent wrote anything', () => {
    const ghosts = planGhosts({ id: 'a', plan }, start)
    expect(ghosts.map(({ name, y, height }) => ({ name, y, height }))).toEqual([
      { name: 'Hero', y: 100, height: 700 },
      { name: 'Roasts', y: 800, height: 500 },
      { name: 'Footer', y: 1300, height: 200 }
    ])
    expect(ghosts.every((ghost) => ghost.x === 2000 && ghost.width === 1440)).toBe(true)
    expect(planHeight({ plan })).toBe(1400)
  })

  test('never invent a structure for an agent that announced none', () => {
    const ghosts = planGhosts({ id: 'a' }, start)
    // One outline the size of its page, with no name and no sections.
    expect(ghosts).toHaveLength(1)
    expect(ghosts.at(0)).toMatchObject({ name: '', ...start })
  })
})
