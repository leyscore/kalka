import { expect, mock, test } from 'bun:test'

import { invalidateAllPictures, invalidateNodePicture } from '#core/canvas/renderer/state'
import { TextPreparationCache } from '#core/canvas/text/preparation-cache'

import { asRenderer } from './helpers'

function deletable() {
  return { delete: mock() }
}

test('full picture invalidation deletes every cached picture', () => {
  const nodePicture = deletable()
  const subtreePicture = deletable()
  const textPreparationCache = new TextPreparationCache()
  textPreparationCache.clear = mock()
  const renderer = asRenderer({
    textPreparationCache,
    nodePictureCache: new Map([['node', nodePicture]]),
    nodePictureCacheGenerations: new Map([['node', 1]]),
    nodePictureCacheDependencies: new Map([['node', []]]),
    subtreePictureCache: new Map([['subtree', { picture: subtreePicture }]]),
    subtreePictureCachePageId: 'page',
    subtreePictureCacheSceneVersion: 1,
    subtreePictureCachePositionPreviewVersion: 1,
    subtreePictureCacheFontGeneration: 1
  })

  invalidateAllPictures(renderer)

  expect(textPreparationCache.clear).toHaveBeenCalledTimes(1)
  expect(nodePicture.delete).toHaveBeenCalledTimes(1)
  expect(subtreePicture.delete).toHaveBeenCalledTimes(1)
})

test('node picture invalidation removes pictures that depend on a changed child', () => {
  const parentPicture = deletable()
  const childPicture = deletable()
  const textPreparationCache = new TextPreparationCache()
  textPreparationCache.deleteNode = mock()
  const renderer = asRenderer({
    textPreparationCache,
    nodePictureCache: new Map([
      ['parent', parentPicture],
      ['child', childPicture]
    ]),
    nodePictureCacheGenerations: new Map([
      ['parent', 1],
      ['child', 1]
    ]),
    nodePictureCacheDependencies: new Map([
      ['parent', ['child']],
      ['child', []]
    ]),
    subtreePictureCache: new Map()
  })

  invalidateNodePicture(renderer, 'child')

  expect(textPreparationCache.deleteNode).toHaveBeenCalledWith('child', {
    keepShaping: false
  })
  expect(parentPicture.delete).toHaveBeenCalledTimes(1)
  expect(childPicture.delete).toHaveBeenCalledTimes(1)
  expect(renderer.nodePictureCache.size).toBe(0)

  invalidateNodePicture(renderer, 'child', ['width', 'height', 'x'])
  expect(textPreparationCache.deleteNode).toHaveBeenLastCalledWith('child', {
    keepShaping: true
  })
  invalidateNodePicture(renderer, 'child', ['width', 'text'])
  expect(textPreparationCache.deleteNode).toHaveBeenLastCalledWith('child', {
    keepShaping: false
  })
})
