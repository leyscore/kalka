import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { until } from '@vueuse/core'

import { SceneGraph } from '@kalka/scene-graph'

import { drawingKeyRequest } from '@/app/editor/drawing-services/ask'
import { drawingKeys } from '@/app/editor/drawing-services/keys'
import { generateDialog } from '@/app/editor/generate/dialog'
import { generate } from '@/app/editor/generate/generate'
import { imageModels } from '@/app/editor/generate/image-models'
import { chosenShape } from '@/app/editor/generate/shapes'
import { svgModels } from '@/app/editor/generate/svg-models'
import { createEditorStore } from '@/app/editor/session'
import { toast } from '@/app/shell/ui'

import { fetchStub } from '#tests/helpers/fetch'

const BOAT = '<svg viewBox="0 0 40 20"><path fill="#f00" d="M0 0H40V20Z"/></svg>'
const PROMPT = 'A paper boat on calm water, flat colors, no outline'
const NAME = 'A paper boat on calm water, flat colors,'
const { prompts } = generateDialog
const said = () => toast.toasts.value.map(({ message }) => message)

let answer: () => Promise<Response> = async () => Response.json({ data: [{ svg: BOAT }] })
let fetching = spyOn(globalThis, 'fetch')
beforeEach(async () => {
  toast.toasts.value = []
  prompts.value = { svg: PROMPT, image: PROMPT }
  svgModels.id.value = 'arrow-2.5'
  answer = async () => Response.json({ data: [{ svg: BOAT }] })
  fetching = spyOn(globalThis, 'fetch').mockImplementation(fetchStub(() => answer()))
  await drawingKeys.set('quiver', 'my-key')
})
afterEach(async () => {
  fetching.mockRestore()
  await drawingKeys.set('quiver', '')
})

function blank() {
  const store = createEditorStore(new SceneGraph())
  // The middle of the view is measured in a page, which there is none of here.
  Object.assign(store, { viewportCanvasCenter: () => ({ x: 0, y: 0 }) })
  return { store, layers: () => store.graph.getChildren(store.state.currentPageId) }
}

test('the drawing becomes layers named after what was asked, in one step', async () => {
  const { store, layers } = blank()
  const whileDrawing: string[][] = []
  answer = async () => {
    whileDrawing.push(said())
    return Response.json({ data: [{ svg: BOAT }] })
  }
  svgModels.id.value = 'arrow-2.5-telos'
  await generate(store, 'svg', PROMPT)
  expect(whileDrawing).toEqual([['Arrow 2.5 Telos is drawing…']])
  expect(said()).toEqual(['SVG added to the canvas.'])
  expect(layers()).toMatchObject([{ type: 'FRAME', name: NAME }])
  expect(prompts.value).toEqual({ svg: '', image: PROMPT })
  store.undoAction()
  expect(layers()).toEqual([])
})

test('the drawing lands in the middle of a view that is moved and zoomed', async () => {
  const { store, layers } = blank()
  Object.assign(store, { viewportCanvasCenter: () => ({ x: 400, y: 300 }) })
  Object.assign(store.state, { panX: -1600, panY: 100, zoom: 0.5 })
  await generate(store, 'svg', PROMPT)
  const [drawing] = layers()
  expect(drawing.x + drawing.width / 2).toBe(4000)
  expect(drawing.y + drawing.height / 2).toBe(400)
})

test('what was asked is kept when it could not be drawn', async () => {
  const { store, layers } = blank()
  answer = async () => Response.json({ message: 'Out of credit' }, { status: 402 })
  await generate(store, 'svg', PROMPT)
  expect(said()).toEqual(['Arrow 2.5 could not draw this: Request refused (402): Out of credit'])
  answer = async () => Response.json({ data: [{ svg: 'Sorry, I cannot draw that' }] })
  await generate(store, 'svg', PROMPT)
  expect(said()).toEqual([expect.stringContaining('not an SVG')])
  expect([layers(), prompts.value.svg]).toEqual([[], PROMPT])
})

test('nothing is sent when the key asked for is not given', async () => {
  await drawingKeys.set('quiver', '')
  const working = generate(blank().store, 'svg', PROMPT)
  const request = await until(drawingKeyRequest).toMatch((asked) => asked !== null)
  expect(request).toMatchObject({ service: 'quiver', reason: 'waiting' })
  request?.done()
  await working
  expect(said()).toEqual([])
  expect(prompts.value.svg).toBe(PROMPT)
  expect(fetching).not.toHaveBeenCalled()
})

test('a saved model or shape that no longer exists gives way to the default', () => {
  svgModels.id.value = 'ideogram-vector'
  expect(svgModels.model.value.name).toBe('Ideogram Vector')
  svgModels.id.value = 'arrow-1'
  expect(svgModels.id.value).toBe('arrow-2.5')
  imageModels.id.value = 'nano-banana-1'
  expect(imageModels.id.value).toBe('nano-banana-3')
  chosenShape.value = '2:1'
  expect(chosenShape.value).toBe('4:3')
})
