// Installs a public Windows version, opens it, draws in it and updates it to the latest release.
import { execSync, spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
const from = process.argv[2]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ps = (c) => { try { return execSync(`powershell -NoProfile -Command "${c}"`, { encoding: 'utf8', timeout: 60000 }).trim() } catch (e) { return `(${e.status}) ${e.stdout}${e.stderr}`.trim() } }
const say = (...a) => console.log(`[win ${from}]`, ...a)
say('install', ps("(Start-Process ./setup.exe -ArgumentList '/S' -Wait -PassThru).ExitCode"))
const roots = [join(process.env.LOCALAPPDATA, 'Programs'), process.env.ProgramFiles]
const find = () => roots.filter(existsSync).flatMap((r) => readdirSync(r).map((n) => join(r, n, 'Kalka.exe'))).find((p) => existsSync(p))
const exe = find()
const version = () => (existsSync(exe) ? ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`) : 'NO APP')
say(exe, version(), 'signature', ps(`(Get-AuthenticodeSignature '${exe}').Status`))
async function open(port) {
  const child = spawn(exe, [`--remote-debugging-port=${port}`], { stdio: 'ignore', detached: true })
  child.unref()
  let browser
  for (let i = 0; i < 60 && !browser; i++) { await sleep(1000); browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => undefined) }
  let page
  for (let i = 0; i < 60 && !page; i++) { page = browser.contexts().flatMap((c) => c.pages())[0]; await sleep(500) }
  page.on('pageerror', (e) => say('PAGE ERROR', e.message))
  await page.waitForFunction(() => window.kalkaNative !== undefined, undefined, { timeout: 60000 })
  await sleep(6000)
  return page
}
const page = await open(9333)
await page.screenshot({ path: 'open.png' })
say('opened', await page.title(), JSON.stringify(await page.evaluate(() => document.body.innerText.slice(0, 200))))
if (from === '0.3.0') process.exit(version().startsWith('0.3.0') ? 0 : 1)
const call = (name) => page.evaluate((n) => window.kalkaNative.call(n), name)
const found = await call('updater.check')
say('check', JSON.stringify({ ...found.value, body: undefined, ok: found.ok, error: found.error }))
say('download', JSON.stringify(await call('updater.download')))
void call('updater.install').catch(() => {})
const start = Date.now()
let last = ''
while (Date.now() - start < 120000) {
  const now = version(); if (now !== last) { say(`+${Date.now() - start} ms on disk:`, now); last = now }
  if (now.startsWith('0.3.0') && Date.now() - start > 30000) break
  await sleep(1000)
}
say('running', ps('(Get-Process Kalka -ErrorAction SilentlyContinue | Select-Object -First 1).Path'))
ps('Stop-Process -Name Kalka -Force'); await sleep(2000)
const after = await open(9334)
await after.screenshot({ path: 'after.png' })
say('AFTER', version(), await after.title())
process.exit(version().startsWith('0.3.0') ? 0 : 1)
