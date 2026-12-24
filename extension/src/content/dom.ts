// Small DOM builders the inspector's parts share.
const SVG = 'http://www.w3.org/2000/svg'

/** Lucide's icons for the bar and the messages, as in the app. */
export const ICONS = {
  tablet: ['M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M12 18h.01'],
  phone: ['M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M12 18h.01'],
  up: ['m5 12 7-7 7 7', 'M12 19V5'],
  done: ['M22 11.08V12a10 10 0 1 1-5.93-9.14', 'm9 11 3 3L22 4']
}

export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

/** A 16-pixel stroked icon from SVG path data. */
export function icon(...paths: string[]): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  for (const [name, value] of Object.entries({
    width: '16',
    height: '16',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true'
  }))
    svg.setAttribute(name, value)
  for (const d of paths) {
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', d)
    svg.append(path)
  }
  return svg
}

/** Kalka's mark on its blue tile (`assets/brand`). */
export function logo(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 100 100')
  svg.setAttribute('class', 'logo')
  svg.setAttribute('aria-hidden', 'true')
  const shapes = [
    ['M0 0H100V100H0Z', '#2F5BEA'],
    ['M14 14H36V86H14ZM40 50 86 14V86A46 36 0 0 1 40 50Z', '#F0F0EC']
  ] as const
  for (const [d, fill] of shapes) {
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', d)
    path.setAttribute('fill', fill)
    svg.append(path)
  }
  return svg
}
