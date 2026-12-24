// The inspector drawn over the page: the hovered element's box with its margin and padding,
// its name and size, a panel with its type, colors and layout (a summary of the page while
// nothing is hovered), the path to it, and, once clicked, a bar to copy it. The panel floats
// where it is dragged or docks along the right edge. Everything lives in a shadow root, so the page's styles never
// reach it and it never changes the page.
import { KEYS } from '../keys'
import {
  BREAKPOINTS,
  captureAtWidths,
  isBreakpointKey,
  type BreakpointKey,
  type Emulate
} from './breakpoints'
import { captureElement, type Capture, type CaptureFormat } from './capture'
import type { ReadFiles } from './data-url'
import { describe, elementLabel, parentBox } from './describe'
import { icon, ICONS, make } from './dom'
import { withFiles } from './files'
import { readHiddenSheets } from './hidden-sheets'
import { oneAtATime } from './one-at-a-time'
import { addOwnFonts, type OwnFonts } from './own-fonts'
import { Panel, type PanelLayout } from './panel'
import { section, swatches } from './rows'
import { takeShots, type Shoot, type Shots } from './shots'
import { captureSource } from './source'

import STYLES from './inspector.css' with { type: 'text' }

const KEY_HELP = [
  ['↑', 'Parent'],
  ['↓', 'Child'],
  ['← →', 'Siblings'],
  ['Esc', 'Quit']
] as const

/** How long the page is given to see that the pointer left it. */
const POINTER_LEAVES_MS = 250

/** The copy Kalka takes instead for a page whose own rules would change the site's. */
function inPageCopy(html: string): string {
  return `<template data-kalka-in-page>${html}</template>`
}

/** What a copy writes to the clipboard, in each format a target can read. */
interface ClipboardContent {
  html?: string
  text: string
}

/**
 * Writes a copy through a copy event, which keeps the HTML as it is. The async clipboard is the
 * fallback: Chrome rewrites the HTML it is given, dropping the `<style>` with the fonts and the
 * `<template>`s that carry the breakpoints.
 */
async function writeClipboard(content: ClipboardContent): Promise<void> {
  let written = false
  const onCopy = (event: ClipboardEvent) => {
    if (!event.clipboardData) return
    event.preventDefault()
    event.stopImmediatePropagation()
    event.clipboardData.setData('text/plain', content.text)
    if (content.html) event.clipboardData.setData('text/html', content.html)
    written = true
  }
  window.addEventListener('copy', onCopy, { capture: true })
  try {
    document.execCommand('copy')
  } finally {
    window.removeEventListener('copy', onCopy, { capture: true })
  }
  if (written) return
  const items: Record<string, Blob> = {
    'text/plain': new Blob([content.text], { type: 'text/plain' })
  }
  if (content.html) items['text/html'] = new Blob([content.html], { type: 'text/html' })
  await navigator.clipboard.write([new ClipboardItem(items)])
}

/** An element's four margin or padding widths in pixels: top, right, bottom, left. */
function edges(
  style: CSSStyleDeclaration,
  kind: 'margin' | 'padding'
): [number, number, number, number] {
  const read = (side: string) => Number.parseFloat(style.getPropertyValue(`${kind}-${side}`)) || 0
  return [read('top'), read('right'), read('bottom'), read('left')]
}

/**
 * Runs `work` with the page laid out as where scrollbars take no room, such as on a Mac: a window
 * would be wider for the page's `@media` rules than for its elements, which no copy can be.
 */
async function withoutScrollbar<T>(work: () => Promise<T>): Promise<T> {
  const { style } = document.documentElement
  const own = style.getPropertyValue('scrollbar-width')
  const priority = style.getPropertyPriority('scrollbar-width')
  style.setProperty('scrollbar-width', 'none', 'important')
  try {
    return await work()
  } finally {
    style.setProperty('scrollbar-width', own, priority)
    if (!document.documentElement.getAttribute('style'))
      document.documentElement.removeAttribute('style')
  }
}

