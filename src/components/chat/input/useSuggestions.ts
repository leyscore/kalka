import { clamp } from 'es-toolkit/math'
import { computed, shallowRef } from 'vue'

import {
  matchSuggestions,
  suggestionAt,
  type InstructionCatalog,
  type SuggestionQuery
} from '@/app/document/instructions/invoke'

import { writeField, type MessageField } from './field'

const LONGEST_LIST = 8

/**
 * The names offered while a word starts with a slash (skills) or an at sign (documents):
 * `onOpen` is told as the first sign is typed, when the catalog is about to be read.
 */
export function useSuggestions(
  field: MessageField,
  catalog: () => InstructionCatalog | undefined,
  onOpen: () => void
) {
  const query = shallowRef<SuggestionQuery | null>(null)
  const highlighted = shallowRef(0)

  /** What to show, or null while nothing matches what is typed. */
  const offer = computed(() => {
    if (!query.value) return null
    const { kind, query: typed } = query.value
    const known = kind === 'skill' ? catalog()?.skills : catalog()?.documents
    const names = matchSuggestions(known ?? [], typed).slice(0, LONGEST_LIST)
    if (names.length === 0) return null
    return { kind, sign: kind === 'skill' ? '/' : '@', names }
  })

  function close() {
    query.value = null
  }

  /** Reads the word the caret is in, after an edit or a move of the caret. */
  function track() {
    const caret = field.element.value?.selectionStart
    const before = query.value
    const now = caret === undefined ? null : suggestionAt(field.text.value, caret)
    if (now && !before) onOpen()
    if (now?.query !== before?.query) highlighted.value = 0
    query.value = now
  }

  /** Replaces what was typed with the whole name and a space to go on from. */
  function accept(name: string) {
    const element = field.element.value
    if (!element || !query.value || !offer.value) return
    const text = field.text.value
    const upToName = `${text.slice(0, query.value.start)}${offer.value.sign}${name} `
    const rest = text.slice(element.selectionStart)
    close()
    writeField(field, upToName + rest, upToName.length)
  }

  /** While names show, the arrows move among them and Enter or Tab takes one. True once used. */
  function takesKey(event: KeyboardEvent): boolean {
    if (!offer.value || event.isComposing) return false
    const { names } = offer.value
    const move = (step: number) => {
      highlighted.value = (highlighted.value + step + names.length) % names.length
    }
    const take = () => accept(names[clamp(highlighted.value, 0, names.length - 1)])
    const keys: Partial<Record<string, () => void>> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      Enter: take,
      Tab: take,
      Escape: close
    }
    const act = keys[event.code]
    if (!act) return false
    event.preventDefault()
    event.stopPropagation()
    act()
    return true
  }

  return { offer, highlighted, track, accept, close, takesKey }
}
