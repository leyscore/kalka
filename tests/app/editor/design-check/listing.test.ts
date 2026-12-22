import { describe, expect, test } from 'bun:test'

import type { DesignIssue } from '@/app/editor/design-check/issues'
import { lintListing, safeFixes, type LintListingFacts } from '@/app/editor/design-check/listing'

const CHECKED: LintListingFacts = {
  scope: 'page',
  checked: true,
  waiting: false,
  selected: 0,
  found: 0,
  filtered: false,
  listed: 0
}

describe('what the Lint panel lists', () => {
  test('waits for the first check of the page, whatever is selected', () => {
    expect(lintListing({ ...CHECKED, checked: false })).toBe('checking')
    expect(lintListing({ ...CHECKED, checked: false, scope: 'selection' })).toBe('checking')
  })

  test('asks for a selection before it speaks about one', () => {
    expect(lintListing({ ...CHECKED, scope: 'selection' })).toBe('nothing-selected')
    expect(lintListing({ ...CHECKED, scope: 'selection', selected: 1 })).toBe('clean')
  })

  test('lists what it has while other pages are still being checked', () => {
    expect(lintListing({ ...CHECKED, scope: 'document', waiting: true })).toBe('checking')
    expect(lintListing({ ...CHECKED, scope: 'document', waiting: true, found: 2, listed: 2 })).toBe(
      'issues'
    )
  })

  test('tells a clean page from one whose issues are filtered out', () => {
    expect(lintListing(CHECKED)).toBe('clean')
    expect(lintListing({ ...CHECKED, filtered: true })).toBe('clean')
    expect(lintListing({ ...CHECKED, filtered: true, found: 3 })).toBe('filtered-out')
  })

  test('stays clean while hidden, when new issues wait for the list to catch up', () => {
    expect(lintListing({ ...CHECKED, found: 3 })).toBe('clean')
  })
})

describe('the fixes a rule offers together', () => {
  const fix = { kind: 'set', changes: { cornerRadius: 8 } } as const
  const issue = (nodeId: string, rest: Partial<DesignIssue> = {}): DesignIssue => ({
    id: nodeId,
    ruleId: 'consistent-radius',
    severity: 'info',
    message: '',
    nodeId,
    nodeName: nodeId,
    nodePath: [nodeId],
    pageId: 'page',
    ...rest
  })

  test('leave out issues without a safe fix and layers that are gone', () => {
    const issues = [issue('card', { fix }), issue('gone', { fix }), issue('manual')]
    expect(safeFixes(issues, (id) => id !== 'gone')).toEqual([{ nodeId: 'card', fix }])
  })
})
