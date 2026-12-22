import { withThemeByDataAttribute } from '@storybook/addon-themes'
import type { Preview, StoryContext } from '@storybook/vue3-vite'
import { configure } from 'storybook/test'
import { watchEffect } from 'vue'

import { pageMotion } from '../src/app/shell/motion'
import { useAppTheme } from '../src/app/shell/theme'

import '../src/app.css'

// The attribute the app and the end-to-end tests use.
configure({ testIdAttribute: 'data-test-id' })

/** Where the docs' own colors, which some stories show, come from in the app. */
const DOCS_COLORS = {
  'bg-alt': 'panel-field',
  'bg-soft': 'panel',
  'brand-1': 'component',
  divider: 'border',
  'text-1': 'surface',
  'text-2': 'muted'
}
const docsColors = Object.fromEntries(
  Object.entries(DOCS_COLORS).map(([name, token]) => [`--vp-c-${name}`, `var(--color-${token})`])
)

/** What the accessibility check of every story leaves out, since none of it is a mistake. */
const NOT_CHECKED = [
  // The empty spans around Reka's toasts pass the focus on to them, and never keep it.
  '[role=region] > span[aria-hidden="true"][tabindex="0"]',
  // What is being dragged leaves a faint copy behind; the one under the pointer is the real one.
  '[data-dragging]',
  // A sample of a contrast that the document gets wrong gets it wrong as well.
  '[data-contrast-sample]'
]

export default {
  decorators: [
    withThemeByDataAttribute({
      attributeName: 'data-theme',
      themes: { dark: 'dark', light: 'light' },
      defaultTheme: 'dark'
    }),
    // On the app's background and in its theme, which the toolbar of Storybook switches.
    (_story: unknown, { globals }: StoryContext) => ({
      template:
        '<div class="min-h-screen bg-canvas p-8 text-surface" :style="docsColors"><story /></div>',
      setup() {
        const app = useAppTheme()
        watchEffect(() => app.setTheme(globals.theme === 'light' ? 'light' : 'dark'))
        watchEffect(() => (document.documentElement.dataset.motion = pageMotion.value))
        return { docsColors }
      }
    })
  ],
  parameters: {
    layout: 'fullscreen',
    options: {
      // The families of `src/components/ui`, the areas of the app, then the SDK. Storybook reads
      // this from the source, so it has to be written out here.
      storySort: {
        order: [
          'Design System',
          [
            'Actions',
            'Inputs',
            'Selection',
            'Feedback',
            'Overlays',
            'Layout',
            'Lists',
            'Navigation',
            'Paint'
          ],
          'App',
          [
            'Editor',
            ['Navigation', 'Layer Tree', 'Properties'],
            'Chat',
            ['Markdown', 'Message', 'Attachments'],
            'Collaboration',
            'Settings',
            'Home',
            'Document',
            'Shell',
            'Brand'
          ],
          'Vue SDK',
          '*'
        ]
      }
    },
    controls: { matchers: { color: /(?:background|color)$/i, date: /Date$/i } },
    a11y: { test: 'error', context: { include: ['body'], exclude: NOT_CHECKED } }
  }
} satisfies Preview
