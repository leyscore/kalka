import { union } from 'es-toolkit/array'

import { IS_TAURI } from '@kalka/core/constants'

/** The packaged editor's script-src forbids the dynamic functions these tools compile.
 * The development server and the separate Design JSX sandbox have different policies. */
export function toolRuntime(desktop: boolean, protocol: string) {
  const unsupported = desktop && protocol === 'kalka-app:' ? ['eval', 'use_figma'] : []
  return {
    runtimeSupportsTool: (name: string) => !unsupported.includes(name),
    disabledForRuntime: (disabled: readonly string[]) => union(disabled, unsupported)
  }
}

export const { runtimeSupportsTool, disabledForRuntime } = toolRuntime(
  IS_TAURI,
  IS_TAURI ? window.location.protocol : ''
)
