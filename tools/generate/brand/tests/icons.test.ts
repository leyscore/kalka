import { describe, expect, test } from 'bun:test'

import { BRAND, TARGET_NAMES, TARGETS } from '#brand/config'
import { repositoryRoot } from '#brand/generate'
import { drawIcons } from '#brand/icons'
import { icoSizes, iconProblems, maskableProblem } from '#brand/problems'
import sharp from 'sharp'

const icons = await drawIcons(repositoryRoot)

const icon = (name: string): Buffer => {
  const bytes = icons.get(name)
  if (!bytes) throw new Error(`${name} was not drawn`)
  return bytes
}

/** Reads the color of an icon at a point, given as parts of its side. */
async function colorsOf(name: string, side: number) {
  const pixels = await sharp(icon(name)).resize(side, side).ensureAlpha().raw().toBuffer()
  return (x: number, y: number) => {
    const at = (value: number) => Math.min(side - 1, Math.floor(value * side))
    const start = (at(y) * side + at(x)) * 4
    return [pixels.toString('hex', start, start + 3), pixels[start + 3]]
  }
}
const opaque = (color: string) => [color.slice(1).toLowerCase(), 255]

describe('the icons', () => {
  test.each([...TARGET_NAMES])('of %s are sound', async (target) => {
    expect(await iconProblems(icons, target)).toEqual([])
  })

  test('leave the manifest to the app', () => {
    const names = new Set(Object.keys(TARGETS.web.icons))
    expect([...icons.keys()].filter((name) => !names.has(name))).toEqual([])
  })

  test.each([
    ['brand/mark.svg', 256, BRAND.blue],
    ['brand/mark-dark.svg', 256, BRAND.paper],
    ['brand/mark-mono.svg', 256, BRAND.ink],
    ['brand/mark-mono-dark.svg', 256, BRAND.paper],
    ['brand/mark-micro.svg', 16, BRAND.blue],
    ['brand/mark-micro-dark.svg', 16, BRAND.paper]
  ])('%s keeps the K open at %d px', async (name, side, color) => {
    const colorAt = await colorsOf(name, side)
    expect(colorAt(0.15, 0.5)).toEqual(opaque(color))
    expect(colorAt(0.65, 0.08)[1]).toBe(0)
    if (side > 16) expect(colorAt(0.333, 0.5)[1]).toBe(0)
  })

  test.each(['', '-dark'])('brand/mark-mono%s.svg has a single color', async (suffix) => {
    const { data } = await sharp(icon(`brand/mark-mono${suffix}.svg`))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const expected = Buffer.from((suffix ? BRAND.paper : BRAND.ink).slice(1), 'hex')
    const others = new Set<string>()
    for (let start = 0; start < data.length; start += 4) {
      const color = data.subarray(start, start + 3)
      // Edges that overlap can round a channel down.
      const isExpected = color.every((channel, index) => Math.abs(channel - expected[index]) <= 1)
      if (data[start + 3] === 255 && !isExpected) others.add(color.toString('hex'))
    }
    expect([...others]).toEqual([])
  })

  test.each([
    ['brand/app-icon-1024.png', 1024],
    ['brand/favicon-96x96.png', 96],
    ['brand/pwa-192.png', 192],
    ['brand/pwa-512.png', 512]
  ])('%s is a rounded tile that reaches the edges', async (name, side) => {
    const colorAt = await colorsOf(name, side)
    expect(colorAt(0, 0)[1]).toBe(0)
    const edges = [colorAt(0.5, 0), colorAt(0, 0.5), colorAt(1, 0.5), colorAt(0.5, 1)]
    expect(edges).toEqual(edges.map(() => opaque(BRAND.blue)))
    expect(colorAt(0.5, 0.078)).toEqual(opaque(BRAND.blue))
  })

  test('are the same as a vector and as pixels', async () => {
    const pixels = (name: string) => sharp(icon(name)).ensureAlpha().raw().toBuffer()
    expect(await pixels('brand/app-icon.svg')).toEqual(await pixels('brand/app-icon-1024.png'))
    expect(icon('brand/favicon.svg').toString()).toContain('prefers-color-scheme: dark')
  })
})

describe('a problem is found', () => {
  const tile = 'brand/pwa-512.png'

  test.each([
    { name: 'favicon.ico', other: undefined, problem: 'is missing' },
    { name: 'favicon.ico', other: tile, problem: 'no image of 16, 32, 48 px' },
    { name: 'apple-touch-icon.png', other: tile, problem: 'is 512×512 png, not 180×180 png' },
    { name: 'brand/app-icon-1024.png', other: 'brand/mark.svg', problem: 'svg, not 1024×1024 png' },
    { name: 'brand/pwa-maskable-512.png', other: tile, problem: 'must be opaque' }
  ])('when $name $problem', async ({ name, other, problem }) => {
    const wrong = new Map(icons).set(name, other ? icon(other) : Buffer.alloc(0))
    const [found, ...others] = await iconProblems(wrong, 'web')
    expect(found).toContain(`${name} `)
    expect(found).toContain(problem)
    expect(others).toEqual([])
  })

  test('when the touch icon has rounded corners', async () => {
    const rounded = await sharp(icon(tile)).resize(180).png().toBuffer()
    const white = await sharp(icon(tile))
      .resize(180)
      .flatten({ background: '#fff' })
      .png()
      .toBuffer()
    const problems = [rounded, white].map((png) =>
      iconProblems(new Map(icons).set('apple-touch-icon.png', png), 'docs')
    )
    expect(await Promise.all(problems)).toEqual([
      ['apple-touch-icon.png must be opaque'],
      ['apple-touch-icon.png has a corner in #FFFFFF, not in #2F5BEA']
    ])
  })

  test('when a platform would crop the mark', async () => {
    const square = { width: 100, height: 100, channels: 3 as const }
    const blue = await sharp({ create: { ...square, background: BRAND.blue } })
      .png()
      .toBuffer()
    const paper = await sharp({ create: { ...square, background: BRAND.paper } })
      .png()
      .toBuffer()
    expect(await maskableProblem(blue)).toBe('has no mark')
    expect(await maskableProblem(paper)).toContain('safe circle')
  })

  test('when an ICO file points out of itself', () => {
    const ico = icon('favicon.ico')
    expect(icoSizes(ico)?.sort((a, b) => a - b)).toEqual([16, 32, 48])
    const broken = Buffer.from(ico)
    broken.writeUInt32LE(ico.length, 18)
    expect(icoSizes(broken)).toBeUndefined()
    expect(icoSizes(ico.subarray(0, 20))).toBeUndefined()
    expect(icoSizes(Buffer.from('icon'))).toBeUndefined()
  })
})
