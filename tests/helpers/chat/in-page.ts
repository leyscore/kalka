import type { Page } from '@playwright/test'

import type * as Agents from './in-page/agents'
import type * as Transports from './in-page/transports'

/** A test module loaded by the page itself, as the app's own are. */
function load<Module>(page: Page, path: string) {
  return page.evaluateHandle((url): Promise<Module> => import(url), path)
}

/** Who answers the chat of `page`: scripted agents whose tools really edit the document. */
export const agentsIn = (page: Page) =>
  load<typeof Agents>(page, '/tests/helpers/chat/in-page/agents.ts')

/** Who answers the chat of `page`: transports that only reply. */
export const transportsIn = (page: Page) =>
  load<typeof Transports>(page, '/tests/helpers/chat/in-page/transports.ts')
