import { describe, expect, test } from 'bun:test'

import { boxShadows, cornerRadii, gradientOf, splitTopLevel } from '#core/display-list/css'

describe('computed CSS values', () => {
  test('splits at separators outside functions', () => {
    expect(splitTopLevel('rgba(13, 18, 38, 0.08) 0px 4px 16px 0px', ' ')).toEqual([
      'rgba(13, 18, 38, 0.08)',
      '0px',
      '4px',
      '16px',
      '0px'
    ])
    expect(splitTopLevel('linear-gradient(red, blue), url("a,b.png")', ',')).toEqual([
      'linear-gradient(red, blue)',
      'url("a,b.png")'
    ])
  })

  test('splits a background that embeds a large image into its layers', () => {
    const image = `url("data:image/png;base64,${'A'.repeat(8_000_000)}")`
    const layers = splitTopLevel(`linear-gradient(red, blue), ${image}`, ',')
    expect(layers).toHaveLength(2)
    expect(layers[1]).toBe(image)
  })

  test('reads shadows as the browser computes them, color first', () => {
    expect(
      boxShadows('rgba(0, 0, 0, 0.5) 0px 4px 16px 2px, rgb(255, 0, 0) 1px 1px 0px 0px inset')
    ).toEqual([
      { x: 0, y: 4, blur: 16, spread: 2, color: [0, 0, 0, 0.5], inset: false },
      { x: 1, y: 1, blur: 0, spread: 0, color: [1, 0, 0, 1], inset: true }
    ])
    expect(boxShadows('none')).toEqual([])
  })

  test('scales corner radii down together where they would overlap', () => {
    expect(cornerRadii(['50%', '50%', '50%', '50%'], 40, 20)).toEqual([
      20, 10, 20, 10, 20, 10, 20, 10
    ])
    expect(cornerRadii(['30px', '30px', '0px', '0px'], 40, 100)).toEqual([
      20, 20, 20, 20, 0, 0, 0, 0
    ])
    expect(cornerRadii(['0px', '0px', '0px', '0px'], 40, 20)).toBeUndefined()
  })

  test('runs a linear gradient corner to corner at its angle', () => {
    const gradient = gradientOf(
      'linear-gradient(90deg, rgb(255, 0, 0) 0%, rgb(0, 0, 255) 100%)',
      [10, 20, 100, 50]
    )
    expect(gradient).toEqual({
      kind: 'linear',
      from: [10, 45],
      to: [110, 45],
      stops: [
        [0, 1, 0, 0, 1],
        [1, 0, 0, 1, 1]
      ]
    })
    const down = gradientOf(
      'linear-gradient(rgb(255, 0, 0), rgb(0, 255, 0), rgb(0, 0, 255))',
      [0, 0, 10, 40]
    )
    expect(down).toMatchObject({ from: [5, 0], to: [5, 40] })
    expect(down?.stops.map((stop) => stop[0])).toEqual([0, 0.5, 1])
  })

  test('stretches a linear gradient line to stops placed past its ends', () => {
    const gradient = gradientOf(
      'linear-gradient(90deg, rgb(255, 0, 0) -50px, rgb(0, 0, 255) 150px)',
      [0, 0, 100, 10]
    )
    expect(gradient).toMatchObject({ from: [-50, 5], to: [150, 5] })
  })

  test('reads radial and conic gradients', () => {
    expect(
      gradientOf(
        'radial-gradient(50% 50% at 50% 50%, rgb(255, 0, 0) 0%, rgb(0, 0, 255) 100%)',
        [0, 0, 100, 40]
      )
    ).toMatchObject({
      kind: 'radial',
      center: [50, 20],
      radiusX: 50,
      radiusY: 20
    })
    expect(
      gradientOf(
        'conic-gradient(from 90deg at 50% 50%, rgb(255, 0, 0) 0deg, rgb(0, 0, 255) 180deg)',
        [0, 0, 100, 40]
      )
    ).toEqual({
      kind: 'conic',
      center: [50, 20],
      angle: 90,
      stops: [
        [0, 1, 0, 0, 1],
        [0.5, 0, 0, 1, 1]
      ]
    })
  })

  test('refuses gradients it does not draw', () => {
    expect(gradientOf('repeating-linear-gradient(red, blue 10px)', [0, 0, 10, 10])).toBeNull()
    expect(gradientOf('linear-gradient(red, 30%, blue)', [0, 0, 10, 10])).toBeNull()
  })
})
