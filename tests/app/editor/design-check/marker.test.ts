import { describe, expect, test } from 'bun:test'

import type { DesignIssue } from '@/app/editor/design-check/issues'
import { edgeTowards, summarizeMarker } from '@/app/editor/design-check/marker'

function issue(nodeId: string, severity: DesignIssue['severity']): DesignIssue {
  const id = `${nodeId}:${severity}`
  return {
    id,
    ruleId: 'color-contrast',
    severity,
    message: '',
    nodeId,
    nodeName: nodeId,
    nodePath: [nodeId],
    pageId: 'page'
  }
}

describe('the tooltip of a canvas marker', () => {
  test('puts errors first and leaves out suggestions and other layers', () => {
    const issues = [
      issue('card', 'warning'),
      issue('card', 'info'),
      issue('elsewhere', 'error'),
      issue('title', 'error')
    ]
    const { listed, more } = summarizeMarker({ nodeIds: ['card', 'title'] }, issues)
    expect(listed.map(({ id }) => id)).toEqual(['title:error', 'card:warning'])
    expect(more).toBe(0)
  })

  test('lists four issues and counts the rest', () => {
    const nodeIds = ['a', 'b', 'c', 'd', 'e', 'f']
    const { listed, more } = summarizeMarker(
      { nodeIds },
      nodeIds.map((id) => issue(id, 'error'))
    )
    expect(listed).toHaveLength(4)
    expect(more).toBe(2)
  })

  test('an edge pin points along the stronger axis', () => {
    expect(edgeTowards({ x: -3, y: 1 })).toBe('left')
    expect(edgeTowards({ x: 3, y: -1 })).toBe('right')
    expect(edgeTowards({ x: 1, y: -3 })).toBe('top')
    expect(edgeTowards({ x: -1, y: 3 })).toBe('bottom')
  })
})
