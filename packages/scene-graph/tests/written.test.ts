import { describe, expect, test } from 'bun:test'

import { SceneGraph, writtenMarkup, writtenSource, writtenWindowHeight } from '@kalka/scene-graph'

describe('written HTML', () => {
  test('is shown with an id on each element and a window of a fixed height', () => {
    const shown = writtenMarkup({ html: '<main style="height:100vh"><p>One</p></main>' }, 1000)
    expect(shown).toContain('900px')
    expect(shown?.match(/data-kalka-element="\d+"/g)).toHaveLength(2)
  })

  test('has the window of a phone on an artboard that narrow', () => {
    expect(writtenWindowHeight(390)).toBe(844)
    expect(writtenWindowHeight(1440)).toBe(900)
  })

  test('is read once', () => {
    const written = { html: '<p>One</p>' }
    expect(writtenSource(written)).toBe(writtenSource(written))
  })

  test('follows a copy of its artboard, and is absent from other layers', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const artboard = graph.createNode('FRAME', page, { written: { html: '<p>One</p>' } })
    const text = graph.createNode('TEXT', artboard.id, { writtenElement: 1 })
    expect(graph.createNode('FRAME', page).written).toBeNull()

    const copy = graph.cloneTree(artboard.id, page)
    expect(copy?.written).toEqual({ html: '<p>One</p>' })
    expect(graph.getChildren(copy?.id ?? '')[0].writtenElement).toBe(text.writtenElement)
  })
})
