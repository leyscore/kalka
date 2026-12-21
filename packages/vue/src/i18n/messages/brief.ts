import { count, params } from '@nanostores/i18n'

import { i18n } from '#vue/i18n/create'

/**
 * Briefing the agent: a walkthrough recorded while showing layers, and the automations a frame
 * marked ready sets off.
 */
export const briefMessageDefaults = {
  recordBrief: 'Brief',
  recordBriefHint: 'Record a brief: talk while clicking the layers you mean',
  starting: 'Starting the microphone…',
  preparing: 'Getting the speech model ready…',
  recording: 'Recording',
  recordingHint: 'Click a layer to show it, then talk about it',
  showing: params('Showing {names}'),
  showingPage: 'Showing the whole page',
  moments: count({ one: '{count} moment', many: '{count} moments' }),
  finish: 'Finish',
  cancel: 'Cancel',
  transcribing: 'Transcribing what you said…',
  reviewTitle: 'Your brief',
  reviewHint: 'Fix any word the transcription got wrong, then send it.',
  momentLabel: params('Moment {number}'),
  wholePage: 'Whole page',
  showMoment: 'Show these layers',
  removeMoment: 'Remove this moment',
  send: 'Send to the agent',
  sentTitle: 'Recorded brief',
  failedDenied:
    'Kalka cannot use the microphone. Allow it in your system settings, then try again.',
  failedNoSpeech: 'Nothing was heard. Try again a little closer to the microphone.',
  failedModel: 'The speech model could not be loaded. Try again.',
  failedUnavailable:
    'Nothing here can turn speech into text yet. Use the desktop app, or connect OpenAI in Settings › AI & agents.',
  failed: 'The recording stopped. Try again.',
  automations: 'Automations',
  automationsHint:
    'When a frame is marked ready, the agent does these for you. What it makes lands as drafts next to the frame, never on the frame itself.',
  automationsOn: count({ one: '{count} on', many: '{count} on' }),
  automationsOff: 'None',
  automationsEdit: 'Set up',
  automationsMenu: 'Automations…',
  automationsTitle: 'When a frame is ready',
  adSizes: 'Make ad sizes',
  adSizesHint: 'A copy of the frame laid out for each size',
  translate: 'Translate',
  translateHint: 'A copy of the frame in each language',
  brandCheck: 'Check the brand',
  brandCheckHint: 'Comments where the frame strays from the design system and the project rules',
  custom: 'Your own instruction',
  customHint: 'Anything else the agent should do with a ready frame',
  customPlaceholder: 'For example: make a dark version',
  pickOne: 'Pick at least one',
  done: 'Done',
  runNow: 'Run on this frame',
  runningTitle: params('Automations on “{name}”'),
  runningMessage: 'The agent is making the drafts next to the frame.',
  needsAgent: 'Connect an AI provider, then choose Run on this frame in Automations.',
  sizeSquare: 'Square post',
  sizePortrait: 'Portrait post',
  sizeStory: 'Story',
  sizeLandscape: 'Link preview',
  sizeRectangle: 'Medium rectangle',
  sizeLeaderboard: 'Leaderboard',
  sizeSkyscraper: 'Skyscraper',
  taskAdSizes: count({ one: '{count} ad size', many: '{count} ad sizes' }),
  taskTranslate: params('translation into {languages}'),
  taskBrandCheck: 'brand check',
  taskCustom: 'your instruction'
} as const

export const briefMessages = i18n('brief', briefMessageDefaults)
