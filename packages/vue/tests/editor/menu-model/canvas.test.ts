import { describe, expect, test } from 'bun:test'

import { mapValues } from 'es-toolkit/object'
import { ref } from 'vue'

import type { EditorCommandId } from '@kalka/vue'

import { buildCanvasContextMenu } from '#vue/editor/menu-model/canvas'
import type { CanvasMenuOptions } from '#vue/editor/menu-model/canvas'
import type { MenuEntry } from '#vue/editor/menu-model/types'

type CanvasSelection = CanvasMenuOptions['selection']

interface MenuSelection {
  /** What is true of the selection, by the name it has there. */
  is?: Partial<Record<'isIcon' | 'isInstance' | 'canCreateSlot', boolean>>
  selectedCount?: number
  /** The main component of the selected instance was deleted. */
  missingMain?: boolean
  /** The table the layer is a cell of. */
  table?: CanvasMenuOptions['table']
}

/** The canvas menu for a selection. Each entry is named by the command it runs. */
function menu({ is = {}, selectedCount = 1, missingMain = false, table = null }: MenuSelection) {
  const flags = { hasSelection: true, isInstance: false, isIcon: false }
  const others = { isGroup: false, isComponent: false }
  const allowed = { canCreateComponentSet: false, canCreateSlot: false }
  const selection = mapValues({ ...flags, ...others, ...allowed, ...is }, (on) => ref(on))
  const isOff = (id: EditorCommandId) => id === 'selection.restoreMainComponent' && !missingMain
  return buildCanvasContextMenu({
    selection: {
      ...selection,
      selectedCount: ref(selectedCount)
    } as CanvasSelection,
    commandMenuItem: (id: EditorCommandId) => ({
      id,
      label: id,
      disabled: isOff(id)
    }),
    otherPages: [],
    moveSelectionToPage: (pageId: string) => pageId,
    table,
    t: { moveToPage: 'Move to page', arrangeAndMask: 'Arrange', table: 'Table' }
  })
}

function menuIds(selection: MenuSelection) {
  return menu(selection).flatMap((item) => (item.separator ? [] : [item.id]))
}

describe('canvas menu for icons', () => {
  test('offers Detach icon only for icons', () => {
    expect(menuIds({ is: { isIcon: true } })).toContain('selection.detachIcon')
    expect(menuIds({})).not.toContain('selection.detachIcon')
  })
})

describe('canvas menu for components and instances', () => {
  test('offers Create multiple components for several layers', () => {
    expect(menuIds({ selectedCount: 2 })).toContain('selection.createMultipleComponents')
    expect(menuIds({})).not.toContain('selection.createMultipleComponents')
  })

  test('offers the instance commands, or Restore main component once the main is gone', () => {
    const linked = menuIds({ is: { isInstance: true } })
    expect(linked).toContain('selection.pushChangesToMainComponent')
    expect(linked).toContain('selection.resetAllChanges')
    expect(linked).not.toContain('selection.restoreMainComponent')
    const orphan = menuIds({ is: { isInstance: true }, missingMain: true })
    expect(orphan).toContain('selection.restoreMainComponent')
    expect(orphan).not.toContain('selection.goToMainComponent')
  })
})

describe('the canvas menu of one layer', () => {
  /** A menu in short: its commands without `selection.`, by group, and its submenus by name. */
  const outline = (entries: MenuEntry[]): string =>
    entries
      .map((item) => {
        if (item.separator) return '|'
        return item.sub
          ? `${item.label}(${outline(item.sub)})`
          : (item.id ?? '').replace('selection.', '')
      })
      .join(' ')

  test('has what is used every day first, and the rest in one submenu', () => {
    expect(outline(menu({}))).toBe(
      [
        'duplicate delete',
        'createComponent wrapInAutoLayout group ' +
          'Arrange(frameSelection toggleMask | bringToFront bringForward sendBackward sendToBack' +
          ' | flipHorizontal flipVertical | flatten outlineText outlineStroke)',
        'toggleVisibility toggleLock'
      ].join(' | ')
    )
  })

  test('has the rows and columns of a table in a submenu', () => {
    const action = (id: string) => ({
      id,
      kind: 'after' as const,
      label: id,
      disabled: false,
      run: () => undefined
    })
    const table = {
      rows: [action('row-below'), action('row-delete')],
      columns: [action('column-after')],
      column: null,
      edit: () => undefined
    }
    const tables = (entries: MenuEntry[]) =>
      entries.flatMap((item) => (!item.separator && item.label === 'Table' ? [item.sub] : []))
    const [rows] = tables(menu({ table }))
    const names = rows?.map((item) => (item.separator ? '|' : item.label))
    expect(names).toEqual(['row-below', 'row-delete', '|', 'column-after'])
    expect(tables(menu({}))).toEqual([])
  })

  test('offers a slot in a main component only', () => {
    expect(menuIds({ is: { canCreateSlot: true } })).toContain('selection.createSlot')
    expect(menuIds({})).not.toContain('selection.createSlot')
  })
})
