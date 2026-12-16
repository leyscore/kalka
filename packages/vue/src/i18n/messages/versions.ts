import { params } from '@nanostores/i18n'

import { i18n } from '#vue/i18n/create'

export const versionsMessageDefaults = {
  count: params('{count} versions'),
  countOne: '1 version',
  countLabel: 'How many versions the agent writes',
  countHint: 'Written side by side, each in a different direction. You keep the one you like.',
  statesItem: 'States: empty, loading, error, long text',
  statesHint: 'Select a screen first',
  placeholder: params('Describe what you want: {count} versions are written side by side'),
  makeThree: 'Make 3 versions of this',
  makeStates: 'Make its states: empty, loading, error, long text',
  versionName: params('Version {letter} ({look})'),
  stateName: params('{screen} ({state})'),
  lookClassic: 'Classic',
  lookBold: 'Bold',
  lookMinimal: 'Minimal',
  lookMix: 'Mix',
  stateEmpty: 'Empty',
  stateLoading: 'Loading',
  stateError: 'Error',
  stateLongText: 'Long text',
  writing: params('Writing {count} versions…'),
  writingStates: 'Writing the states…',
  choose: 'Pick one',
  nothingWritten: 'The agent wrote nothing into these versions. Ask again in the chat.',
  keep: params('Keep {letter}'),
  keepFull: params('Keep {name} and set the others aside'),
  keepAll: 'Keep all',
  mix: 'Mix…',
  mixTitle: 'Mix versions',
  mixPick: 'Versions to take from',
  mixWish: 'What you take from each',
  mixPlaceholder: 'The hero of A, the cards of C',
  mixSend: 'Mix',
  dismiss: 'Close',
  kept: params('{name} kept. The others are on the page “{page}”.'),
  keptAll: 'Every version kept.',
  undo: 'Undo',
  discardedPage: 'Set-aside versions',
  decisionTitle: params('Versions of “{request}”'),
  decisionOriginal: params('{name} (the screen before)'),
  decisionKeptAll: 'Kept every version, to work on them further.',
  handedBack: params('Next: {names}')
} as const

export const versionsMessages = i18n('versions', versionsMessageDefaults)
