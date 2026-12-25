import { tryOnScopeDispose } from '@vueuse/core'
import { computed, ref, watch, type Ref } from 'vue'

import {
  DRAWING_SERVICE_IDS,
  drawingServiceOf,
  type DrawingServiceID
} from '@/app/editor/drawing-services/services'
import { useDrawingKeySettings } from '@/app/editor/drawing-services/settings'
import { kindOf, type GeneratedKind } from '@/app/editor/generate/kinds'
import { chosenVectorizer } from '@/app/editor/vectorize'
import {
  pexelsKeyStatus,
  setPexelsKey,
  setUnsplashKey,
  unsplashKeyStatus
} from '@/app/settings/credentials/media'
import { failureText } from '@/app/settings/failure'
import { useLatest } from '@/app/settings/latest'

const libraries = {
  pexels: { status: pexelsKeyStatus, set: setPexelsKey },
  unsplash: { status: unsplashKeyStatus, set: setUnsplashKey }
}

/** One of the things that can draw, with the service whose key it takes. */
interface DrawingOption {
  value: string
  label: string
  service: DrawingServiceID
}

function modelsFor(kind: GeneratedKind) {
  const { id: chosen, models } = kindOf(kind).choice
  const options = models.map(({ id, name, service }): DrawingOption => ({
    value: id,
    label: name,
    service
  }))
  return { chosen, options }
}

/** What draws for each job, as the person chose it. */
const drawings = {
  vectorize: {
    chosen: chosenVectorizer,
    options: DRAWING_SERVICE_IDS.map((id): DrawingOption => ({
      value: id,
      label: drawingServiceOf(id).name,
      service: id
    }))
  },
  svg: modelsFor('svg'),
  image: modelsFor('image')
}

export type MediaSettingsService = keyof typeof libraries | keyof typeof drawings

/** Has a service or a model chosen, and the key it takes. */
function useDrawingChoice(
  { chosen, options }: (typeof drawings)[keyof typeof drawings],
  key: Ref<string>
) {
  const choice = ref<string>(chosen.value)
  const before = choice.value
  const service = computed(
    () => (options.find(({ value }) => value === choice.value) ?? options[0]).service
  )
  return {
    choice,
    options,
    service,
    changed: computed(() => choice.value !== before),
    keep: () => (chosen.value = choice.value),
    ...useDrawingKeySettings(key, service)
  }
}

/** Edits the key of one image service, and for drawings also which service or model draws. */
export function useMediaSettingsEditor(service: MediaSettingsService) {
  const key = ref('')
  const isLibrary = service === 'pexels' || service === 'unsplash'
  const drawing = isLibrary ? null : useDrawingChoice(drawings[service], key)
  const library = isLibrary ? libraries[service] : null
  const removed = ref(false)
  const busy = ref(false)
  const failure = ref('')

  const { isGone } = useLatest()
  tryOnScopeDispose(() => (key.value = ''))
  // The removal was for the key of the service shown until now.
  if (drawing) watch(drawing.service, () => (removed.value = false), { flush: 'sync' })

  async function store(): Promise<boolean> {
    const typed = key.value.trim()
    if (library) {
      if (typed || removed.value) await library.set(typed)
      return true
    }
    if (!drawing) return false
    const clearing = removed.value && !typed
    if (!(await (clearing ? drawing.clearCredential() : drawing.saveCredential()))) return false
    if (!isGone()) drawing.keep()
    return true
  }

  /** True once saved, unless the editor was closed meanwhile. */
  async function save(): Promise<boolean> {
    if (busy.value || isGone()) return false
    busy.value = true
    failure.value = ''
    try {
      return (await store()) && !isGone()
    } catch (cause) {
      if (!isGone()) failure.value = failureText(cause)
      return false
    } finally {
      busy.value = false
    }
  }

  return {
    key,
    drawing,
    busy,
    keyStatus: computed(() =>
      removed.value ? 'missing' : (drawing?.keyStatus ?? library?.status)?.value
    ),
    error: computed(() => failure.value || drawing?.error.value || ''),
    dirty: computed(() => removed.value || key.value.length > 0 || Boolean(drawing?.changed.value)),
    save,
    clearCredential(): void {
      if (busy.value) return
      key.value = ''
      removed.value = true
    }
  }
}
