import { afterEach, describe, expect, mock, test } from 'bun:test'

import { localeSetting } from '@kalka/vue'

import { openDocuments } from '@/app/shell/menu/files'
import { toast } from '@/app/shell/ui'

afterEach(() => {
  toast.toasts.value = []
  localeSetting.set(undefined)
})

/** Documents of these names, all opened by `openItem`. */
function pending(names: string[], openItem: (name: string) => Promise<void>) {
  return names.map((name) => ({ name, open: () => openItem(name) }))
}

describe('openDocuments', () => {
  test('opens selected files sequentially in selection order', async () => {
    const opened: string[] = []
    const openItem = mock(async (name: string) => {
      opened.push(name)
    })

    await openDocuments(pending(['first.fig', 'second.pen'], openItem))

    expect(opened).toEqual(['first.fig', 'second.pen'])
    expect(openItem).toHaveBeenCalledTimes(2)
  })

  test('reports one failed file and continues opening later selections', async () => {
    localeSetting.set('en')
    const opened: string[] = []
    const openItem = mock(async (name: string) => {
      opened.push(name)
      if (name === 'broken.fig') throw new Error('Invalid FIG container')
    })

    await expect(
      openDocuments(pending(['first.fig', 'broken.fig', 'last.pen'], openItem))
    ).resolves.toBeUndefined()

    expect(opened).toEqual(['first.fig', 'broken.fig', 'last.pen'])
    expect(toast.toasts.value).toHaveLength(1)
    expect(toast.toasts.value[0]).toMatchObject({
      message: 'Could not open “broken.fig”: Invalid FIG container',
      variant: 'error'
    })
  })
})
