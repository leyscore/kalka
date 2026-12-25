import { ref } from 'vue'

/** The Generate SVG dialog, opened from the toolbar, the Object menu or the palette. */
export const generateSVGDialog = {
  open: ref(false),
  /** What is asked, kept while the dialog is closed so that it can be tried again. */
  prompt: ref('')
}

export function openGenerateSVG(): void {
  generateSVGDialog.open.value = true
}
