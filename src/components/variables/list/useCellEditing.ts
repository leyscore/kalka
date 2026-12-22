import { ref } from 'vue'

/** The cell of a token's name, a mode that cannot exist; the other cells go by their mode's id. */
export const NAME_CELL = ''

/** Which cell of a list of tokens is being typed in, one at a time. */
export function useCellEditing() {
  const cell = ref<{ row: string; cell: string }>()

  return {
    active: () => cell.value !== undefined,
    inRow: (row: string) => (cell.value?.row === row ? cell.value.cell : undefined),
    edit(row: string, name?: string) {
      cell.value = name === undefined ? undefined : { row, cell: name }
    }
  }
}
