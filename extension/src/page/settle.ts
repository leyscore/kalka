// A page copied mid-animation comes in as one random frame of it: a heading half faded in, a
// demo caught between two of its screens. Before the copy, each animation and transition that
// ends is brought to its end, and each that loops forever is held where it is, at the frame the
// page shows, as a copy pasted from the page keeps it.

/** Brings the page's CSS and Web Animations to rest; answers how many it moved. */
export function settleAnimations(): number {
  let settled = 0
  for (const animation of document.getAnimations()) {
    try {
      const end = animation.effect?.getComputedTiming().endTime
      if (typeof end === 'number' && Number.isFinite(end)) animation.finish()
      else {
        // A pending pause takes effect on the next animation frame. Keep the time we saw
        // when capture started, even if the document timeline advances before that frame.
        const time = animation.currentTime
        animation.pause()
        if (time !== null) animation.currentTime = time
      }
      settled++
    } catch (error) {
      // One that cannot be moved, such as one played backwards forever, stays as it is.
      console.warn('An animation could not be brought to rest', error)
    }
  }
  return settled
}
