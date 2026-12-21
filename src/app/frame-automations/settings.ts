import * as v from 'valibot'
import { computed, shallowRef, toRaw, type ComputedRef } from 'vue'

import { jsonPluginDataField, readPluginData, withPluginData } from '@kalka/scene-graph'

import { rootFieldRevision } from '@/app/document/root-revision'
import type { EditorStore } from '@/app/editor/active-store'

/**
 * What the agent does by itself when a frame is marked ready, as Doop's automations: ad sizes,
 * translations, a brand check and an instruction of the team's own. Kept with the document, so
 * everyone working on it gets the same, and saved like its other settings.
 */
export const AD_SIZES = [
  { id: 'square', width: 1080, height: 1080 },
  { id: 'portrait', width: 1080, height: 1350 },
  { id: 'story', width: 1080, height: 1920 },
  { id: 'landscape', width: 1200, height: 628 },
  { id: 'rectangle', width: 300, height: 250 },
  { id: 'leaderboard', width: 728, height: 90 },
  { id: 'skyscraper', width: 160, height: 600 }
] as const
export type AdSizeId = (typeof AD_SIZES)[number]['id']
const AD_SIZE_IDS = AD_SIZES.map((size) => size.id)

/** Languages offered for translation, as BCP 47 tags; their names come from the browser. */
export const AUTOMATION_LANGUAGES = [
  'en',
  'fr',
  'es',
  'de',
  'it',
  'pt',
  'nl',
  'pl',
  'ru',
  'ja',
  'zh',
  'ko',
  'ar'
] as const

const settingsSchema = v.object({
  adSizes: v.object({
    on: v.boolean(),
    sizes: v.array(v.picklist(AD_SIZE_IDS))
  }),
  translate: v.object({
    on: v.boolean(),
    languages: v.array(v.picklist(AUTOMATION_LANGUAGES))
  }),
  brandCheck: v.object({ on: v.boolean() }),
  custom: v.object({ on: v.boolean(), text: v.pipe(v.string(), v.maxLength(2000)) })
})
export type FrameAutomations = v.InferOutput<typeof settingsSchema>

export const NO_AUTOMATIONS: FrameAutomations = {
  adSizes: { on: false, sizes: ['square', 'story', 'landscape'] },
  translate: { on: false, languages: ['en'] },
  brandCheck: { on: false },
  custom: { on: false, text: '' }
}

const FIELD = jsonPluginDataField('readyAutomations', 'content', settingsSchema)
const revisionOf = rootFieldRevision('pluginData')

export function readFrameAutomations(store: EditorStore): FrameAutomations {
  const root = store.graph.getNode(store.graph.rootId)
  return readPluginData(root?.pluginData, FIELD) ?? NO_AUTOMATIONS
}

/** Saves the document's automations; the document then has changes to save. */
export function writeFrameAutomations(store: EditorStore, settings: FrameAutomations): void {
  const graph = toRaw(store.graph)
  const root = graph.getNode(graph.rootId)
  if (!root) return
  graph.updateNode(graph.rootId, {
    pluginData: withPluginData(root.pluginData, FIELD, structuredClone(settings))
  })
  store.requestRefresh()
}

/** Each automation that is on and has something to do. */
export function activeAutomations(settings: FrameAutomations) {
  return {
    adSizes: settings.adSizes.on && settings.adSizes.sizes.length > 0,
    translate: settings.translate.on && settings.translate.languages.length > 0,
    brandCheck: settings.brandCheck.on,
    custom: settings.custom.on && settings.custom.text.trim().length > 0
  }
}

export function countActiveAutomations(settings: FrameAutomations): number {
  return Object.values(activeAutomations(settings)).filter(Boolean).length
}

/** The document's automations as they change, from any source. */
export function frameAutomationsOf(store: EditorStore): ComputedRef<FrameAutomations> {
  return computed(() => {
    // A document opened in the tab replaces its graph, which only the scene's version follows.
    void store.state.sceneVersion
    void revisionOf(store.graph).value
    return readFrameAutomations(store)
  })
}

/** The automations dialog, opened from the context menu or the Code panel. */
export const frameAutomationsDialog = {
  open: shallowRef(false),
  /** The frame it was opened on, which can run its automations at once when it is ready. */
  frameId: shallowRef<string | null>(null)
}

export function openFrameAutomations(frameId: string | null): void {
  frameAutomationsDialog.frameId.value = frameId
  frameAutomationsDialog.open.value = true
}
