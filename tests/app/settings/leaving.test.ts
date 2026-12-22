import { describe, expect, test } from 'bun:test'

import { ref } from 'vue'

import { createSettingsNavigation } from '@/app/settings/navigation/use'

/** Settings with one editor open, and what happened to it and to the person, in order. */
function withOpenEditor({ dirty = false, busy = false } = {}) {
  const settings = createSettingsNavigation()
  const happened: string[] = []
  const editor = (name: string) => ({
    dirty: ref(dirty),
    busy: ref(busy),
    cancel: () => void happened.push(`cancel ${name}`)
  })
  const first = editor('first')
  return {
    settings,
    happened,
    first,
    close: settings.register(first),
    openAnother: () => settings.register(editor('second')),
    go: (place: string) => settings.request(() => void happened.push(place)),
    seen: () => ({ editing: settings.editing.value, confirming: settings.confirming.value })
  }
}

test('an editor with nothing to lose lets the person go', () => {
  const { go, happened, seen } = withOpenEditor()
  go('home')
  expect(happened).toEqual(['cancel first', 'home'])
  expect(seen()).toEqual({ editing: false, confirming: false })
  go('files')
  expect(happened).toEqual(['cancel first', 'home', 'files'])
})

describe('unsaved changes', () => {
  test('are kept when the person stays', () => {
    const { settings, go, happened, seen } = withOpenEditor({ dirty: true })
    go('home')
    expect(seen()).toEqual({ editing: true, confirming: true })
    settings.keepEditing()
    settings.discard()
    expect(seen()).toEqual({ editing: true, confirming: false })
    expect(happened).toEqual([])
  })

  test('are dropped when the person agrees, who then goes where they last asked to', () => {
    const { settings, go, happened, seen } = withOpenEditor({ dirty: true })
    go('home')
    go('files')
    settings.discard()
    expect(happened).toEqual(['cancel first', 'files'])
    expect(seen()).toEqual({ editing: false, confirming: false })
  })

  test('are not dropped by an answer about an editor closed since', () => {
    const { settings, close, openAnother, go, happened, seen } = withOpenEditor({ dirty: true })
    go('home')
    close()
    openAnother()
    settings.discard()
    expect(happened).toEqual([])
    expect(seen()).toEqual({ editing: true, confirming: false })
  })
})

test('nobody leaves while an editor saves, not even one who agreed to before', () => {
  const { settings, first, go, happened, seen } = withOpenEditor({ dirty: true, busy: true })
  go('home')
  expect(seen().confirming).toBe(false)
  first.busy.value = false
  go('home')
  first.busy.value = true
  settings.discard()
  expect(happened).toEqual([])
})
