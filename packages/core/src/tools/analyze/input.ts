import * as v from 'valibot'

import { number } from '#core/tools/input'

export const analysisLimitInput = v.optional(number('Maximum results to return (default: 30)'), 30)
