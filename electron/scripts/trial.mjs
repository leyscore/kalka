// Trial only: measures the packaged Mac app and tries it without a GPU and with a first dictation.
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
const release = join(import.meta.dirname, '..', 'release')
const sh = (c) => { try { return execFileSync('bash', ['-c', c], { encoding: 'utf8', cwd: release }).trim() } catch (e) { return `FAILED ${e.message}` } }
console.log('SIZES\n' + sh('ls -l *.dmg *.zip; du -sm mac*/Kalka.app; for f in mac*/Kalka.app/Contents/Resources/native/*; do echo $f $(stat -f %z $f) $(lipo -archs $f); done; ls -l mac*/Kalka.app/Contents/Resources/renderer/assets | grep ort-'))
console.log('DMG\n' + sh('for d in *.dmg; do hdiutil imageinfo $d | grep "^Format:"; time (hdiutil attach -nobrowse -mountpoint /tmp/kv $d >/dev/null && ls /tmp/kv && codesign --verify --deep --strict /tmp/kv/Kalka.app && time ditto /tmp/kv/Kalka.app /tmp/copy.app); hdiutil detach -quiet /tmp/kv; rm -rf /tmp/copy.app; done 2>&1'))
async function open(flags) {
  const child = spawn(join(release, 'mac-arm64/Kalka.app/Contents/MacOS/Kalka'), [`--user-data-dir=${mkdtempSync(join(tmpdir(), 'k-'))}`, '--remote-debugging-port=0', ...flags], { stdio: ['ignore', 'ignore', 'pipe'] })
  const url = await new Promise((ok, no) => { let o = ''; setTimeout(() => no(new Error('no port ' + o)), 60000); child.stderr.on('data', (c) => { o += c; const m = /listening on (ws:\S+)/.exec(o); if (m) ok(m[1]) }) })
  const browser = await chromium.connectOverCDP(url)
  let page; for (let i = 0; i < 100 && !(page = browser.contexts().flatMap((c) => c.pages())[0]); i++) await new Promise((r) => setTimeout(r, 200))
  await page.waitForFunction(() => document.getElementById('app')?.childElementCount > 0, undefined, { timeout: 60000 })
  return { page, close: async () => { await browser.close().catch(() => 0); child.kill() } }
}
for (const flags of [[], ['--disable-gpu']]) {
  try {
    const { page, close } = await open(flags)
    await page.goto('kalka-app://app/?test')
    await page.waitForFunction(() => window.kalka?.getStore?.(), undefined, { timeout: 60000 })
    const info = await page.evaluate(() => {
      const gl = new OffscreenCanvas(1, 1).getContext('webgl2'); const e = gl?.getExtension('WEBGL_debug_renderer_info')
      const store = window.kalka.getStore(); const g = store.graph; const p = store.state.currentPageId
      for (let i = 0; i < 6; i++) { const f = g.createNode('FRAME', p, { name: 'F' + i, x: i * 260, y: 0, width: 240, height: 320, fills: [{ type: 'SOLID', color: { r: 0.1 + i * 0.15, g: 0.4, b: 0.8, a: 1 }, opacity: 1, visible: true }] }); g.createNode('TEXT', f.id, { x: 20, y: 40, width: 200, height: 40, text: 'Kalka ' + i, fontSize: 32 }) }
      store.requestRender?.(); return { gl: gl && (e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'webgl') }
    })
    await new Promise((r) => setTimeout(r, 1500)); await page.keyboard.press('Shift+Digit1'); await new Promise((r) => setTimeout(r, 4000))
    console.log('GPU', flags.join(' ') || 'default', JSON.stringify(info))
    const shot = (await page.screenshot({ type: 'jpeg', quality: 40, scale: 'css' })).toString('base64')
    console.log(`SHOT${flags.length} ` + shot.match(/.{1,4000}/g).join(`\nSHOT${flags.length} `))
    if (!flags.length) {
      const call = (n, ...a) => page.evaluate(async ([n, a]) => { const r = await window.kalkaNative.call(n, ...a); return r?.ok === undefined ? r : r }, [n, a])
      console.log('SPEECH', JSON.stringify(await call('speech.status', 'fr-FR')))
      if ((await call('speech.status', 'fr-FR')).value?.firstModel || (await call('speech.status', 'fr-FR')).firstModel) {
        console.log(JSON.stringify(await call('speech.download', 'whisper-base')))
        for (let i = 0; i < 120; i++) { const s = await call('speech.status', 'fr-FR'); const d = (s.value ?? s).download; if (d.status !== 'downloading') { console.log('DOWNLOAD', JSON.stringify(d)); break } await new Promise((r) => setTimeout(r, 1000)) }
        sh('say -v Thomas -o /tmp/s.aiff "Bonjour, ajoute un bouton bleu sous le titre" || say -o /tmp/s.aiff "Add a blue button under the title"; afconvert -f WAVE -d LEI16@16000 -c 1 /tmp/s.aiff /tmp/s.wav')
        const wav = readFileSync('/tmp/s.wav').toString('base64')
        console.log('HEARD', JSON.stringify(await page.evaluate(async (b) => { const u = Uint8Array.from(atob(b), (c) => c.charCodeAt(0)); let o = 12; const v = new DataView(u.buffer); while (String.fromCharCode(...u.slice(o, o + 4)) !== 'data') o += 8 + v.getUint32(o + 4, true); const i = new Int16Array(u.slice(o + 8, o + 8 + v.getUint32(o + 4, true)).buffer); const t = performance.now(); const r = await window.kalkaNative.call('speech.transcribe', { engine: 'installed', language: 'fr-FR', samples: Float32Array.from(i, (x) => x / 32768) }); return { r, ms: performance.now() - t } }, wav)))
      }
    }
    await close()
  } catch (e) { console.log('TRIAL FAILED', flags, e.stack) }
}
process.exit(0)
