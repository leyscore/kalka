import twoslash from '@shikijs/vitepress-twoslash/client'
import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'

import SdkComponents from './sdk/SdkComponents.vue'
import SdkFunctions from './sdk/SdkFunctions.vue'

import '@shikijs/vitepress-twoslash/style.css'
// After the default theme, whose layers its utilities have to win over.
import './tailwind.css'

/** What Markdown pages can use without importing it. */
const COMPONENTS = { SdkComponents, SdkFunctions }

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.use(twoslash)
    for (const [name, component] of Object.entries(COMPONENTS)) app.component(name, component)
  }
} satisfies Theme
