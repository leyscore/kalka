import { describeConventions } from './helpers/conventions.ts'

const CORE = 'packages/core/src/export/png.ts'
const CLI = 'packages/cli/src/run.ts'
const MCP = 'packages/mcp/src/run.ts'
const SDK = 'packages/vue/src/shared/run.ts'
const APP = 'src/app/shell/run.ts'

const BARREL = "import { SceneGraph } from '@kalka/core'"
const SUBPATH = "import { SceneGraph } from '@kalka/core/editor'"
const UP = "import { run } from '../run'"
const MANIFEST = "import manifest from '../../package.json'"

describeConventions({
  'no-cross-package-source-imports': {
    flags: [
      "import '../../packages/core/src/index'",
      "import '../../../elsewhere/packages/fig/src/index'",
      "import '../vue/src/index'"
    ],
    allows: ["import '@kalka/vue'", "import '../core/index'", "import './list/packages'"]
  },
  'no-app-imports-in-packages': {
    flags: [[CORE, "import '@/app/shell'"]],
    allows: [
      [CORE, "import '@kalka/scene-graph'"],
      [APP, "import '@/app/shell'"]
    ]
  },
  'no-core-framework-imports': {
    flags: [
      [CORE, "import { ref } from 'vue'"],
      [CORE, "import { parse } from '@vue/compiler-sfc'"],
      [CORE, "import '@kalka/vue/canvas'"],
      [CORE, "import '@tauri-apps/api'"],
      [CORE, "import '@/constants'"]
    ],
    allows: [
      [CORE, "import 'vuejs-like'"],
      [SDK, "import { ref } from 'vue'"]
    ]
  },
  'no-core-self-package-imports': {
    flags: [
      [CORE, BARREL],
      [CORE, SUBPATH]
    ],
    allows: [
      [CORE, "import '@kalka/core-extras'"],
      [CLI, SUBPATH]
    ]
  },
  'no-vue-self-package-imports': {
    flags: [[SDK, "import '@kalka/vue/canvas'"]],
    allows: [
      [SDK, "import '#vue/canvas'"],
      [APP, "import '@kalka/vue/canvas'"]
    ]
  },
  'no-mcp-core-barrel-imports': { flags: [[MCP, BARREL]], allows: [[MCP, SUBPATH]] },
  'no-cli-core-barrel-imports': { flags: [[CLI, BARREL]], allows: [[CLI, SUBPATH]] },
  'no-script-core-barrel-imports': {
    flags: [['packages/core/scripts/build.ts', BARREL]],
    allows: [
      ['packages/core/scripts/build.ts', SUBPATH],
      [CLI, BARREL]
    ]
  },
  'no-app-vue-core-barrel-imports': {
    flags: [
      [APP, BARREL],
      [SDK, BARREL]
    ],
    allows: [
      [APP, SUBPATH],
      [CLI, BARREL]
    ]
  },
  'no-core-parent-relative-imports': {
    flags: [
      [CORE, UP],
      [CORE, "export * from '../run'"],
      [CORE, "export { run } from '../run'"],
      [CORE, "const loaded = import('../run')"]
    ],
    allows: [
      [CORE, "import { run } from './run'"],
      [CORE, MANIFEST],
      ['packages/core/src/kiwi/kiwi-schema/read.ts', UP],
      [CLI, UP]
    ]
  },
  'no-mcp-parent-relative-imports': { flags: [[MCP, UP]], allows: [[MCP, MANIFEST]] },
  'no-vue-parent-relative-imports': { flags: [[SDK, UP]], allows: [[SDK, MANIFEST]] },
  'no-cli-parent-relative-imports': { flags: [[CLI, UP]], allows: [[CLI, MANIFEST]] },
  'no-deep-parent-relative-imports': {
    flags: [
      "import '../../run'",
      "export * from '../../../run'",
      "const loaded = import('../../run')"
    ],
    allows: [UP, MANIFEST, "import './a/../../run'", 'const loaded = import(name)']
  },
  'no-deep-parent-relative-paths': {
    flags: [
      "new URL('../../fonts/inter.ttf', import.meta.url)",
      'new URL(`../../fonts/inter.ttf`, import.meta.url)',
      "resolve(import.meta.dir, '../../fonts')",
      "path.join(import.meta.dirname, 'build', '..', '..')",
      "join(import.meta.dir, '..\\\\..\\\\fonts')",
      "join(dirname(fileURLToPath(import.meta.url)), '../../fonts')"
    ],
    allows: [
      "new URL('../fonts/inter.ttf', import.meta.url)",
      "new URL('../../fonts/inter.ttf', location.href)",
      "join(import.meta.dir, '..', 'fonts')",
      "join(root, '../../fonts')",
      "read('../../fonts', import.meta.dir)",
      // Climbs once, then into a folder only known at run time.
      "join(import.meta.dir, `../#{folder}`, '..', 'fonts')"
    ]
  },
  'vue-component-file-pascal-case': {
    flags: [['src/components/layer-row.vue', '<script setup>const a = 1</script>']],
    allows: [
      ['src/components/LayerRow.vue', '<script setup>const a = 1</script>'],
      ['src/layer-row.ts', '']
    ]
  },
  'component-namespace-casing': {
    flags: [
      ['packages/vue/src/primitives/layer-list/use.ts', ''],
      ['src/components/Layer_List/use.ts', ''],
      ['src/components/chat/Tool_Calls/use.ts', '']
    ],
    allows: [
      ['packages/vue/src/primitives/LayerList/use.ts', ''],
      ['src/components/layer-list/use.ts', ''],
      ['src/components/LayerList/use.ts', ''],
      ['src/components/chat/Tool_Calls.ts', ''],
      ['src/components/canvas/Tool_Calls/use.ts', '']
    ]
  },
  'non-component-source-directories-kebab-case': {
    flags: [
      ['src/app/Shell/run.ts', ''],
      ['packages/core/src/vector/pathOps/union.ts', ''],
      ['packages/vue/src/canvas/domScene/draw.ts', '']
    ],
    allows: [
      ['src/app/shell/layout-2/run.ts', ''],
      ['src/app/Shell.ts', ''],
      ['packages/vue/src/primitives/LayerList/use.ts', '']
    ]
  },
  'no-top-level-prefixed-test-files': {
    flags: [
      ['tests/engine/layout-grid.test.ts', ''],
      ['tests/e2e/canvas-zoom.spec.ts', '']
    ],
    allows: [
      ['tests/engine/layout/grid-tracks.test.ts', ''],
      ['tests/engine/layout.test.ts', '']
    ]
  },
  'no-flat-kiwi-modules': {
    flags: [['packages/core/src/kiwi/reader.ts', '']],
    allows: [
      ['packages/core/src/kiwi/index.ts', ''],
      ['packages/core/src/kiwi/binary/reader.ts', '']
    ]
  }
})
