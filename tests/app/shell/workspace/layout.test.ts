import { describe, expect, test } from 'bun:test'

import { FLOATING_PANEL_MIN, parseWorkspaceLayout } from '@/app/shell/workspace/layout'

describe('workspace layout', () => {
  test('reads nothing stored as the default layout', () => {
    const layout = parseWorkspaceLayout(undefined)
    expect(layout.toolbar).toBe('bottom')
    expect(layout.left).toBe('docked')
    expect(layout.right).toBe('docked')
    expect(layout.islands).toBe(false)
  })

  test('keeps valid fields and defaults the rest', () => {
    const layout = parseWorkspaceLayout({
      toolbar: 'left',
      left: 'floating',
      right: 'sideways',
      leftBox: { x: 40, y: 60, width: 300, height: 400 },
      rightBox: { x: 0, y: 0, width: 10, height: 10 },
      islands: 'yes'
    })
    expect(layout.toolbar).toBe('left')
    expect(layout.left).toBe('floating')
    expect(layout.right).toBe('docked')
    expect(layout.leftBox).toEqual({ x: 40, y: 60, width: 300, height: 400 })
    expect(layout.rightBox.width).toBeGreaterThanOrEqual(FLOATING_PANEL_MIN.width)
    expect(layout.islands).toBe(false)
  })
})
