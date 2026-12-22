import twoslash from '@shikijs/vitepress-twoslash/client'
import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'

import SdkCard from './sdk/SdkCard.vue'
import SdkCardGroup from './sdk/SdkCardGroup.vue'
import SdkComponentAPI from './sdk/SdkComponentAPI.vue'
import { SdkEventsTable, SdkPropsTable, SdkSlotsTable } from './sdk/tables.ts'

import '@shikijs/vitepress-twoslash/style.css'
// After the default theme, whose layers its utilities have to win over.
import './tailwind.css'

/** What Markdown pages can use without importing it. */
const COMPONENTS = {
  SdkCard,
  SdkCardGroup,
  SdkComponentAPI,
  SdkEventsTable,
  SdkPropsTable,
  SdkSlotsTable
}

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.use(twoslash)
    for (const [name, component] of Object.entries(COMPONENTS)) app.component(name, component)
  }
} satisfies Theme
