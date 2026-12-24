import type { Plugin } from '@oxlint/plugins'

import { assertionRules } from './rules/assertions.ts'
import { boundaryRules } from './rules/boundaries.ts'
import { climbingRules } from './rules/climbing.ts'
import { browserRules } from './rules/component/browser.ts'
import { markupRules } from './rules/component/markup.ts'
import { testIDRules } from './rules/component/test-ids.ts'
import { composableRules } from './rules/composables.ts'
import { expressionRules } from './rules/expressions.ts'
import { nameRules } from './rules/names.ts'
import { platformRules } from './rules/platform.ts'
import { sceneRules } from './rules/scene.ts'
import { typeShapeRules } from './rules/type-shapes.ts'
import { valueRules } from './rules/values/index.ts'

/** The repository's own conventions, switched on one by one in `oxlint.json`. */
const plugin: Plugin = {
  meta: { name: 'kalka' },
  rules: {
    ...assertionRules,
    ...boundaryRules,
    ...browserRules,
    ...climbingRules,
    ...composableRules,
    ...expressionRules,
    ...markupRules,
    ...nameRules,
    ...platformRules,
    ...sceneRules,
    ...testIDRules,
    ...typeShapeRules,
    ...valueRules
  }
}

export default plugin
