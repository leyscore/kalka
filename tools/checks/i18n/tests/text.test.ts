import { expect, test } from 'bun:test'

import { mixesScripts, placeholdersIn, readsTheSame } from '../src/text.ts'

test('placeholders are named in a stable order', () => {
  expect(placeholdersIn('移除图片 {name}，尺寸 {width} × {height}')).toEqual([
    'height',
    'name',
    'width'
  ])
  expect(placeholdersIn('{} {1st} { spaced }')).toEqual([])
})

test.each([
  ['画像を表示', false],
  ['画像 {name} を削除', false],
  ['Export', false],
  ['画像 Kalka を表示', true],
  ['APIキーを更新', true],
  ['打开 Figma 文件', true]
])('%s mixes scripts: %p', (message, mixed) => {
  expect(mixesScripts(message)).toBe(mixed)
})

test('spaces and character variants do not make a translation', () => {
  expect(readsTheSame('Export  file ', 'Export file')).toBe(true)
  expect(readsTheSame('100％', '100%')).toBe(true)
  expect(readsTheSame('Export', 'export')).toBe(false)
})
