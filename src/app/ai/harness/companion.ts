import { APP_VERSION } from '@/app/runtime/version'

/** Pi does not run inside the app: people install this package next to it, in the app's version. */
export const HARNESS_EXECUTABLE = 'kalka-harness'
export const HARNESS_PACKAGE = '@kalka-design/harness'
export const HARNESS_INSTALL_TARGET = `${HARNESS_PACKAGE}@${APP_VERSION}`
