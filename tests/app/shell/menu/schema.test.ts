import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { localeSetting } from '@kalka/vue'

import { menuItems } from '@/app/shell/menu/item'
import { APP_MENU_ITEMS, APP_MENU_SCHEMA } from '@/app/shell/menu/schema'
import {
  appMenuAccelerator,
  appMenuShortcut,
  shortcutTokenToAccelerator,
  shortcutTokenToTinykeys
} from '@/app/shell/menu/shortcut'
import { openDesignFileBatch } from '@/app/shell/open-files/batch'
import { toast } from '@/app/shell/ui'

const items = [...APP_MENU_ITEMS.values()]

describe('the menus', () => {
  test('have one item for each id', () => {
    const all = APP_MENU_SCHEMA.flatMap((group) => menuItems(group.items))
    expect(items).toHaveLength(all.length)
  })

  test("leave a command's key to the command", () => {
    expect(items.filter(({ command, shortcut }) => command && shortcut)).toEqual([])
  })

  test('offer what is done to a selection', () => {
    const commands = items.map(({ command }) => command)
    const expected = [
      'frameSelection',
      'toggleMask',
      'toggleVisibility',
      'toggleLock',
      'flipHorizontal',
      'flipVertical',
      'createInstance',
      'goToMainComponent',
      'moveToPage'
    ] as const
    for (const name of expected) expect(commands).toContain(`selection.${name}`)
  })

  // These work on Home too, where there is no editor to take them.
  test('leave to the window what does not need a document', () => {
    const byWindow = items.filter(({ handler }) => handler === 'shell').map(({ id }) => id)
    const toggles = ['snap-geometry', 'snap-objects', 'snap-pixel-grid', 'keep-tool-selected']
    expect(byWindow.sort()).toEqual(
      [
        ...toggles,
        'theme-light',
        'theme-dark',
        'theme-auto',
        'open-storage-workspace',
        'view-design-issues',
        'rename-duplicated-layers',
        'nudge-amount',
        'settings',
        'documentation'
      ].sort()
    )
  })

  test.each([
    ['File', 'open-storage-workspace', undefined],
    ['File', 'open-recent', 'native'],
    // Its list of pages is drawn by the app, which a native menu could not follow.
    ['Object', 'selection.moveToPage', 'browser']
  ])('%s has %s, shown in %p', (label, id, target) => {
    const menu = APP_MENU_SCHEMA.find((group) => group.label === label)
    const found = menuItems(menu?.items ?? []).filter((item) => item.id.startsWith(id))
    expect(found.map((item) => [item.id, item.target])).toEqual([[id, target]])
  })
})

test.each([
  ['MOD+SHIFT+S', '$mod+Shift+S', 'CmdOrCtrl+Shift+S'],
  ['ALT+Delete', 'Alt+Delete', 'Alt+Delete'],
  ['CTRL+ALT+T', 'CTRL+Alt+T', 'Ctrl+Alt+T'],
  ['⌫', 'Backspace', 'Backspace'],
  ['↩', 'Enter', 'Enter'],
  [undefined, undefined, undefined]
])('the key %p is listened to as %p, and shown natively as %p', (token, listened, native) => {
  expect(shortcutTokenToTinykeys(token)).toBe(listened)
  expect(shortcutTokenToAccelerator(token)).toBe(native)
})

test.each([
  ['save-as', 'MOD+SHIFT+S', 'CmdOrCtrl+Shift+S'],
  ['selection.createComponent', 'MOD+ALT+K', 'CmdOrCtrl+Alt+K'],
  ['selection.delete', '⌫', 'Backspace'],
  ['no-such-item', undefined, undefined]
])('the item %s has the key %p, its own or its command’s', (id, token, native) => {
  expect(appMenuShortcut(id)).toBe(token)
  expect(appMenuAccelerator(id)).toBe(native)
})

describe('opening several files', () => {
  function clearToasts() {
    for (const { id } of toast.toasts.value) toast.remove(id)
  }
  beforeEach(() => {
    clearToasts()
    localeSetting.set('en')
  })
  afterEach(() => {
    clearToasts()
    localeSetting.set(undefined)
  })

  test('goes one by one, past the one that fails, and says which it was', async () => {
    const log = spyOn(console, 'error').mockImplementation(() => undefined)
    const steps: string[] = []
    const files = ['a.fig', 'b.fig', 'c.pen'].map((name) => ({ name }))
    await openDesignFileBatch(
      files,
      ({ name }) => name,
      async ({ name }) => {
        steps.push(`open ${name}`)
        await Bun.sleep(1)
        if (name === 'b.fig') throw new Error('Not a design')
        steps.push(`opened ${name}`)
      }
    )
    log.mockRestore()
    expect(steps).toEqual([
      'open a.fig',
      'opened a.fig',
      'open b.fig',
      'open c.pen',
      'opened c.pen'
    ])
    expect(toast.toasts.value.map(({ variant, message }) => [variant, message])).toEqual([
      ['error', 'Could not open “b.fig”: Not a design']
    ])
  })
})
