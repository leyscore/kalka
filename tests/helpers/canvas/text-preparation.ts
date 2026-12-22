import type { Page } from '@playwright/test'

/** Counts the paragraphs that the canvas shapes, and how often it asks if a font has come. */
export function probeParagraphBuilds(page: Page) {
  return page.evaluateHandle(() => {
    const renderers = window.kalka?.getStore?.().canvasRenderers ?? []
    if (renderers.length === 0) throw new Error('Nothing draws the canvas')
    const counts = { builds: 0, readiness: 0 }

    const builders = new Set(renderers.map(({ ck }) => ck.ParagraphBuilder))
    const builderResets = [...builders].map((builder) => {
      const make = builder.MakeFromFontProvider
      builder.MakeFromFontProvider = (...style) => {
        counts.builds += 1
        return make.apply(builder, style)
      }
      return () => Object.assign(builder, { MakeFromFontProvider: make })
    })
    const rendererResets = renderers.map((renderer) => {
      const ask = renderer.nodeFontReadiness
      renderer.nodeFontReadiness = (layer) => {
        counts.readiness += 1
        return ask.call(renderer, layer)
      }
      return () => Object.assign(renderer, { nodeFontReadiness: ask })
    })

    return {
      count: () => counts.builds,
      readiness: () => counts.readiness,
      restore: () => [...builderResets, ...rendererResets].forEach((reset) => reset())
    }
  })
}
