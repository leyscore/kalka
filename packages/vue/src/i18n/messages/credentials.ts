import { params } from '@nanostores/i18n'

export const credentials = {
  checkFailed: 'Kalka couldn’t see if it can read the saved credentials.',
  retryCheck: 'Retry check',
  retryAccess: 'Retry access',
  settingsTitle: 'Saved credentials',
  accessPaused: 'Kalka isn’t reading the saved credentials for now.',
  rememberDevice: 'Keep API keys on this device',
  sessionOnly: 'Your keys are forgotten when this session closes.',
  retryFailed: 'Access to the credentials is still blocked. Try again.',
  storage: params('Credentials: {backend}'),
  remember: 'Keep credentials in this browser',
  savedReplace: 'A key is saved. Type another to replace it',
  apiKey: 'API key',
  accessKey: 'Access key',
  getAPIKey: 'Get API key'
} as const
