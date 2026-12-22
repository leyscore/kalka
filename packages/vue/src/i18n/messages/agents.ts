import { params } from '@nanostores/i18n'

import { i18n } from '#vue/i18n/create'

/** Automatic agents: set up once, each does work that comes back. */
export const agentsMessageDefaults = {
  heading: 'Automatic agents',
  add: 'New agent',
  whenReady: 'When a frame is ready',
  whenRequest: 'On request',
  whenMorning: 'Every morning',
  run: params('Start {name}'),
  edit: params('Change {name}'),
  emptyHint: 'Hand over what comes back: reading over, translating, making other sizes.',
  homeTitle: 'Hand over what comes back',
  homeHint: 'An agent can read over, translate or make other sizes as soon as a frame is ready.',
  newTitle: 'New automatic agent',
  editTitle: params('Change {name}'),
  nameLabel: 'Name',
  namePlaceholder: 'Name it',
  nameHint: 'Its face comes from its name',
  nameTaken: 'Another agent has this name',
  startFrom: 'Start from',
  whenLabel: 'When it works',
  readyHint: 'It starts when you mark a frame ready for development.',
  requestHint: 'It starts when you press play beside its name.',
  morningHint: 'It starts once a day, in the first document you open.',
  taskLabel: 'What it does',
  taskPlaceholder: 'Check the contrast, the spacing and the texts',
  accessLabel: 'Rights',
  accessLook: 'Look only',
  accessDraw: 'Draw',
  lookHint: 'It pins its remarks on the design and changes nothing.',
  drawHint: 'It works in new frames, beside yours.',
  cancel: 'Cancel',
  create: 'Create the agent',
  save: 'Save',
  remove: 'Delete',
  presetReviewer: 'Reviewer',
  presetReviewerTask: 'Check the contrast, the spacing and the texts, and pin what to fix.',
  presetTranslator: 'Translator',
  presetTranslatorTask: 'Make a copy of the frame in English and one in Spanish.',
  presetResizer: 'Resizer',
  presetResizerTask: 'Make a square version, a story version and a banner of the frame.',
  presetKeeper: 'Keeper',
  presetKeeperTask: 'Point out every color, font and spacing that is not in the design system.',
  started: params('{names} at work'),
  failed: params('{name} could not start. Check the model in Settings.'),
  needsProvider: 'Connect an AI provider so your agents can work.'
} as const

export const agentsMessages = i18n('agents', agentsMessageDefaults)
