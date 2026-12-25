/**
 * Runs `read` while no layer of an artboard is held at a moment of its animation, as the timeline
 * holds them: a layer's place is where the design has it, not where it is on its way there.
 */
export function atRest<T>(artboard: Document, read: () => T): T {
  const held = artboard
    .getAnimations()
    .filter(({ playState }) => playState === 'paused')
    .map((animation) => ({ animation, effect: animation.effect }))
  for (const { animation } of held) animation.effect = null
  try {
    return read()
  } finally {
    for (const { animation, effect } of held) animation.effect = effect
  }
}
