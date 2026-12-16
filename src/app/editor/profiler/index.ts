export function createProfilerActions() {
  function activeCanvas() {
    return (
      document.querySelector<HTMLCanvasElement>(
        '[data-active-pane="true"] [data-test-id="canvas-element"]'
      ) ?? document.querySelector<HTMLCanvasElement>('[data-test-id="canvas-element"]')
    )
  }

  function viewportScreenCenter() {
    const canvas = activeCanvas()
    if (canvas) {
      const rect = canvas.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    }
    return { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  }

  function viewportCanvasCenter() {
    const canvas = activeCanvas()
    if (canvas) {
      const rect = canvas.getBoundingClientRect()
      return { x: rect.width / 2, y: rect.height / 2 }
    }
    return { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  }

  return { viewportScreenCenter, viewportCanvasCenter }
}
