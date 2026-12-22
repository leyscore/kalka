// Updates the public 0.2.2 to the public latest release and reports what is left on disk.
import { execFileSync, execSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, readdirSync, openSync, writeSync, closeSync, mkdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const scenario = process.argv[2]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sh = (c) => { try { return execSync(c, { encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] }).trim() } catch (e) { return `(${e.status}) ${e.stdout ?? ''}${e.stderr ?? ''}`.trim() } }
const say = (...a) => console.log(`[${scenario}]`, ...a)

sh('pkill -x Kalka'); await sleep(1000)
sh('launchctl remove design.kalka.app.ShipIt')
const cache = join(homedir(), 'Library/Caches/design.kalka.app.ShipIt')
rmSync(cache, { recursive: true, force: true })
sh('defaults -currentHost delete design.kalka.app.ShipIt')
sh('chflags -R nouchg /Applications/Kalka.app; rm -rf /Applications/Kalka.app')

let parent = '/Applications'
if (scenario.startsWith('other-volume')) {
  sh('hdiutil detach /Volumes/KalkaTest -force; rm -f test.dmg')
  say(sh('hdiutil create -size 1500m -fs APFS -volname KalkaTest test.dmg && hdiutil attach test.dmg'))
  parent = '/Volumes/KalkaTest/app'; mkdirSync(parent)
}
say('copying'); execFileSync('ditto', ['-x', '-k', 'kalka.zip', parent])
const app = join(parent, 'Kalka.app')
const version = () => existsSync(join(app, 'Contents/Info.plist')) ? sh(`defaults read "${app}/Contents/Info.plist" CFBundleShortVersionString`) : 'NO APP'
say('macOS', sh('sw_vers -productVersion'), 'volume of app', statSync(app).dev, 'volume of temp', statSync(tmpdir()).dev, 'startup /', statSync('/').dev, 'before', version())

say('starting'); const child = spawn(join(app, 'Contents/MacOS/Kalka'), [`--user-data-dir=${mkdtempSync(join(tmpdir(), 'kalka-'))}`, '--remote-debugging-port=0'], { stdio: ['ignore', 'ignore', 'pipe'] })
const endpoint = await new Promise((resolve, reject) => {
  let out = ''
  setTimeout(() => reject(new Error('no port ' + out)), 60000).unref()
  child.stderr.on('data', (d) => { out += d; const m = /DevTools listening on (ws:\S+)/.exec(out); if (m) resolve(m[1]) })
})
const browser = await chromium.connectOverCDP(endpoint)
let page
for (let i = 0; i < 120 && !page; i++) { page = browser.contexts().flatMap((c) => c.pages())[0]; await sleep(500) }
await page.waitForFunction(() => window.kalkaNative !== undefined, undefined, { timeout: 60000 })
const call = (name) => page.evaluate((n) => window.kalkaNative.call(n), name)
const found = await call('updater.check')
say('check', JSON.stringify({ ...found.value, body: undefined, ok: found.ok, error: found.error }))
say('download', JSON.stringify(await call('updater.download')))
const log = () => existsSync(join(cache, 'ShipIt_stderr.log')) ? readFileSync(join(cache, 'ShipIt_stderr.log'), 'utf8') : ''
for (let i = 0; i < 180 && !log().includes('install request'); i++) await sleep(1000)
await sleep(3000)
say('ShipIt user', sh('ps -axo user,command | grep "[S]hipIt"'))

if (scenario === 'applications-refused') say('lock', sh(`chflags uchg "${app}"`) || 'locked')
let filler
if (scenario === 'other-volume-refused') {
  // Takes every byte the old app frees, so the new one cannot be written.
  filler = spawn('bash', ['-c', 'while true; do cat /dev/zero >> /Volumes/KalkaTest/fill 2>/dev/null; done'], { stdio: 'ignore', detached: true })
  await sleep(8000)
}
void call('process.relaunch').catch(() => {})
const start = Date.now()
let last = ''
while (Date.now() - start < 90000) {
  const now = version(); if (now !== last) { say(`+${Date.now() - start} ms on disk:`, now); last = now }
  if (/completed successfully/.test(log()) && Date.now() - start > 20000) break
  await sleep(20)
}
if (filler) { process.kill(-filler.pid, 'SIGKILL'); sh('rm -f /Volumes/KalkaTest/fill') }
await sleep(5000)
say('AFTER on disk:', version(), '| parent holds:', readdirSync(parent).filter((n) => /kalka/i.test(n)).join() || 'nothing')
say('running:', sh('pgrep -lf "Contents/MacOS/Kalka"'))
say('signature:', sh(`codesign --verify --deep --strict "${app}" && echo valid`))
say('left in temp:', sh(`ls -d ${tmpdir()}/design.kalka.app.ShipIt.*/*`))
console.log(log())
process.exit(0)
