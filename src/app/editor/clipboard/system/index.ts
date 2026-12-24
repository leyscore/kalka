import { once } from 'es-toolkit/function'

import type { CopyOptions } from '@kalka/core/editor'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'
import { isTauri } from '@/app/tauri/env'

import { cutOnceCopied } from '../cut'
import { designHTML, forgetCopy, rememberCopy } from '../last-copy'
import { pasteClipboardHTML, pasteSVGText } from '../paste'
import { browserDevice } from './browser'
import { desktopDevice } from './desktop'
import type { ClipboardDevice } from './device'

/** Copies the selection to the computer's clipboard and pastes what is there; false when it fails. */
export interface SystemClipboard {
  copy(store: EditorStore, options?: CopyOptions): Promise<boolean>
  paste(store: EditorStore, cursorPos?: Vector): Promise<boolean>
}

export function clipboardOn(device: ClipboardDevice): SystemClipboard {
  return {
    async copy(store, options) {
      if (store.state.selectedIds.size === 0) return false
      try {
        const copying = store.prepareCopy(options)
        const [copied, written] = await Promise.all([copying, device.write(copying)])
        if (!copied.html && !copied.plainText) return false
        if (written && copied.html) rememberCopy(copied)
        else forgetCopy()
        return written
      } catch (error) {
        console.warn('[Clipboard] Could not copy:', error)
        return false
      }
    },
    async paste(store, cursorPos) {
      try {
        const contents = await device.read()
        const layers = designHTML(contents)
        if (layers === null) return await pasteSVGText(store, contents?.text ?? '', cursorPos)
        await pasteClipboardHTML(store, layers, { at: cursorPos })
        return true
      } catch (error) {
        console.warn('[Clipboard] Could not paste:', error)
        return false
      }
    }
  }
}

const browser = once(browserDevice)

export function systemDevice(): ClipboardDevice {
  return isTauri() ? desktopDevice : browser()
}

export function systemClipboard(): SystemClipboard {
  return clipboardOn(systemDevice())
}

/** Runs a clipboard command from a menu or a button, and says whether it did anything. */
export function executeClipboardCommand(
  store: EditorStore,
  command: 'copy' | 'cut' | 'paste',
  cursorPos?: Vector,
  clipboard: SystemClipboard = systemClipboard()
): Promise<boolean> {
  if (command === 'paste') return clipboard.paste(store, cursorPos)
  const copy = () => clipboard.copy(store)
  return command === 'cut' ? cutOnceCopied(store, copy) : copy()
}
