import { describe, expect, test } from 'bun:test'

import { fontFile, fvarTable, nameTable } from '#core-tests/helpers/sfnt'

import {
  describeFontFile,
  isVariableFont,
  namedInstanceVariations
} from '#core/text/font/variation'
import { FontManager } from '#core/text/fonts'

const STYLES: Array<[name: string, width: number, weight: number]> = [
  ['Condensed Medium', 60, 540],
  ['Regular', 100, 400],
  ['Medium', 100, 510],
  ['Semibold', 100, 590],
  ['Bold Italic', 100, 700]
]

/** The tables of a font with the axes and named styles SF Pro has. */
const NAMES = nameTable(Object.fromEntries(STYLES.map(([name], index) => [256 + index, name])))
const AXES = fvarTable(
  [
    { tag: 'wdth', min: 30, max: 150 },
    { tag: 'wght', min: 1, max: 1000 }
  ],
  STYLES.map(([, width, weight]) => [width, weight])
)
const SF_PRO_LIKE = fontFile(AXES, NAMES)

const at = (width: number, weight: number) => [
  { axis: 'wdth', value: width },
  { axis: 'wght', value: weight }
]

/** A table with a number of two bytes written over. */
function patched([tag, bytes]: typeof AXES, offset: number, value: number): typeof AXES {
  return [tag, bytes.with(offset, value >> 8).with(offset + 1, value & 0xff)]
}

describe('the axes a style of a variable font is at', () => {
  test('are those of its named style, however it is spelled', () => {
    expect(namedInstanceVariations(SF_PRO_LIKE, 'Medium')).toEqual(at(100, 510))
    expect(namedInstanceVariations(SF_PRO_LIKE, 'Bold Italic')).toEqual(at(100, 700))
    expect(namedInstanceVariations(SF_PRO_LIKE, 'SemiBold')).toEqual(at(100, 590))
  })

  test('are its weight, as far as the font goes, when no style has its name', () => {
    expect(namedInstanceVariations(SF_PRO_LIKE, 'Black')).toEqual([{ axis: 'wght', value: 900 }])
    const narrow = fontFile(fvarTable([{ tag: 'wght', min: 300, max: 600 }]))
    expect(namedInstanceVariations(narrow, 'Bold')).toEqual([{ axis: 'wght', value: 600 }])
    const unweighted = fontFile(fvarTable([{ tag: 'opsz', min: 8, max: 144 }]))
    expect(namedInstanceVariations(unweighted, 'Bold')).toEqual([])
  })

  test('are none for a static font', () => {
    expect(namedInstanceVariations(fontFile(NAMES), 'Medium')).toBeNull()
    expect(isVariableFont(fontFile(NAMES))).toBe(false)
    expect(isVariableFont(SF_PRO_LIKE)).toBe(true)
  })

  test('are read from the face loaded for the style', () => {
    const manager = new FontManager()
    manager.markLoaded('SF Pro', 'Medium', SF_PRO_LIKE)
    expect(manager.namedInstanceVariations('SF Pro', 'Medium')).toEqual(at(100, 510))
    expect(manager.namedInstanceVariations('SF Pro', 'Bold')).toBeNull()
  })
})

describe('a damaged font', () => {
  test('is a static one when nothing of it can be read', () => {
    for (const size of [0, 8, 12]) expect(isVariableFont(new ArrayBuffer(size))).toBe(false)
    expect(isVariableFont(SF_PRO_LIKE.slice(0, 60))).toBe(false)
  })

  test('loses only the names that point outside it', () => {
    const FIRST_NAME_OFFSET = 6 + 10
    const font = fontFile(AXES, patched(NAMES, FIRST_NAME_OFFSET, 0xfff0))
    expect(namedInstanceVariations(font, 'Condensed Medium')).toEqual([
      { axis: 'wght', value: 400 }
    ])
    expect(namedInstanceVariations(font, 'Medium')).toEqual(at(100, 510))
  })

  test('has no axes when its table of them is cut short or too small', () => {
    const cut = fontFile(['fvar', AXES[1].slice(0, 10)], NAMES)
    expect(namedInstanceVariations(cut, 'Medium')).toBeNull()
    const AXIS_SIZE_OFFSET = 10
    const small = fontFile(patched(AXES, AXIS_SIZE_OFFSET, 8), NAMES)
    expect(namedInstanceVariations(small, 'Medium')).toBeNull()
  })
})

describe('what a font file says of itself', () => {
  test('is its typographic family first, with its weight and slant', () => {
    const file = fontFile(
      nameTable({ 1: 'Acme Light', 2: 'Italic', 16: 'Acme', 17: 'Light Italic' })
    )
    expect(describeFontFile(file)).toEqual({ family: 'Acme', weight: '300', style: 'italic' })
  })

  test('is a range of weights for a variable font', () => {
    const file = fontFile(
      fvarTable([{ tag: 'wght', min: 100, max: 900 }]),
      nameTable({ 1: 'Acme' })
    )
    expect(describeFontFile(file)).toEqual({ family: 'Acme', weight: '100 900', style: 'normal' })
  })

  test('is nothing without a family', () => {
    expect(describeFontFile(fontFile(AXES))).toBeNull()
    expect(describeFontFile(new ArrayBuffer(4))).toBeNull()
  })
})
