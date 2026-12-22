import { computed, ref } from 'vue'

import { useReferenceLibraries, type ReferenceLibrary } from '@/app/integrations/mcp/libraries'

/**
 * Where the agent looks for references, asked in the welcome. The free library needs no account,
 * so it stands switched on from the start, but it is only connected when the person continues:
 * leaving the step another way connects nothing.
 */
export function useWelcomeIdeas(source = useReferenceLibraries()) {
  const wanted = ref(true)
  const undecided = ({ paid, state }: ReferenceLibrary) => !paid && state === 'available'

  const libraries = computed<ReferenceLibrary[]>(() =>
    source.libraries.value.map((library) =>
      undecided(library) ? { ...library, state: wanted.value ? 'connected' : 'off' } : library
    )
  )

  async function turn(library: ReferenceLibrary, on: boolean): Promise<void> {
    const saved = source.libraries.value.find(({ key }) => key === library.key)
    if (saved && undecided(saved)) wanted.value = on
    else await source.turn(library, on)
  }

  /** Connects what stands switched on and is not connected yet. */
  async function keep(): Promise<void> {
    if (!wanted.value) return
    await Promise.all(source.libraries.value.filter(undecided).map(source.connect))
  }

  /** The libraries the agent will look in, by name. */
  const names = computed(() =>
    source.libraries.value.filter(({ state }) => state === 'connected').map(({ name }) => name)
  )

  return { libraries, names, connect: source.connect, turn, keep }
}
