import { nextTick, type Ref } from 'vue'

/** The message field as the helpers that write in it see it. */
export interface MessageField {
  element: Readonly<Ref<HTMLTextAreaElement | null>>
  text: Ref<string>
  /** Grows or shrinks the field to its text. */
  resize: () => void
}

/** Writes `text` in the field; with a `caret`, puts the caret there and goes on typing from it. */
export function writeField({ element, text, resize }: MessageField, value: string, caret?: number) {
  text.value = value
  resize()
  if (caret === undefined) return
  void nextTick(() => {
    element.value?.focus()
    element.value?.setSelectionRange(caret, caret)
    resize()
  })
}