export class Inspector {
  private readonly host = make('div')
  private readonly root: ShadowRoot
  private readonly margin = make('div', 'margin')
  private readonly padding = make('div', 'padding')
  private readonly border = make('div', 'border')
  private readonly label = make('div', 'label')
  private readonly panel: Panel
  private readonly crumb = make('nav', 'crumb')
  private readonly bar = make('div', 'bar')
  private readonly menu = make('div', 'menu')
  private readonly toast = make('div', 'toast')
  private hovered: Element | null = null
  private locked: Element | null = null
  private toastTimer = 0
  private readonly alone = oneAtATime()
  private removeFonts: (() => void) | undefined
  private readonly listeners: [EventTarget, string, EventListener, boolean][] = []
  /** The breakpoints a copy for Kalka also takes, and their buttons. */
  private breakpoints: BreakpointKey[] = []
  private readonly chips = new Map<BreakpointKey, HTMLButtonElement>()

  constructor(
    private format: CaptureFormat,
    private readonly onStop: () => void,
    private readonly widths: {
      /** Shows the page at another width; without it, copies are made at the page's own. */
      emulate?: Emulate
      save?: (keys: BreakpointKey[]) => void
      /** Takes a picture of the tab, for what the markup cannot say. */
      shoot?: Shoot
      /** Reads the files their site refuses to the page. */
      read?: ReadFiles
      /** Remembers where the panel sits for the next time the inspector opens. */
      saveLayout?: (layout: PanelLayout) => void
    } = {}
  ) {
    this.host.setAttribute('data-kalka-snapshot', '')
    this.host.style.cssText =
      'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;'
    this.root = this.host.attachShadow({ mode: 'open' })
    this.panel = new Panel(this.crumb, {
      close: () => this.stop(),
      copy: (value) => void this.copyValue(value),
      saveLayout: widths.saveLayout
    })
    const style = make('style', '', STYLES)
    // The corners of a selected element, as on Kalka's canvas.
    this.border.append(make('i'), make('i'), make('i'), make('i'))
    this.root.append(
      style,
      this.margin,
      this.padding,
      this.border,
      this.label,
      this.crumb,
      this.panel.element,
      this.bar,
      this.menu,
      this.toast
    )
    this.buildBar()
  }

  start(): void {
    document.documentElement.append(this.host)
    this.on(window, 'mousemove', (event) => this.onMove(event as MouseEvent))
    this.on(window, 'pointerdown', (event) => this.swallow(event))
    this.on(window, 'mousedown', (event) => this.swallow(event))
    this.on(window, 'mouseup', (event) => this.swallow(event))
    this.on(window, 'click', (event) => this.onClick(event as MouseEvent))
    this.on(window, 'keydown', (event) => this.onKey(event as KeyboardEvent))
    this.on(window, 'scroll', () => this.draw())
    this.on(window, 'resize', () => {
      this.panel.place()
      this.draw()
    })
    this.panel.place()
    this.draw()
    this.showToast('Hover to inspect, click to select. Esc quits.', 2600)
  }

  stop(): void {
    for (const [target, type, listener, capture] of this.listeners)
      target.removeEventListener(type, listener, capture)
    this.listeners.length = 0
    window.clearTimeout(this.toastTimer)
    this.host.remove()
    this.removeFonts?.()
    this.onStop()
  }

  setFonts(fonts: OwnFonts): void {
    if (this.host.isConnected) this.removeFonts ??= addOwnFonts(fonts)
  }

  setFormat(format: CaptureFormat): void {
    this.format = format
  }

  setBreakpoints(keys: readonly string[]): void {
    this.breakpoints = keys.filter(isBreakpointKey)
    for (const [key, chip] of this.chips)
      chip.setAttribute('aria-pressed', String(this.breakpoints.includes(key)))
  }

  setLayout(layout: PanelLayout): void {
    this.panel.setLayout(layout)
  }

  private toggleBreakpoint(key: BreakpointKey): void {
    const keys = this.breakpoints.includes(key)
      ? this.breakpoints.filter((other) => other !== key)
      : [...this.breakpoints, key]
    this.setBreakpoints(keys)
    this.widths.save?.(this.breakpoints)
  }

  private on(target: EventTarget, type: string, listener: EventListener): void {
    target.addEventListener(type, listener, true)
    this.listeners.push([target, type, listener, true])
  }

  private ours(event: Event): boolean {
    return event.composedPath().includes(this.host)
  }

  /** The page underneath does not see the clicks that select. */
  private swallow(event: Event): void {
    if (this.ours(event)) return
    event.preventDefault()
    event.stopPropagation()
  }

