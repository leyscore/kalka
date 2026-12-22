import { params } from '@nanostores/i18n'

export const code = {
  source: 'Code source',
  sourceDesignJSX: 'Design JSX',
  sourceTailwindJSX: 'Tailwind JSX',
  sourceHTMLCSS: 'HTML/CSS',
  editorDesignLabel: 'Design JSX',
  editorHTMLCSSLabel: 'HTML and CSS',
  updating: 'Updating…',
  updatedLive: 'Updated live',
  previewFailed: 'Preview failed',
  generatedReadOnly: 'Generated, read only',
  reset: 'Reset',
  copyJSXReference: 'Copy how to refer to this JSX prop',
  jsxUpToDate: 'Up to date',
  canvasChangedExpression: params(
    'On the canvas this is now {value}. Your expression was left alone.'
  ),
  canvasChangedOrder: 'These layers are in another order on the canvas. Your code was left alone.',
  noSelection: 'The code of a layer shows once you select it',
  noSelectionDesignJSX: 'You can also write Design JSX here to draw new layers on the page.',
  noSelectionTailwindJSX: 'What you select is turned into Tailwind JSX.',
  noSelectionHTMLCSS: 'HTML and CSS are generated for the selected layers.',
  writeJSX: 'Write JSX'
} as const
