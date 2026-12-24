import { CanvasHelper } from '#tests/helpers/canvas'
import { expect, test } from '#tests/helpers/chat/fixture'
import {
  PLACEMENT_SCENES,
  setPlacementScene,
  type PlacementScene
} from '#tests/helpers/chat/placement-scene'

/** The draft and the layers it becomes are held to the same picture. */
for (const scene of Object.keys(PLACEMENT_SCENES) as PlacementScene[]) {
  test(`a draft looks as it will once drawn: ${scene}`, async ({ artboard, draw, page }) => {
    const canvas = new CanvasHelper(page)
    const expectPicture = async () => {
      await canvas.waitForRender()
      const picture = await canvas.screenshotCanvasRegion(640, 400)
      expect(picture).toMatchSnapshot(`jsx-placement-${scene}.png`)
    }
    const proposal = await setPlacementScene(page, scene)
    const before = await artboard.everything()

    const drawing = await draw({ ...proposal, holdAfter: ['/>'] })
    expect(await artboard.everything()).toEqual(before)
    await expectPicture()

    await drawing.commit()
    await expect.poll(() => artboard.preview()).toBe('')
    // What marks the agent's work and the selection is not part of the drawing.
    const store = await artboard.store()
    await store.evaluate(async (editor) => {
      const path = '/src/app/presence/finished.ts'
      const { clearFinishedWork } = await import(path)
      clearFinishedWork(editor)
      editor.clearSelection()
      for (const renderer of editor.canvasRenderers) renderer.aiClearAll()
      editor.requestRepaint()
    })
    await expectPicture()

    await artboard.undo()
    expect(await artboard.everything()).toEqual(before)
  })
}
