// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
  // ---- The interactions: what each layer does is in its `data-does`.

  const DOES = '[data-does]'
  const read = new WeakMap()
  /** The variant an instance around a layer is in, when a reaction is only of one. */
  const isIn = (layer, [set, variant]) => layer.closest(`[data-turns="${set}"]`)?.dataset.variant === variant
  function reactions(layer, on) {
    if (!layer.dataset?.does) return []
    if (!read.has(layer)) read.set(layer, JSON.parse(layer.dataset.does))
    return read.get(layer).filter((it) => it.on === on && (!it.is || isIn(layer, it.is)))
  }
  /** A layer and those around it; around a window is what opened it. */
  function* around(element) {
    for (let at = element; at instanceof Element; at = at.matches('dialog.window') && at.openedBy ? at.openedBy : at.parentElement) yield at
  }
  function found(element, on, fits = () => true) {
    for (const layer of around(element)) {
      const reaction = reactions(layer, on).find(fits)
      if (reaction) return { layer, reaction }
    }
  }
  const all = (on, root = document) => [...(root.matches?.(DOES) ? [root] : []), ...root.querySelectorAll(DOES)].flatMap((layer) => reactions(layer, on).map((reaction) => ({ layer, reaction })))
  const isShown = (layer) => layer.getClientRects().length > 0
  const named = (action, own) => (action.to ? action.to.map((name) => document.querySelector(`[data-layer="${name}"]`)).filter(Boolean) : [own])

  // ---- Animations, each with a time of its own

  const clocks = new WeakMap()
  const now = () => Number(document.timeline.currentTime ?? performance.now())
  function tracks(layer) {
    const isOwn = ({ target }) => target === layer || ('piece' in target.dataset && target.closest('[data-held]') === layer)
    return layer.getAnimations({ subtree: true }).filter((it) => it instanceof CSSAnimation && isOwn(it.effect))
  }
  const endOf = (list) => Math.max(0, ...list.map((it) => it.effect.getComputedTiming().endTime))
  function clock(layer, list) {
    const { from, since, rate } = clocks.get(layer) ?? { from: 0, since: 0, rate: 0 }
    const film = films.get(layer)
    const at = Math.max(0, from + rate * (now() - since))
    if (film?.loops && film.long) return { at: at % film.long, rate }
    return { at: Math.min(Math.max(endOf(list), film?.long ?? 0), at), rate }
  }
  function set_time(layer, list, from, rate) {
    films.get(layer)?.wake()
    clocks.set(layer, { from, since: now(), rate })
    for (const it of list) {
      if (!rate) it.pause()
      it.playbackRate = rate || 1
      // Not `play`, which would take one that ended before the others back to its own end.
      if (rate) it.startTime = now() - from / rate
      else it.currentTime = from
    }
  }
  /**
   * Films, which a browser cannot hold: each of their pictures is a file of its own once cut out, as none needs those
   * before it. Until then, or when the page is not on a server, a film goes on as it does without a script.
   */
  const films = new Map()
  async function unroll(image) {
    const film = { long: 0, loops: false, wake: () => {} }
    films.set(image, film)
    const bytes = await fetch(image.currentSrc || image.src).then((it) => it.arrayBuffer()).catch(() => null)
    if (!bytes) return void films.delete(image)
    const view = new DataView(bytes)
    const shots = []
    let head = 0
    for (let at = 12; at + 8 <= bytes.byteLength; ) {
      const end = at + 8 + view.getUint32(at + 4, true)
      if (view.getUint8(at + 3) === 0x46) {
        const ends = film.long + (view.getUint32(at + 20, true) & 0xffffff)
        shots.push({ from: at, to: end + (end % 2), ends })
        film.long = ends
      } else if (!shots.length) head = end + (end % 2)
      at = end + (end % 2)
    }
    if (!shots.length) return void films.delete(image)
    const cut = ({ from, to }) => {
      const start = bytes.slice(0, head)
      new DataView(start).setUint32(4, head - 8 + to - from, true)
      return URL.createObjectURL(new Blob([start, bytes.slice(from, to)], { type: 'image/webp' }))
    }
    let shown
    let asked = 0
    const draw = () => {
      asked = 0
      const { at, rate } = clock(image, tracks(image))
      const shot = shots.find((it) => at < it.ends) ?? shots.at(-1)
      // One picture at a time, or none would ever be there.
      if (shot !== shown && image.complete) image.src = (shown = shot).url ??= cut(shot)
      const goes = film.loops ? rate > 0 : rate > 0 ? at < film.long : rate < 0 && at > 0
      if (goes || shot !== shown) film.wake()
    }
    film.wake = () => (asked ||= requestAnimationFrame(draw))
    film.wake()
  }
  document.querySelectorAll('img[data-film]').forEach(unroll)

  function animate(layer, play) {
    const list = tracks(layer)
    const film = films.get(layer)
    if (!list.length && !film) return
    const end = Math.max(endOf(list), film?.long ?? 0)
    const { at, rate } = clock(layer, list)
    if (film) film.loops = play === 'loop'
    const back = play === 'back' || (play === 'turn' && (rate > 0 || (rate === 0 && at > 0)))
    if (!back) set_time(layer, list, rate < 0 ? at : 0, 1)
    else if (Number.isFinite(end)) set_time(layer, list, at, -1)
    else set_time(layer, list, 0, 0)
  }
  /** Puts the animations of a reaction as far as something else is, from 0 to 1. */
  function put(layer, reaction, share) {
    for (const action of reaction.do.filter((it) => it.do === 'animate')) {
      for (const on of named(action, layer)) {
        const list = tracks(on)
        const film = films.get(on)
        if (film) film.loops = false
        const end = Math.max(endOf(list), film?.long ?? 0)
        const far = Math.min(1, Math.max(0, share))
        if (Number.isFinite(end)) set_time(on, list, (action.play === 'back' ? 1 - far : far) * end, 0)
      }
    }
  }

  // ---- Looks

  /** Has elements go to what they become, then leaves them as they were. */
  function ease(elements, takes) {
    if (!takes) return
    for (const it of elements) {
      const was = it.easing ?? it.style.transition
      it.easing = was
      it.style.transition = `all ${takes[0]}ms ${takes[1]}`
      clearTimeout(it.eased)
      it.eased = setTimeout(() => {
        it.style.transition = was
        delete it.easing
      }, takes[0] + 50)
    }
  }
  const dressed = new WeakMap()
  function dress(layer, { look, play, takes }) {
    const looks = dressed.get(layer) ?? new Map()
    dressed.set(layer, looks)
    const key = JSON.stringify(look)
    const wear = (to) => {
      ease([layer], takes)
      for (const [name, value] of Object.entries(to)) layer.style.setProperty(name, value)
    }
    const undress = () => {
      const was = looks.get(key)
      looks.delete(key)
      if (was) wear(was)
    }
    const now_worn = () => Object.fromEntries(Object.keys(look).map((name) => [name, layer.style.getPropertyValue(name)]))
    if (looks.has(key)) {
      if (play !== 'on') return undress()
      // Another look may have come over this one since.
      const over = now_worn()
      wear(look)
      return () => wear(over)
    }
    if (play === 'back') return
    looks.set(key, now_worn())
    wear(look)
    return undress
  }
  function change(layer, { set, variant, takes }) {
    const instance = layer.closest(`[data-turns="${set}"]`)
    if (!instance || instance.dataset.variant === variant) return
    const was = instance.dataset.variant
    ease([instance, ...instance.querySelectorAll('*')], takes)
    instance.dataset.variant = variant
    wait_in(instance, set)
    return () => change(instance, { set, variant: was, takes })
  }

  // ---- Variables

  const values = new Map()
  let sets = 0
  /** Without what adding tenths leaves behind. */
  const short = (n) => Math.round(n * 1e10) / 1e10
  const isTrue = (it) => (it?.color ? true : Boolean(it))
  const number = (it) => {
    if (it === null || it?.color) return NaN
    return typeof it === 'string' && !it.trim() ? NaN : Number(it)
  }
  const words = (it) => String(it?.color ?? (typeof it === 'number' ? short(it) : it))
  const paint = document.createElement('canvas').getContext('2d')
  function color(css) {
    paint.fillStyle = '#000'
    paint.fillStyle = css
    return { color: paint.fillStyle }
  }
  function read_as(css, kind) {
    if (kind === 'number') return Number.isFinite(parseFloat(css)) ? parseFloat(css) : null
    if (kind === 'flag') return css === 'true' || css === '1'
    if (kind === 'color') return color(css)
    return css.replace(/^(["'])(.*)\1$/s, '$2')
  }
  function worth(it, layer) {
    if (!it) return null
    if ('is' in it) return it.kind === 'color' ? color(it.is) : it.is
    if ('var' in it) {
      const { name, kind, was } = it.var
      return read_as(values.get(name) ?? (getComputedStyle(layer).getPropertyValue(name).trim() || was), kind)
    }
    const of = it.of.map((one) => worth(one, layer))
    if (it.sign === 'and') return of.length > 0 && of.every(isTrue)
    if (it.sign === 'or') return of.some(isTrue)
    if (it.sign === 'not') return !isTrue(of[0])
    if (it.sign === 'is_truthy') return isTrue(of[0])
    const [a, b] = of
    if (a === null) return null
    if (it.sign === 'stringify') return words(a)
    const [x, y] = [number(a), number(b)]
    const sure = (n) => (Number.isFinite(n) ? n : null)
    if (it.sign === 'negate') return sure(-x)
    if (b === null || b === undefined) return null
    const isSame = typeof a === typeof b && words(a) === words(b)
    if (it.sign === 'equals') return isSame
    if (it.sign === 'not_equal') return !isSame
    // One word makes the rest words.
    if (it.sign === 'addition' && (typeof a === 'string' || typeof b === 'string')) return words(a) + words(b)
    if (Number.isNaN(x) || Number.isNaN(y)) return null
    if (it.sign === 'addition') return x + y
    if (it.sign === 'subtraction') return x - y
    if (it.sign === 'multiply') return x * y
    if (it.sign === 'divide') return y ? x / y : null
    if (it.sign === 'less_than') return x < y
    if (it.sign === 'less_than_or_equal') return x <= y
    if (it.sign === 'greater_than') return x > y
    if (it.sign === 'greater_than_or_equal') return x >= y
    return null
  }
  function set_variable({ var: { name, kind, was }, modes, to, unit }, layer) {
    const value = worth(to, layer)
    if (value === null) return
    let css = words(value)
    if (kind === 'number') {
      if (Number.isNaN(number(value))) return
      css = `${short(number(value))}${unit}`
    } else if (kind === 'flag' ? typeof value !== 'boolean' : kind === 'color' ? !value.color : value.color) return
    else if (kind === 'text' && was.startsWith('"')) css = JSON.stringify(css)
    const before = values.get(name)
    if (before === css) return
    return hold_value(name, modes, css)
  }
  function hold_value(name, modes, css) {
    const before = values.get(name)
    if (css === undefined) values.delete(name)
    else values.set(name, css)
    // It holds whatever the mode.
    for (const it of [document.documentElement, ...document.querySelectorAll(`[${modes}]`)]) css === undefined ? it.style.removeProperty(name) : it.style.setProperty(name, css)
    // Two that change each other would never stop.
    if (++sets === 1) setTimeout(() => (sets = 0))
    if (sets <= 50) for (const { layer, reaction } of all('changed')) if (reaction.var === name && isShown(layer)) start(layer, reaction)
    return () => hold_value(name, modes, before)
  }
  function set_mode({ name, mode }) {
    const all = [document.documentElement, ...document.querySelectorAll(`[${name}]`)].map((it) => [it, it.getAttribute(name)])
    for (const [it] of all) it.setAttribute(name, mode)
    return () => all.forEach(([it, was]) => (was === null ? it.removeAttribute(name) : it.setAttribute(name, was)))
  }

  // ---- Doing it

  function play_media(layer, { what, by }) {
    const video = layer.matches('video, audio') ? layer : layer.querySelector('video, audio')
    if (!video) return
    const go = (on) => (on ? video.play().catch(() => {}) : video.pause())
    if (what === 'play') go(true)
    else if (what === 'pause') go(false)
    else if (what === 'toggle_play_pause') go(video.paused)
    else if (what === 'mute') video.muted = true
    else if (what === 'unmute') video.muted = false
    else if (what === 'toggle_mute_unmute') video.muted = !video.muted
    else if (what === 'skip_forward') video.currentTime += by
    else if (what === 'skip_backward') video.currentTime -= by
    else if (what === 'skip_to') video.currentTime = by
  }
  /** Does one thing. What undoes it comes back, for what lasts as long as a hover. */
  function act(layer, action, lasts) {
    const window = layer.closest('dialog.window')
    switch (action.do) {
      case 'animate':
        named(action, layer).forEach((it) => animate(it, action.play))
        return () => named(action, layer).forEach((it) => animate(it, action.play === 'back' ? 'on' : 'back'))
      case 'style': {
        const undo = named(action, layer).map((it) => dress(it, action))
        return () => undo.forEach((it) => it?.())
      }
      case 'change':
        return change(layer, action)
      case 'set':
        return set_variable(action, layer)
      case 'mode':
        return set_mode(action)
      case 'media':
        return void named(action, layer).forEach((it) => play_media(it, action))
      case 'scroll':
        return void named(action, layer)[0]?.scrollIntoView({ behavior: action.smooth ? 'smooth' : 'auto' })
      case 'open': {
        open(action.window, layer, action.swaps, action.offset ?? undefined, !lasts)
        const box = document.getElementById(action.window)
        if (box) begin(box)
        return () => box?.close()
      }
      case 'close':
        return void window?.close()
      case 'back':
        return void (window ? window.close() : history.back())
      case 'go':
        if (action.new) globalThis.open(action.url, '_blank', 'noopener')
        else if (new URL(action.url, location.href).href !== location.href) location.href = action.url
    }
  }
  /** Does a list of things one after the other. `undo` is what takes them back, when they last. */
  function run(layer, actions, undo) {
    for (const [n, action] of actions.entries()) {
      if (action.do === 'wait') {
        const later = setTimeout(() => layer.isConnected && run(layer, actions.slice(n + 1), undo), action.time)
        undo?.push(() => clearTimeout(later))
        return
      }
      if (action.do === 'if') run(layer, action.blocks.find((it) => !it.if || isTrue(worth(it.if, layer)))?.do ?? [], undo)
      else {
        const back = act(layer, action, undo)
        if (back) undo?.push(back)
      }
    }
  }
  function start(layer, reaction, undo, actions = reaction.do) {
    if (!reaction.after || reaction.on === 'delay') return run(layer, actions, undo)
    const later = setTimeout(() => run(layer, actions, undo), reaction.after)
    undo?.push(() => clearTimeout(later))
  }

  // ---- What lasts as long as the pointer stays

  const held = {}
  function hold(on, element) {
    const next = element && found(element, on)
    const was = held[on]
    // What it changed under the pointer may not ask for it again.
    if (was && (next ? next.layer === was.layer : element && [...around(element)].includes(was.layer))) return
    delete held[on]
    was?.undo.reverse().forEach((it) => it())
    if (!next) return
    const undo = []
    held[on] = { layer: next.layer, undo }
    start(next.layer, next.reaction, undo)
  }

  // ---- The pointer

  /** Where a layer is when nothing moves it but the scroll. */
  function rest(layer) {
    if (!(layer instanceof HTMLElement)) return layer.getBoundingClientRect()
    let [x, y, isFixed] = [0, 0, false]
    for (let at = layer; at; at = at.offsetParent) {
      x += at.offsetLeft + (at === layer ? 0 : at.clientLeft)
      y += at.offsetTop + (at === layer ? 0 : at.clientTop)
      isFixed ||= getComputedStyle(at).position === 'fixed'
    }
    for (let up = layer.parentElement; up && up !== document.body && up !== document.documentElement; up = up.parentElement) {
      x -= up.scrollLeft
      y -= up.scrollTop
    }
    if (!isFixed) [x, y] = [x - scrollX, y - scrollY]
    return new DOMRect(x, y, layer.offsetWidth, layer.offsetHeight)
  }
  const pulls = new WeakMap()
  /** Has a layer go so far from where it is, on top of what it plays. */
  function pull(layer, to, takes = 250) {
    const was = pulls.get(layer)
    if (was ? was.to[0] === to[0] && was.to[1] === to[1] : !to[0] && !to[1]) return
    const far = was ? was.move.effect.getComputedTiming().progress ?? 1 : 0
    const from = was ? was.to.map((end, n) => was.from[n] + (end - was.from[n]) * far) : [0, 0]
    const at = ([x, y]) => ({ translate: `${x}px ${y}px` })
    const move = layer.animate([at(from), at(to)], { duration: takes, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'both', composite: 'add' })
    was?.move.cancel()
    pulls.set(layer, { from, to, move })
  }
  function lead(over, was, event) {
    for (const layer of was) {
      if (over.includes(layer)) continue
      for (const reaction of reactions(layer, 'follow')) for (const action of reaction.do.filter((it) => it.do === 'follow')) named(action, layer).forEach((it) => pull(it, [0, 0]))
    }
    for (const layer of over) {
      for (const reaction of reactions(layer, 'follow')) {
        const box = rest(layer)
        if (!box.width) continue
        put(layer, reaction, (event.clientX - box.x) / box.width)
        const to = [event.clientX - box.x - box.width / 2, event.clientY - box.y - box.height / 2]
        for (const action of reaction.do.filter((it) => it.do === 'follow')) named(action, layer).forEach((it) => pull(it, to.map((n) => n * action.by)))
      }
    }
  }
  let under = []
  let pressed = null
  /** A gesture was made: the click that ends it is none. */
  let isUsed = false
  function moved(element, event) {
    const over = element ? [...around(element)] : []
    const was = under
    under = over
    if (over[0] !== was[0]) {
      for (const layer of was) if (!over.includes(layer)) reactions(layer, 'leave').forEach((it) => start(layer, it))
      for (const layer of over) if (!was.includes(layer)) reactions(layer, 'enter').forEach((it) => start(layer, it))
      hold('hover', element)
    }
    lead(over, was, event)
  }
  document.addEventListener('pointermove', (event) => {
    moved(event.target, event)
    if (!pressed) return
    const [x, y] = [event.clientX - pressed.x, event.clientY - pressed.y]
    if (!pressed.isDragged && Math.hypot(x, y) > 6) {
      pressed.isDragged = true
      clearTimeout(pressed.long)
      const drag = found(pressed.on, 'drag')
      if (drag) isUsed = true
      if (drag?.reaction.pulls) pressed.pulls = drag
      else if (drag) start(drag.layer, drag.reaction)
    }
    if (pressed.pulls) pull(pressed.pulls.layer, [x, y], 0)
  })
  document.addEventListener('pointerout', (event) => event.relatedTarget || moved(null, event))
  document.addEventListener('pointerdown', (event) => {
    isUsed = false
    if (event.button) return
    pressed = { on: event.target, x: event.clientX, y: event.clientY }
    const long = found(event.target, 'long')
    if (long) {
      const { on } = pressed
      pressed.long = setTimeout(() => {
        isUsed = true
        if (on.isConnected) run(long.layer, long.reaction.do)
      }, long.reaction.after || 500)
    }
    const down = found(event.target, 'down')
    if (down) start(down.layer, down.reaction)
    hold('press', event.target)
  })
  function let_go(event) {
    if (!pressed) return
    const was = pressed
    pressed = null
    clearTimeout(was.long)
    hold('press', null)
    if (event.type === 'pointercancel') return was.pulls && pull(was.pulls.layer, [0, 0])
    if (was.pulls) {
      start(was.pulls.layer, was.pulls.reaction)
      pull(was.pulls.layer, [0, 0])
    }
    const up = found(event.target, 'up')
    if (up) start(up.layer, up.reaction)
    const [x, y] = [event.clientX - was.x, event.clientY - was.y]
    if (Math.hypot(x, y) <= 30) return
    const way = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'bottom' : 'top'
    const swipe = found(was.on, 'swipe', (it) => it.way === way)
    if (!swipe) return
    isUsed = true
    start(swipe.layer, swipe.reaction)
  }
  document.addEventListener('pointerup', let_go)
  document.addEventListener('pointercancel', let_go)
  // The browser drags links and pictures itself.
  document.addEventListener('dragstart', (event) => (found(event.target, 'drag') || found(event.target, 'swipe')) && event.preventDefault())
  document.addEventListener(
    'click',
    (event) => {
      if (isUsed) {
        isUsed = false
        event.preventDefault()
        return event.stopPropagation()
      }
      for (const at of around(event.target)) {
        const [reaction] = reactions(at, 'click')
        if (reaction) {
          // A link still opens beside when it is asked to.
          if (event.ctrlKey || event.metaKey || event.shiftKey) return
          // What a control does of its own comes too.
          if (event.target.closest('a[href]') || !at.contains(event.target.closest(CONTROL)) || isOff(event.target)) event.preventDefault()
          return start(at, reaction)
        }
        if (at.matches('a[href], [data-opens], [data-closes], [data-back]')) return
      }
    },
    true,
  )
  document.addEventListener('dblclick', (event) => {
    const double = found(event.target, 'double')
    if (double) start(double.layer, double.reaction)
  })

  // ---- Keys pressed together

  const keys = new Set()
  document.addEventListener('keyup', () => keys.clear())
  addEventListener('blur', () => keys.clear())
  document.addEventListener('keydown', (event) => {
    if (event.repeat || event.defaultPrevented || event.target.closest?.('input, textarea, select, [contenteditable]')) return
    keys.add(event.keyCode)
    const isIt = ({ layer, reaction }) => isShown(layer) && reaction.keys.length === keys.size && reaction.keys.every((key) => keys.has(key))
    const box = [...document.querySelectorAll('dialog[open]')].at(-1)
    const it = (box && all('key', box).findLast(isIt)) || all('key').findLast(isIt)
    if (!it) return
    event.preventDefault()
    start(it.layer, it.reaction)
  })

  // ---- What time, the scroll and videos bring

  const seen = new WeakMap()
  function look_around() {
    const view = document.documentElement
    for (const on of ['in', 'out', 'scroll']) {
      for (const { layer, reaction } of all(on)) {
        if (!isShown(layer)) continue
        const box = rest(layer)
        let is
        if (on === 'scroll') {
          const far = scrollY / Math.max(1, view.scrollHeight - innerHeight)
          put(layer, reaction, reaction.whole ? far : (innerHeight - box.y) / Math.max(1, innerHeight + box.height))
          is = far > 0
        } else {
          const high = Math.min(box.bottom, innerHeight) - Math.max(box.y, 0)
          is = box.right > 0 && box.x < innerWidth && high > 0 && (high >= 0.2 * box.height || high >= 0.2 * innerHeight)
        }
        const was = seen.get(reaction) ?? false
        seen.set(reaction, is)
        if (on === 'out' ? was && !is : !was && is) start(layer, reaction, undefined, reaction.do.filter((it) => on !== 'scroll' || it.do !== 'animate'))
      }
    }
  }
  let isLooking = false
  function look_soon() {
    if (isLooking) return
    isLooking = true
    requestAnimationFrame(() => {
      isLooking = false
      look_around()
    })
  }
  for (const name of ['scroll', 'resize', 'load']) addEventListener(name, look_soon, { capture: true, passive: true })

  const heard = new WeakMap()
  document.addEventListener(
    'timeupdate',
    ({ target }) => {
      const was = heard.get(target) ?? 0
      heard.set(target, target.currentTime)
      const hit = found(target, 'hit', (it) => (was < it.at || !was) && it.at <= target.currentTime && target.currentTime - was < 1)
      if (hit) start(hit.layer, hit.reaction)
      // One that starts again says nothing of its end.
      if (target.loop && target.currentTime < was && target.duration - was < 1) ended(target)
    },
    true,
  )
  function ended(video) {
    const end = found(video, 'end')
    if (end) start(end.layer, end.reaction)
  }
  document.addEventListener('ended', ({ target }) => ended(target), true)

  const waits = new WeakMap()
  /** What a layer does some time after it is there. */
  function wait_in(root, set) {
    for (const { layer, reaction } of all('delay', root)) {
      // Of an instance that changed, only what is of its new variant.
      if ((set && reaction.is?.[0] !== set) || !isShown(layer)) continue
      clearTimeout(waits.get(reaction))
      waits.set(reaction, setTimeout(() => (!reaction.is || isIn(layer, reaction.is)) && isShown(layer) && run(layer, reaction.do), reaction.after ?? 0))
    }
  }
  function begin(root) {
    for (const layer of [root, ...root.querySelectorAll(DOES)]) {
      const ways = reactions(layer, 'swipe').map((it) => it.way)
      // A finger that drags does not scroll.
      if (reactions(layer, 'drag').length) layer.style.touchAction = 'none'
      else if (ways.length) layer.style.touchAction = ways.some((it) => it === 'top' || it === 'bottom') ? 'none' : 'pan-y'
    }
    for (const { layer, reaction } of all('opens', root)) if (isShown(layer)) start(layer, reaction)
    wait_in(root)
    look_soon()
  }
  begin(document.body)
