import { describe, expect, test } from 'bun:test'

import { addExportSetting, changeExportSetting, removeExportSetting } from '@kalka/vue'

describe('Export settings of a layer', () => {
  test('start with a PNG at 1x, then double the scale of the last file', () => {
    const first = addExportSetting([])
    expect(first).toEqual([{ scale: 1, format: 'png' }])
    expect(addExportSetting([{ scale: 2, format: 'webp' }]).at(-1)).toEqual({
      scale: 4,
      format: 'webp'
    })
  })

  test('change and remove one file without touching the list they were given', () => {
    const settings = addExportSetting(addExportSetting([]))
    const before = structuredClone(settings)
    expect(changeExportSetting(1, { format: 'jpg' })(settings)).toEqual([
      { scale: 1, format: 'png' },
      { scale: 2, format: 'jpg' }
    ])
    expect(removeExportSetting(0)(settings)).toEqual([{ scale: 2, format: 'png' }])
    expect(settings).toEqual(before)
  })
})
