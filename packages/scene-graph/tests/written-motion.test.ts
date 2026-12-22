import { describe, expect, test } from 'bun:test'

import { pageMoves } from '@kalka/scene-graph'

const DRIFT = '@keyframes drift { to { left: 9px } }'

describe('whether a page moves by itself', () => {
  test.each([
    ['a rule plays its keyframes', `<style>${DRIFT} p { animation: drift 1s }</style><p>a</p>`],
    ['an element does', `<style>${DRIFT}</style><p style="animation-name:drift">a</p>`],
    ['the Prototype tab animates it', '<p style="animation: kalka-appear 600ms both">a</p>'],
    ['a drawing animates itself', '<svg><rect><animate attributeName="x"/></rect></svg>'],
    ['a clip starts by itself', '<video src="a.mp4" muted autoplay></video>']
  ])('yes when %s', (_when, html) => {
    expect(pageMoves({ html })).toBe(true)
  })

  test.each([
    ['nothing plays its keyframes', `<style>${DRIFT}</style><p>a</p>`],
    ['the pointer starts it', `<style>${DRIFT} a:hover { animation: drift 1s }</style><a>a</a>`],
    ['it names keyframes it has not', '<p style="animation: spin 1s">a</p>'],
    ['a clip waits for a click', '<video src="a.mp4" controls></video><p>autoplay</p>'],
    ['it only speaks of it', '<p>Animation: @keyframes</p>']
  ])('no when %s', (_when, html) => {
    expect(pageMoves({ html })).toBe(false)
  })
})
