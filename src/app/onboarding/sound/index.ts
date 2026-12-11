import { useStorage } from '@vueuse/core'

import { animationsEnabled } from '@/app/shell/motion'

/**
 * The welcome's sounds: a soft low knock as the mark assembles, a short wooden tick as a layer
 * lands, two warm notes for a step. Made on the spot with Web Audio, quiet, and one switch away.
 */
export const welcomeSound = useStorage('kalka:welcome-sound', true)

export type WelcomeCue = 'assemble' | 'tick' | 'step' | 'pick'

let context: AudioContext | null = null
let lastTick = 0
/** Ticks closer than this merge into one, so a busy frame does not rattle. */
const TICK_GAP_MS = 70

function audio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null
  context ??= new AudioContext()
  if (context.state === 'suspended') void context.resume()
  return context
}

function tone(
  ctx: AudioContext,
  options: {
    frequency: number
    to?: number
    start: number
    length: number
    volume: number
    type?: OscillatorType
  }
): void {
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  const filter = ctx.createBiquadFilter()
  oscillator.type = options.type ?? 'sine'
  oscillator.frequency.setValueAtTime(options.frequency, options.start)
  if (options.to)
    oscillator.frequency.exponentialRampToValueAtTime(options.to, options.start + options.length)
  filter.type = 'lowpass'
  filter.frequency.value = 2400
  gain.gain.setValueAtTime(0.0001, options.start)
  gain.gain.exponentialRampToValueAtTime(options.volume, options.start + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, options.start + options.length)
  oscillator.connect(filter).connect(gain).connect(ctx.destination)
  oscillator.start(options.start)
  oscillator.stop(options.start + options.length + 0.02)
}

/** Plays a cue, unless sounds or animations are off. Never throws: sound is decoration. */
export function playWelcomeCue(cue: WelcomeCue): void {
  if (!welcomeSound.value || !animationsEnabled.value) return
  try {
    const ctx = audio()
    if (!ctx) return
    const now = ctx.currentTime
    if (cue === 'assemble') {
      tone(ctx, { frequency: 140, to: 62, start: now, length: 0.42, volume: 0.22 })
      tone(ctx, {
        frequency: 1240,
        start: now + 0.01,
        length: 0.06,
        volume: 0.02,
        type: 'triangle'
      })
    } else if (cue === 'tick') {
      const at = performance.now()
      if (at - lastTick < TICK_GAP_MS) return
      lastTick = at
      tone(ctx, {
        frequency: 1800,
        to: 900,
        start: now,
        length: 0.045,
        volume: 0.025,
        type: 'triangle'
      })
    } else if (cue === 'pick') {
      tone(ctx, { frequency: 880, start: now, length: 0.12, volume: 0.05, type: 'triangle' })
    } else {
      tone(ctx, { frequency: 523.25, start: now, length: 0.32, volume: 0.06 })
      tone(ctx, { frequency: 783.99, start: now + 0.09, length: 0.42, volume: 0.05 })
    }
  } catch {
    // A browser without sound, or one that refused it before any click: the welcome goes on.
    context = null
  }
}
