import { defineAsyncComponent } from 'vue'

const loadMarkdownContent = () => import('./MarkdownContent.vue')

/** Editor startup needs neither the Markdown parser nor the code highlighter. */
export const MarkdownContent = defineAsyncComponent(loadMarkdownContent)

/**
 * Starts loading the renderer before the first message needs it, so a reply
 * does not appear late and shift the transcript under the reader.
 */
export function preloadMarkdownContent(): void {
  void loadMarkdownContent()
}
