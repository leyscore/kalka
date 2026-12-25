import {
  computed,
  inject,
  onScopeDispose,
  provide,
  shallowRef,
  watch,
  type InjectionKey
} from 'vue'

import {
  layerAnimationStyles,
  layerMotionStyles,
  type MotionEasing,
  type MotionProperty,
  type MotionTrack
} from '@kalka/dom-css/export'
import { useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { timelineOf } from '@/app/timeline/session'
import { MotionStage, type DraftTracks } from '@/app/timeline/stage'
import {
  fitKeys,
  lastMoment,
  moveKey,
  removeKey,
  rulerLength,
  screenOf,
  setEasing,
  setKey,
  timelineLayer,
  trackOf,
  type TimelineLayer
} from '@/app/timeline/tracks'

/** A key of the selected layer, by where it is. */
export interface ChosenKey {
  property: MotionProperty
  time: number
}

/** When a layer plays. */
export interface Span {
  start: number
  end: number
}

/** The timeline of the document in front: what it shows, and every change made on it. */
function createTimeline() {
  const store = useEditorStore()
  const session = timelineOf(store)
  const stage = new MotionStage(store)

  // The frame of what is selected, and the last one while nothing is.
  watch(
    () => [...store.state.selectedIds][0],
    (id) => {
      const screen = screenOf(store.graph, id)
      if (!screen || screen.id === session.frameId) return
      Object.assign(session, { frameId: screen.id, time: 0, playing: false })
    },
    { immediate: true }
  )

  const selectedId = computed(() => {
    const [id, ...others] = store.state.selectedIds
    return others.length === 0 ? id : undefined
  })
  const frame = useSceneComputed(() => {
    const node = session.frameId ? store.graph.getNode(session.frameId) : undefined
    return node ? { id: node.id, name: node.name, width: node.width, height: node.height } : null
  })
  /** The layers that move and the selected one, as they are in the layers panel, top first. */
  const saved = useSceneComputed((): TimelineLayer[] => {
    const root = frame.value && store.graph.getNode(frame.value.id)
    if (!root) return []
    const nodes = [root, ...store.graph.flattenTree(root.id).map(({ node }) => node)]
    return nodes
      .filter(
        (node) =>
          node.id === selectedId.value || node.style.animation || node.style['--kalka-cascade']
      )
      .map((node) => timelineLayer(store.graph, node))
      .filter(({ id, span }) => span || id === selectedId.value)
  })

  /** What a drag shows before it is let go. */
  const draft = shallowRef<DraftTracks | null>(null)
  const layers = computed(() =>
    saved.value.map((layer) => {
      const changed = draft.value
      if (changed?.id !== layer.id) return layer
      const times = changed.tracks.flatMap(({ keys }) => keys.map(({ time }) => time))
      const span = times.length > 0 ? { start: Math.min(...times), end: Math.max(...times) } : null
      return { ...layer, tracks: changed.tracks, span }
    })
  )
  // While something is dragged the ruler stays, or it would run from the pointer.
  const length = computed(() => rulerLength(saved.value))
  const end = computed(() => lastMoment(layers.value))

  const chosen = shallowRef<ChosenKey | null>(null)
  watch([selectedId, () => session.frameId], () => (chosen.value = null))
  const chosenKey = computed(() => {
    const layer = layers.value.find(({ id }) => id === selectedId.value)
    const { property, time } = chosen.value ?? {}
    if (!layer || !property) return null
    const keys = trackOf(layer.tracks, property)?.keys ?? []
    const key = keys.find((candidate) => candidate.time === time)
    return key ? { layer, property, key, isLast: key === keys.at(-1) } : null
  })

  function save(layerId: string, tracks: readonly MotionTrack[], label: string) {
    const node = store.graph.getNode(layerId)
    draft.value = null
    if (!node) return
    const styles = layerMotionStyles(store.graph, node, tracks)
    store.undo.runBatch(label, () => {
      for (const [id, style] of styles) store.updateNodeWithUndo(id, { style }, label)
    })
  }

  /** Shows a change while it is dragged, or keeps it. */
  function change(layer: TimelineLayer, tracks: MotionTrack[], isDone: boolean, label: string) {
    if (isDone) save(layer.id, tracks, label)
    else draft.value = { id: layer.id, tracks }
  }

  /** The layer before a drag began, which each of its steps starts from. */
  const layerAtRest = (id: string) => saved.value.find((layer) => layer.id === id)

  function dragKey(layerId: string, from: ChosenKey, time: number, isDone: boolean) {
    const layer = layerAtRest(layerId)
    if (!layer) return
    if (isDone && time === from.time) {
      draft.value = null
      return
    }
    const tracks = moveKey(layer.tracks, from.property, from.time, time)
    change(layer, tracks, isDone, 'Move key')
    chosen.value = { property: from.property, time }
  }

  function dragSpan(layerId: string, span: Span, isDone: boolean) {
    const layer = layerAtRest(layerId)
    if (!layer?.span) return
    if (!layer.preset) {
      change(layer, fitKeys(layer.tracks, layer.span, span), isDone, 'Time animation')
      return
    }
    // A preset stays one, played at another time.
    if (!isDone) {
      if (!layer.isBlock) change(layer, fitKeys(layer.tracks, layer.span, span), false, '')
      return
    }
    draft.value = null
    const node = store.graph.getNode(layerId)
    if (!node) return
    const stretch = (span.end - span.start) / (layer.span.end - layer.span.start)
    const duration = Math.max(50, Math.round(layer.preset.duration * stretch))
    const animation = { ...layer.preset, delay: span.start, duration }
    const styles = layerAnimationStyles(store.graph, node, animation)
    store.undo.runBatch('Time animation', () => {
      for (const [id, style] of styles) store.updateNodeWithUndo(id, { style }, 'Time animation')
    })
  }

  function putKey(layer: TimelineLayer, property: MotionProperty, value: readonly number[]) {
    const time = Math.round(session.time)
    save(layer.id, setKey(layer.tracks, property, time, value), 'Set key')
    chosen.value = { property, time }
  }

  function takeKey(layer: TimelineLayer, { property, time }: ChosenKey) {
    save(layer.id, removeKey(layer.tracks, property, time), 'Remove key')
    chosen.value = null
  }

  function ease(easing: MotionEasing) {
    const at = chosenKey.value
    if (at)
      save(at.layer.id, setEasing(at.layer.tracks, at.property, at.key.time, easing), 'Set easing')
  }

  function seek(time: number) {
    session.playing = false
    session.time = Math.min(length.value, Math.max(0, time))
  }

  // What the canvas shows follows the playhead. An edit is drawn a frame or two later, on elements
  // that may be new ones, so the stage is looked at again then.
  const isShown = () => session.time > 0 || session.playing || draft.value !== null
  function reload() {
    const ids = layers.value.filter(({ span }) => span).map(({ id }) => id)
    stage.clear()
    if (!isShown()) return
    stage.load(ids, draft.value)
    stage.show(session.time)
  }
  let checks = 0
  let request = 0
  function check() {
    if (stage.isStale) reload()
    checks -= 1
    request = checks > 0 ? requestAnimationFrame(check) : 0
  }
  watch(
    [layers, () => session.frameId, isShown],
    () => {
      reload()
      checks = 10
      if (request === 0) request = requestAnimationFrame(check)
    },
    { immediate: true, flush: 'post' }
  )
  watch(
    () => session.time,
    (time) => stage.show(time)
  )

  let playRequest = 0
  function step(startedAt: number, from: number, now: number) {
    session.time = Math.min(end.value, from + now - startedAt)
    if (session.time >= end.value) session.playing = false
    else playRequest = requestAnimationFrame((next) => step(startedAt, from, next))
  }
  watch(
    () => session.playing,
    (playing) => {
      cancelAnimationFrame(playRequest)
      if (!playing) return
      const from = session.time >= end.value ? 0 : session.time
      session.time = from
      playRequest = requestAnimationFrame((now) => step(now, from, now))
    }
  )
  onScopeDispose(() => {
    cancelAnimationFrame(request)
    cancelAnimationFrame(playRequest)
    session.playing = false
    stage.clear()
  })

  return {
    session,
    frame,
    layers,
    length,
    end,
    selectedId,
    chosen,
    chosenKey,
    select: (id: string) => store.select([id]),
    seek,
    dragKey,
    dragSpan,
    putKey,
    takeKey,
    ease
  }
}

export type Timeline = ReturnType<typeof createTimeline>
const TIMELINE: InjectionKey<Timeline> = Symbol('timeline')

export function provideTimeline(): Timeline {
  const timeline = createTimeline()
  provide(TIMELINE, timeline)
  return timeline
}

export function useTimeline(): Timeline {
  const timeline = inject(TIMELINE)
  if (!timeline) throw new Error('This belongs in the timeline')
  return timeline
}

/** A time as the timeline writes it, such as "0.60 s". */
export const seconds = (time: number) => `${(time / 1000).toFixed(2)} s`

/** Where a time is across a lane. */
export const across = (time: number, length: number) => `${(time / length) * 100}%`
