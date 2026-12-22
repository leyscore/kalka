import { params } from '@nanostores/i18n'

import { i18n } from '#vue/i18n/create'

export const updatesMessageDefaults = {
  upToDate: 'Kalka is up to date',
  windowTitle: 'Software Update',
  checking: 'Checking for updates…',
  available: params('Kalka {version} is available'),
  currentVersion: params('You have version {version}.'),
  whatsNew: 'What’s new',
  noNotes: 'This release has no release notes.',
  fullReleaseNotes: 'Full release notes',
  later: 'Later',
  install: 'Install Update',
  installAndRestart: 'Install and Restart',
  retry: 'Try Again',
  downloadProgress: params('{percent}% · {downloaded} of {total}'),
  downloadProgressUnknown: params('{downloaded} downloaded'),
  installing: 'Installing…',
  installed: params('Kalka {version} is installed'),
  restartToFinish: 'Restart Kalka to start using the new version.',
  restartNow: 'Restart Now',
  manualInstall:
    'This copy of Kalka is not signed, so macOS will not let it update itself. Download the new version and replace Kalka in Applications.',
  manualInstallLocation:
    'Kalka updates itself only from this Mac’s startup disk. Download the new version and put it in Applications.',
  download: 'Download',
  downloadFailed: params('Could not download the update: {error}'),
  installFailed: params('Could not install the update: {error}'),
  restartFailed: params('Could not restart Kalka: {error}'),
  unavailable: 'Updates are not available yet. Publish a signed release with latest.json first.',
  checkFailed: params('Could not check for updates: {error}')
} as const

export const updatesMessages = i18n('updates', updatesMessageDefaults)
