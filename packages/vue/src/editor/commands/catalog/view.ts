import { commandSpecs } from '#vue/editor/commands/spec'

export const viewCommands = commandSpecs({
  'view.zoom100': {
    label: 'zoomTo100',
    shortcut: 'SHIFT+0',
    bindings: ['MOD+0', 'SHIFT+0'],
    run: ({ editor }) => editor.zoomTo100()
  },
  'view.zoomFit': {
    label: 'zoomToFit',
    shortcut: 'SHIFT+1',
    bindings: ['MOD+1', 'SHIFT+1'],
    run: ({ editor }) => editor.zoomToFit({ animate: true })
  },
  // As in Figma, a small selection fills the view too: there is no limit at 100%.
  'view.zoomSelection': {
    label: 'zoomToSelection',
    needs: 'canZoomToSelection',
    shortcut: 'SHIFT+2',
    bindings: ['MOD+2', 'SHIFT+2'],
    run: ({ editor }) => editor.zoomToSelection(Number.POSITIVE_INFINITY, { animate: true })
  }
})