  private onMove(event: MouseEvent): void {
    if (this.locked) return
    if (this.ours(event)) {
      // Over the inspector itself, the panel goes back to the page summary.
      if (this.hovered) {
        this.hovered = null
        this.draw()
      }
      return
    }
    const target = document.elementFromPoint(event.clientX, event.clientY)
    if (!target || target === this.host || target === document.documentElement) return
    if (target !== this.hovered) {
      this.hovered = target
      this.draw()
    }
  }

  private onClick(event: MouseEvent): void {
    if (this.ours(event)) return
    this.swallow(event)
    this.closeMenu()
    if (this.locked) {
      this.locked = null
      this.onMove(event)
      return
    }
    if (this.hovered) this.select(this.hovered)
  }

  private select(element: Element): void {
    this.locked = element
    this.hovered = element
    this.draw()
  }

  private onKey(event: KeyboardEvent): void {
    const current = this.locked ?? this.hovered
    const command = event.metaKey || event.ctrlKey
    if (event.code === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (this.menu.dataset.open === 'true') this.closeMenu()
      else if (this.locked) {
        this.locked = null
        this.draw()
      } else this.stop()
      return
    }
    if (!current) return
    const moves: Record<string, () => Element | null> = {
      ArrowUp: () => parentBox(current),
      ArrowDown: () => current.firstElementChild,
      ArrowLeft: () => current.previousElementSibling,
      ArrowRight: () => current.nextElementSibling
    }
    const move = moves[event.code]
    if (move) {
      event.preventDefault()
      event.stopPropagation()
      const next = move()
      if (next && next !== this.host) this.select(next)
      return
    }
    if (event.code === 'Enter' || (command && event.code === 'KeyC')) {
      event.preventDefault()
      event.stopPropagation()
      this.select(current)
      void this.alone(() => this.copy(event.altKey ? 'html' : this.format))
    }
  }

  private async copyValue(value: string): Promise<void> {
    await writeClipboard({ text: value })
    this.showToast(`Copied ${value}.`, 2000, true)
  }

  private buildBar(): void {
    const copy = make('button', 'go')
    copy.type = 'button'
    copy.append(make('span', '', 'Copy for Kalka'), make('span', 'k', KEYS.copy))
    copy.addEventListener('click', () => void this.alone(() => this.copy('kalka')))
    // The other copy formats open from a chevron joined to the copy button, as one split button.
    const more = make('button', 'go more')
    more.type = 'button'
    more.setAttribute('aria-label', 'More ways to copy')
    more.setAttribute('aria-haspopup', 'menu')
    more.title = 'More ways to copy'
    more.append(icon('m6 9 6 6 6-6'))
    more.addEventListener('click', () => this.toggleMenu())
    const parent = make('button')
    parent.type = 'button'
    parent.append(icon(...ICONS.up), make('span', '', 'Parent'))
    parent.title = 'Select what holds it (↑)'
    parent.addEventListener('click', () => {
      const up = this.locked && parentBox(this.locked)
      if (up) this.select(up)
    })
    const quit = make('button')
    quit.type = 'button'
    quit.setAttribute('aria-label', 'Quit')
    quit.append(make('span', 'k', 'Esc'))
    quit.addEventListener('click', () => this.stop())
    this.bar.append(copy, more)
    if (this.widths.emulate) {
      // Breakpoints the copy for Kalka also takes, each pasted as a breakpoint of the artboard.
      this.bar.append(make('span', 'sep'))
      for (const { key, name, width } of BREAKPOINTS) {
        const chip = make('button', 'chip')
        chip.append(icon(...ICONS[key]), make('span', '', name))
        chip.type = 'button'
        chip.title = `Also copy at ${width} px, as a ${name.toLowerCase()} breakpoint`
        chip.setAttribute('aria-pressed', 'false')
        chip.addEventListener('click', () => this.toggleBreakpoint(key))
        this.chips.set(key, chip)
        this.bar.append(chip)
      }
    }
    this.bar.append(make('span', 'sep'), parent, quit)

    const items: [string, string, () => void][] = [
      ['HTML and CSS', KEYS.copyCode, () => void this.alone(() => this.copy('html'))],
      ['CSS of this element', '', () => void this.alone(() => this.copyCSS())],
      ['Text only', '', () => void this.alone(() => this.copyText())]
    ]
    for (const [text, keys, run] of items) {
      const item = make('button')
      item.type = 'button'
      item.append(make('span', '', text), make('small', '', keys))
      item.addEventListener('click', () => {
        this.closeMenu()
        run()
      })
      this.menu.append(item)
    }
  }

