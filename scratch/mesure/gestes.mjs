// Mesure les gestes d'une Kalka installée sur un fichier : images par seconde, images perdues, et où part le temps.
//   node gestes.mjs --app <binaire> [--dir <dossier Electron>] [--arg …] [--set clé=valeur (localStorage)] --out <dossier> fichier.fig [autre.fig …]
// Profil temporaire : ni les réglages ni les documents de la vraie app ne sont lus ou changés. Seule l'app lancée ici est fermée.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, platform, release, tmpdir, totalmem } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { app: { type: 'string' }, dir: { type: 'string' }, out: { type: 'string' }, arg: { type: 'string', multiple: true, default: [] }, rounds: { type: 'string', default: '2' }, rest: { type: 'string', default: '45' }, set: { type: 'string', multiple: true, default: [] } } })
if (!values.app || !values.out || !positionals.length) throw new Error('Usage : node gestes.mjs --app <binaire> --out <dossier> fichier.fig')
const PORT = 9391
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const json = (path) => fetch(`http://127.0.0.1:${PORT}${path}`).then((r) => r.json())
async function until(what, ms, check) { const end = Date.now() + ms; while (Date.now() < end) { const v = await check().catch(() => null); if (v) return v; await wait(60) } throw new Error(`Trop long : ${what}`) }
async function connect(url) {
  const socket = new WebSocket(url); await new Promise((ok, no) => Object.assign(socket, { onopen: ok, onerror: no }))
  let last = 0; const pending = new Map(), heard = new Map()
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id) } else heard.get(m.method)?.(m.params) }
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++last; pending.set(id, ({ error, result }) => (error ? no(new Error(error.message)) : ok(result))); socket.send(JSON.stringify({ id, method, params })) })
  const run = async (expression) => { const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text); return result.value }
  return { send, run, on: (event, f) => heard.set(event, f), close: () => socket.close() }
}
const RECORD = `void (() => { const d = []; let p = 0, on = true; const tick = (n) => { if (p) d.push(n - p); p = n; if (on) requestAnimationFrame(tick) }; requestAnimationFrame(tick); window.__frames = () => { on = false; return d } })()`
function summary(deltas, refresh) {
  const s = [...deltas].sort((a, b) => a - b), missed = deltas.reduce((sum, d) => sum + Math.max(0, Math.round(d / refresh) - 1), 0)
  return { fps: +(1000 * deltas.length / deltas.reduce((a, b) => a + b, 0)).toFixed(1), perdues: +(100 * missed / (deltas.length + missed)).toFixed(1), mediane: +s[s.length >> 1].toFixed(1), p95: +s[Math.floor(s.length * .95)].toFixed(1), max: +s.at(-1).toFixed(1) }
}
const BOX = `document.querySelector('[data-test-id="canvas-element"]') ?? [...document.querySelectorAll('canvas')].filter((e) => e.getBoundingClientRect().width > 300).at(-1)`
/** Le cadre le plus proche du centre, et son point de prise sur l'écran. */
const TARGET = `(() => { const s = window.kalka.getStore(), g = s.graph, r = (${BOX}).getBoundingClientRect(), { panX, panY, zoom } = s.state
  let best, near = Infinity; for (const id of g.getNode(s.state.currentPageId).childIds) { const n = g.getNode(id); const x = (n.x + n.width / 2) * zoom + panX, y = (n.y + n.height / 2) * zoom + panY, d = Math.hypot(x - r.width / 2, y - r.height / 2); if (n.visible && !n.locked && d < near) { near = d; best = n } }
  const kid = best.childIds.map((i) => g.getNode(i)).find((n) => n?.visible), hx = kid ? kid.x + kid.width / 2 : best.width * .8, hy = kid ? kid.y + kid.height / 2 : best.height * .8 // prise sur une carte : le fond vide d'un cadre dessine une zone de sélection
  return { id: best.id, x: r.x + (best.x + hx) * zoom + panX, y: r.y + (best.y + hy) * zoom + panY, cornerX: r.x + (best.x + best.width) * zoom + panX, cornerY: r.y + (best.y + best.height) * zoom + panY, cx: r.x + r.width / 2, cy: r.y + r.height / 2 } })()`
