import { defineAsyncComponent } from 'vue'

/** Editor startup needs neither the Markdown parser nor the code highlighter. */
export const MarkdownContent = defineAsyncComponent(() => import('./MarkdownContent.vue'))
