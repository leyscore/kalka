// Kalka's console kit: DOM helpers, the sky, the theme switch, numbers and charts, pixel portraits,
// settings rows, tips, the custom dropdown, menus, dialogs and forms. Shared by the server console,
// Kalka Cloud and its owner's admin; exposed as window.K. Plain browser JavaScript.
;(() => {
  'use strict'

  const SVG = 'http://www.w3.org/2000/svg'
  const THEME_KEY = 'kalka-theme'
  const ICONS = window.KALKA_ICONS || {}
  const root = document.getElementById('console')

  function stored(key) { try { return localStorage.getItem(key) } catch { return null } }
  function store(key, value) { try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, value) } catch {} }

  // ---------- Language ----------

  // English in the code. The other languages are in window.KALKA_TEXTS, by language, then by English
  // text; window.KALKA_LANGUAGES lists those a page can fetch beyond the ones it brings.
  const LANGUAGE_KEY = 'kalka-language'
  const LANGUAGES = {
    en: { name: 'English', locale: 'en-US' },
    de: { name: 'Deutsch', locale: 'de-DE' },
    es: { name: 'Español', locale: 'es-ES' },
    fr: { name: 'Français', locale: 'fr-FR' },
    it: { name: 'Italiano', locale: 'it-IT' },
    ja: { name: '日本語', locale: 'ja-JP' },
    pl: { name: 'Polski', locale: 'pl-PL' },
    ru: { name: 'Русский', locale: 'ru-RU' },
    zh: { name: '中文（简体）', locale: 'zh-CN' }
  }
  const TEXTS = window.KALKA_TEXTS || {}
  const offered = Object.keys(LANGUAGES).filter((id) => id === 'en' || TEXTS[id] || (window.KALKA_LANGUAGES || []).includes(id))
  function languageChoice() { const kept = stored(LANGUAGE_KEY); return offered.includes(kept) ? kept : 'system' }
  function language() {
    const kept = languageChoice()
    const wanted = kept === 'system' ? (navigator.languages || [navigator.language || 'en']).map((tag) => tag.slice(0, 2).toLowerCase()).find((id) => offered.includes(id)) : kept
    // Without its texts, a page stays English throughout, dates and sizes included.
    return TEXTS[wanted] ? wanted : 'en'
  }
  document.documentElement.lang = language() === 'zh' ? 'zh-Hans' : language()
  function fill(text, values) { return text.replace(/\{(\d)\}/g, (whole, index) => index < values.length ? String(values[index]) : whole) }
  function translated(text) { return (TEXTS[language()] || {})[text] || text }
  /** The text in the person's language; `{0}`, `{1}`… take the values, which are never translated. */
  function t(text, ...values) { return fill(translated(text).split('|').pop(), values) }
  /**
   * One text for one, another for the rest; `{0}` is the number. Each language counts its own way
   * (French says zero as one), and Polish and Russian write the rest as “few|many”.
   */
  function plural(count, one, many, ...values) {
    const form = new Intl.PluralRules(locale()).select(count)
    const forms = translated(form === 'one' ? one : many).split('|')
    return fill(form === 'few' ? forms[0] : forms[forms.length - 1], [number(count), ...values])
  }
  function locale() { return LANGUAGES[language()].locale }
  function number(value) { return typeof value === 'number' ? value.toLocaleString(locale()) : String(value) }
  /** Keeps the choice and draws the page again in that language. */
  function setLanguage(choice) { store(LANGUAGE_KEY, choice === 'system' ? null : choice); location.reload() }
  function languagePicker() {
    const options = [...offered.map((id) => [id, LANGUAGES[id].name]), ['system', t('Like the device')]]
    const choose = (id) => { if (languageChoice() !== id) setLanguage(id) }
    if (options.length > 3) return dropdown({ value: languageChoice(), label: t('Language'), options: options.map(([value, label]) => ({ value, label })), onChange: choose })
    return el('div', { class: 'seg', role: 'radiogroup', 'aria-label': t('Language') }, options.map(([id, label]) =>
      el('button', { type: 'button', role: 'radio', 'aria-checked': String(languageChoice() === id), onclick: () => choose(id) }, label)))
  }

  // ---------- DOM ----------

  function el(tag, attrs, ...children) {
    const node = ['svg', 'path', 'rect', 'circle', 'g'].includes(tag) ? document.createElementNS(SVG, tag) : document.createElement(tag)
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue
      if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value)
      else if (key === 'style' && typeof value === 'object') {
        for (const [prop, v] of Object.entries(value)) prop.startsWith('--') ? node.style.setProperty(prop, v) : (node.style[prop] = v)
      } else node.setAttribute(key, value === true ? '' : value)
    }
    for (const child of children.flat(Infinity)) if (child != null && child !== false) node.append(child)
    return node
  }

  /** A Hugeicons icon by name, drawn with the current text color. */
  function icon(name, size) {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('width', size || 16)
    svg.setAttribute('height', size || 16)
    svg.setAttribute('aria-hidden', 'true')
    // The icon set is our own bundled data, never user input.
    svg.innerHTML = ICONS[name] || ''
    return svg
  }

  function mark(size) {
    return el('span', { class: 'mark', style: { width: size + 'px', height: size + 'px' } },
      el('svg', { viewBox: '14 14 72 72', 'aria-hidden': 'true' },
        el('rect', { x: 14, y: 14, width: 22, height: 72, fill: '#efefec' }),
        el('path', { d: 'M40 50 L86 14 L86 50 Z', fill: '#efefec' }),
        el('path', { d: 'M40 50 A46 36 0 0 0 86 86 L86 50 Z', fill: '#efefec' })))
  }

  // ---------- Sky and theme ----------

  const STARS = [[6, 12], [18, 64], [27, 30], [41, 8], [52, 46], [66, 18], [73, 70], [84, 34], [93, 10], [12, 88], [58, 82], [90, 58]]
  /** The sky, drawn inside the panel that welcomes people. */
  function sky() {
    return el('div', { class: 'k-sky', 'aria-hidden': 'true' },
      el('div', { class: 'night' }), el('div', { class: 'day' }), el('div', { class: 'clouds' }),
      STARS.map(([left, top], i) => el('svg', { class: 'star', viewBox: '0 0 24 24', style: { left: left + '%', top: top + '%', animationDelay: (-i * 0.7) + 's' } },
        el('path', { d: 'M12 0C12.6 6.6 17.4 11.4 24 12C17.4 12.6 12.6 17.4 12 24C11.4 17.4 6.6 12.6 0 12C6.6 11.4 11.4 6.6 12 0Z' }))))
  }

  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')
  function themeChoice() { return stored(THEME_KEY) || 'system' }
  function isDark() { return document.documentElement.dataset.theme === 'dark' }
  function setTheme(choice) { store(THEME_KEY, choice === 'system' ? null : choice); applyTheme() }
  function applyTheme() {
    const choice = themeChoice()
    document.documentElement.dataset.theme = choice === 'dark' || (choice === 'system' && darkQuery.matches) ? 'dark' : 'light'
  }
  darkQuery.addEventListener('change', applyTheme)
  applyTheme()

  /** Day to night (or back): spreads from `from` in pixels where the browser can, else at once. */
  function toggleTheme(from) {
    const next = isDark() ? 'light' : 'dark'
    const flip = () => { store(THEME_KEY, next); applyTheme() }
    if (from) {
      const rect = from.getBoundingClientRect()
      document.documentElement.style.setProperty('--k-vx', Math.round(rect.left + rect.width / 2) + 'px')
      document.documentElement.style.setProperty('--k-vy', Math.round(rect.top + rect.height / 2) + 'px')
    }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (document.startViewTransition && !reduce) document.startViewTransition(flip)
    else flip()
  }

  function themeToggle() {
    const knob = el('i')
    const paint = () => { knob.replaceChildren(icon(isDark() ? 'moon-02' : 'sun-03', 14)); button.setAttribute('aria-label', t(isDark() ? 'Night: switch to day' : 'Day: switch to night')) }
    const button = el('button', { type: 'button', class: 'theme-toggle', onclick: () => { toggleTheme(button); setTimeout(paint, 30) } }, knob)
    paint()
    return button
  }

  /** The theme as the app offers it: day, night, or whatever the device says. */
  function themePicker() {
    const half = (kind) => el('i', { class: kind }, el('b'), el('b'))
    const windows = { light: () => half(''), dark: () => half('night'), system: () => [half('first'), half('night second')] }
    const picker = el('div', { class: 'themes', role: 'radiogroup', 'aria-label': t('Theme') }, [['light', t('Light')], ['dark', t('Dark')], ['system', t('Like the device')]].map(([id, label]) =>
      el('button', { type: 'button', role: 'radio', 'aria-checked': String(themeChoice() === id), onclick: (event) => {
        setTheme(id)
        for (const button of picker.children) button.setAttribute('aria-checked', String(button === event.currentTarget))
      } }, el('span', { class: 'frame', 'aria-hidden': 'true' }, el('span', { class: 'window' }, windows[id]())), el('span', {}, label))))
    return picker
  }

  // ---------- The ground of what is chosen glides from the one before ----------

  /** Moves the ground of `node`, its ::before, from where another one's was. */
  function glide(from, node) {
    const to = node.getBoundingClientRect()
    if (!from || !from.width || !to.width || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    node.animate([{ translate: (from.left - to.left) + 'px ' + (from.top - to.top) + 'px', width: from.width + 'px' }, { translate: '0 0', width: to.width + 'px' }],
      { duration: 220, easing: 'cubic-bezier(0.33, 1, 0.68, 1)', pseudoElement: '::before' })
  }
  document.addEventListener('click', (event) => {
    const chosen = event.target instanceof Element && event.target.closest('.seg [role=radio]')
    const before = chosen && chosen.parentElement.querySelector('[aria-checked=true]')
    if (!before || before === chosen) return
    const from = before.getBoundingClientRect()
    setTimeout(() => { if (chosen.isConnected && chosen.getAttribute('aria-checked') === 'true') glide(from, chosen) })
  }, true)

  // The focus ring shows for people who move with the keyboard, not after a click in a field.
  document.addEventListener('keydown', (event) => { if (event.key === 'Tab' || event.key.startsWith('Arrow')) document.documentElement.dataset.keyboard = '' }, true)
  document.addEventListener('pointerdown', () => { delete document.documentElement.dataset.keyboard }, true)

  // ---------- Formatting ----------

  function when(ms) {
    if (!ms) return t('Never')
    const diff = Date.now() - ms
    if (diff >= 0 && diff < 60e3) return t('Now')
    if (diff >= 0 && diff < 3600e3) return t('{0} min ago', Math.round(diff / 60e3))
    if (diff >= 0 && diff < 86400e3) return t('{0} h ago', Math.round(diff / 3600e3))
    const date = new Date(ms)
    // An English page keeps the reader's own English, as in “22 Dec”.
    const own = language() === 'en' && /^en\b/i.test(navigator.language || '') ? undefined : locale()
    return date.toLocaleDateString(own, { month: 'short', day: 'numeric', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
  }
  function money(cents) {
    return (cents / 100).toLocaleString(locale(), { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })
  }
  function compact(n) { return n >= 10000 ? Math.round(n / 1000) + 'k' : number(n) }
  function bytes(n) {
    const [byte, ...units] = { fr: ['o', 'Ko', 'Mo', 'Go', 'To'], ru: ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'] }[language()] || ['B', 'KB', 'MB', 'GB', 'TB']
    if (n < 1024) return n + ' ' + byte
    let value = n / 1024
    let unit = 0
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
    const digits = value < 10 ? 1 : 0
    return value.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }) + ' ' + units[unit]
  }
  const PALETTE = ['#2f5bea', '#e2632a', '#8b5cf6', '#0f9d6e', '#c2410c', '#0ea5e9', '#db2777', '#475569']
  function hash(text) { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
  function colorOf(text) { return PALETTE[hash(text) % PALETTE.length] }

  // ---------- Numbers, charts, portraits ----------

  /** A number or a word in the display type. */
  function px(text, size, extra) { return el('div', { class: 'px' + (extra ? ' ' + extra : ''), style: { fontSize: size + 'px' } }, String(text)) }

  function tip(text, label) { return el('button', { type: 'button', class: 'tip', 'aria-label': label || t('What this means'), 'data-tip': text }, icon('information-circle', 14)) }

  function stat({ label, value, sub, tip: help, size, icon: about }) {
    return el('div', { class: 'glass stat' },
      el('div', { class: 'top' }, about ? icon(about, 16) : null, el('span', { class: 'label' }, label), help ? tip(help, t('About {0}', label.toLowerCase())) : null),
      px(value, size || 60),
      sub ? el('span', { class: 'sub' }, sub) : null)
  }

  /** Columns of pixels; `hi` marks the columns drawn bright. */
  function bars(values, hi) {
    const max = Math.max(1, ...values.map((v) => v.value))
    return el('div', { class: 'bars' }, values.map((v, i) => el('span', {
      class: hi && hi(v, i) ? 'hi' : null, title: v.title,
      style: { '--h': Math.max(3, Math.round(v.value / max * 100)) + '%', '--d': (i * 25) + 'ms' }
    })))
  }

  function meter(used, limit, warnAt) {
    const ratio = limit ? Math.min(1, used / limit) : 0
    return el('div', { class: 'meter' + (ratio >= (warnAt || 0.9) ? ' warn' : '') }, el('i', { style: { '--w': (ratio * 100).toFixed(1) + '%' } }))
  }

  /** One square in a hundred per share: parts are [{ share 0..1, color }]. */
  function waffle(parts) {
    const cells = []
    let filled = 0
    parts.forEach((part, index) => {
      const count = index === parts.length - 1 ? 100 - filled : Math.round(part.share * 100)
      for (let i = 0; i < count && cells.length < 100; i++) cells.push(part.color)
      filled += count
    })
    while (cells.length < 100) cells.push('var(--track)')
    return el('div', { class: 'waffle', 'aria-hidden': 'true' }, cells.map((color, i) => el('span', { style: { '--c': color, '--d': (i * 7) + 'ms' } })))
  }

  function seats(used, total) {
    const n = Math.max(1, Math.min(total, 20))
    return el('div', { class: 'seats', style: { '--n': n }, 'aria-hidden': 'true' },
      Array.from({ length: n }, (_, i) => el('span', { class: i < used ? 'on' : null, style: { '--d': (i * 60) + 'ms' } })))
  }

  // A pixel creature per person, the same one the Kalka app draws for this name: an 8 by 8 grid whose
  // halves mirror, with a face that is always there and two eyes cut out of it.
  const CREATURE_COLORS = ['#2f5bea', '#0f9d6b', '#d6336c', '#8b5cf6', '#c2570c', '#0e8fb3']
  function creature(seed) {
    let state = hash(seed)
    const next = () => {
      state = (state + 0x6d2b79f5) >>> 0
      let n = state
      n = Math.imul(n ^ (n >>> 15), n | 1)
      n ^= n + Math.imul(n ^ (n >>> 7), n | 61)
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296
    }
    let path = ''
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 4; x++) {
        const eye = y === 3 && x === 2
        const face = y >= 2 && y <= 4 && x >= 1
        if (!eye && (face || next() < 0.55)) path += 'M' + (x + 1) + ' ' + (y + 1) + 'h1v1h-1z' + 'M' + (8 - x) + ' ' + (y + 1) + 'h1v1h-1z'
      }
    }
    return path
  }
  /** The color of a person's creature, and of their cursor. */
  function creatureColor(seed) { return CREATURE_COLORS[hash(String(seed || '?')) % CREATURE_COLORS.length] }
  function portrait(seed, size, label) {
    const name = String(seed || '?')
    const color = creatureColor(name)
    return el('span', { class: 'portrait', role: 'img', 'aria-label': label || t('Portrait'), style: { width: size + 'px', height: size + 'px' } },
      el('svg', { viewBox: '0 0 10 10', 'shape-rendering': 'crispEdges', 'aria-hidden': 'true' },
        el('rect', { width: 10, height: 10, fill: color, 'fill-opacity': 0.16 }), el('path', { d: creature(name), fill: color })))
  }

  // ---------- Settings ----------

  /** How something stands, as a dot and a word: `kind` is ok, warn, bad or nothing. */
  function state(text, kind, title) { return el('span', { class: 'state' + (kind ? ' ' + kind : ''), title }, text) }

  /** What a row or a tile is about, drawn in a small tile of its own as in the app: an icon by its name, or a face. */
  function sign(what, kind) { return el('span', { class: 'sign' + (kind ? ' ' + kind : ''), 'aria-hidden': 'true' }, typeof what === 'string' ? icon(what, 18) : what) }

  /** One line of a part: what it is about, what it sets, a line under it, and what sets it at the right. */
  function settingsRow(name, value, note, about) {
    return el('div', { class: 'settings-row' }, about ? about.nodeType ? about : sign(about) : null, el('div', { class: 'name' }, name, note ? el('small', {}, note) : null), el('div', { class: 'value' }, value))
  }

  /** A part of a page: its title, a few words about it, then its rows. `status` stands at the end of the title. */
  function settingsSection({ title, about, status, rows, after, id }) {
    return el('section', { class: 'sec', id },
      el('div', { class: 'about' }, el('h2', {}, title), about ? el('p', {}, about) : null, status || null),
      el('div', { class: 'body' }, el('div', { class: 'rows' }, rows), after || null))
  }

  /** A row with a number at its right and, under it when there is a limit, how much of it is used. */
  function usageRow(name, note, value, used, limit, warnAt, about) {
    return el('div', { class: 'settings-row' }, about ? about.nodeType ? about : sign(about) : null, el('div', { class: 'name' }, name, note ? el('small', {}, note) : null), el('div', { class: 'value usage' }, el('span', {}, value), limit ? meter(used, limit, warnAt || 0.9) : null))
  }

  /** Things of the same kind side by side: each is { icon, name, about, href, off, end }. */
  function tiles(items) {
    return el('div', { class: 'tiles' }, items.map((item) => el(item.href ? 'a' : 'div', { class: 'tile' + (item.off ? ' off' : ''), href: item.href || null },
      sign(item.icon), el('span', { class: 'grow' }, el('b', {}, item.name), el('small', {}, item.about)), item.end || null)))
  }

  /** How the subject of a page stands, before its settings: `kind` is ok, warn, bad or nothing. */
  function standing({ icon: about, title, text, kind, action }) {
    return el('section', { class: 'standing' }, sign(about, kind), el('div', { class: 'grow' }, el('h2', {}, title), text ? el('p', {}, text) : null), action || null)
  }

  /** The plan on a piece of sky: whose it is, its name, a sentence about it, and what can be done. */
  function planSky(label, name, about, action) {
    return el('section', { class: 'plan-sky' }, sky(), el('div', {}, el('span', {}, label), el('h2', { class: 'px' }, name), el('p', {}, about)), action || null)
  }

  /** A file as the folder it is in the app: its sheet, and the front with its name. `open` is what the folder does, `more` the button of its menu. */
  function folder({ id, name, about, open, more, menu: openMenu }) {
    return el('article', { class: 'folder', style: { '--c': colorOf(id) }, oncontextmenu: (event) => { event.preventDefault(); openMenu() } },
      el(open.href ? 'a' : 'button', { type: open.href ? null : 'button', class: 'open', ...open },
        el('svg', { class: 'tab', viewBox: '0 0 104 15', 'aria-hidden': 'true' }, el('path', { d: 'M0 15V10C0 4.5 4.5 0 10 0H76C82 0 84.5 2.5 88 7C91.5 11.5 95 14 104 14V15Z' })),
        el('span', { class: 'spare' }), el('span', { class: 'sheet', 'aria-hidden': 'true' }, [...name.trim()][0]?.toUpperCase() || 'K'), el('span', { class: 'front' })),
      el('div', { class: 'words' }, el('span', { class: 'name', title: name }, name), about), more)
  }

  /** Who you are, and what teammates see: the name is kept with Enter or by going elsewhere, as in the app. */
  function meCard({ name, label, about, seen, portraitLabel, save }) {
    const input = el('input', { class: 'field', value: name, 'aria-label': label, autocomplete: 'name' })
    input.addEventListener('keydown', (event) => { if (event.key === 'Enter') input.blur() })
    input.addEventListener('change', () => save(input.value))
    return el('section', { class: 'me-card' },
      el('div', { class: 'me' }, portrait(name, 64, portraitLabel), el('div', { class: 'grow' }, el('label', { class: 'stack' }, label, input), el('p', {}, about))),
      el('div', { class: 'seen', 'aria-hidden': 'true' }, el('span', {}, seen),
        el('div', { class: 'cursor', style: { '--c': creatureColor(name) } }, el('svg', { viewBox: '0 0 18 18' }, el('path', { d: 'M1 1L17 8L10.4 10L7.4 16.4Z' })), el('b', {}, portrait(name, 16, ''), name))))
  }

  // ---------- Feedback ----------

  /** Says something for a moment: done with a check, or what went wrong with `tone` 'wrong'. */
  function toast(message, tone) {
    document.querySelectorAll('.toast').forEach((node) => node.remove())
    const wrong = tone === 'wrong'
    const node = el('div', { class: 'toast' + (wrong ? ' wrong' : ''), role: wrong ? 'alert' : 'status' },
      el('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, el('circle', { cx: 12, cy: 12, r: 12 }), el('path', { d: wrong ? 'M12 6.6v6.4M12 16.9v.1' : 'M7.4 12.4l3.2 3.2l6-6.6', pathLength: 1 })),
      el('span', {}, message))
    document.body.append(node)
    setTimeout(() => { node.classList.add('leaves'); setTimeout(() => node.remove(), 160) }, wrong ? 5000 : 3000)
  }
  async function copy(text, label) {
    try { await navigator.clipboard.writeText(text); toast(label || t('Copied')) } catch { toast(t('Copy failed: select the text instead'), 'wrong') }
  }

  // ---------- Popovers: menus and the dropdown ----------

  let pop = null
  let popAnchor = null
  function closePop() {
    if (!pop) return
    pop.remove(); pop = null
    if (popAnchor) { popAnchor.setAttribute('aria-expanded', 'false'); popAnchor = null }
  }
  function openPop(anchor, children, opts) {
    closePop()
    popAnchor = anchor
    anchor.setAttribute('aria-expanded', 'true')
    pop = el('div', { class: 'pop', role: (opts && opts.role) || 'menu' }, children)
    document.body.append(pop)
    const rect = anchor.getBoundingClientRect()
    const width = Math.max(pop.offsetWidth, opts && opts.matchWidth ? rect.width : 0)
    if (opts && opts.matchWidth) pop.style.minWidth = rect.width + 'px'
    const below = rect.bottom + 6 + pop.offsetHeight < window.innerHeight
    pop.style.top = (below ? rect.bottom + 6 : Math.max(8, rect.top - 6 - pop.offsetHeight)) + 'px'
    const left = opts && opts.alignLeft ? rect.left : rect.right - width
    pop.style.left = Math.max(8, Math.min(window.innerWidth - width - 8, left)) + 'px'
    const first = pop.querySelector('[aria-selected="true"], button, a')
    if (first) first.focus()
    return pop
  }
  document.addEventListener('click', (event) => { if (pop && !pop.contains(event.target) && !(popAnchor && popAnchor.contains(event.target))) closePop() }, true)
  document.addEventListener('keydown', (event) => {
    // Escape closes the open menu first, and the dialog only once no menu is open.
    if (event.key === 'Escape') {
      const anchor = popAnchor
      if (pop) closePop()
      else closeDialog()
      if (anchor) anchor.focus()
    }
    if (pop && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const items = [...pop.querySelectorAll('button, a')]
      const index = items.indexOf(document.activeElement)
      const next = items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]
      if (next) { event.preventDefault(); next.focus() }
    }
  })
  window.addEventListener('resize', closePop)

  function menu(anchor, items) {
    openPop(anchor, items, {})
  }

  /** A Kalka dropdown: options [{ value, label, desc?, color? }]. */
  function dropdown({ value, options, onChange, label, wide, disabled }) {
    let current = value
    const swatch = el('span', { class: 'swatch' })
    const text = el('span', { class: 'txt' })
    const button = el('button', { type: 'button', class: 'dd-btn', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': label, disabled: disabled || null }, swatch, text, el('span', { class: 'chev' }, icon('arrow-down-01', 14)))
    function paint() {
      const option = options.find((o) => o.value === current) || options[0]
      text.textContent = option ? option.label : ''
      swatch.style.setProperty('--c', (option && option.color) || 'var(--blue)')
      swatch.hidden = !(option && option.color)
    }
    button.addEventListener('click', () => {
      if (popAnchor === button) { closePop(); return }
      openPop(button, options.map((o) => el('button', {
        type: 'button', class: 'opt', role: 'option', 'aria-selected': String(o.value === current),
        onclick: async () => {
          closePop(); button.focus()
          if (o.value === current) return
          const previous = current
          current = o.value; paint()
          try { await onChange(o.value) } catch (error) { current = previous; paint(); toast(error.message, 'wrong') }
        }
      },
      o.color ? el('span', { class: 'swatch', style: { '--c': o.color } }) : null,
      el('span', { class: 'body' }, el('span', {}, o.label), o.desc ? el('span', {}, o.desc) : null),
      o.value === current ? icon('tick-02', 16) : null)), { role: 'listbox', matchWidth: true })
    })
    paint()
    return el('div', { class: 'dd' + (wide ? ' wide' : '') }, button)
  }

  // ---------- Dialogs ----------

  let dialogNode = null
  let dialogReturn = null
  function closeDialog() {
    if (!dialogNode) return
    dialogNode.remove(); dialogNode = null
    if (dialogReturn && dialogReturn.focus) dialogReturn.focus()
  }
  function dialog(title, lead, body, foot, opts) {
    closeDialog()
    dialogReturn = document.activeElement
    const box = el('section', { class: 'glass dialog' + (opts && opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'k-dialog-title' },
      el('div', { class: 'dialog-head' }, el('div', {}, el('h2', { id: 'k-dialog-title' }, title), lead ? el('p', {}, lead) : null),
        el('button', { type: 'button', class: 'icon-btn', 'aria-label': t('Close'), onclick: closeDialog }, icon('cancel-01', 16))),
      el('div', { class: 'dialog-body' }, body),
      foot ? el('div', { class: 'dialog-foot' }, foot) : null)
    dialogNode = el('div', { class: 'scrim', onclick: (event) => { if (event.target === dialogNode) closeDialog() } }, box)
    document.body.append(dialogNode)
    const first = box.querySelector('input, textarea, .dd-btn, button:not(.icon-btn)')
    if (first) first.focus()
    return box
  }
  /** A dialog that asks for confirmation; resolves true when confirmed. */
  function confirmDialog(title, text, action, danger) {
    return new Promise((resolve) => {
      dialog(title, null, el('p', { style: { margin: 0, color: 'var(--sub)' } }, text), [
        el('button', { type: 'button', class: 'btn ghost', onclick: () => { closeDialog(); resolve(false) } }, t('Cancel')),
        el('button', { type: 'button', class: 'btn' + (danger ? ' danger' : ''), onclick: () => { closeDialog(); resolve(true) } }, action)
      ])
    })
  }

  // ---------- Forms ----------

  function form(fields, submit, onSubmit) {
    const error = el('p', { class: 'error', role: 'alert' })
    const node = el('form', { novalidate: true, onsubmit: async (event) => {
      event.preventDefault()
      error.textContent = ''
      const button = node.querySelector('button[type=submit]')
      if (button) button.disabled = true
      try { await onSubmit(Object.fromEntries(new FormData(node))) } catch (e) { error.textContent = e.message } finally { if (button) button.disabled = false }
    } },
    fields.map((f) => {
      const input = el('input', { class: 'field' + (f.code ? ' code-input' : ''), name: f.name, type: f.type || 'text', value: f.value, placeholder: f.placeholder, autocomplete: f.autocomplete, inputmode: f.inputmode, maxlength: f.maxlength, readonly: f.readonly })
      // A password can be shown, to check what was typed.
      const reveal = f.type === 'password'
        ? el('button', { type: 'button', class: 'reveal', 'aria-label': t('Show password'), 'aria-pressed': 'false', onclick: (event) => {
            const shown = input.type === 'password'
            input.type = shown ? 'text' : 'password'
            event.currentTarget.setAttribute('aria-pressed', String(shown))
            event.currentTarget.setAttribute('aria-label', t(shown ? 'Hide password' : 'Show password'))
            event.currentTarget.replaceChildren(icon(shown ? 'view-off' : 'view', 16))
          } }, icon('view', 16))
        : null
      return el('label', { class: 'stack' }, f.label,
        reveal ? el('span', { class: 'field-wrap' }, input, reveal) : input,
        f.hint ? el('span', {}, f.hint) : null)
    }),
    error, submit)
    return node
  }

  /**
   * A signed-out screen: the sky with the title at the left, the form on the page at the right.
   * `heading` titles the form itself, and `home` is the name beside the logo.
   */
  function screen(title, lead, card, foot, { heading, intro, home } = {}) {
    root.replaceChildren(el('main', { class: 'screen' },
      el('section', { class: 'welcome' }, sky(),
        el('a', { class: 'home', href: '#/' }, mark(28), home || 'Kalka'),
        el('div', { class: 'words' }, el('h1', {}, title), lead ? el('p', { class: 'lead' }, lead) : null)),
      el('section', { class: 'side' },
        el('div', { class: 'card' }, heading ? el('h2', {}, heading) : null, intro ? el('p', {}, intro) : null, card),
        foot ? el('p', { class: 'foot' }, foot) : null)))
  }

  let shown = null
  /**
   * The signed-in frame: the sidebar, then the page on its sheet, under its title and a line about it
   * (`eyebrow`). When the sidebar starts with a `.brand`, phones and tablets show only that brand and a menu button, which opens the rest over the page.
   */
  function shell({ side, eyebrow, title, actions, body }) {
    const parts = [side].flat(Infinity).filter((part) => part != null && part !== false)
    const aside = el('aside', { class: 'k-side' })
    // On a wide screen the sidebar folds to its icons, as Home's does in the app; the choice stays.
    const app = el('div', { class: 'k-app' + (sideCollapsed() ? ' collapsed' : '') })
    const fold = el('button', { type: 'button', class: 'icon-btn k-fold', onclick: () => setSideCollapsed(app, fold, !app.classList.contains('collapsed')) }, icon('sidebar-left', 17))
    setSideCollapsed(app, fold, sideCollapsed())
    if (parts[0] instanceof Element && parts[0].classList.contains('brand')) {
      // Both icons stay in the button and CSS shows one: swapping nodes mid-click would detach the click target.
      const burger = el('button', { type: 'button', class: 'icon-btn k-burger', 'aria-label': t('Menu'), 'aria-expanded': 'false', 'aria-controls': 'k-drawer', onclick: () => sideMenu() },
        icon('menu-01', 20), icon('cancel-01', 20))
      aside.append(el('div', { class: 'k-bar' }, parts[0], fold, burger),
        el('div', { class: 'k-drawer', id: 'k-drawer', onclick: (event) => { if (event.target.closest('a')) sideMenu(false) } }, parts.slice(1)))
    } else aside.append(...parts, fold)
    // A page that is new comes in; the same one drawn again, after a change in it, does not move.
    const before = root.querySelector('.nav [aria-current=page]')
    const from = before && before.getBoundingClientRect()
    const fresh = shown !== title
    shown = title
    app.append(aside,
      el('main', { class: 'k-main' + (fresh ? ' enter' : ''), tabindex: -1 },
        el('header', { class: 'k-head' }, el('div', {}, eyebrow ? el('div', { class: 'eyebrow' }, eyebrow) : null, el('h1', {}, title)), actions ? el('div', { class: 'actions' }, actions) : null),
        body))
    const kept = fresh ? 0 : root.querySelector('.k-main')?.scrollTop || 0
    root.replaceChildren(app)
    if (fresh) window.scrollTo(0, 0)
    const main = app.lastElementChild
    main.scrollTop = kept
    // The page scrolls, not the window: the keys that scroll must reach it.
    main.focus({ preventScroll: true })
    const now = app.querySelector('.nav [aria-current=page]')
    if (now && fresh) glide(from, now)
  }

  const SIDE_COLLAPSED_KEY = 'kalka:console-sidebar-collapsed'
  function sideCollapsed() { try { return localStorage.getItem(SIDE_COLLAPSED_KEY) === '1' } catch { return false } }
  function setSideCollapsed(app, button, collapsed) {
    app.classList.toggle('collapsed', collapsed)
    const label = t(collapsed ? 'Expand sidebar' : 'Collapse sidebar')
    button.setAttribute('aria-label', label)
    button.setAttribute('title', label)
    button.setAttribute('aria-expanded', String(!collapsed))
    try { localStorage.setItem(SIDE_COLLAPSED_KEY, collapsed ? '1' : '0') } catch {}
  }

  /** Opens, closes or toggles the phone menu of the current frame. */
  function sideMenu(open) {
    const aside = root.querySelector('.k-side')
    const burger = aside && aside.querySelector('.k-burger')
    if (!burger) return
    const next = open ?? !aside.classList.contains('open')
    aside.classList.toggle('open', next)
    burger.setAttribute('aria-expanded', String(next))
  }
  document.addEventListener('click', (event) => { const aside = root.querySelector('.k-side.open'); if (aside && !aside.contains(event.target)) sideMenu(false) })
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !root.querySelector('.k-side.open')) return
    sideMenu(false)
    root.querySelector('.k-burger').focus()
  })

  function nav(items, active) {
    return el('nav', { class: 'nav', 'aria-label': t('Sections') }, items.map((item) => item.group
      ? el('span', { class: 'group' }, item.group)
      : el('a', { href: item.href, title: item.label, 'aria-current': item.id === active ? 'page' : null }, icon(item.icon, 16), el('span', { class: 'label-text' }, item.label), item.count != null ? el('span', { class: 'count' }, String(item.count)) : null)))
  }

  /** Passwordless sign-in: the email, then the six digits sent to it. */
  function codeSignIn({ api, title, lead, top, bottom, done, error, foot }) {
    function stepEmail(message) {
      screen(title, lead, [
        message ? el('p', { class: 'error' }, message) : null,
        top || null,
        form([{ name: 'email', label: t('Email'), type: 'email', autocomplete: 'email', placeholder: t('you@company.com') }],
          el('button', { type: 'submit', class: 'btn', style: { height: '42px' } }, t('Continue with email')),
          async (values) => { await api('POST', '/api/cloud/auth/code', { email: values.email }); stepCode(values.email) }),
        bottom || null
      ], foot)
    }
    function stepCode(email) {
      const node = form([{ name: 'code', label: t('Code'), autocomplete: 'one-time-code', inputmode: 'numeric', maxlength: 6, code: true, placeholder: '000000' }],
        el('button', { type: 'submit', class: 'btn', style: { height: '42px' } }, t('Sign in')),
        async (values) => done(await api('POST', '/api/cloud/auth/code/verify', { email, code: values.code })))
      const input = node.querySelector('input')
      input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 6); if (input.value.length === 6) node.requestSubmit() })
      screen(t('Check your email'), t('We sent a six-digit code to {0}. It works for 10 minutes.', email), [node,
        el('div', { class: 'links' },
          el('a', { href: '#', onclick: async (event) => { event.preventDefault(); try { await api('POST', '/api/cloud/auth/code', { email }); toast(t('New code sent')) } catch (e) { toast(e.message, 'wrong') } } }, t('Send a new code')),
          el('a', { href: '#', onclick: (event) => { event.preventDefault(); stepEmail() } }, t('Use another email')))], foot)
      input.focus()
    }
    stepEmail(error)
  }

  /** Calls a JSON API with a stored Bearer session; `onSignedOut` runs when it is refused. */
  function client(tokenKey, onSignedOut) {
    const token = () => stored(tokenKey)
    async function api(method, path, body, bearer) {
      const headers = {}
      if (body !== undefined) headers['Content-Type'] = 'application/json'
      const auth = bearer || token()
      if (auth) headers.Authorization = 'Bearer ' + auth
      const response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
      const data = await response.json().catch(() => ({}))
      if (response.status === 401 && !bearer && !path.includes('/auth/')) { store(tokenKey, null); onSignedOut() }
      if (!response.ok) { const error = new Error(data.error ? t(data.error) : t('Request failed ({0})', response.status)); error.status = response.status; throw error }
      return data
    }
    return { api, token, setToken: (value) => store(tokenKey, value) }
  }

  window.K = {
    root, t, plural, number, language, languagePicker, locale, el, icon, mark, sky, themeToggle, toggleTheme, setTheme, themePicker, isDark, when, money, compact, bytes, colorOf, hash,
    px, tip, stat, bars, meter, waffle, seats, creatureColor, portrait, state, settingsRow, settingsSection, usageRow, planSky, standing, sign, tiles, folder, meCard, toast, copy, menu, closePop, dropdown, dialog, closeDialog,
    confirmDialog, form, screen, shell, nav, codeSignIn, client, stored, store
  }
})()
