// Films real gestures on a big file in the installed Kalka, in real time, and writes when each frame was shown.
// node take.mjs --app <binary> --fig <file> --out <folder> [--rest 120] [--record 1] | --attach <port>
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
const { values: V } = parseArgs({ options: { app: { type: 'string' }, fig: { type: 'string' }, out: { type: 'string' }, rest: { type: 'string', default: '120' }, record: { type: 'string', default: '0' }, attach: { type: 'string' }, takes: { type: 'string', default: '1' } } })
const PORT = Number(V.attach ?? 9391), OUT = resolve(V.out); mkdirSync(OUT, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), json = (p) => fetch(`http://127.0.0.1:${PORT}${p}`).then((r) => r.json())
async function until(what, ms, check) { const end = Date.now() + ms; while (Date.now() < end) { const v = await check().catch(() => null); if (v) return v; await wait(80) } throw new Error('Too long: ' + what) }
async function connect(url) {
  const s = new WebSocket(url); await new Promise((ok, no) => Object.assign(s, { onopen: ok, onerror: no })); let last = 0; const pending = new Map()
  s.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id) } }
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++last; pending.set(id, ({ error, result }) => (error ? no(new Error(error.message)) : ok(result))); s.send(JSON.stringify({ id, method, params })) })
  const run = async (e) => { const { result, exceptionDetails: x } = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (x) throw new Error(x.exception?.description ?? x.text); return result.value }
  return { send, run }
}
const profile = mkdtempSync(join(tmpdir(), 'kalka-film-')); let child
process.on('exit', () => { child?.kill(); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }) })
if (!V.attach) { if (await json('/json/version').catch(() => null)) throw new Error('Port taken'); child = spawn(V.app, [`--user-data-dir=${profile}`, '--lang=en-US', `--remote-debugging-port=${PORT}`], { stdio: 'ignore' }) }
const target = await until('window', 60000, async () => (await json('/json')).find(({ type, url }) => type === 'page' && /^kalka-app:|localhost|kalka\.design/.test(url)))
const page = await connect(target.webSocketDebuggerUrl), { run, send } = page
await send('Page.enable')
if (!V.attach) { await until('home', 60000, () => run("document.getElementById('app')?.childElementCount > 0 && !document.getElementById('boot-splash')")); await send('Page.navigate', { url: 'kalka-app://app/design/merry-christmas' }) }
await until('editor', 90000, () => run('Boolean(window.kalka?.getStore?.())')); await send('Page.bringToFront'); await wait(2500)
await run("void (window.__f = Object.assign(document.createElement('input'), { type: 'file' }))")
const { result } = await send('Runtime.evaluate', { expression: 'window.__f' }); await send('DOM.setFileInputFiles', { files: [resolve(V.fig)], objectId: result.objectId })
await run("void (() => { const d = new DataTransfer(); d.items.add(window.__f.files[0]); window.__old = window.kalka.getStore().graph; window.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })) })()")
await until('document', 180000, () => run('(() => { const s = window.kalka.getStore(); return s.graph !== window.__old && s.graph.getChildren(s.state.currentPageId).length > 100 })()')); console.log('document open'); await wait(4000)
const mouse = (type, x, y, o = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...o }), held = { button: 'left', buttons: 1, clickCount: 1 }, mac = await run('/Mac/.test(navigator.platform)'), CMD = mac ? 4 : 2
const key = async (k, code, vk, modifiers) => { for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers }) }
const BOX = "(document.querySelector('[data-test-id=\"canvas-element\"]') ?? [...document.querySelectorAll('canvas')].filter((e) => e.getBoundingClientRect().width > 300).at(-1))"
const VIEW = () => run(`(() => { const s = window.kalka.getStore().state, r = ${BOX}.getBoundingClientRect(); return { z: s.zoom, px: s.panX, py: s.panY, x: r.x, y: r.y, w: r.width, h: r.height } })()`)
const at = (v, x, y) => [v.x + x * v.z + v.px, v.y + y * v.z + v.py]
await key('|', 'Backslash', 220, CMD | 8); await wait(1500) // floating panels, more room for the page
await run('window.kalka.getStore().clearSelection?.()')
const FIT = async () => { await run(`(() => { const s = window.kalka.getStore(), r = ${BOX}.getBoundingClientRect(), z = Math.min(r.width / 44500, (r.height - 20) / 25200) * .985; s.state.zoom = z; s.state.panX = r.width / 2 + 8750 * z; s.state.panY = r.height / 2 - 9200 * z; s.requestRepaint() })()`) }
await FIT()
// a pointer drawn in the page: gestures sent to the app do not move the computer's own
await run(`void (() => { const c = document.createElement('div'); c.id = '__p'; c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;will-change:transform;transform:translate(-90px,-90px)'; c.innerHTML = '<svg width="26" height="30" viewBox="0 0 26 30"><path d="M3 2 L3 23 L8.6 17.9 L12.2 26.2 L16 24.6 L12.4 16.5 L20 16.3 Z" fill="#111" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>'; document.body.append(c)
  const m = document.createElement('div'); m.style.cssText = 'position:fixed;left:0;top:0;width:12px;height:12px;z-index:2147483647;pointer-events:none;background:#000'; m.id = '__m'; document.body.append(m)
  addEventListener('mousemove', (e) => { if (!e.isTrusted) return; c.style.transform = 'translate(' + (e.clientX - 3) + 'px,' + (e.clientY - 2) + 'px)' }, true) })()`)
