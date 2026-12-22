/// <reference types="vite/client" />
import CanvasKitInit, { type CanvasKit } from 'canvaskit-wasm'

import { IS_BROWSER } from './constants'

let instance: Promise<CanvasKit> | null = null

/**
 * The file path a `file:` URL names, without Node's `url` module: on Windows the URL's path is
 * `/D:/…`, which is no path until the slash before the drive goes.
 */
export function filePathOfURL(url: URL): string {
  return decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, '$1')
}

/** Where CanvasKit's WebAssembly is: beside the app's page, or in its package without one. */
function locateBesideApp(file: string): string {
  if (!IS_BROWSER) return filePathOfURL(new URL(file, import.meta.resolve('canvaskit-wasm')))
  // Vite's base, `/` or a path that ends with one; other bundlers have none.
  const base = 'env' in import.meta ? import.meta.env.BASE_URL : '/'
  return base.endsWith('/') ? base + file : `${base}/${file}`
}

export interface CanvasKitOptions {
  locateFile?: (file: string) => string
}

/**
 * The one CanvasKit of this page or process, loaded by the first caller. Callers that ask while it
 * loads share that load, so the WebAssembly module is compiled and its heap allocated once.
 */
export function getCanvasKit({
  locateFile = locateBesideApp
}: CanvasKitOptions = {}): Promise<CanvasKit> {
  instance ??= CanvasKitInit({ locateFile }).catch((error: unknown) => {
    // A failed load is not kept: the next caller tries again.
    instance = null
    throw error
  })
  return instance
}