/** La carte à prendre de près : le cadre visé, ou sa première carte si le cadre en contient beaucoup. Centrée au zoom 1 ou 0,25. */
const CARD = `(() => { const s = window.kalka.getStore(), g = s.graph, top = ${TARGET}.id; let inside = 0; const count = (id) => { for (const c of g.getNode(id).childIds) { if (++inside > 200) return; count(c) } }; count(top)
  const nested = inside > 200, id = nested ? g.getNode(top).childIds[0] : top, n = g.getNode(id), p = g.getAbsolutePosition(id), r = (${BOX}).getBoundingClientRect()
  s.state.zoom = nested ? 1 : .25; s.state.panX = r.width / 2 - (p.x + n.width / 2) * s.state.zoom; s.state.panY = r.height / 2 - (p.y + n.height / 2) * s.state.zoom; s.requestRepaint(); return id })()`
const AT = (id) => `(() => { const s = window.kalka.getStore(), g = s.graph, n = g.getNode(${JSON.stringify(id)}), p = g.getAbsolutePosition(n.id), r = (${BOX}).getBoundingClientRect(), { panX, panY, zoom } = s.state
  const kid = n.parentId === s.state.currentPageId ? n.childIds.map((i) => g.getNode(i)).find((c) => c?.visible) : null, hx = kid ? kid.x + kid.width / 2 : n.width * .5, hy = kid ? kid.y + kid.height / 2 : n.height * .5
  return { id: n.id, x: r.x + (p.x + hx) * zoom + panX, y: r.y + (p.y + hy) * zoom + panY, cornerX: r.x + (p.x + n.width) * zoom + panX, cornerY: r.y + (p.y + n.height) * zoom + panY, cx: r.x + r.width / 2, cy: r.y + r.height / 2 } })()`
const SHAPE = (id) => `(() => { const n = window.kalka.getStore().graph.getNode(${JSON.stringify(id)}); return [n.x, n.y, n.width, n.height].join() })()`

async function measure(page, browser, refresh, name, gesture) {
  const events = []; browser.on('Tracing.dataCollected', ({ value }) => events.push(...value))
  const done = new Promise((ok) => browser.on('Tracing.tracingComplete', ok))
  await browser.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'cc', 'viz', 'gpu'] } })
  await page.run(RECORD)
  const start = performance.now(); let i = 0
  while (performance.now() - start < 4000) { await gesture(i++); await wait(8) }
  const deltas = await page.run('window.__frames()')
  await browser.send('Tracing.end'); await done
  const threads = {}, spent = {}
  for (const e of events) if (e.name === 'thread_name') threads[e.pid + ':' + e.tid] = e.args.name
  for (const e of events) if (e.ph === 'X' && e.dur) { const k = (threads[e.pid + ':' + e.tid] ?? '?') + ' ' + e.name; spent[k] = (spent[k] ?? 0) + e.dur / 1000 }
  const temps = Object.entries(spent).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, ms]) => `${Math.round(ms)} ms ${k}`)
  return { geste: name, ...summary(deltas, refresh), temps }
}

