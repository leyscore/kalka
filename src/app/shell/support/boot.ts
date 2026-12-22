import { ErrorCodes, type App } from 'vue'

/**
 * Where an error during the first render leaves the initial view missing, by the name Vue gives
 * the place in development. A hook or an event handler that throws later degrades the app but
 * still shows it, so those stay with the regular error notifications.
 */
const FATAL_SOURCES: ReadonlyMap<string, ErrorCodes> = new Map([
  ['setup function', ErrorCodes.SETUP_FUNCTION],
  ['render function', ErrorCodes.RENDER_FUNCTION],
  ['async component loader', ErrorCodes.ASYNC_COMPONENT_LOADER],
  ['scheduler flush', ErrorCodes.SCHEDULER],
  ['component update', ErrorCodes.COMPONENT_UPDATE]
])

/** A production build names the place by a link to Vue's error reference, which ends in its code. */
const FATAL_REFERENCES = [...FATAL_SOURCES.values()].map((code) => `#runtime-${code}`)

export function isFatalBootErrorInfo(info: string): boolean {
  return FATAL_SOURCES.has(info) || FATAL_REFERENCES.some((reference) => info.endsWith(reference))
}

export interface BootFailure {
  readonly error: unknown
}

export interface BootErrorObserver {
  /** Gives the app its own handler back and returns the first fatal error, if any. */
  stop: () => BootFailure | undefined
}

/**
 * Catches the errors that keep the first screen from rendering, from `createApp()` until the
 * first route settles. Vue hands component errors to `errorHandler` rather than to the window,
 * so without this a failed first render is only a console entry and a blank window.
 */
export function observeBootErrors({ config }: App): BootErrorObserver {
  const own = config.errorHandler
  let failure: BootFailure | undefined

  config.errorHandler = (error, instance, info) => {
    if (isFatalBootErrorInfo(info)) failure ??= { error }
    if (own) own(error, instance, info)
    else console.error(error)
  }

  return {
    stop() {
      config.errorHandler = own
      return failure
    }
  }
}
