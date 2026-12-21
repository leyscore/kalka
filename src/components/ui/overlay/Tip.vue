<script setup lang="ts">
import {
  defaultDocument,
  defaultWindow,
  unrefElement,
  useEventListener,
  useTimeoutFn
} from '@vueuse/core'
import { Primitive } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, nextTick, onDeactivated, ref, shallowRef, watch, type ComponentPublicInstance } from 'vue'

import { useRetainedPopup } from '@kalka/vue'

import { tooltipTheme } from '@/theme/overlay'

import { placeTip, type TipSide } from './place'

/** How long the pointer or focus rests on a control before its tooltip shows. */
const SHOW_DELAY_MS = 400
/** Sent when a tooltip is about to show, so the one already showing elsewhere gives way. */
const CLAIM = 'kalka:tooltip-claim'

/**
 * A label that appears after a short rest over its control and leaves as soon as the control is
 * pressed. Without `asChild` it wraps the control in a `display: contents` span and describes
 * its first element; with `asChild` the control itself is the trigger.
 */
const props = withDefaults(
  defineProps<{ label?: string; side?: TipSide; asChild?: boolean; disabled?: boolean }>(),
  { side: 'top', asChild: false, disabled: false }
)

const trigger = shallowRef<HTMLElement>()
const bubble = shallowRef<HTMLElement>()
const open = ref(false)
const at = ref({ x: 0, y: 0 })
const { portalActive } = useRetainedPopup(open)
const bubbleClass = tv(tooltipTheme)()

const enabled = computed(() => Boolean(props.label) && !props.disabled)
const bubbleStyle = computed(() => ({ left: `${at.value.x}px`, top: `${at.value.y}px` }))

function bindTrigger(target: Element | ComponentPublicInstance | null) {
  const element = target instanceof Element ? target : unrefElement(target)
  trigger.value = element instanceof HTMLElement ? element : undefined
}

/** The element the bubble points at: the trigger, or the control inside the wrapping span. */
function anchor(): HTMLElement | undefined {
  const root = trigger.value
  if (props.asChild || !root) return root
  return root.firstElementChild instanceof HTMLElement ? root.firstElementChild : root
}

function place() {
  const target = anchor()
  if (!open.value || !target || !bubble.value) return
  at.value = placeTip(target.getBoundingClientRect(), bubble.value.getBoundingClientRect(), props.side, {
    width: window.innerWidth,
    height: window.innerHeight
  })
}

const { start: wait, stop: stopWaiting } = useTimeoutFn(
  () => {
    open.value = true
    void nextTick(place)
  },
  SHOW_DELAY_MS,
  { immediate: false }
)

function arm() {
  if (!enabled.value) return
  document.dispatchEvent(new CustomEvent(CLAIM, { detail: trigger.value }))
  stopWaiting()
  wait()
}

function close() {
  stopWaiting()
  open.value = false
}

/** Moving within the trigger is not leaving it, nor arriving. */
function staysInside(event: PointerEvent | FocusEvent): boolean {
  return event.relatedTarget instanceof Node && Boolean(trigger.value?.contains(event.relatedTarget))
}

/** A tooltip inside this one's trigger speaks for its own control, so this one steps back. */
function belongsToInnerTip(event: PointerEvent | FocusEvent): boolean {
  return (
    event.target instanceof Element &&
    event.target.closest('[data-tooltip-trigger]') !== trigger.value
  )
}

function enter(event: PointerEvent | FocusEvent) {
  if (belongsToInnerTip(event)) close()
  else if (!staysInside(event)) arm()
}

function leave(event: PointerEvent | FocusEvent) {
  if (!staysInside(event)) close()
}

function yieldTo(event: Event) {
  if (event instanceof CustomEvent && event.detail !== trigger.value) close()
}

// Global listeners only while a bubble may be on screen.
const liveWindow = computed(() => (portalActive.value ? defaultWindow : undefined))
const liveDocument = computed(() => (portalActive.value ? defaultDocument : undefined))
useEventListener(liveWindow, 'resize', place)
useEventListener(liveWindow, 'scroll', place, { capture: true, passive: true })
useEventListener(liveDocument, 'pointerdown', close, { capture: true })
useEventListener(liveDocument, 'click', close, { capture: true })
useEventListener(liveDocument, CLAIM, yieldTo)
onDeactivated(close)
watch(enabled, (canShow) => {
  if (!canShow) close()
})
</script>

<template>
  <Primitive
    :ref="bindTrigger"
    as="span"
    :as-child="props.asChild"
    data-tooltip-trigger
    :data-as-child="props.asChild"
    class="data-[as-child=false]:contents"
    @pointerover="enter"
    @focusin="enter"
    @pointerout="leave"
    @focusout="leave"
    @pointerdown="close"
    @click="close"
  >
    <slot />
  </Primitive>
  <Teleport v-if="portalActive" to="body">
    <div
      v-if="open && props.label"
      ref="bubble"
      role="tooltip"
      :class="bubbleClass"
      :style="bubbleStyle"
    >
      {{ props.label }}
    </div>
  </Teleport>
</template>
