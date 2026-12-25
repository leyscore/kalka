import { params } from '@nanostores/i18n'

/** Components of the person's own app on the canvas. */
export const appComponents = {
  yourApp: 'Your app',
  invite: 'Edit your app’s real components',
  inviteHint: 'Open a React or Vue project. What you change here is written in its files.',
  open: 'Open a project',
  openAnother: 'Open another project',
  leave: params('Close {name}'),
  trust: params('Open {name}?'),
  trustHint: 'Kalka will run this project’s own code to show its components, as starting it from a terminal does. Open only projects you trust.',
  trustConfirm: 'Open',
  opening: params('Starting {name}…'),
  tryAgain: 'Try again',
  noProject: 'There is no project in this folder.',
  noFramework: 'This project uses neither React nor Vue.',
  notInstalled: 'Install this project’s packages first, for example with npm install.',
  noVite: 'Kalka opens projects built with Vite for now. This one is built with something else.',
  failed: 'This project could not start.',
  noComponents: 'No component found in this project.',
  notDrawn: 'This component needs data that Kalka does not have.',
  placeFailed: params('{name} could not be drawn.'),
  content: 'Content',
  showAll: params('Show every {name}'),
  reconnect: params('Open {name} to write changes in its files.'),
  written: params('Written in {file}, line {line}'),
  computed: 'Not written: the app’s code works this out by itself.',
  structure: 'Not written: only looks and words are. Add, move or delete layers in the code.',
  overridden: 'Not kept: something else in the app’s code decides this.',
  outdated: 'Not written: the file changed at the same time. Try again.',
  broken: 'The app could not draw this component again.'
} as const
