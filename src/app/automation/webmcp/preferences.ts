import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'

import { resolveWebMCPMode, type WebMCPMode } from './policy'

const stored = useLocalStorage('kalka:webmcp:mode', 'off')

const read = () => resolveWebMCPMode(stored.value)
const write = (mode: WebMCPMode) => void (stored.value = resolveWebMCPMode(mode))

/** The access people give their browser's agent, kept on this computer. */
export const webmcpMode = computed<WebMCPMode>({ get: read, set: write })