  private toggleMenu(): void {
    this.menu.dataset.open = this.menu.dataset.open === 'true' ? 'false' : 'true'
    this.draw()
  }

  private closeMenu(): void {
    this.menu.dataset.open = 'false'
  }

  /** What the screen shows that the markup cannot say, taken with the inspector out of sight. */
  private async shotsFor(element: Element): Promise<Shots | undefined> {
    const shoot = this.widths.shoot
    if (!shoot) return undefined
    try {
      return await takeShots(element, shoot, this.host)
    } catch {
      // Without pictures, the copy keeps the page's colors and the canvases it can read.
      return undefined
    }
  }

  /** A copy at the page's width, and at the chosen breakpoints for Kalka when it can. */
  private async captureFor(
    element: Element,
    format: CaptureFormat
  ): Promise<{ capture: Capture; widths: number[] }> {
    const shots = format === 'kalka' ? await this.shotsFor(element) : undefined
    await readHiddenSheets(this.widths.read)
    const emulate = this.widths.emulate
    if (format !== 'kalka' || !emulate || this.breakpoints.length === 0)
      return { capture: await this.captureAsWritten(element, format, shots), widths: [] }
    // The inspector stays out of sight while the page is shown at other widths.
    this.host.style.opacity = '0'
    // Between the pointer and the page, which then shows nothing as hovered.
    this.host.style.pointerEvents = 'auto'
    try {
      return await captureAtWidths(element, this.breakpoints, emulate, shots, this.widths.read)
    } catch {
      this.showToast('Other widths could not be shown; copying at this width only.', 0)
      return { capture: captureElement(element, format, { shots }), widths: [] }
    } finally {
      this.host.style.opacity = ''
      this.host.style.pointerEvents = 'none'
      this.draw()
    }
  }

