// The groups of the panel that say what an element is made of.
import { make } from './dom'

export function section(title: string, rows: [string, string][]): HTMLElement {
  const block = make('div', 'sec')
  block.append(make('h3', '', title))
  for (const [key, value] of rows) {
    const row = make('div', 'kv')
    const shown = make('span', '', value)
    shown.title = value
    row.append(make('span', '', key), shown)
    block.append(row)
  }
  return block
}

export function swatches(colors: [string, string][]): HTMLElement {
  const block = make('div', 'sec')
  block.append(make('h3', '', 'Colors'))
  for (const [value, role] of colors) {
    const row = make('div', 'sw')
    const chip = make('i')
    chip.style.background = value.startsWith('#') ? (value.split(' ')[0] ?? value) : value
    const shown = make('span', '', value)
    shown.title = value
    row.append(chip, shown, make('span', 'role', role))
    block.append(row)
  }
  return block
}
