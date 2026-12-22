import type { DefaultTheme } from 'vitepress'

type Item = DefaultTheme.SidebarItem

const page = (text: string, link: string): Item => ({ text, link })
const group = (text: string, items: Item[]): Item => ({ text, items })

const SDK = '/programmable/sdk'

/** Pages named after what they document: `useEditor` is at `use-editor`. */
function apiGroup(text: string, folder: string, names: Array<string | [string, string]>): Item {
  const base = `${SDK}/api/${folder}`
  const pages = names.map((entry) => {
    if (typeof entry !== 'string') return page(entry[0], `${base}/${entry[1]}`)
    const slug = entry.replaceAll(/(?<!^)[A-Z]/g, (letter) => `-${letter}`).toLowerCase()
    return page(entry, `${base}/${slug}`)
  })
  return group(text, [page('Overview', `${base}/`), ...pages])
}

const components = apiGroup('Components', 'components', [
  'LayerTreeRoot',
  'LayerTreeItem',
  'ToolbarRoot',
  'ToolbarItem',
  'PageListRoot',
  'PropertySection',
  'PropertyGrid',
  'SegmentedControl',
  'PropertyListRoot',
  'PropertyListItem',
  'ColorPickerRoot',
  'ColorInputRoot',
  'ChannelSlider',
  'FillRoot',
  'FillSwatch',
  'FontPickerRoot',
  'GradientEditorRoot',
  'GradientEditorBar',
  'GradientEditorStop',
  'NumberField',
  'BindableValue',
  'LayoutControlsRoot',
  'ConstraintsControlRoot',
  'AppearanceControlsRoot',
  'PositionControlsRoot',
  'TypographyControlsRoot'
])

const composables = apiGroup('Composables', 'composables', [
  'provideEditor',
  'useEditor',
  'useDomScene',
  'useCanvasInput',
  'useSelectionState',
  'useSelectionCapabilities',
  'useEditorCommands',
  'useMenuModel',
  'usePosition',
  'useLayout',
  'useConstraints',
  'useComponentProperties',
  'useAppearance',
  'useSharedStyleBinding',
  'useColorModel',
  'useTypography',
  'useExport',
  'useFillControls',
  'useStrokeControls',
  'useEffectsControls',
  'useMask',
  'useDocumentWorkspace',
  'usePageList',
  'useI18n'
])

const advanced = apiGroup('Advanced', 'advanced', [
  'useNodeProps',
  'useSceneComputed',
  'useColorVariableBinding',
  'useColorBindingProvider',
  'useGradientStops',
  'useFontPicker',
  'usePropScrub',
  'useLayerDrag',
  'useInlineRename',
  'useToolbarState',
  'useNodeFontStatus',
  'useCanvasDrop',
  'extractImageFilesFromClipboard',
  'toolCursor',
  'useLayerTree',
  'useToolbar',
  'usePropertyList',
  'useNumberField',
  ['useOkHCL', 'use-okhcl'],
  'useVariables',
  ['Locale APIs', 'locale-apis'],
  'useViewportKind'
])

/** The sidebar of each part of the site, by where the part starts. The first match shows. */
export const SIDEBARS: Record<string, Item[]> = {
  [`${SDK}/`]: [
    group('Vue SDK', [
      page('Overview', `${SDK}/`),
      page('Getting Started', `${SDK}/getting-started`),
      page('Architecture', `${SDK}/architecture`),
      page('Custom Shell', `${SDK}/guides/custom-editor-shell`),
      page('Property Panels', `${SDK}/guides/property-panels`),
      page('Navigation Panels', `${SDK}/guides/navigation-panels`),
      group('API Reference', [page('Overview', `${SDK}/api/`), components, composables, advanced])
    ])
  ],
  '/programmable/': [
    group('Overview', [
      page('Overview', '/programmable/'),
      page('CLI', '/reference/cli'),
      page('Inspecting Files', '/programmable/cli/inspecting'),
      page('Exporting', '/programmable/cli/exporting'),
      page('Analyzing Designs', '/programmable/cli/analyzing'),
      page('Comparing Designs', '/programmable/cli/comparing'),
      page('Controlling the App', '/programmable/cli/app-control'),
      page('Scripting', '/programmable/cli/scripting'),
      page('JSX Renderer', '/programmable/jsx-renderer'),
      page('Native JavaScript APIs', '/programmable/native-api'),
      page('Design authoring reference', '/reference/design-authoring'),
      page('MCP Server', '/programmable/mcp-server'),
      page('AI Chat', '/programmable/ai-chat'),
      page('Coding agents', '/programmable/coding-agents'),
      page('BYOK Compatibility', '/programmable/byok-provider-compatibility'),
      page('Collaboration', '/programmable/collaboration')
    ])
  ],
  '/reference/': [
    group('Reference', [
      page('Keyboard Shortcuts', '/reference/keyboard-shortcuts'),
      page('CLI', '/reference/cli'),
      page('Node Types', '/reference/node-types'),
      page('Scene Graph', '/reference/scene-graph'),
      page('Figma Feature Matrix', '/reference/figma-compatibility'),
      page('DOM/CSS Mapping', '/reference/dom-css-mapping'),
      page('File Format', '/reference/file-format'),
      page('Kalka Folder Format', '/reference/kalka-folder')
    ])
  ],
  '/development/': [
    group('Development', [
      page('Contributing', '/development/contributing'),
      page('Testing', '/development/testing'),
      page('Architecture', '/development/architecture'),
      page('.fig Reader Architecture', '/development/fig-reader'),
      page('Tech Stack', '/development/tech-stack'),
      page('Roadmap', '/development/roadmap'),
      page('AI Chat Replies', '/development/ai-chat'),
      page('Anti-slop Research', '/development/anti-slop'),
      page('App Benchmark', '/development/app-benchmark'),
      page('Behaviours and Preview', '/development/behaviours-and-preview'),
      page('Engine Bench', '/development/engine-bench'),
      page('Navigation Performance', '/development/navigation-performance'),
      page('Renderer Lifecycle', '/development/renderer-lifecycle'),
      page('Vector Conversion', '/development/vector-conversion')
    ])
  ]
}
