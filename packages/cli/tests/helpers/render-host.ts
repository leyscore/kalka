import { existsSync } from 'node:fs'

import { RENDER_HOST } from './paths'

const hasDisplay = process.platform !== 'linux' || Boolean(process.env.DISPLAY)

/** Whether Chromium can draw here: Linux needs a display for it, which is xvfb on CI. */
export const canRender = hasDisplay && existsSync(RENDER_HOST)
