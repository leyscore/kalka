import { ref } from 'vue'

/** The flow map dialog: the page's screens and where each one leads, opened from the Prototype tab. */
export const flowMapDialog = {
  open: ref(false)
}

export function openFlowMap(): void {
  flowMapDialog.open.value = true
}
