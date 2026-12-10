import { describe, expect, test } from 'bun:test'

import { imageAddress, imageFormat, pickSrcsetCandidate } from '@/app/document/io/web/images'

describe('the pictures of a web page opened from its link', () => {
  test('a srcset gives the narrowest candidate wide enough for a sharp import', () => {
    expect(pickSrcsetCandidate('a.jpg 640w, b.jpg 1080w, c.jpg 1920w, d.jpg 3840w')).toBe('c.jpg')
    expect(pickSrcsetCandidate('a.jpg 320w, b.jpg 640w')).toBe('b.jpg')
    expect(pickSrcsetCandidate('a.png 1x, b.png 2x, c.png 3x')).toBe('b.png')
    expect(pickSrcsetCandidate('only.png')).toBe('only.png')
    expect(pickSrcsetCandidate('')).toBeNull()
  })

  test('a candidate whose address holds commas keeps them', () => {
    expect(
      pickSrcsetCandidate(
        'https://a.test/i/w_640,q_80/x.jpg 640w, https://a.test/i/w_2000,q_80/x.jpg 2000w'
      )
    ).toBe('https://a.test/i/w_2000,q_80/x.jpg')
  })

  test('an image is read from its srcset, its src, or the address a lazy loader keeps', () => {
    expect(imageAddress({ src: 'https://a.test/s.png', srcset: 'https://a.test/l.png 2x' })).toBe(
      'https://a.test/l.png'
    )
    expect(imageAddress({ src: 'https://a.test/s.png' })).toBe('https://a.test/s.png')
    expect(
      imageAddress({ src: 'data:image/gif;base64,R0lGOD', lazy: 'https://a.test/real.jpg' })
    ).toBe('https://a.test/real.jpg')
    expect(imageAddress({ src: 'data:image/png;base64,iVBOR' })).toBeNull()
    expect(imageAddress({})).toBeNull()
  })

  test('a format is told by the bytes first, then by the type the site sent', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])
    expect(imageFormat(png, 'text/plain')).toBe('png')
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
    expect(imageFormat(svg, null)).toBe('svg')
    expect(imageFormat(new Uint8Array([1, 2, 3]), 'image/avif')).toBe('avif')
    expect(imageFormat(new Uint8Array([1, 2, 3]), 'text/html')).toBeNull()
  })
})
