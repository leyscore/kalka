import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('./dist', import.meta.url))
const types = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.ttf':'font/ttf','.woff2':'font/woff2','.ico':'image/x-icon' }
createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://localhost').pathname))
  let file = join(root, path)
  if (!file.startsWith(root)) { res.writeHead(403).end(); return }
  let body
  try { body = await readFile(file) } catch {
    try { file = join(root, path + '.html'); body = await readFile(file) } catch {
      if (extname(path)) { res.writeHead(404).end(); return }
      file = join(root, 'index.html'); body = await readFile(file)
    }
  }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body)
}).listen(3000, '127.0.0.1', () => console.log('http://localhost:3000'))
