import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@kalka/core'
import { SceneGraph } from '@kalka/scene-graph'

const layer = () => new FigmaAPI(new SceneGraph()).createFrame()

describe('notes a plugin leaves on a layer', () => {
  test('are read back by key; an empty one is no note, and a missing one reads as empty', () => {
    const frame = layer()
    frame.setPluginData('tone', 'warm')
    frame.setPluginData('draft', 'yes')
    frame.setPluginData('draft', '')

    expect(frame.getPluginData('tone')).toBe('warm')
    expect(frame.getPluginData('draft')).toBe('')
    expect(frame.getPluginDataKeys()).toEqual(['tone'])
  })

  test('are replaced, not added, when shared under a name', () => {
    const frame = layer()
    frame.setSharedPluginData('tokens', 'accent', 'blue')
    frame.setSharedPluginData('tokens', 'accent', 'navy')
    frame.setSharedPluginData('tokens', 'ground', 'white')
    frame.setSharedPluginData('tokens', 'ground', '')

    expect(frame.getSharedPluginData('tokens', 'accent')).toBe('navy')
    expect(frame.getSharedPluginData('tokens', 'ground')).toBe('')
    expect(frame.getSharedPluginDataKeys('tokens')).toEqual(['accent'])
  })
})

// Shared notes are kept as `name/key`, and private ones under the name `kalka`.
test("private notes and those shared under Kalka's own name never mix", () => {
  const frame = layer()
  frame.setPluginData('direction', 'RTL')
  frame.setPluginData('path/like', 'private')
  frame.setSharedPluginData('kalka', 'theme', 'shared')
  frame.setSharedPluginData('tokens', 'accent', 'navy')

  expect(frame.getPluginDataKeys()).toEqual(['direction', 'path/like'])
  expect(frame.getPluginData('direction')).toBe('RTL')
  expect(frame.getSharedPluginDataKeys('kalka')).toEqual(['theme'])
  expect(frame.getSharedPluginData('kalka', 'theme')).toBe('shared')
  expect(frame.getSharedPluginData('kalka', 'direction')).toBe('')
  expect(frame.getSharedPluginDataKeys('tokens')).toEqual(['accent'])
})
