import type { DefaultTheme } from 'vitepress'

type Item = DefaultTheme.SidebarItem

const page = (text: string, link: string): Item => ({ text, link })
const group = (text: string, items: Item[]): Item => ({ text, items })

const SDK = '/programmable/sdk'

/** The sidebar of each part of the site, by where the part starts. The first match shows. */
export const SIDEBARS: Record<string, Item[]> = {
  [`${SDK}/`]: [
    group('Vue SDK', [
      page('Overview', `${SDK}/`),
      page('Components', `${SDK}/components`),
      page('Composables and functions', `${SDK}/composables`)
    ])
  ],
  '/programmable/': [
    group('Overview', [
      page('Overview', '/programmable/'),
      page('CLI', '/reference/cli'),
      page('Inspecting Files', '/programmable/cli/inspecting'),
      page('Exporting', '/programmable/cli/exporting'),
      page('Storybook', '/programmable/cli/storybook'),
      page('Comparing Designs', '/programmable/cli/comparing'),
      page('Controlling the App', '/programmable/cli/app-control'),
      page('Scripting', '/programmable/cli/scripting'),
      page('Design JSX', '/programmable/jsx-renderer'),
      page('JavaScript Libraries', '/programmable/native-api'),
      page('Design authoring reference', '/reference/design-authoring'),
      page('MCP Server', '/programmable/mcp-server'),
      page('AI Chat', '/programmable/ai-chat'),
      page('Coding agents', '/programmable/coding-agents'),
      page('Collaboration', '/programmable/collaboration'),
      page('Links to Layers', '/programmable/links')
    ])
  ],
  '/reference/': [
    group('Reference', [
      page('Keyboard Shortcuts', '/reference/keyboard-shortcuts'),
      page('CLI', '/reference/cli'),
      page('MCP Tools', '/reference/mcp-tools'),
      page('Scene Graph', '/reference/scene-graph'),
      page('Kalka and Figma Files', '/reference/figma-compatibility'),
      page('Layers and CSS', '/reference/dom-css-mapping'),
      page('File Formats', '/reference/file-format'),
      page('Kalka Folder Format', '/reference/kalka-folder')
    ])
  ],
  '/development/': [
    group('Development', [
      page('Contributing', '/development/contributing'),
      page('Testing', '/development/testing'),
      page('Architecture', '/development/architecture'),
      page('Reading .fig files', '/development/fig-reader'),
      page('Tech Stack', '/development/tech-stack'),
      page('AI Chat Replies', '/development/ai-chat'),
      page('Anti-slop Research', '/development/anti-slop'),
      page('App Benchmark', '/development/app-benchmark'),
      page('Behaviours and Preview', '/development/behaviours-and-preview'),
      page('Engine Bench', '/development/engine-bench'),
      page('Navigation Performance', '/development/navigation-performance'),
      page('Skia', '/development/skia')
    ])
  ]
}
