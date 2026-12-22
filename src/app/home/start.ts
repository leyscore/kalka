import type { ImageAttachmentDraft } from '@/app/ai/attachment/image/types'
import { offerStartPrompt } from '@/app/ai/chat/prompt-bar'
import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import { isConfigured } from '@/app/ai/chat/storage'
import { useAIChat } from '@/app/ai/chat/use'
import { openAISetup } from '@/app/ai/models/settings/onboarding/dialog'
import type { ServerLaunchStart } from '@/app/collab/server/launch'
import { openDemoDocument } from '@/app/demo/document'
import { getActiveEditorStoreOrNull, type EditorStore } from '@/app/editor/active-store'
import { makeDesignSystem } from '@/app/editor/design-system'
import { offerTourOnFirstDocument } from '@/app/onboarding/tour'
import { openBrowserFileFromURL } from '@/app/shell/menu/files'
import { createDocumentInCurrentTab } from '@/app/tabs'

/**
 * A new document whose AI chat opens with the prompt as its first message. Without a model to
 * send it to, nothing is created and the caller offers AI setup, keeping the prompt.
 */
export function startWithPrompt(
  prompt: string,
  images: ImageAttachmentDraft[] = []
): 'started' | 'needs-setup' {
  if (!isConfigured.value) return 'needs-setup'
  const { store } = createDocumentInCurrentTab()
  queueChatPrompt(store, prompt.trim(), { images })
  useAIChat().activeTab.value = 'ai'
  return 'started'
}

/** Sizes a new design can start from, in CSS pixels. */
export const FRAME_PRESETS = [
  { id: 'desktop', width: 1440, height: 1024 },
  { id: 'laptop', width: 1280, height: 800 },
  { id: 'tablet', width: 834, height: 1194 },
  { id: 'mobile', width: 390, height: 844 },
  { id: 'social', width: 1080, height: 1350 }
] as const
export type FramePresetID = (typeof FRAME_PRESETS)[number]['id']

/** A new document that starts with one frame of the preset's size, in view and selected. */
export async function startWithFrame(name: string, width: number, height: number): Promise<void> {
  const { store } = createDocumentInCurrentTab()
  await store.canvasReady
  store.createFrameFromPreset({ name, width, height })
  store.zoomToSelection()
  offerTourOnFirstDocument()
}

export function startBlank(): void {
  const { store } = createDocumentInCurrentTab()
  offerStartPrompt(store)
  offerTourOnFirstDocument()
}

export async function startWithSample(): Promise<void> {
  const { store } = createDocumentInCurrentTab()
  await openDemoDocument(store)
  offerTourOnFirstDocument()
}

/** HTML pasted on the home screen, opened as a new document of editable layers. */
export async function startWithHTML(html: string, documentName: string): Promise<void> {
  const { store } = createDocumentInCurrentTab()
  await store.importDOMText(html, { documentName })
}

/**
 * A full web link, or null for anything else. A plain http link is allowed too, for a local server
 * or a company network; a page served over https may still be refused it by the browser.
 */
export function parseDocumentURL(text: string): URL | null {
  try {
    const url = new URL(text.trim())
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

export function startFromURL(url: URL): Promise<void> {
  return openBrowserFileFromURL(url, { credentials: 'omit' })
}

/** A site opened from its link, with the design system it is made with already drawn from it. */
export async function startSystemFromURL(url: URL): Promise<void> {
  await startFromURL(url)
  const store = getActiveEditorStoreOrNull()
  if (store) await makeDesignSystem(store)
}

/**
 * A file just created from a Kalka Cloud launch link takes what the console asked for: a frame
 * of a size, a request to the AI agent, or both. The request waits in the chat's composer for
 * the person to send; without a model, AI setup opens too.
 */
export async function fillNewDocument(store: EditorStore, start: ServerLaunchStart): Promise<void> {
  if (start.frame) {
    await store.canvasReady
    store.createFrameFromPreset(start.frame)
    store.zoomToSelection()
  }
  if (start.prompt) {
    queueChatPrompt(store, start.prompt, { draft: true })
    useAIChat().activeTab.value = 'ai'
    if (!isConfigured.value) openAISetup('connect')
  }
}
