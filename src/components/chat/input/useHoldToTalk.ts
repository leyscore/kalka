import { useTimeoutFn } from '@vueuse/core'

/** How long Space is held in an empty field before it talks instead of typing. */
const HOLD_MS = 350

interface HoldToTalkOptions {
  /** Whether Space may talk now: nothing is typed yet and nobody is dictating. */
  ready: () => boolean
  start: () => void
  stop: () => void
  /** Space was let go early: it was a space after all. */
  typeSpace: () => void
}

/** Holding Space talks and letting go stops; a quick press still types a space. */
export function useHoldToTalk({ ready, start, stop, typeSpace }: HoldToTalkOptions) {
  let talking = false
  const hold = useTimeoutFn(
    () => {
      talking = true
      start()
    },
    HOLD_MS,
    { immediate: false }
  )

  /** True when the press belongs to the hold, not to the text. */
  function press(event: KeyboardEvent): boolean {
    if (event.code !== 'Space' || event.metaKey || event.ctrlKey || event.altKey) return false
    const held = talking || hold.isPending.value
    if (!held) {
      if (event.repeat || !ready()) return false
      hold.start()
    }
    event.preventDefault()
    return true
  }

  function release(event: KeyboardEvent) {
    if (event.code !== 'Space') return
    if (hold.isPending.value) {
      hold.stop()
      typeSpace()
    } else if (talking) {
      talking = false
      stop()
    }
  }

  return { press, release }
}
