import { describe, expect, test } from 'bun:test'

import { computed, ref } from 'vue'

import type { EditorCommandId } from '@kalka/vue'

import { buildCanvasContextMenu } from '#vue/editor/menu-model/canvas'
import type { CanvasMenuOptions } from '#vue/editor/menu-model/canvas'
import type { MenuActionNode } from '#vue/editor/menu-model/types'

function selection(overrides: Partial<CanvasMenuOptions['selection']> = {}) {
  return {
    hasSelection: ref(true),
    selectedCount: ref(1),
    isGroup: ref(false),
    isComponent: ref(false),
    isInstance: ref(false),
    isIcon: ref(false),
    canCreateComponentSet: ref(false),
    canCreateSlot: ref(false),
    ...overrides
  } as CanvasMenuOptions['selection']
}

function options(overrides: Partial<CanvasMenuOptions> = {}): CanvasMenuOptions {
  return {
    commandMenuItem(id: EditorCommandId) {
      return { id, label: id }
    },
    otherPages: [],
    moveSelectionToPage: (pageId: string) => pageId,
    selection: selection(),
    t: { moveToPage: 'Move to page', arrangeAndMask: 'Arrange and mask' },
    ...overrides
  } as CanvasMenuOptions
}

function itemIds(menu: ReturnType<typeof buildCanvasContextMenu>) {
  return menu.map((item) => (item.separator ? '---' : (item.id ?? item.label)))
}

describe('buildCanvasContextMenu', () => {
  test('offers rows and columns for a table', () => {
    const action = (label: string) => ({
      id: label,
      kind: 'after' as const,
      label,
      disabled: label === 'Delete row',
      run: () => undefined
    })
    const table = {
      rows: [action('Add row'), action('Delete row')],
      columns: [action('Add column')],
      column: null,
      edit: () => undefined
    }
    const t = { moveToPage: 'Move to page', arrangeAndMask: 'Arrange and mask', table: 'Table' }
    const entry = buildCanvasContextMenu(options({ table, t })).find(
      (item): item is MenuActionNode => !item.separator && item.label === 'Table'
    )
    expect(entry?.sub?.map((item) => (item.separator ? '---' : item.label))).toEqual([
      'Add row',
      'Delete row',
      '---',
      'Add column'
    ])
  })

  test('keeps the default selection menu in semantic groups', () => {
    expect(itemIds(buildCanvasContextMenu(options()))).toEqual([
      'selection.duplicate',
      'selection.delete',
      '---',
      'selection.createComponent',
      'selection.wrapInAutoLayout',
      'selection.group',
      'Arrange and mask',
      '---',
      'selection.toggleVisibility',
      'selection.toggleLock'
    ])
  })

  test('folds framing, masks, stacking order, flips and conversions into one submenu', () => {
    const arrange = buildCanvasContextMenu(options()).find(
      (item): item is MenuActionNode => !item.separator && item.label === 'Arrange and mask'
    )
    expect(itemIds(arrange?.sub ?? [])).toEqual([
      'selection.frameSelection',
      'selection.toggleMask',
      '---',
      'selection.bringToFront',
      'selection.bringForward',
      'selection.sendBackward',
      'selection.sendToBack',
      '---',
      'selection.flipHorizontal',
      'selection.flipVertical',
      '---',
      'selection.flatten',
      'selection.outlineText',
      'selection.outlineStroke'
    ])
  })

  test('shows instance actions only for instances', () => {
    expect(
      itemIds(
        buildCanvasContextMenu(
          options({ selection: selection({ isInstance: computed(() => true) }) })
        )
      )
    ).toContain('selection.detachInstance')
  })

  test('offers Create slot for layers of a main component', () => {
    const ids = itemIds(
      buildCanvasContextMenu(
        options({ selection: selection({ canCreateSlot: computed(() => true) }) })
      )
    )
    expect(ids).toContain('selection.createSlot')
    expect(itemIds(buildCanvasContextMenu(options()))).not.toContain('selection.createSlot')
  })

  test('does not emit empty leading or repeated separators', () => {
    const ids = itemIds(buildCanvasContextMenu(options({ otherPages: [] })))
    expect(ids[0]).not.toBe('---')
    expect(ids.at(-1)).not.toBe('---')
    expect(ids.join(',')).not.toContain('---,---')
  })
})
