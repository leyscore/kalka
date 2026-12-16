import { describe, expect, test } from 'bun:test'

import {
  inStar,
  menuLines,
  readStatus,
  starPixels,
  statusTooltip,
  type AgentStatus
} from '../src/handlers/agent-status/model'

const menu = { open: 'Show Kalka', float: 'Keep on top', unfloat: 'Hide', stop: 'Stop' }

function status(overrides: Partial<AgentStatus> = {}): AgentStatus {
  return {
    title: 'Building',
    detail: 'Features',
    clock: '1:24',
    tokens: '12.4K tokens',
    sections: '2 of 5 sections',
    remaining: 'About 2 min left',
    short: '2/5  1:24',
    fraction: 0.4,
    soon: false,
    menu,
    ...overrides
  }
}

describe('agent status from the page', () => {
  test('keeps what is shown and drops the rest', () => {
    const read = readStatus({ ...status(), script: 'alert(1)' })
    expect(read).toEqual(status())
  })

  test('clamps the share of sections built and cuts long words', () => {
    const read = readStatus({ ...status(), fraction: 3, clock: 'x'.repeat(500) })
    expect(read?.fraction).toBe(1)
    expect(read?.clock).toHaveLength(40)
  })

  test('reads a status without sections, and nothing from what is not one', () => {
    expect(readStatus({ ...status(), fraction: null, sections: '' })?.fraction).toBeNull()
    expect(readStatus('Building')).toBeNull()
    expect(readStatus(null)).toBeNull()
  })
})

describe('agent status in the menu bar', () => {
  test('the tooltip and menu say what the agent is on, without middle dots', () => {
    const tooltip = statusTooltip(status())
    expect(tooltip).toBe(
      'Kalka\nBuilding: Features\n2 of 5 sections, About 2 min left\n1:24   12.4K tokens'
    )
    expect(tooltip).not.toContain('·')
    expect(menuLines(status({ detail: '', sections: '', remaining: '', tokens: '' }))).toEqual([
      'Building',
      '1:24'
    ])
  })

  test('the icon is a star: full at its heart, empty in its corners', () => {
    expect(inStar(0, 0)).toBe(true)
    expect(inStar(0.9, 0.9)).toBe(false)
    const size = 16
    const pixels = starPixels(size, true)
    const alpha = (x: number, y: number) => pixels[(y * size + x) * 4 + 3]
    expect(alpha(8, 8)).toBe(255)
    expect(alpha(0, 0)).toBe(0)
    expect(alpha(15, 15)).toBe(0)
  })
})
