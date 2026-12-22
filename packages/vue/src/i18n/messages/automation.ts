import { params } from '@nanostores/i18n'

export const automation = {
  toolAccessTarget: 'Tools offered to',
  builtInAI: 'Built-in AI',
  localMCP: 'Local MCP',
  restoreToolDefaults: 'Restore defaults',
  aiToolAccessDescription:
    'The tools for models Kalka calls directly. ACP and Pi agents follow the MCP access instead.',
  mcpToolAccessDescription:
    'The tools the local server offers to the agents and clients that connect to it.',
  aiToolsNotice:
    'Your next message follows the new choice. This is no sandbox: a script tool left on can do what other design tools do.',
  mcpFailureNotInstalled: 'The MCP server isn’t installed',
  mcpFailureNotInstalledHint: params(
    'Add {package} globally with your package manager and restart Kalka.'
  ),
  mcpFailurePermission: 'Kalka isn’t allowed to start the MCP server',
  mcpFailurePermissionHint:
    'Your system refused to run it. Start the server yourself, or reinstall Kalka with its shell permissions.',
  mcpFailureExited: 'The MCP server quit while starting',
  mcpFailureExitedHint: 'It ended before it could take requests.',
  mcpFailureTimeout: 'The MCP server is taking too long',
  mcpFailureTimeoutHint: 'It should have been ready by now.',
  mcpFailureRejected: 'The MCP server turned Kalka away',
  mcpFailureRejectedHint: 'A restart gives it a new token.',
  mcpFailureMalformed: 'The MCP server gave an answer Kalka can’t read',
  mcpFailureMalformedHint:
    'Its version may differ from the one set up. Bring both up to date, then restart Kalka.',
  mcpFailureUnreachable: 'Kalka can’t reach the MCP server',
  mcpFailureUnreachableHint: params(
    'No server answers at {endpoint}. Start it, after checking that nothing else uses the address.'
  ),
  mcpFailureUnknown: 'The MCP server didn’t start',
  mcpFailureUnknownHint: 'Try once more. If it fails again, the details below say why.',
  mcpFailurePortInUse: params('Port {port} is used by another program'),
  mcpFailurePortInUseHint:
    'Quit the other program, often a Kalka development server left running or another copy of Kalka, then start the server again.',
  mcpFailureDetails: 'Details',
  mcpFailureCopy: 'Copy details',
  mcpFailureCopied: 'Diagnostic details copied.',
  localServer: 'Local server',
  clientsTitle: 'Connect an agent',
  clientsDescription:
    'Add Kalka to the MCP clients on this computer. Any agent that speaks MCP can then read and edit your designs, next to its other servers such as your docs, tickets or data.',
  clientConnect: 'Connect',
  clientReconnect: 'Reconnect',
  clientConnectedStatus: 'Connected',
  clientNotInstalled: 'Not found on this computer',
  clientDetected: 'Found on this computer',
  clientsMore: params('{count} other clients'),
  clientRestartHint: params('Kalka was added. Restart {client} to load it.'),
  clientInstallExtension: 'Install extension',
  clientExtensionHint: params('{client} opened the Kalka extension. Confirm the install there.'),
  clientFileFallback: params('The {client} command failed, so Kalka edited {file} directly.'),
  clientFailureBridgeMissing: params(
    '{bridge} is not installed. Install kalka-mcp globally, then connect again.'
  ),
  clientFailureConfigInvalid: params(
    "{client}'s configuration at {file} is not valid {syntax}. Fix it, then connect again."
  ),
  clientFailureConfigUnusable: params(
    "{client}'s configuration at {file} cannot hold Kalka's entry. Fix it, then connect again."
  ),
  clientFailureConfigUnwritable: params(
    "Kalka could not write {client}'s configuration at {file}."
  ),
  clientFailureExtensionMissing: 'This build of Kalka has no extension for that client.',
  clientFailureExtensionFailed: params('{client} could not open the Kalka extension.'),
  clientFailureUnknown: params('Kalka could not be added to {client}.'),
  otherClientTitle: 'Any other MCP client',
  otherClientDescription:
    'Paste this server entry into its configuration. Clients that connect over HTTP use the local server address in Settings › MCP instead.',
  webmcpDescription:
    'Agents in your browser can use this document directly: no local MCP server, no bearer token. The local server’s settings don’t count here.',
  browserAccess: 'Browser agent access',
  accessOff: 'Off',
  accessInspect: 'Inspect',
  accessEdit: 'Edit',
  accessOffDescription: 'Browser agents get no tools.',
  accessInspectDescription: 'Agents may look at the document, not change it.',
  accessEditDescription:
    'Agents may change the properties, text and variable values that exist, and you can undo it. They can’t add or delete content, run scripts or open files.',
  webmcpUnsupported:
    'WebMCP is missing from this browser. In a recent Chrome, turn on WebMCP testing and relaunch it.',
  webmcpSetup: 'WebMCP setup guide',
  noMatchingTools: 'Your search matches no tool.',
  serverType: 'Server',
  transportHTTP: 'Remote (URL)',
  transportStdio: 'Local (command)',
  serverCommand: 'Command',
  serverCommandHint:
    'The program and its arguments, such as npx -y @notionhq/notion-mcp-server. Kalka asks you to allow it the first time it runs.',
  localServersDesktopOnly: 'Local servers run in the desktop app.',
  connectionAuthentication: 'Authentication',
  authenticationNone: 'None',
  authenticationBearer: 'Token',
  authenticationOAuth: 'Sign in',
  authenticationEnv: 'Environment',
  environment: 'Environment variables',
  environmentHint:
    "One KEY=value per line, such as an API key. Kept in your system's credential store.",
  environmentInvalid: 'Each line must be KEY=value.',
  oauthSignIn: 'Sign in',
  oauthSignOut: 'Sign out',
  oauthSignedIn: 'Signed in',
  oauthSignedOut: 'Not signed in',
  oauthSigningIn: 'Waiting for the browser…',
  oauthHint:
    "Kalka opens the server's sign-in page in your browser. Tokens are kept in your system's credential store.",
  oauthSaveFirst: 'Save the connection, then sign in.',
  connections: 'MCP connections',
  connectionsDescription:
    'Give the built-in AI and your agents trusted remote tools and services, such as your docs, tickets or data, so designs start from real content.',
  addConnection: 'Add connection',
  addServerConnection: 'Add MCP connection',
  editConnection: 'Edit MCP connection',
  connectionEditorDescription:
    'Connect a remote server by its URL or a local server by its command, with optional authentication.',
  connectionName: 'Connection name',
  connectionNameHint: 'Use a unique name, up to 80 characters. The name kalka is reserved.',
  connectionNameInvalid: 'Choose a unique name of at most 80 characters, other than kalka.',
  serverURLHint:
    'An HTTPS address, or HTTP on localhost and loopback addresses. Keep passwords and keys out of it.',
  serverURL: 'MCP server URL',
  enableConnection: 'Use with the AI and agents',
  bearerToken: 'Bearer token',
  bearerTokenPlaceholder: 'Enter bearer token',
  bearerTokenRequired: 'This connection needs a bearer token before it can be turned on.',
  deleteConnection: 'Delete connection',
  deleteConnectionDescription: 'Delete this MCP connection along with its bearer token?',
  noConnections: 'You have no external MCP connection yet.',
  suggestedConnections: 'Design references',
  suggestedConnectionsDescription:
    'Before it draws, the agent looks for real screens there and shows them to you.',
  firstLibrary: 'Look first in',
  firstLibraryDescription: 'The agent goes there before the others and the rest of the web.',
  libraryConnection: params('{name}: connection'),
  suggestedFree: 'Free, no account needed',
  suggestedPaid: 'Sign in with a paid account',
  description:
    'The local MCP server is how agents and automation reach Kalka. See how it is doing, or restart it.',
  status: 'Status',
  port: 'Port',
  address: 'Address',
  version: 'Version',
  authentication: 'Require authentication',
  authenticationDescription:
    'Only programs with the bearer token can use the server on this computer. Turn it off only if you trust everything that runs here. Takes effect once the server restarts.',
  selectionScope: 'Show agents the selection only',
  selectionScopeDescription:
    'Let MCP clients read only the layers you select, with get_selection, get_node, get_page_tree, get_metadata, get_variable_defs, describe, and export_image, and no other tools. Restart the server to apply changes.',
  rootDirectory: 'MCP root directory',
  rootDirectoryDefault: 'Server default directory',
  chooseRootDirectory: 'Choose folder',
  useDefaultRoot: 'Use default',
  rootDirectoryDescription:
    'File tools stay inside this folder. Takes effect once the MCP server restarts.',
  tools: 'Available tools',
  toolsEnabled: params('{enabled} of {total} on'),
  searchTools: 'Search tools',
  readOnlyTools: 'Read-only tools',
  sideEffectTools: 'Tools that change things',
  toolsRestartNotice:
    'For the new tools to show, restart the MCP server and connect stdio clients again.',
  externalRestartNotice:
    'Another program runs this server. Restart it there for the change to take effect.',
  restart: 'Restart MCP server',
  externallyManaged: 'Managed externally',
  starting: 'Starting…',
  statusIdle: 'Not initialized',
  statusStarting: 'Starting',
  statusRunning: 'Running',
  statusStopped: 'Stopped',
  statusError: 'Error',
  remoteTitle: 'Remote agents',
  remoteDescription:
    'Let AI agents that run elsewhere, such as a cloud assistant, use Kalka on this computer through your Kalka server. Each one asks you to sign in and allow it first.',
  remoteToggle: 'Allow remote agents',
  remoteToggleDescription:
    'Kalka stays connected to your server while it is open. Agents use the tools you allow in Choose tools.',
  remoteDesktopOnly: 'Remote agents use the desktop app.',
  remoteSignIn: 'Sign in to a Kalka server to use remote agents.',
  remoteSignInAction: 'Sign in to a server',
  remoteUnsupported:
    'This server does not offer remote agents. Update it, or ask the person who runs it.',
  remoteLoadFailed: 'Could not load the agents you allowed.',
  remoteAddress: 'MCP address for agents',
  remoteAddressHint: 'Add it to your agent as a remote MCP server.',
  remoteConnection: 'Connection',
  remoteStatusOff: 'Off',
  remoteStatusConnecting: 'Connecting…',
  remoteStatusConnected: 'Connected',
  remoteStatusRetrying: 'Reconnecting…',
  remoteStatusReplaced: 'Another Kalka window or computer answers',
  remoteStatusSignedOut: 'Sign in to your server again',
  remoteAllowed: 'Allowed agents',
  remoteNone: 'No agent is allowed yet.',
  remoteLastUsed: params('Last used {date}'),
  remoteNeverUsed: 'Not used yet',
  remoteRemove: 'Remove',
  remoteRemoveFailed: 'Could not remove this agent. Try again.',
  remoteWorking: params('{name} is working'),
  remoteUnknownAgent: 'An agent',
  remoteActivity: 'Recent activity',
  remoteActivityHint: 'What remote agents did since Kalka opened.',
  remoteActivityNone: 'Nothing yet.',
  remoteActivityEntry: params('{agent}, {date}'),
  remoteActivityFailed: 'Failed'
} as const
