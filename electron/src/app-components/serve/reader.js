// Runs in the page of a component, as it is: no build step turns it into something else. It gives
// back the component as the browser has it, its elements with their own classes and the rules of
// the app's style sheets that apply to them, so the canvas draws and edits the real thing.

/** @typedef {{ html: string, width: number, height: number }} Drawn */

const FRAMES = 2
const LONGEST_WAIT = 4000
/** Text styles an element gets from the page around it. */
const FROM_PAGE = [
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  '-webkit-font-smoothing'
]
/** What a selector asks that no element at rest answers to. */
const PASSING =
  /::?(?:hover|focus(?:-visible|-within)?|active|visited|link|target|before|after|placeholder|selection|marker|file-selector-button|backdrop|first-letter|first-line|autofill|user-(?:in)?valid|-webkit-[\w-]+|-moz-[\w-]+|-ms-[\w-]+)(?:\([^()]*\))?/g

const frame = () =>
  new Promise((resolve) => {
    requestAnimationFrame(resolve)
  })
const pause = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

/** Waits until the component is drawn, with its fonts and pictures. */
async function settled(stage) {
  const start = performance.now()
  while (stage.childNodes.length === 0 && performance.now() - start < 1500) await pause(20)
  for (let count = 0; count < FRAMES; count++) await frame()
  await Promise.race([
    Promise.all([
      document.fonts.ready,
      ...[...document.images].map((image) => image.decode().catch(() => null))
    ]),
    pause(LONGEST_WAIT)
  ])
  for (const animation of document.getAnimations())
    if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish()
}

/** What is as wide as the page it is in, rather than as what it holds. */
const WIDE = /^(?:MAIN|SECTION|HEADER|FOOTER|NAV)$/
const PAGE_WIDTH = '1200px'

/** Gives the component the room it has in the app: a page's for a page, its own for a button. */
function lay(stage, isWide) {
  const width = isWide || WIDE.test(stage.firstElementChild?.tagName ?? '')
  stage.style.width = width ? PAGE_WIDTH : 'max-content'
  stage.style.maxWidth = PAGE_WIDTH
}

/** Whether a rule applies to something drawn, or would while it is hovered, focused and so on. */
function applies(selector, elements) {
  const atRest = selector.replace(PASSING, '').replace(/(^|[\s>+~,(])(?=$|[\s>+~,)])/g, '$1*')
  return elements.some((element) => {
    try {
      return element.matches(atRest)
    } catch {
      return true
    }
  })
}

const isPage = (selector) => /^\s*(?:html|body|#root|#app)\s*$/i.test(selector)

/** The rules of a sheet that count for the elements drawn, as text. */
function rulesFor(rules, elements) {
  let text = ''
  for (const rule of rules) {
    if (rule instanceof CSSImportRule) {
      if (rule.styleSheet) text += rulesFor(readable(rule.styleSheet), elements)
    } else if (rule instanceof CSSStyleRule) {
      if (rule.selectorText.split(',').every(isPage)) continue
      const isRoot = /:root|:host|^\s*html/.test(rule.selectorText)
      if (isRoot || applies(rule.selectorText, elements) || rule.cssRules.length > 0)
        text += `${rule.cssText}\n`
    } else if (rule instanceof CSSFontFaceRule) {
      if (usedFonts(elements).has(family(rule.style.getPropertyValue('font-family'))))
        text += `${rule.cssText}\n`
    } else if (rule.cssRules && !(rule instanceof CSSKeyframesRule)) {
      const inner = rulesFor(rule.cssRules, elements)
      const head = rule.cssText.slice(0, rule.cssText.indexOf('{'))
      if (inner) text += `${head}{\n${inner}}\n`
    } else text += `${rule.cssText}\n`
  }
  return text
}

const family = (name) =>
  name
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase()
let fonts = null
function usedFonts(elements) {
  fonts ??= new Set(
    elements.flatMap((element) => getComputedStyle(element).fontFamily.split(',').map(family))
  )
  return fonts
}

function readable(sheet) {
  try {
    return sheet.cssRules
  } catch {
    return []
  }
}

const asData = async (address) => {
  try {
    const blob = await (await fetch(address)).blob()
    return await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  } catch {
    return address
  }
}

/** The addresses of the app's own files in a style sheet, as the files themselves. */
async function withFiles(css, base) {
  const found = new Set([...css.matchAll(/url\("?([^")]+)"?\)/g)].map(([, address]) => address))
  let text = css
  for (const address of found) {
    if (/^(?:data:|#)/.test(address)) continue
    text = text.replaceAll(address, await asData(new URL(address, base).href))
  }
  return text
}

/** Pictures, and what fields hold, are in the page rather than in its markup. */
async function writeState(stage) {
  await Promise.all(
    [...stage.querySelectorAll('img')].map(async (image) => {
      if (image.currentSrc && !image.currentSrc.startsWith('data:'))
        image.setAttribute('src', await asData(image.currentSrc))
      image.removeAttribute('srcset')
      image.removeAttribute('loading')
    })
  )
  for (const field of stage.querySelectorAll('input,textarea')) {
    if (field instanceof HTMLTextAreaElement) field.textContent = field.value
    else if (field.value && !/^(?:checkbox|radio|file)$/.test(field.type))
      field.setAttribute('value', field.value)
    field.toggleAttribute('checked', field.checked === true)
  }
  for (const use of stage.querySelectorAll('use')) await inlineSymbol(use)
}

/** A drawing kept in a file of its own, which a page without that file cannot show. */
async function inlineSymbol(use) {
  const address = use.getAttribute('href') ?? use.getAttribute('xlink:href')
  if (!address || address.startsWith('#')) return
  const url = new URL(address, location.href)
  const id = decodeURIComponent(url.hash.slice(1))
  const text = await fetch(url).then(
    (answer) => answer.text(),
    () => ''
  )
  const symbol = new DOMParser().parseFromString(text, 'image/svg+xml').getElementById(id)
  if (!symbol) return
  const svg = use.ownerSVGElement
  const box = symbol.getAttribute('viewBox')
  if (box && svg && !svg.hasAttribute('viewBox')) svg.setAttribute('viewBox', box)
  use.replaceWith(...[...symbol.childNodes].map((child) => document.importNode(child, true)))
}

/** The component as HTML and CSS that stand alone, or why it could not be drawn. */
export async function readStage(stage, isPage, failure) {
  await settled(stage)
  lay(stage, isPage)
  if (failure()) return { failed: failure() }
  const elements = [...stage.querySelectorAll('*')]
  const box = stage.getBoundingClientRect()
  if (elements.length === 0 || box.width === 0 || box.height === 0) return { failed: 'nothing' }
  const page = getComputedStyle(document.body)
  const inherited = FROM_PAGE.map((name) => `${name}:${page.getPropertyValue(name)}`).join(';')
  await writeState(stage)
  let css = ''
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets])
    css += await withFiles(rulesFor(readable(sheet), elements), sheet.href ?? location.href)
  const root = `html{font-size:${getComputedStyle(document.documentElement).fontSize}}body{${inherited}}`
  return {
    html: `<style>${root}\n${css}</style>${stage.innerHTML}`,
    width: Math.ceil(box.width),
    height: Math.ceil(box.height)
  }
}
