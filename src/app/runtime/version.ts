/** Vite fills in the version. Without Vite, as in unit tests, there is none to read. */
export const APP_VERSION =
  typeof __KALKA_APP_VERSION__ === 'string' ? __KALKA_APP_VERSION__ : '0.0.0-test'
