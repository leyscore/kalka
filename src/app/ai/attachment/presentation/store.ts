import { shallowReactive } from 'vue'

import type { AttachmentPresentation } from './types'

/** What each message shows as attached, by the message's id. */
export const messageAttachments = shallowReactive(new Map<string, AttachmentPresentation[]>())