  /**
   * The element with its site's own HTML and CSS. Where those cannot give what the page shows, and
   * for a paste in a page with rules of its own, the styles the browser computed.
   */
  private async captureAsWritten(
    element: Element,
    format: CaptureFormat,
    shots?: Shots
  ): Promise<Capture> {
    // The inspector is between the pointer and the page, which then shows nothing as hovered.
    this.host.style.pointerEvents = 'auto'
    try {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, POINTER_LEAVES_MS)
      })
      const computed = captureElement(element, format, { shots })
      const source = await captureSource(element, shots)
      if (!source) return computed
      // A whole page goes beside the others, in none of them.
      if (format === 'html' || element === document.body) return source
      return { ...source, html: `${source.html}\n${inPageCopy(computed.html)}` }
    } finally {
      this.host.style.pointerEvents = 'none'
    }
  }

  private async copy(format: CaptureFormat): Promise<void> {
    const element = this.locked
    if (!element) return
    this.showToast(`Capturing ${elementLabel(element)}…`, 0)
    const { capture, widths } = await withoutScrollbar(() => this.captureFor(element, format))
    // Kalka shows only the images a copy carries; other editors load the links themselves.
    const html = await withFiles(capture.html, this.widths.read, format === 'kalka')
    await writeClipboard({ html, text: html })
    const what = [
      `${capture.layers} layer${capture.layers === 1 ? '' : 's'}`,
      `${capture.images} image${capture.images === 1 ? '' : 's'}`,
      `${capture.fonts.length} font${capture.fonts.length === 1 ? '' : 's'}`
    ].join(', ')
    const at = widths.length > 0 ? ` with breakpoints at ${widths.join(' and ')} px` : ''
    const tail =
      format === 'kalka'
        ? `Paste it into any Kalka file with ${KEYS.paste}.`
        : 'Paste it into any editor as HTML and CSS.'
    const replaced = capture.replaced
      ? ` ${capture.replaced} part${capture.replaced === 1 ? '' : 's'} from other sites kept as placeholders.`
      : ''
    this.showToast(`Copied ${what}${at}. ${tail}${replaced}`, 5000, true)
  }

  private async copyCSS(): Promise<void> {
    if (!this.locked) return
    const capture = captureElement(this.locked, 'html')
    const css = /\.k1 \{ ([^}]*) \}/.exec(capture.html)?.[1] ?? ''
    await writeClipboard({ text: css.split('; ').join(';\n') + ';' })
    this.showToast('Copied the CSS of this element.', 3000, true)
  }

  private async copyText(): Promise<void> {
    if (!(this.locked instanceof HTMLElement)) return
    await writeClipboard({ text: this.locked.innerText })
    this.showToast('Copied the text.', 3000, true)
  }

  private showToast(message: string, duration: number, done = false): void {
    window.clearTimeout(this.toastTimer)
    this.toast.textContent = ''
    if (done) this.toast.append(icon(...ICONS.done))
    this.toast.append(make('span', '', message))
    this.toast.dataset.done = String(done)
    this.toast.dataset.open = 'true'
    if (duration > 0) {
      this.toastTimer = window.setTimeout(() => {
        this.toast.dataset.open = 'false'
      }, duration)
    }
  }

  /** Draws the margin, border and padding boxes around an element and returns its box. */
  private drawBoxes(element: Element): DOMRect {
    const box = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    const [mt, mr, mb, ml] = edges(style, 'margin')
    const [pt, pr, pb, pl] = edges(style, 'padding')
    // Margins and padding are drawn as borders, so the element itself stays readable.
    Object.assign(this.margin.style, {
      left: `${box.left - ml}px`,
      top: `${box.top - mt}px`,
      width: `${box.width + ml + mr}px`,
      height: `${box.height + mt + mb}px`,
      borderWidth: `${mt}px ${mr}px ${mb}px ${ml}px`
    })
    const frame = {
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`
    }
    Object.assign(this.border.style, frame)
    Object.assign(this.padding.style, { ...frame, borderWidth: `${pt}px ${pr}px ${pb}px ${pl}px` })
    return box
  }

  private draw(): void {
    const element = this.locked ?? this.hovered
    const visible = Boolean(element)
    for (const part of [this.margin, this.padding, this.border, this.label, this.crumb]) {
      part.dataset.open = String(visible)
    }
    this.bar.dataset.open = String(Boolean(this.locked))
    for (const { key, width } of BREAKPOINTS) {
      const chip = this.chips.get(key)
      if (chip) chip.hidden = width >= window.innerWidth
    }
    if (!this.locked) this.closeMenu()
    if (!element) {
      this.panel.showOverview()
      return
    }

    const box = this.drawBoxes(element)
    this.border.dataset.locked = String(Boolean(this.locked))

    const info = describe(element)
    this.label.textContent = ''
    this.label.append(make('span', '', info.label), make('span', 'dim', info.size))
    const labelBelow = box.top - 30 < 4
    const labelTop = labelBelow ? Math.min(box.bottom + 6, window.innerHeight - 70) : box.top - 30
    Object.assign(this.label.style, { left: `${Math.max(4, box.left)}px`, top: `${labelTop}px` })

    this.panel.clear()
    const head = make('div', 'head')
    const state = make('span', 'dim', this.locked ? 'Selected' : 'Click to select')
    state.dataset.on = String(Boolean(this.locked))
    head.append(make('b', '', info.label), state)
    this.panel.body.append(
      head,
      section('Typography', info.typography),
      swatches(info.colors),
      section('Layout', info.layout),
      section('Inside', info.inside)
    )

    this.crumb.textContent = ''
    const path: Element[] = []
    for (
      let node: Element | null = element;
      node && node !== document.documentElement;
      node = node.parentElement
    ) {
      path.unshift(node)
    }
    for (const [index, node] of path.entries()) {
      if (index > 0) this.crumb.append(make('span', 'dim', '›'))
      const step = make('button', node === element ? 'on' : '', elementLabel(node))
      step.type = 'button'
      step.addEventListener('click', () => this.select(node))
      this.crumb.append(step)
    }
    const keys = make('span', 'keys')
    for (const [key, does] of KEY_HELP) keys.append(make('span', 'k', key), make('span', '', does))
    this.crumb.append(keys)

    if (this.locked) {
      // Under the element, after the label when the label sits there too; above it near the bottom.
      const offset = labelBelow ? 36 : 12
      const below = box.bottom + offset + 48 < window.innerHeight - 50
      const top = below ? box.bottom + offset : Math.max(8, box.top - (labelBelow ? 56 : 90))
      Object.assign(this.bar.style, { left: `${Math.max(8, box.left)}px`, top: `${top}px` })
      Object.assign(this.menu.style, {
        left: `${Math.max(8, box.left) + 120}px`,
        top: `${top + 48}px`
      })
    }
  }
}
