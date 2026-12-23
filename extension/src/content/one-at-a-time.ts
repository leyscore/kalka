/**
 * Runs one copy at a time, and leaves out those asked for meanwhile. A copy hides parts of the
 * page for a moment to take its pictures: a second one, from a key held down or pressed twice,
 * would take what is hidden for how the page looks, and leave it hidden after.
 */
export function oneAtATime(): (run: () => Promise<void>) => Promise<void> {
  let running = false
  return async (run) => {
    if (running) return
    running = true
    try {
      await run()
    } finally {
      running = false
    }
  }
}