async function attempt(fig, profile, shot) {
  if (await json('/json/version').catch(() => null)) throw new Error(`Le port ${PORT} est déjà pris`)
  const child = spawn(values.app, [...(values.dir ? ['.'] : []), ...values.arg, `--user-data-dir=${profile}`, '--lang=en-US', `--remote-debugging-port=${PORT}`], { stdio: 'ignore', cwd: values.dir && resolve(values.dir) })
  const gone = new Promise((r) => child.once('exit', r))
  try {
    const target = await until("la fenêtre", 60000, async () => (await json('/json')).find(({ type, url }) => type === 'page' && url.startsWith('kalka-app:')))
    const page = await connect(target.webSocketDebuggerUrl), browser = await connect((await json('/json/version')).webSocketDebuggerUrl)
    await until("l'accueil", 60000, () => page.run("document.getElementById('app')?.childElementCount > 0 && !document.getElementById('boot-splash')"))
    for (const [cle, valeur] of values.set.map((r) => r.split('='))) await page.run(`localStorage.setItem(${JSON.stringify(cle)}, ${JSON.stringify(valeur)})`)
    await page.send('Page.enable'); await page.send('Page.navigate', { url: 'kalka-app://app/design/benchmark' })
    await until("l'éditeur", 60000, () => page.run('Boolean(location.pathname === "/design/benchmark" && window.kalka?.getStore?.())'))
    await page.send('Page.bringToFront'); await wait(3000)
    if (await page.run('document.visibilityState') !== 'visible') throw new Error("La fenêtre n'est pas visible")
    await page.run(RECORD); await wait(1000); const idle = (await page.run('window.__frames()')).sort((a, b) => a - b), refresh = idle[idle.length >> 1]
    await page.run("void (window.__mesure = Object.assign(document.createElement('input'), { type: 'file' }))")
    const { result } = await page.send('Runtime.evaluate', { expression: 'window.__mesure' })
    await page.send('DOM.setFileInputFiles', { files: [fig], objectId: result.objectId })
    await page.run(`void (() => { const d = new DataTransfer(); d.items.add(window.__mesure.files[0]); window.__vide = window.kalka.getStore().graph; window.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })) })()`)
    await until('le document', 120000, () => page.run('(() => { const s = window.kalka.getStore(); return s.graph !== window.__vide && s.graph.getChildren(s.state.currentPageId).length > 0 })()'))
    await wait(5000); await page.run('window.kalka.getStore().zoomToFit()'); await wait(Number(values.rest) * 1000)
    const mouse = (type, x, y, more = {}) => page.send('Input.dispatchMouseEvent', { type, x, y, ...more })
    const key = async (k) => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: 27 }) }
    const held = { button: 'left', buttons: 1, clickCount: 1 }
    const rows = [], gpu = await browser.send('SystemInfo.getInfo').then(({ gpu }) => ({ carte: gpu.devices.map((d) => d.deviceString || d.vendorString).join(), etat: gpu.featureStatus })).catch(() => null)
    const calques = await page.run('window.kalka.getStore().graph.nodeCount ?? window.kalka.getStore().graph.nodes.size')
    for (const proche of [false, true]) {
      const vue = proche ? 'près' : 'page entière'
      const carte = proche ? await page.run(CARD) : null; if (proche) await wait(6000)
      let t = await page.run(carte ? AT(carte) : TARGET)
      rows.push(await measure(page, browser, refresh, `défiler, ${vue}`, (i) => { const way = i % 60 < 30 ? 1 : -1; return mouse('mouseWheel', t.cx, t.cy, { deltaX: 14 * way, deltaY: 9 * way }) })); await wait(4000)
      rows.push(await measure(page, browser, refresh, `zoomer, ${vue}`, (i) => mouse('mouseWheel', t.cx, t.cy, { deltaX: 0, deltaY: i % 60 < 30 ? -6 : 6, modifiers: platform() === 'darwin' ? 4 : 2 }))); await wait(5000)
      if (proche) {
        await page.run(CARD); await page.run(`window.kalka.getStore().select([${JSON.stringify(carte)}])`); await wait(3000); t = await page.run(AT(carte)); await mouse('mouseMoved', t.x, t.y); await wait(500); const before = await page.run(SHAPE(carte))
        await mouse('mousePressed', t.x, t.y, held); await mouse('mouseMoved', t.x + 6, t.y + 6, held); await wait(400)
        rows.push(await measure(page, browser, refresh, `glisser une carte, ${vue}`, (i) => mouse('mouseMoved', t.x + 6 + 120 * Math.sin(i / 25), t.y + 6 + 70 * Math.sin(i / 40), held)))
        await mouse('mouseReleased', t.x + 20, t.y + 20, { ...held, buttons: 0 }); rows.at(-1).fait = (await page.run(SHAPE(carte))) !== before; await wait(2500)
        await page.run('window.kalka.getStore().undoAction()'); await wait(1500)
        await page.run(CARD); await page.run(`window.kalka.getStore().select([${JSON.stringify(carte)}])`); await wait(3000); t = await page.run(AT(carte))
        const size = await page.run(SHAPE(t.id)); await mouse('mouseMoved', t.cornerX, t.cornerY); await mouse('mousePressed', t.cornerX, t.cornerY, held); await mouse('mouseMoved', t.cornerX + 5, t.cornerY + 5, held); await wait(400)
        rows.push(await measure(page, browser, refresh, `redimensionner, ${vue}`, (i) => mouse('mouseMoved', t.cornerX + 60 * Math.sin(i / 25), t.cornerY + 40 * Math.sin(i / 25), held)))
        await mouse('mouseReleased', t.cornerX + 30, t.cornerY + 20, { ...held, buttons: 0 }); { const now = (await page.run(SHAPE(t.id))).split(','), was = size.split(','); rows.at(-1).fait = now[2] !== was[2] }; await wait(2500)
        await page.run('window.kalka.getStore().undoAction()'); await wait(1500); await key('Escape')
      } else {
        await page.run('window.kalka.getStore().zoomToFit()'); await wait(1500); await page.run('window.kalka.getStore().selectAll()'); await wait(3000); t = await page.run(TARGET); const before = await page.run(SHAPE(t.id)), x = t.x, y = t.y
        await mouse('mouseMoved', x, y); await wait(300); await mouse('mousePressed', x, y, held); await mouse('mouseMoved', x + 6, y + 6, held); await wait(500)
        rows.push(await measure(page, browser, refresh, `tout déplacer, ${vue}`, (i) => mouse('mouseMoved', x + 6 + 100 * Math.sin(i / 25), y + 6 + 60 * Math.sin(i / 40), held)))
        rows.at(-1).porte = await page.run('Boolean(window.kalka.getStore().state.carried)')
        const up = performance.now(); await mouse('mouseReleased', x + 60, y + 40, { ...held, buttons: 0 }); await page.run('new Promise((r) => requestAnimationFrame(() => setTimeout(r)))'); rows.at(-1).relachement = Math.round(performance.now() - up)
        rows.at(-1).fait = (await page.run(SHAPE(t.id))) !== before; await wait(3000); await page.run('window.kalka.getStore().undoAction()'); await wait(3000); await page.run('window.kalka.getStore().clearSelection?.()')
      }
    }
    writeFileSync(shot, Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
    const ecran = await page.run('`${innerWidth} × ${innerHeight}, ×${devicePixelRatio}`'); page.close(); browser.close()
    return { calques, refresh: +refresh.toFixed(2), ecran, gpu, rows }
  } finally { child.kill(); await Promise.race([gone, wait(5000)]); if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await gone } await wait(2000) }
}
const out = resolve(values.out); mkdirSync(out, { recursive: true })
const profiles = mkdtempSync(join(tmpdir(), 'kalka-gestes-')); process.on('exit', () => rmSync(profiles, { recursive: true, force: true, maxRetries: 5 }))
const report = { machine: `${cpus()[0].model}, ${Math.round(totalmem() / 2 ** 30)} Go, ${platform()} ${release()}`, app: values.app, reglages: values.set, runs: [] }
for (const fig of positionals.map((p) => resolve(p))) for (let round = 1; round <= Number(values.rounds); round++) {
  if (!existsSync(fig)) throw new Error(`Introuvable : ${fig}`)
  const name = basename(fig)
  try {
    const run = await attempt(fig, join(profiles, `${name}-${round}`), join(out, `${name}-${round}.png`)); report.runs.push({ name, round, ...run })
    console.log(`\n${name}, passage ${round}, ${run.calques} calques, écran ${run.ecran}, ${run.refresh} ms par image, ${run.gpu?.carte ?? ''}`)
    for (const r of run.rows) console.log(`${r.geste} : ${r.fps} images/s, ${r.perdues} % perdues, médiane ${r.mediane}, p95 ${r.p95}, max ${r.max} ms${r.relachement ? `, relâchement ${r.relachement} ms` : ''}${r.fait === false ? ' [GESTE SANS EFFET]' : ''}${r.porte === false ? ' [page non portée]' : ''}`)
  } catch (error) { report.runs.push({ name, round, erreur: String(error) }); console.log(`${name} ${round} : ÉCHEC ${error}`) }
  writeFileSync(join(out, 'gestes.json'), JSON.stringify(report, null, 1))
}
