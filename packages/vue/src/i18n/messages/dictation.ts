import { params } from '@nanostores/i18n'

import { i18n } from '#vue/i18n/create'

/** Settings › Dictation. */
export const dictationMessageDefaults = {
  engine: 'Engine',
  engineDescription: 'What turns your voice into text.',
  engineUsed: 'Engine used',
  auto: 'Automatic',
  autoHint: 'Takes what is already on your computer first.',
  computerOnly: 'This computer only',
  computerOnlyHint: 'Your voice never leaves it.',
  serviceHint: params('Your voice is sent to {service}, with your key.'),
  test: 'Try it',
  testHint: 'Say a sentence to check the microphone and the result.',
  speak: 'Speak',
  stop: 'Stop',
  listening: 'Listening…',
  heard: 'What Kalka heard',
  computer: 'On this computer',
  computerDescription: 'Free, with no account. Your voice does not leave the computer.',
  system: 'macOS dictation',
  systemHint: 'Comes with the system.',
  installedHint: params('{model}, already downloaded by this app.'),
  modelHint: params('{strength}. {size}.'),
  smallHint: 'A small model Kalka runs here. 80 MB.',
  ready: 'Ready',
  nothing: 'Nothing to install here: Kalka uses what your browser offers.',
  account: 'With your account',
  accountDescription: 'Your voice is sent to the service you pick, with your API key.',
  openAIHint: 'Takes the key added in Models.',
  keyHint: 'API key',
  connected: 'Connected',
  keyUse: params('Saving the key makes {service} the engine used.'),
  keyFailed: 'The key could not be saved. Try again.'
} as const

export const dictationMessages = i18n('dictation', dictationMessageDefaults)
