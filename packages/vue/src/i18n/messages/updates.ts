import { params } from '@nanostores/i18n'

export const updates = {
  upToDate: 'You have the latest Kalka',
  windowTitle: 'Software Update',
  checking: 'Checking for updates…',
  available: params('Kalka {version} is out'),
  currentVersion: params('Yours is version {version}.'),
  whatsNew: 'What’s new',
  noNotes: 'Nothing was written about this release.',
  fullReleaseNotes: 'Full release notes',
  later: 'Later',
  install: 'Install Update',
  installAndRestart: 'Install and Restart',
  retry: 'Try Again',
  downloadProgress: params('{percent}%, {downloaded} of {total}'),
  downloadProgressUnknown: params('{downloaded} downloaded'),
  installing: 'Installing…',
  installed: params('Kalka {version} is in place'),
  restartToFinish: 'Restart Kalka to get the new version.',
  restartNow: 'Restart Now',
  manualInstall:
    'This copy of Kalka is not signed, so macOS will not let it update itself. Download the new version and replace Kalka in Applications.',
  manualInstallLocation:
    'Kalka updates itself only from this Mac’s startup disk. Download the new version and put it in Applications.',
  download: 'Download',
  downloadFailed: params('The update didn’t download: {error}'),
  installFailed: params('The update didn’t install: {error}'),
  restartFailed: params('Kalka didn’t restart: {error}'),
  unavailable:
    'No update can be found: this needs a signed release published with its latest.json.',
  checkFailed: params('Kalka couldn’t look for updates: {error}')
} as const
