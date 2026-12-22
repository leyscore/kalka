import { ref, type Ref } from 'vue'

/**
 * A dialog on Home that starts a document from what is typed in it. It closes, emptied, once the
 * document is there; when that fails it stays open with what was typed and the reason, in the
 * words of `explain` or, when it has none, the failure's own.
 */
export function useStartDialog(
  open: Ref<boolean>,
  begin: (input: string) => Promise<unknown>,
  explain: (failure: unknown) => string | null = () => null
) {
  const input = ref('')
  const problem = ref<string | null>(null)

  async function submit(): Promise<void> {
    problem.value = null
    try {
      await begin(input.value)
    } catch (failure) {
      problem.value =
        explain(failure) ?? (failure instanceof Error ? failure.message : String(failure))
      return
    }
    open.value = false
    input.value = ''
  }

  return { input, problem, submit }
}
