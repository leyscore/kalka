// The validator outside browsers. `loadTokenValidator` imports this file on demand, since bundlers
// swap the package for an empty script in browser builds; the namespace import, looked into only
// when a check runs, is what lets those builds pass without a named export to find.
import * as cssom from '@acemir/cssom'

import { createTokenValidator } from './validate'

export const tokenValidator = createTokenValidator((sheet) => cssom.parse(sheet).cssRules)
