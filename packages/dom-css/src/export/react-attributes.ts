import { camelCase, upperFirst } from 'es-toolkit/string'

import { es, type SyntaxNode } from '@kalka/emit'

import { parseStyleDeclarations, type StyleReading } from '../import/declarations'

/** The attributes React names after the DOM property rather than the attribute. */
const REACT_NAMES = new Map([
  ['class', 'className'],
  ['for', 'htmlFor'],
  ['xlink:href', 'xlinkHref']
])

/** The attributes of HTML that are several words, which React writes in camel case. */
const CAMEL = new Map(
  (
    'accessKey allowFullScreen autoCapitalize autoComplete autoFocus autoPlay cellPadding ' +
    'cellSpacing charSet colSpan contentEditable controlsList crossOrigin dateTime ' +
    'disablePictureInPicture disableRemotePlayback encType enterKeyHint fetchPriority ' +
    'formAction formEncType formMethod formNoValidate formTarget frameBorder hrefLang ' +
    'imageSizes imageSrcSet inputMode itemProp itemScope itemType marginHeight marginWidth maxLength minLength ' +
    'noModule noValidate playsInline popoverTarget popoverTargetAction readOnly referrerPolicy rowSpan ' +
    'spellCheck srcDoc srcLang srcSet tabIndex useMap'
  )
    .split(' ')
    .map((name) => [name.toLowerCase(), name])
)

/** What a control starts with, which React only leaves to the reader under another name. */
export function startingName(tag: string, name: string): string {
  if (name === 'checked') return 'defaultChecked'
  return name === 'value' && ['input', 'textarea', 'select'].includes(tag) ? 'defaultValue' : name
}

/** A CSS property as React names it, where a browser's own prefix starts with a capital. */
function styleName(property: string): string {
  if (property.startsWith('--')) return property
  const name = camelCase(property)
  return /^-(?!ms-)/.test(property) ? upperFirst(name) : name
}

/** The CSS of a `style` attribute as the object React takes. */
export function styleObject(css: string, options?: StyleReading): SyntaxNode {
  const said = Object.entries(parseStyleDeclarations(css, options))
  return es.object(said.map(([name, value]) => [styleName(name), es.string(value)]))
}

/** An attribute as React spells it: `fill-rule` in camel case, but not data and ARIA ones. */
export const reactName = (name: string) =>
  REACT_NAMES.get(name) ??
  CAMEL.get(name) ??
  (/^(data|aria)-/.test(name)
    ? name
    : name.replaceAll(/[-:]([a-z])/g, (_, letter: string) => letter.toUpperCase()))
