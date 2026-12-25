import dedent from 'dedent'

import { es } from '@kalka/emit'

/** What finds the parts of a control, for the pieces after it. */
const SHARED = dedent`
  const closest = (target, selector) =>
    target instanceof Element ? target.closest(selector) : null
  const parts = (control, name) =>
    [...control.querySelectorAll('[data-part="' + name + '"]')].filter(
      (part) => part.closest('[data-control]') === control
    )
  const siblings = (control, group) => {
    const holder = control.parentElement?.closest('[data-control]')
    if (holder?.dataset.control !== group) return []
    return [...holder.querySelectorAll('[data-control]')].filter(
      (other) => other !== control && other.parentElement.closest('[data-control]') === holder
    )
  }
  const CLICKABLE = 'a, button, input, textarea, select, [role="button"]'
  const CLICKS = {}
`

/** What each kind of control does, by the value of \`data-control\` that has it needed. */
const PIECES: Record<string, string> = {
  checkable: dedent`
    function check(control, isOn) {
      control.setAttribute('aria-checked', String(isOn))
      control.dataset.state = isOn ? 'checked' : 'unchecked'
    }
    CLICKS.switch = (control) => check(control, control.dataset.state !== 'checked')
    CLICKS.checkbox = CLICKS.switch
    CLICKS.radio = (control) => {
      check(control, true)
      for (const other of siblings(control, 'radioGroup')) check(other, false)
    }
  `,
  toggle: dedent`
    function press(control, isOn) {
      control.setAttribute('aria-pressed', String(isOn))
      control.dataset.state = isOn ? 'on' : 'off'
    }
    CLICKS.toggle = (control) => {
      press(control, control.dataset.state !== 'on')
      for (const other of siblings(control, 'toggleGroup')) press(other, false)
    }
  `,
  collapsible: dedent`
    function open(control, isOpen) {
      control.dataset.state = isOpen ? 'open' : 'closed'
      for (const trigger of parts(control, 'trigger')) trigger.setAttribute('aria-expanded', String(isOpen))
      for (const content of parts(control, 'content')) content.hidden = !isOpen
    }
    CLICKS.collapsible = (control, part) => {
      if (part.dataset.part !== 'trigger') return
      open(control, control.dataset.state !== 'open')
      for (const other of siblings(control, 'accordion')) open(other, false)
    }
  `,
  tabs: dedent`
    function select(control, index) {
      for (const [at, tab] of parts(control, 'trigger').entries()) {
        const isActive = at === index
        tab.setAttribute('aria-selected', String(isActive))
        tab.dataset.state = isActive ? 'active' : 'inactive'
        tab.tabIndex = isActive ? 0 : -1
      }
      for (const [at, panel] of parts(control, 'content').entries()) panel.hidden = at !== index
    }
    CLICKS.tabs = (control, part) => {
      if (part.dataset.part === 'trigger') select(control, parts(control, 'trigger').indexOf(part))
    }
  `,
  numberField: dedent`
    CLICKS.numberField = (control, part) => {
      const input = control.querySelector('input')
      if (part.dataset.part === 'increment') input.stepUp()
      if (part.dataset.part === 'decrement') input.stepDown()
    }
  `,
  slider: dedent`
    document.addEventListener('input', ({ target }) => {
      const slider = closest(target, '[data-control="slider"]')
      if (!slider) return
      const { min, max, value } = target
      slider.style.setProperty('--fill', String((value - min) / (max - min)))
    })
  `,
  overlay: dedent`
    function place(opener, overlay) {
      const { offset } = opener.dataset
      if (!offset) return
      const box = opener.getBoundingClientRect()
      const [x, y] = offset === 'below' ? [0, box.height] : offset.split(' ').map(Number)
      Object.assign(overlay.style, {
        position: 'absolute',
        inset: 'auto',
        margin: '0',
        left: box.left + scrollX + x + 'px',
        top: box.top + scrollY + y + 'px'
      })
    }
    document.addEventListener('click', ({ target }) => {
      const opener = closest(target, '[popovertarget], [data-opens]')
      const { opens, opensAction } = opener?.dataset ?? {}
      const overlay = document.getElementById(opens ?? opener?.getAttribute('popovertarget') ?? '')
      if (!overlay) return
      place(opener, overlay)
      if (opens) overlay.togglePopover(opensAction ? opensAction === 'show' : undefined)
    })
    document.addEventListener('pointerover', ({ target, pointerType }) => {
      const opener = closest(target, '[data-opens-on="hover"]')
      const overlay = opener && document.getElementById(opener.dataset.opens)
      if (!overlay || pointerType === 'touch' || overlay.matches(':popover-open')) return
      place(opener, overlay)
      overlay.showPopover()
      const leave = ({ target: over }) => {
        if (over instanceof Node && (opener.contains(over) || overlay.contains(over))) return
        overlay.hidePopover()
        document.removeEventListener('pointerover', leave)
      }
      document.addEventListener('pointerover', leave)
    })
  `
}

/** What has the clicks and the keys reach the pieces. */
const EVENTS = dedent`
  document.addEventListener('click', ({ target }) => {
    const part = closest(target, CLICKABLE)
    const control = part?.closest('[data-control]')
    if (control && !control.hasAttribute('data-disabled'))
      CLICKS[control.dataset.control]?.(control, part)
  })
  const STEPS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }
  document.addEventListener('keydown', (event) => {
    const { target, key } = event
    if (!(target instanceof Element)) return
    const role = target.getAttribute('role')
    if (role === 'button' && target.tagName !== 'BUTTON' && (key === 'Enter' || key === ' ')) {
      event.preventDefault()
      target.click()
    }
    const group = closest(target, '[role="tablist"], [role="radiogroup"]')
    if (!group || !(key in STEPS) || (role !== 'tab' && role !== 'radio')) return
    const items = [...group.querySelectorAll('[role="' + role + '"]:not([disabled])')]
    const next = items.at((items.indexOf(target) + STEPS[key]) % items.length)
    event.preventDefault()
    next?.focus()
    next?.click()
  })
`

/** The piece that runs each kind of control. */
const PIECE_OF: Partial<Record<string, string>> = {
  switch: 'checkable',
  checkbox: 'checkable',
  radio: 'checkable',
  toggle: 'toggle',
  collapsible: 'collapsible',
  tabs: 'tabs',
  numberField: 'numberField',
  slider: 'slider'
}

/**
 * The script for the controls that some markup has, or nothing when the browser runs them all. It
 * listens to the document, so it runs whatever a framework puts there later too.
 */
export function controlsScript(html: string): string {
  const kinds = [...html.matchAll(/ data-control="(\w+)"/g)].flatMap(
    ([, kind]) => PIECE_OF[kind] ?? []
  )
  const needed = new Set(kinds)
  if (/ (?:popovertarget|data-opens)="/.test(html)) needed.add('overlay')
  const pieces = Object.keys(PIECES).filter((name) => needed.has(name))
  if (pieces.length === 0 && !/ role="button"/.test(html)) return ''
  const source = [SHARED, ...pieces.map((name) => PIECES[name]), EVENTS].join('\n\n')
  return es.printModule(es.parseModule(source))
}
