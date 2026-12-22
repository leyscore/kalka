import type { DesignJSXProgram } from '@kalka/design-jsx'

/** How much a program may be and make, and how long it may take. */
const DEFAULT_LIMITS = {
  sourceBytes: 256_000,
  outputBytes: 2_000_000,
  elements: 5_000,
  depth: 100,
  arrayLength: 5_000,
  objectKeys: 1_000,
  stringLength: 100_000,
  /** For the sandbox's page to load, in ms. */
  readyTimeoutMs: 5_000,
  /** For the program to run, in ms. */
  timeoutMs: 1_000
}

type SandboxLimits = typeof DEFAULT_LIMITS
export type DesignJSXSandboxLimits = Partial<SandboxLimits>
export type DesignJSXValidationLimits = Omit<
  SandboxLimits,
  'sourceBytes' | 'readyTimeoutMs' | 'timeoutMs'
>

export function resolveDesignJSXLimits(limits: DesignJSXSandboxLimits = {}): SandboxLimits {
  return { ...DEFAULT_LIMITS, ...limits }
}

/** A helper call as the sandbox sends it, such as `solid('#f00')`: made for real by the app. */
export interface DesignJSXHelperCall {
  __kalkaHelper: string
  args: unknown[]
}

export type DesignJSXSandboxResult =
  | { ok: true; roots: unknown[]; lineOffsets: DesignJSXProgram['lineOffsets'] }
  | { ok: false; error: string }