console.log('resting', V.rest, 's'); for (let s = 0; s < Number(V.rest); s += 30) { await wait(Math.min(30, V.rest - s) * 1000) }
const shot = async (n) => writeFileSync(join(OUT, n + '.jpg'), Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).data, 'base64'))
await shot('before')
const E = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * k * (k * (6 * k - 15) + 10)), S = (k) => k * k * (3 - 2 * k)
// how much a turn of the wheel zooms
let v = await VIEW(); await mouse('mouseMoved', v.x + v.w / 2, v.y + v.h / 2); const probe = v.z; await mouse('mouseWheel', v.x + v.w / 2, v.y + v.h / 2, { deltaX: 0, deltaY: -10, modifiers: CMD }); await wait(600); const K = Math.log((await VIEW()).z / probe) / 10; console.log('wheel', K); await FIT(); await wait(4000)
for (let take = 1; take <= Number(V.takes); take++) {
  await FIT(); await run('window.kalka.getStore().clearSelection?.()'); await wait(5000)
  let rec; if (V.record !== '0') { rec = spawn('screencapture', ['-v', '-x', '-D1', '-V', '34', join(OUT, `take-${take}.mov`)], { stdio: 'inherit' }); await wait(5000) }
  await run("void (() => { const d = []; window.__on = true; const f = (n) => { d.push(n); if (window.__on) requestAnimationFrame(f) }; requestAnimationFrame(f); window.__d = d })()")
  const marks = [], mark = async (n) => marks.push([n, await run('performance.now()')])
  let P = [v.x + v.w * .3, v.y + v.h * .8]; await mouse('mouseMoved', ...P); await wait(400)
  await run("document.getElementById('__m').style.background = '#ff00ff'"); await mark('start'); await run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')
  await wait(300); await run("document.getElementById('__m').style.background = 'transparent'")
  /** Runs `step` for `s` seconds, about 120 times a second. */
  const go = async (s, step) => { const t0 = performance.now(); let k = 0; while (k < 1) { k = Math.min(1, (performance.now() - t0) / 1000 / s); await step(k); await wait(5) } }
  const move = (x, y, s, o) => { const [a, b] = P; return go(s, async (k) => { const e = E(k), bend = Math.sin(e * Math.PI) * 26; P = [a + (x - a) * e, b + (y - b) * e - bend]; await mouse('mouseMoved', ...P, o) }) }
  const zoom = async (to, s) => { const z = (await VIEW()).z, total = Math.log(to / z) / K; let sent = 0; await go(s, async (k) => { const d = total * S(k) - sent; if (Math.abs(d) < .05 && k < 1) return; sent += d; await mouse('mouseWheel', ...P, { deltaX: 0, deltaY: -d, modifiers: CMD }) }) }
  const pan = (dx, dy, s) => { let sx = 0, sy = 0; return go(s, async (k) => { const e = S(k), a = Math.round(dx * e - sx), b = Math.round(dy * e - sy); if (!a && !b) return; sx += a; sy += b; await mouse('mouseWheel', ...P, { deltaX: a, deltaY: b }) }) }
  const BALL = [-108, 4428], full = (await VIEW()).z
  await move(...at(await VIEW(), ...BALL), .8); await mark('zoom in'); await zoom(.42, 2.6); await wait(150)
  await mark('scroll'); await pan(520, 330, 1.3); await pan(-520, -330, 1.3); await wait(100)
  await mark('move one'); let g = at(await VIEW(), BALL[0], BALL[1] + 90); await move(...g, .35); await mouse('mousePressed', ...P, held)
  { const [a, b] = P; await go(2.6, async (k) => { const e = S(k), q = e * Math.PI * 2; P = [a - 230 * Math.sin(q), b + 120 * (1 - Math.cos(q)) * .8]; await mouse('mouseMoved', ...P, held) }) } await mouse('mouseReleased', ...P, { ...held, buttons: 0 }); await wait(250)
  await run('window.kalka.getStore().clearSelection?.()'); await mark('zoom out'); await zoom(full, 2.4); await wait(200)
  await mark('select all'); g = at(await VIEW(), -108, 12000); await move(...g, .5); await key('a', 'KeyA', 65, CMD); await wait(500); const n = await run('window.kalka.getStore().state.selectedIds?.size')
  await mark('move all'); await mouse('mousePressed', ...P, held)
  { const [a, b] = P; await go(4.6, async (k) => { const q = S(k) * Math.PI * 4; P = [a - 105 * Math.sin(q) * (1 - .25 * k), b + 62 * Math.sin(q / 2) * Math.cos(q / 2) * 1.6]; await mouse('mouseMoved', ...P, held) }) }
  await mark('release'); await mouse('mouseReleased', ...P, { ...held, buttons: 0 }); await run('new Promise((r) => requestAnimationFrame(() => setTimeout(r)))'); await mark('released'); await wait(700); await run('window.kalka.getStore().clearSelection?.()'); await wait(700); await mark('end')
  const frames = await run('(window.__on = false, window.__d)'), layers = await run('(() => { const g = window.kalka.getStore().graph; return g.nodeCount ?? g.nodes.size })()')
  const rows = marks.slice(0, -1).map(([name, a], i) => { const b = marks[i + 1][1], f = frames.filter((t) => t >= a && t < b), d = f.slice(1).map((t, j) => t - f[j]); return { name, s: +((b - a) / 1000).toFixed(2), fps: d.length ? +(1000 * d.length / d.reduce((x, y) => x + y, 0)).toFixed(1) : 0, worst: +Math.max(0, ...d).toFixed(1) } })
  console.log('take', take, 'layers', layers, 'selected', n); console.table(rows); writeFileSync(join(OUT, `take-${take}.json`), JSON.stringify({ layers, selected: n, view: await VIEW(), size: await run('[innerWidth, innerHeight, devicePixelRatio, screenX, screenY, outerWidth, outerHeight]'), marks, rows, frames }))
  await shot('after-' + take); if (rec) await new Promise((r) => (rec.exitCode === null ? rec.once('exit', r) : r()))
}
process.exit(0)
