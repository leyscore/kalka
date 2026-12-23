import * as v from 'valibot'

import {
  CLIENT_TOKEN,
  ClientCommentRequest,
  ClientPrototype,
  MAX_PROTOTYPE_BYTES
} from './client-link'
import { sameSecret, isRoomId } from './crypto'
import { failed } from './directory'
import {
  clientIp,
  CORS_HEADERS,
  directoryOf,
  HttpError,
  json,
  MAX_FILE_BYTES,
  publicUrl,
  roomOf,
  tenantOf,
  unwrap
} from './http'
import enterprise from './ee/module'
import { ENTERPRISE_PREFIXES } from './ee/types'
import {
  consoleSettingKeys,
  emit,
  enterpriseHost,
  enterpriseStatus,
  isSecretSetting,
  licensedFeatures,
  type Actor
} from './enterprise'
import {
  canChooseLinkRole,
  documentRole,
  isRole,
  LINK_ROLES,
  listSetting,
  ROLES,
  SERVER_VERSION,
  readOnly,
  setting,
  versionPolicy,
  withStoredSettings,
  type DocumentInfo,
  type Env,
  type User
} from './env'
import { dav, DAV_PREFIX, type DavHooks } from './dav'
import { gitAccess, parseLinkTarget, validWebhook } from './git'
import { canSendMail, sendMail, tryMail } from './mail'
import { FONTS } from './assets/fonts'
import { TEXTS_JS } from './console/bundle'
import { clientPage, consolePage } from './page'
import { agentRoute, remoteAgentsEnabled } from './agents/routes'
import { directoryName } from './names'
import { MAX_NAMES } from './notifications'
import { PROTOCOL_VERSION } from './protocol'
import { enterpriseRoute } from './signin'

export { Directory } from './directory'
export { DocumentRoom } from './room'
export { AgentRelay } from './agents/relay'

async function body<const S extends v.GenericSchema>(request: Request, schema: S) {
  const text = await request.text()
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), schema), text)
  if (!parsed.success) throw new HttpError(400, parsed.issues[0]?.message ?? 'Invalid request.')
  return parsed.output
}

const Credentials = v.object({ email: v.pipe(v.string(), v.trim()), password: v.string() })
const Account = v.object({
  email: v.pipe(v.string(), v.trim()),
  name: v.string(),
  password: v.string()
})
const Setup = v.object({
  ...Account.entries,
  code: v.string(),
  serverName: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(80)))
})
const SettingsChange = v.object({
  values: v.record(v.string(), v.nullable(v.pipe(v.string(), v.maxLength(4000))))
})
const Register = v.object({ ...Account.entries, invite: v.string() })
const Code = v.object({ code: v.string() })
const Exchange = v.object({ code: v.string(), verifier: v.optional(v.pipe(v.string(), v.regex(/^[A-Za-z0-9._~-]{43,128}$/))) })
const InviteCheck = v.object({ invite: v.string() })
const InviteRequest = v.object({
  role: v.picklist(ROLES),
  email: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(254)))
})
const Forgot = v.object({ email: v.pipe(v.string(), v.trim()) })
const Reset = v.object({ code: v.string(), password: v.string() })
const PasswordChange = v.object({ current: v.string(), password: v.string() })
const Profile = v.object({ name: v.string() })
const UserChange = v.object({
  role: v.optional(v.picklist(ROLES)),
  disabled: v.optional(v.boolean())
})
const DocumentRequest = v.object({ name: v.pipe(v.string(), v.maxLength(200)) })
const DocumentPatchRequest = v.object({
  name: v.optional(v.pipe(v.string(), v.maxLength(200))),
  linkRole: v.optional(v.picklist(LINK_ROLES))
})
const GitLinkRequest = v.object({
  repo: v.pipe(v.string(), v.maxLength(200)),
  branch: v.optional(v.pipe(v.string(), v.maxLength(200)), ''),
  path: v.optional(v.pipe(v.string(), v.maxLength(300)), '')
})
const GitHubPush = v.object({
  ref: v.string(),
  after: v.optional(v.string()),
  repository: v.object({ full_name: v.string() })
})
const MergeRequest = v.object({ force: v.optional(v.boolean()) })
const BranchUpdateRequest = v.object({ savedAt: v.number() })
const VersionRequest = v.object({ label: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)) })
const RestoreRequest = v.object({ before: v.optional(v.pipe(v.string(), v.maxLength(200))) })
const AppPasswordRequest = v.object({ name: v.pipe(v.string(), v.maxLength(80)) })
const NotifyNames = v.pipe(v.array(v.pipe(v.string(), v.maxLength(100))), v.maxLength(MAX_NAMES))
const NotifyRequest = v.object({
  threadId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  mentions: v.optional(NotifyNames, []),
  participants: v.optional(NotifyNames, []),
  excerpt: v.pipe(v.string(), v.maxLength(4000))
})
const ReadNotificationsRequest = v.object({
  ids: v.optional(v.pipe(v.array(v.pipe(v.string(), v.maxLength(64))), v.maxLength(200))),
  documentId: v.optional(v.pipe(v.string(), v.maxLength(64)))
})

function bearer(request: Request): string | null {
  const header = request.headers.get('Authorization') ?? ''
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null
}

async function requireUser(env: Env, request: Request, roles?: User['role'][]): Promise<User> {
  const token = bearer(request)
  const user = token ? await directoryOf(env).authenticate(token) : null
  if (!user) throw new HttpError(401, 'Sign in again.')
  const acting = readOnly(env) ? { ...user, role: 'viewer' as const } : user
  if (roles && !roles.includes(acting.role)) {
    throw new HttpError(403, readOnly(env) ? 'This is read-only for now.' : 'Your role does not allow this.')
  }
  return acting
}

const MINUTE = 60 * 1000

/** Refuses with 429 once any key has been tried too often. */
async function limit(env: Env, checks: [key: string, max: number, windowMs: number][]) {
  const directory = directoryOf(env)
  for (const [key, max, windowMs] of checks) {
    if (!(await directory.hit(key, max, windowMs))) {
      throw new HttpError(429, 'Too many attempts. Wait a few minutes and try again.')
    }
  }
}

/**
 * Per address. When the address is unknown (Docker with no KALKA_TRUSTED_PROXIES) every request
 * looks alike, so only the per-account limits apply there.
 */
function ipLimit(env: Env, request: Request): [string, number, number] {
  const ip = clientIp(request, env)
  return ip === 'unknown' ? ['ip:unknown', Number.MAX_SAFE_INTEGER, MINUTE] : [`ip:${ip}`, 60, 15 * MINUTE]
}

/**
 * Guesses at the setup code, from every address together: setup needs no per-address precision,
 * and no address can be trusted before an operator has configured the proxy in front.
 */
const SETUP_LIMIT: [string, number, number] = ['setup', 20, MINUTE]

/** The environment as deployed, before console settings; kept on the merged one. */
const RAW_ENV = Symbol('raw environment')

function rawEnvOf(env: Env): Env {
  return (env as Env & { [RAW_ENV]?: Env })[RAW_ENV] ?? env
}

async function consoleSettings(env: Env, request: Request) {
  const raw = rawEnvOf(env)
  const directory = directoryOf(env)
  const values: Record<string, string> = {}
  const secretsSet: string[] = []
  const keys = consoleSettingKeys()
  for (const key of keys) {
    const value = setting(env, key)
    if (isSecretSetting(key)) {
      if (value) secretsSet.push(key)
    } else if (value !== undefined) values[key] = value
  }
  const status = await enterpriseStatus(env, request)
  return {
    values,
    secretsSet,
    locked: keys.filter((key) => setting(raw, key) !== undefined),
    emailReady: canSendMail(env),
    enterprise: Boolean(enterprise),
    license: status?.license ?? null,
    ssoReady: Boolean(status?.sso),
    lastSsoSignIn: await directory.lastSsoSignIn(),
    redirectUri: `${publicUrl(env, request)}/auth/oidc/callback`,
    publicUrl: publicUrl(env, request)
  }
}

function serverName(env: Env): string {
  return setting(env, 'KALKA_SERVER_NAME') ?? 'Kalka'
}

function localLoginEnabled(env: Env): boolean {
  return setting(env, 'KALKA_LOCAL_LOGIN') !== 'false'
}

/**
 * Without KALKA_PUBLIC_URL, links in emails and tickets would take whatever host a request came
 * with, which anyone can set. The address the server was set up at, or the one its first
 * administrator signs in at, becomes its public address instead, until KALKA_PUBLIC_URL is set.
 */
async function rememberPublicUrl(env: Env, request: Request): Promise<void> {
  if (setting(env, 'KALKA_PUBLIC_URL')) return
  await directoryOf(env).setSettings({ KALKA_PUBLIC_URL: new URL(request.url).origin })
}

/** Erases the documents whose time in the trash is over. */
async function emptyExpiredTrash(env: Env): Promise<void> {
  const directory = directoryOf(env)
  for (const id of await directory.expiredTrash()) {
    if (await directory.purgeDocument(id)) await roomOf(env, id).destroy()
  }
}

async function serverInfo(env: Env, request: Request) {
  const status = await enterpriseStatus(env, request)
  return {
    kalkaServer: true,
    name: setting(env, 'KALKA_SERVER_NAME') ?? 'Kalka',
    version: SERVER_VERSION,
    protocol: PROTOCOL_VERSION,
    setupRequired: (await directoryOf(env).userCount()) === 0,
    // A web editor that opens this server's files, the first of KALKA_APP_ORIGINS, or null.
    editor: listSetting(env, 'KALKA_APP_ORIGINS')[0] ?? null,
    enterprise: Boolean(enterprise),
    email: canSendMail(env),
    auth: {
      password: localLoginEnabled(env),
      sso: status?.sso ?? null
    },
    // Agents elsewhere reach members' Kalka through /mcp (OAuth).
    remoteAgents: remoteAgentsEnabled(env),
    license: status?.license ?? null,
    features: await licensedFeatures(env, publicUrl(env, request))
  }
}

/** Whether the document has a client link, its address, when it was sent and what clients wrote. */
async function clientLinkStatus(env: Env, request: Request, documentId: string) {
  const link = await directoryOf(env).clientLink(documentId)
  if (!link) return { enabled: false, url: null, updatedAt: null, comments: 0 }
  const comments = await roomOf(env, documentId).clientComments()
  return {
    enabled: true,
    url: `${publicUrl(env, request)}/p/${link.token}`,
    updatedAt: link.updatedAt,
    comments: comments.length
  }
}

/** The page a client link opens, its prototype and its comments; no account needed. */
async function clientRoute(env: Env, request: Request, token: string, rest: string): Promise<Response> {
  const method = request.method
  const found = CLIENT_TOKEN.test(token) ? await directoryOf(env).clientLinkDocument(token) : null
  if (!found) {
    if (rest === '') return new Response(clientPage(serverName(env), null), { status: 404, headers: CLIENT_PAGE_HEADERS })
    if (rest === '/embed') {
      return new Response(clientPage(serverName(env), null, { embed: true }), {
        status: 404,
        headers: CLIENT_EMBED_HEADERS
      })
    }
    throw new HttpError(404, 'This link is off or no longer exists.')
  }
  const room = roomOf(env, found.documentId)
  if (rest === '' && method === 'GET') {
    return new Response(clientPage(serverName(env), found.name), { headers: CLIENT_PAGE_HEADERS })
  }
  if (rest === '/embed' && method === 'GET') {
    return new Response(clientPage(serverName(env), found.name, { embed: true }), {
      headers: CLIENT_EMBED_HEADERS
    })
  }
  // When the prototype was last sent: an open page asks now and then, and redraws when it moved.
  if (rest === '/version' && method === 'GET') {
    return new Response(JSON.stringify({ updatedAt: found.updatedAt }), {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS_HEADERS }
    })
  }
  if (rest === '/prototype' && method === 'GET') {
    const data = await room.clientPrototype()
    if (!data) throw new HttpError(404, 'This link has no prototype yet.')
    return new Response(data, {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS_HEADERS }
    })
  }
  if (rest === '/comments' && method === 'GET') {
    const visitor = new URL(request.url).searchParams.get('visitor') ?? undefined
    return json(await room.clientComments(visitor))
  }
  if (rest === '/comments' && method === 'POST') {
    const ip = clientIp(request, env)
    await limit(env, [
      [`client-comment:${ip}`, 30, 10 * MINUTE],
      [`client-link:${token}`, 300, 60 * MINUTE]
    ])
    const comment = await room.addClientComment(await body(request, ClientCommentRequest))
    if (!comment) throw new HttpError(409, 'This prototype cannot take more comments.')
    return json(comment, 201)
  }
  throw new HttpError(404, 'Not found.')
}

/**
 * The client page draws screens the designer's Kalka made, in sandboxed frames without scripts;
 * their images and fonts are inline. Its own script and style are inline too.
 */
const CLIENT_PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; media-src data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex'
}

/** Whether the server can reach GitHub, the document's link and the webhook's address. */
async function gitStatus(env: Env, request: Request, documentId: string) {
  return {
    configured: gitAccess(env) !== null,
    webhook: setting(env, 'KALKA_GITHUB_WEBHOOK_SECRET') ? `${publicUrl(env, request)}/api/git/webhook` : null,
    link: await directoryOf(env).gitLink(documentId)
  }
}

/**
 * The same page drawn to be embedded: any site may frame it, as Notion's embed block, a docs
 * page or a site does. It holds no comment form, so a framing page cannot trick a click into one.
 */
const CLIENT_EMBED_HEADERS = {
  ...CLIENT_PAGE_HEADERS,
  'Content-Security-Policy': CLIENT_PAGE_HEADERS['Content-Security-Policy'].replace(
    "frame-ancestors 'none'",
    'frame-ancestors *'
  )
}

async function documentRoute(
  env: Env,
  request: Request,
  documentId: string,
  rest: string
): Promise<Response> {
  const method = request.method
  const directory = directoryOf(env)
  const log = (actor: Actor, action: string, detail?: Record<string, unknown>) =>
    emit(env, request, actor, action, documentId, detail)
  if (!isRoomId(documentId)) throw new HttpError(404, 'No such document.')
  /** The person, who must be able to change this document as it is shared, and the document. */
  const requireDocumentEditor = async (): Promise<{ user: User; document: DocumentInfo }> => {
    const user = await requireUser(env, request, ['admin', 'editor'])
    const document = await directory.getDocument(documentId)
    if (!document) throw new HttpError(404, 'No such document.')
    if (documentRole(user, document) === 'viewer') {
      throw new HttpError(403, 'This file is shared to view only.')
    }
    return { user, document }
  }

  if (rest === '' && method === 'PATCH') {
    const { user, document: before } = await requireDocumentEditor()
    const { name, linkRole } = await body(request, DocumentPatchRequest)
    let document: DocumentInfo | null = before
    if (linkRole !== undefined && linkRole !== before.linkRole) {
      if (!canChooseLinkRole(user, before)) {
        throw new HttpError(403, 'Only the person who made this file, or an administrator, can change how it is shared.')
      }
      document = await directory.setLinkRole(documentId, linkRole)
      // Everyone in the room reconnects, and takes the role the new setting gives them.
      await roomOf(env, documentId).reopenAll()
      await log(user, 'document.link_role_changed', { from: before.linkRole, to: linkRole })
    }
    if (name !== undefined) {
      document = await directory.renameDocument(documentId, name)
      await log(user, 'document.renamed', { from: before.name, to: document?.name })
    }
    if (!document) throw new HttpError(404, 'No such document.')
    return json(document)
  }
  if (rest === '' && method === 'DELETE') {
    const { user, document: before } = await requireDocumentEditor()
    if (!(await directory.deleteDocument(documentId, user.id))) throw new HttpError(404, 'No such document.')
    // To the trash: the people in it leave, its content stays until it is restored or erased.
    await roomOf(env, documentId).closeAll()
    await log(user, 'document.trashed', { name: before?.name })
    return json({ deleted: true, trashed: true })
  }
  if (rest === '' && method === 'GET') {
    await requireUser(env, request)
    const document = await directory.getDocument(documentId)
    if (!document) throw new HttpError(404, 'No such document.')
    return json(document)
  }
  // The client link: a prototype of the file anyone opens without an account, and comments on it.
  if (rest === '/client' && method === 'GET') {
    await requireUser(env, request)
    if (!(await directory.getDocument(documentId))) throw new HttpError(404, 'No such document.')
    return json(await clientLinkStatus(env, request, documentId))
  }
  if (rest === '/client' && method === 'PUT') {
    const { user } = await requireDocumentEditor()
    const text = await request.text()
    if (text.length > MAX_PROTOTYPE_BYTES) throw new HttpError(413, 'This prototype is too large to share.')
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), ClientPrototype), text)
    if (!parsed.success) throw new HttpError(400, parsed.issues[0]?.message ?? 'Invalid prototype.')
    const prototype = parsed.output
    const first = !(await directory.clientLink(documentId))
    await roomOf(env, documentId).putClientPrototype(
      new TextEncoder().encode(text).buffer as ArrayBuffer,
      prototype.pageId,
      prototype.screens.map((screen) => screen.id)
    )
    await directory.openClientLink(documentId, user.id)
    await log(user, first ? 'document.client_link_opened' : 'document.client_link_updated', { screens: prototype.screens.length })
    return json(await clientLinkStatus(env, request, documentId))
  }
  if (rest === '/client' && method === 'DELETE') {
    const { user } = await requireDocumentEditor()
    if (await directory.closeClientLink(documentId)) {
      await roomOf(env, documentId).clearClientLink()
      await log(user, 'document.client_link_closed')
    }
    return json(await clientLinkStatus(env, request, documentId))
  }
  // A comment was posted: the people it mentions or answers are notified, viewers' comments too.
  if (rest === '/notify' && method === 'POST') {
    const user = await requireUser(env, request)
    if (!(await directory.getDocument(documentId))) throw new HttpError(404, 'No such document.')
    const notice = await body(request, NotifyRequest)
    const notified = await directory.notifyComment({ id: user.id, name: user.name }, { documentId, ...notice })
    return json({ notified })
  }
  if (rest === '/ticket' && method === 'POST') {
    const user = await requireUser(env, request)
    const document = await directory.getDocument(documentId)
    if (!document) throw new HttpError(404, 'No such document.')
    const ticket = await directory.createTicket(user.id, documentId)
    const url = new URL(`${publicUrl(env, request)}/rooms/${documentId}`)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    url.searchParams.set('ticket', ticket)
    // A read-only server lets everyone in as a viewer (room()): the app learns its role here.
    return json({ url: url.toString(), role: readOnly(env) ? 'viewer' : documentRole(user, document) })
  }
  if (rest === '/file' && method === 'GET') {
    const user = await requireUser(env, request)
    const data = await roomOf(env, documentId).getFile()
    if (!data) throw new HttpError(404, 'No Kalka file has been saved for this document yet.')
    await log(user, 'document.exported', { name: (await directory.getDocument(documentId))?.name, bytes: data.byteLength })
    return new Response(data, {
      headers: { 'Content-Type': 'application/vnd.kalka+zip', ...CORS_HEADERS }
    })
  }
  if (rest === '/file' && method === 'PUT') {
    await requireDocumentEditor()
    const data = await request.arrayBuffer()
    if (data.byteLength > MAX_FILE_BYTES) throw new HttpError(413, 'This file is too large.')
    await roomOf(env, documentId).putFile(data, documentId, directoryName(tenantOf(env)), false, versionPolicy(env))
    // Linked to a folder on GitHub: the room commits it there once saves quiet down.
    if (await directory.gitLink(documentId)) await roomOf(env, documentId).scheduleGitSync('push', documentId, directoryName(tenantOf(env)))
    return json({ saved: true })
  }
  // GitHub: the document's Kalka folder, committed to a repository's branch after Kalka saves
  // and taken back when someone pushes to it (git.ts).
  if (rest === '/git' && method === 'GET') {
    await requireUser(env, request)
    if (!(await directory.getDocument(documentId))) throw new HttpError(404, 'No such document.')
    return json(await gitStatus(env, request, documentId))
  }
  if (rest === '/git' && method === 'PUT') {
    const { user, document } = await requireDocumentEditor()
    if (!canChooseLinkRole(user, document)) {
      throw new HttpError(403, 'Only the person who made this file, or an administrator, can link it to GitHub.')
    }
    if (!gitAccess(env)) throw new HttpError(409, 'An administrator must set a GitHub token in the server settings first.')
    const target = parseLinkTarget(await body(request, GitLinkRequest))
    if (typeof target === 'string') throw new HttpError(400, target)
    await directory.setGitLink(documentId, target, user.id)
    await log(user, 'document.git_linked', { repo: target.repo, branch: target.branch, path: target.path })
    // A folder already on GitHub wins: the file takes it, its current state kept as a version.
    // Otherwise the file is committed there.
    const room = roomOf(env, documentId)
    const pulled = await room.gitSync('pull', documentId, directoryName(tenantOf(env)))
    if (pulled.status === 'failed' && document.hasFile) await room.gitSync('push', documentId)
    return json(await gitStatus(env, request, documentId))
  }
  if (rest === '/git' && method === 'DELETE') {
    const { user, document } = await requireDocumentEditor()
    if (!canChooseLinkRole(user, document)) {
      throw new HttpError(403, 'Only the person who made this file, or an administrator, can unlink it from GitHub.')
    }
    if (await directory.removeGitLink(documentId)) await log(user, 'document.git_unlinked')
    return json(await gitStatus(env, request, documentId))
  }
  if ((rest === '/git/pull' || rest === '/git/push') && method === 'POST') {
    const { user } = await requireDocumentEditor()
    if (!(await directory.gitLink(documentId))) throw new HttpError(404, 'This file is not linked to GitHub.')
    const kind = rest === '/git/pull' ? 'pull' : 'push'
    const result = await roomOf(env, documentId).gitSync(kind, documentId, directoryName(tenantOf(env)))
    if (result.status === 'pushed' || result.status === 'pulled') await log(user, `document.git_${result.status}`, { commit: result.commit })
    return json({ ...result, ...(await gitStatus(env, request, documentId)) })
  }
  // Branches: a copy of the file to change apart, merged back into it later.
  if (rest === '/branches' && method === 'GET') {
    await requireUser(env, request)
    return json(await directory.listBranches(documentId))
  }
  if (rest === '/branches' && method === 'POST') {
    const { user, document: main } = await requireDocumentEditor()
    if (main.branchOf) throw new HttpError(400, 'A branch cannot have branches of its own.')
    const { name } = await body(request, DocumentRequest)
    const data = main.hasFile ? await roomOf(env, documentId).getFile() : null
    if (!data) throw new HttpError(409, 'Open this file in Kalka once, so the server has it to branch from.')
    const branch = await directory.createBranch(documentId, name, user.id)
    if (!branch) throw new HttpError(404, 'No such document.')
    // The branch starts as the file is now: Kalka applies it when the branch first opens.
    await roomOf(env, branch.id).putFile(data, branch.id, directoryName(tenantOf(env)), true)
    await roomOf(env, branch.id).putBase(data)
    await directory.setPending(branch.id, user.name)
    await log(user, 'document.branched', { name: main.name, branch: branch.name, branchId: branch.id })
    return json(await directory.getDocument(branch.id), 201)
  }
  // A branch's two other sides, for Kalka to compare layer by layer: the main file as it was
  // when the branch began or was last updated from it, and the main file as it is now, with
  // when it was saved, which an update or a merge then names.
  if (rest === '/base' && method === 'GET') {
    await requireUser(env, request)
    const data = await roomOf(env, documentId).getBase()
    if (!data) throw new HttpError(404, 'This branch keeps no copy of where it began.')
    return new Response(data, { headers: { 'Content-Type': 'application/vnd.kalka+zip', ...CORS_HEADERS } })
  }
  if (rest === '/main' && method === 'GET') {
    const user = await requireUser(env, request)
    const branch = await directory.getDocument(documentId)
    if (!branch?.branchOf) throw new HttpError(400, 'Only a branch has a main file.')
    const main = await directory.getDocument(branch.branchOf)
    if (!main) throw new HttpError(404, 'The file this branch comes from is gone.')
    const data = main.hasFile ? await roomOf(env, main.id).getFile() : null
    if (!data) throw new HttpError(404, 'No Kalka file has been saved for the main file yet.')
    return new Response(data, {
      headers: {
        'Content-Type': 'application/vnd.kalka+zip',
        'X-Kalka-Saved-At': String(main.fileSavedAt ?? 0),
        'Access-Control-Expose-Headers': 'X-Kalka-Saved-At',
        ...CORS_HEADERS
      }
    })
  }
  // Updating a branch from main: Kalka brought the main file's changes into the branch, saved
  // as of `savedAt`; the branch now starts from there.
  if (rest === '/update' && method === 'POST') {
    const { user, document: branch } = await requireDocumentEditor()
    if (!branch.branchOf) throw new HttpError(400, 'Only a branch can be updated from its main file.')
    const main = await directory.getDocument(branch.branchOf)
    if (!main) throw new HttpError(404, 'The file this branch comes from is gone.')
    const { savedAt } = await body(request, BranchUpdateRequest)
    if ((main.fileSavedAt ?? 0) !== savedAt) throw new HttpError(409, 'The main file changed again; update from it once more.')
    const data = main.hasFile ? await roomOf(env, main.id).getFile() : null
    if (!data) throw new HttpError(409, 'No Kalka file has been saved for the main file yet.')
    await roomOf(env, branch.id).putBase(data)
    await directory.setBranchBase(branch.id, savedAt)
    await log(user, 'document.branch_updated', { name: branch.name, main: main.name })
    return json(await directory.getDocument(branch.id))
  }
  // Merging puts the branch's latest saved file into the file it branches from, as a version
  // its editors apply, then moves the branch to the trash. Once that file changed since the
  // branch began, the merge would replace those changes too: it is refused unless forced.
  if (rest === '/merge' && method === 'POST') {
    const { user, document: branch } = await requireDocumentEditor()
    if (!branch.branchOf) throw new HttpError(400, 'Only a branch can be merged.')
    const main = await directory.getDocument(branch.branchOf)
    if (!main) throw new HttpError(404, 'The file this branch comes from is gone.')
    if (documentRole(user, main) === 'viewer') throw new HttpError(403, 'You can only view the file this branch comes from.')
    // Kalka may send the merged file itself, the main file with the branch changes chosen layer
    // by layer, made from the main file saved at `mainSavedAt`.
    const merged = request.headers.get('Content-Type') === 'application/vnd.kalka+zip'
    let data: ArrayBuffer | null
    if (merged) {
      const mainSavedAt = Number(new URL(request.url).searchParams.get('mainSavedAt'))
      if ((main.fileSavedAt ?? 0) !== mainSavedAt) {
        throw new HttpError(409, 'The main file changed since these changes were chosen.')
      }
      data = await request.arrayBuffer()
      if (data.byteLength === 0) throw new HttpError(400, 'The merged file is empty.')
      if (data.byteLength > MAX_FILE_BYTES) throw new HttpError(413, 'This file is too large.')
    } else {
      const { force } = await body(request, MergeRequest)
      if (!force && (main.fileSavedAt ?? 0) > (branch.branchBase ?? 0)) {
        throw new HttpError(409, 'The main file changed since this branch began; merging replaces those changes.')
      }
      data = branch.hasFile ? await roomOf(env, branch.id).getFile() : null
    }
    if (!data) throw new HttpError(409, 'Open this branch in Kalka once, so the server has it to merge.')
    await roomOf(env, main.id).putFile(data, main.id, directoryName(tenantOf(env)), true)
    await directory.setPending(main.id, user.name)
    await directory.deleteDocument(branch.id, user.id)
    await roomOf(env, branch.id).closeAll()
    await emit(env, request, user, 'document.merged', main.id, { name: main.name, branch: branch.name, branchId: branch.id })
    return json(await directory.getDocument(main.id))
  }
  // A version uploaded outside Kalka (WebDAV, a restore): Kalka reads it, applies it to the
  // live document, then dismisses it.
  if (rest === '/pending' && method === 'GET') {
    await requireUser(env, request)
    const pending = await roomOf(env, documentId).getPending()
    if (!pending) throw new HttpError(404, 'No version is waiting for this document.')
    return new Response(pending.data, {
      headers: {
        'Content-Type': 'application/vnd.kalka+zip',
        'X-Kalka-Version': pending.version,
        'Access-Control-Expose-Headers': 'X-Kalka-Version',
        ...CORS_HEADERS
      }
    })
  }
  // With `?version=`, only that version is dismissed: the Kalka window whose dismissal goes
  // through is the one that applies it.
  if (rest === '/pending' && method === 'DELETE') {
    await requireDocumentEditor()
    const version = new URL(request.url).searchParams.get('version') ?? undefined
    const dismissed = await roomOf(env, documentId).clearPending(version)
    if (dismissed) await directory.setPending(documentId, null)
    return json({ dismissed })
  }
  // Version history: versions the server keeps of the saved file, named or every half hour.
  if (rest === '/versions' && method === 'GET') {
    await requireUser(env, request)
    return json(await roomOf(env, documentId).listVersions(versionPolicy(env)))
  }
  if (rest === '/versions' && method === 'POST') {
    const { user } = await requireDocumentEditor()
    const { label } = await body(request, VersionRequest)
    const version = await roomOf(env, documentId).keepVersion('named', label, user.name)
    if (!version) throw new HttpError(409, 'Open this file in Kalka once, so the server has it to keep.')
    await log(user, 'document.version_saved', { label })
    return json(version, 201)
  }
  const versionPath = /^\/versions\/([A-Za-z0-9]{1,64})(\/file|\/restore)$/.exec(rest)
  const versionId = versionPath?.[1] ?? ''
  if (versionPath && versionPath[2] === '/file' && method === 'GET') {
    await requireUser(env, request)
    const data = await roomOf(env, documentId).getVersion(versionId)
    if (!data) throw new HttpError(404, 'No such version.')
    return new Response(data, { headers: { 'Content-Type': 'application/vnd.kalka+zip', ...CORS_HEADERS } })
  }
  if (versionPath && versionPath[2] === '/restore' && method === 'POST') {
    const { user } = await requireDocumentEditor()
    const { before } = await body(request, RestoreRequest)
    const restored = await roomOf(env, documentId).restoreVersion(versionId, documentId, before ?? null, user.name)
    if (!restored) throw new HttpError(404, 'No such version.')
    await directory.setPending(documentId, user.name)
    await log(user, 'document.version_restored', { version: versionId })
    return json({ restored: true })
  }
  throw new HttpError(404, 'Not found.')
}

async function api(env: Env, request: Request, path: string): Promise<Response> {
  const method = request.method
  const directory = directoryOf(env)
  const log = (actor: Actor, action: string, target: string | null = null, detail?: Record<string, unknown>) =>
    emit(env, request, actor, action, target, detail)

  if (path === '/api/server' && method === 'GET') return json(await serverInfo(env, request))

  // Lets the first setup screen say at once whether the code is right, before the account.
  if (path === '/api/setup/check' && method === 'POST') {
    await limit(env, [ipLimit(env, request), SETUP_LIMIT])
    const { code } = await body(request, Code)
    const expected = setting(env, 'KALKA_SETUP_CODE')
    if (!expected) throw new HttpError(503, 'Set KALKA_SETUP_CODE on the server first.')
    if ((await directory.userCount()) > 0) throw new HttpError(409, 'This server is already set up.')
    if (!(await sameSecret(code.trim(), expected))) throw new HttpError(403, 'Wrong setup code.')
    return json({ ok: true })
  }

  if (path === '/api/setup' && method === 'POST') {
    await limit(env, [ipLimit(env, request), SETUP_LIMIT])
    const input = await body(request, Setup)
    const expected = setting(env, 'KALKA_SETUP_CODE')
    if (!expected) throw new HttpError(503, 'Set KALKA_SETUP_CODE on the server first.')
    if (!(await sameSecret(input.code.trim(), expected))) {
      throw new HttpError(403, 'Wrong setup code.')
    }
    const result = unwrap(await directory.setup(input)) as { token: string; user: User }
    if (input.serverName) await directory.setSettings({ KALKA_SERVER_NAME: input.serverName })
    await rememberPublicUrl(env, request)
    await log(result.user, 'user.created', result.user.id, { email: result.user.email, role: 'admin', via: 'setup' })
    return json(result)
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const { email, password } = await body(request, Credentials)
    const accountKey = `login:${email.toLowerCase()}`
    const failedLogin = (reason: string) =>
      log(null, 'auth.login_failed', null, { method: 'password', email: email.slice(0, 254), reason })
    try {
      await limit(env, [ipLimit(env, request), [accountKey, 10, 15 * MINUTE]])
    } catch (error) {
      await failedLogin('too many attempts')
      throw error
    }
    const attempt = await directory.login(email, password)
    if (failed(attempt)) {
      await failedLogin(attempt.error)
      throw new HttpError(attempt.status, attempt.error)
    }
    const result = attempt as { token: string; user: User }
    await directory.clearAttempts(accountKey)
    // With passwords turned off, administrators keep theirs as a way back in.
    if (!localLoginEnabled(env) && result.user.role !== 'admin') {
      await directory.logout(result.token)
      await failedLogin('passwords are turned off')
      throw new HttpError(403, 'Sign in with single sign-on.')
    }
    if (result.user.role === 'admin') await rememberPublicUrl(env, request)
    await log(result.user, 'auth.login', result.user.id, { method: 'password' })
    return json(result)
  }
  if (path === '/api/auth/register' && method === 'POST') {
    if (!localLoginEnabled(env)) throw new HttpError(403, 'Sign in with single sign-on.')
    await limit(env, [ipLimit(env, request)])
    const result = unwrap(await directory.register(await body(request, Register))) as { token: string; user: User }
    await log(result.user, 'user.created', result.user.id, { email: result.user.email, role: result.user.role, via: 'invitation' })
    return json(result)
  }
  // What an invitation offers before anyone fills in the form: its role and its address.
  if (path === '/api/auth/invite' && method === 'POST') {
    await limit(env, [ipLimit(env, request)])
    const { invite } = await body(request, InviteCheck)
    const offer = await directory.checkInvite(invite)
    if (!offer) throw new HttpError(400, 'This invitation is invalid or has expired.')
    return json(offer)
  }
  if (path === '/api/auth/exchange' && method === 'POST') {
    await limit(env, [ipLimit(env, request)])
    const { code, verifier } = await body(request, Exchange)
    const result = unwrap(await directory.exchangeLoginCode(code, verifier)) as { token: string; user: User }
    await log(result.user, 'auth.login', result.user.id, { method: 'sso' })
    return json(result)
  }
  if (path === '/api/auth/forgot' && method === 'POST') {
    const { email } = await body(request, Forgot)
    await limit(env, [ipLimit(env, request), [`forgot:${email.toLowerCase()}`, 3, 60 * MINUTE]])
    if (!canSendMail(env)) {
      throw new HttpError(503, 'Email is not set up on this server. Ask an administrator for a reset link.')
    }
    const user = await directory.findUserByEmail(email)
    const code = user ? await directory.createResetCode(user.id) : null
    if (user && code) {
      await tryMail(
        env,
        user.email,
        `Reset your ${serverName(env)} password`,
        `Someone asked to reset the password of your account on ${serverName(env)}.\n\nChoose a new password here, within an hour:\n${publicUrl(env, request)}/#reset=${code}\n\nIf it was not you, ignore this email.`
      )
    }
    // The same answer whether or not the account exists, so the form reveals no addresses.
    return json({ sent: true })
  }
  if (path === '/api/auth/reset' && method === 'POST') {
    await limit(env, [ipLimit(env, request)])
    const { code, password } = await body(request, Reset)
    const result = unwrap(await directory.resetPassword(code, password)) as { token: string; user: User }
    await log(result.user, 'user.password_reset', result.user.id)
    return json(result)
  }
  if (path === '/api/auth/logout' && method === 'POST') {
    const token = bearer(request)
    if (token) await directory.logout(token)
    return json({ signedOut: true })
  }
  if (path === '/api/me' && method === 'GET') return json(await requireUser(env, request))
  if (path === '/api/me' && method === 'PATCH') {
    const user = await requireUser(env, request)
    const { name } = await body(request, Profile)
    return json(unwrap(await directory.updateProfile(user.id, name)))
  }
  if (path === '/api/me/notifications' && method === 'GET') {
    const user = await requireUser(env, request)
    return json(await directoryOf(env).notifications(user.id))
  }
  if (path === '/api/me/notifications/read' && method === 'POST') {
    const user = await requireUser(env, request)
    await directoryOf(env).readNotifications(user.id, await body(request, ReadNotificationsRequest))
    return json(await directoryOf(env).notifications(user.id))
  }
  if (path === '/api/me/password' && method === 'POST') {
    const user = await requireUser(env, request)
    const { current, password } = await body(request, PasswordChange)
    await limit(env, [[`password:${user.id}`, 10, 15 * MINUTE]])
    const result = unwrap(await directory.changePassword(user.id, current, password))
    await log(user, 'user.password_changed', user.id)
    return json(result)
  }

  if (path === '/api/me/app-passwords' && method === 'GET') {
    const user = await requireUser(env, request)
    return json(await directory.listAppPasswords(user.id))
  }
  if (path === '/api/me/app-passwords' && method === 'POST') {
    const user = await requireUser(env, request)
    const { name } = await body(request, AppPasswordRequest)
    const made = unwrap(await directory.createAppPassword(user.id, name))
    await log(user, 'app_password.created', user.id, { name: made.name })
    return json(made, 201)
  }
  const appPasswordMatch = /^\/api\/me\/app-passwords\/([a-z0-9]+)$/.exec(path)
  if (appPasswordMatch?.[1] && method === 'DELETE') {
    const user = await requireUser(env, request)
    if (!(await directory.revokeAppPassword(user.id, appPasswordMatch[1]))) throw new HttpError(404, 'No such app password.')
    await log(user, 'app_password.revoked', user.id)
    return json({ revoked: true })
  }

  if (path === '/api/users' && method === 'GET') {
    await requireUser(env, request, ['admin'])
    return json(await directory.listUsers())
  }
  const userMatch = /^\/api\/users\/([a-z0-9]+)(\/reset)?$/.exec(path)
  if (userMatch?.[1] && !userMatch[2] && method === 'PATCH') {
    const admin = await requireUser(env, request, ['admin'])
    const change = await body(request, UserChange)
    const before = (await directory.listUsers()).find((user) => user.id === userMatch[1])
    const updated = unwrap(await directory.updateUser(userMatch[1], change))
    if (before && before.role !== updated.role) {
      await log(admin, 'user.role_changed', updated.id, { email: updated.email, from: before.role, to: updated.role })
    }
    if (before && before.disabled !== updated.disabled) {
      await log(admin, updated.disabled ? 'user.disabled' : 'user.enabled', updated.id, { email: updated.email })
    }
    return json(updated)
  }
  if (userMatch?.[1] && !userMatch[2] && method === 'DELETE') {
    const admin = await requireUser(env, request, ['admin'])
    if (admin.id === userMatch[1]) throw new HttpError(409, 'You cannot delete your own account.')
    const before = (await directory.listUsers()).find((user) => user.id === userMatch[1])
    const result = unwrap(await directory.deleteUser(userMatch[1]))
    await log(admin, 'user.deleted', userMatch[1], { email: before?.email, role: before?.role })
    return json(result)
  }
  if (userMatch?.[1] && userMatch[2] && method === 'POST') {
    const admin = await requireUser(env, request, ['admin'])
    const target = (await directory.listUsers()).find((user) => user.id === userMatch[1])
    const code = target ? await directory.createResetCode(target.id) : null
    if (!target || !code) throw new HttpError(409, 'This account signs in with single sign-on.')
    const url = `${publicUrl(env, request)}/#reset=${code}`
    await log(admin, 'user.reset_link', target.id, { email: target.email })
    const emailed = await tryMail(
      env,
      target.email,
      `Choose a new ${serverName(env)} password`,
      `An administrator of ${serverName(env)} sent you a link to choose a new password. It works once, within an hour:\n${url}`
    )
    return json({ url, emailed })
  }
  if (path === '/api/invites' && method === 'POST') {
    const admin = await requireUser(env, request, ['admin'])
    const { role, email } = await body(request, InviteRequest)
    const { code, expiresAt } = await directory.createInvite(role, admin.id, email || undefined)
    const url = `${publicUrl(env, request)}/#invite=${code}`
    const emailed = email
      ? await tryMail(
          env,
          email,
          `${admin.name} invited you to ${serverName(env)} on Kalka`,
          `${admin.name} invited you to join ${serverName(env)}, a Kalka server for designing together.\n\nCreate your account here (the link works once, for 7 days):\n${url}\n\nThen open this server in Kalka (it fills in the address; you sign in there):\nkalka://server?url=${encodeURIComponent(publicUrl(env, request))}\n\nIf the link does not open Kalka, go to Settings > Server and enter ${publicUrl(env, request)}.\nKalka is free to download at https://kalka.design.`
        )
      : false
    await log(admin, 'invite.created', null, { role, email: email || null, emailed })
    return json({ code, expiresAt, url, emailed })
  }

  if (path === '/api/invites' && method === 'GET') {
    await requireUser(env, request, ['admin'])
    return json(await directory.listInvites())
  }
  const inviteMatch = /^\/api\/invites\/([a-f0-9]{64})$/.exec(path)
  if (inviteMatch?.[1] && method === 'DELETE') {
    const admin = await requireUser(env, request, ['admin'])
    const invite = (await directory.listInvites()).find((item) => item.id === inviteMatch[1])
    if (!(await directory.revokeInvite(inviteMatch[1]))) throw new HttpError(404, 'No such invitation.')
    await log(admin, 'invite.revoked', null, { role: invite?.role, email: invite?.email ?? null })
    return json({ revoked: true })
  }

  if (path === '/api/settings' && method === 'GET') {
    await requireUser(env, request, ['admin'])
    return json(await consoleSettings(env, request))
  }
  if (path === '/api/settings' && method === 'PUT') {
    const admin = await requireUser(env, request, ['admin'])
    const { values } = await body(request, SettingsChange)
    const allowed = new Set(consoleSettingKeys())
    const unknown = Object.keys(values).filter((key) => !allowed.has(key))
    if (unknown.length) throw new HttpError(400, `Unknown settings: ${unknown.join(', ')}.`)
    const locked = Object.keys(values).filter((key) => setting(rawEnvOf(env), key) !== undefined)
    if (locked.length) {
      throw new HttpError(409, `Set by the server's environment: ${locked.join(', ')}.`)
    }
    await directory.setSettings(values)
    // Which settings changed, never their values: some are secrets.
    await log(admin, 'settings.changed', null, { keys: Object.keys(values), cleared: Object.entries(values).filter(([, value]) => !value?.trim()).map(([key]) => key) })
    const saved = withStoredSettings(rawEnvOf(env), await directory.getSettings())
    Object.defineProperty(saved, RAW_ENV, { value: rawEnvOf(env) })
    return json(await consoleSettings(saved, request))
  }
  if (path === '/api/settings/email/test' && method === 'POST') {
    const admin = await requireUser(env, request, ['admin'])
    if (!canSendMail(env)) throw new HttpError(409, 'Set up the mail server first.')
    try {
      await sendMail(env, {
        to: admin.email,
        subject: `Test email from ${serverName(env)}`,
        text: `This is a test email from your Kalka server, ${serverName(env)}. Email works.`
      })
    } catch (error) {
      throw new HttpError(502, error instanceof Error ? error.message : 'The mail server refused the email.')
    }
    return json({ sent: true, to: admin.email })
  }

  if (path === '/api/trash' && method === 'GET') {
    await requireUser(env, request, ['admin', 'editor'])
    await emptyExpiredTrash(env)
    return json(await directory.listTrash())
  }
  const trashMatch = /^\/api\/trash\/([^/]+)(\/restore)?$/.exec(path)
  if (trashMatch?.[1] && trashMatch[2] && method === 'POST') {
    const user = await requireUser(env, request, ['admin', 'editor'])
    const document = await directory.restoreDocument(trashMatch[1])
    if (!document) throw new HttpError(404, 'This document is not in the trash.')
    await emit(env, request, user, 'document.restored', document.id, { name: document.name })
    return json(document)
  }
  if (trashMatch?.[1] && !trashMatch[2] && method === 'DELETE') {
    const user = await requireUser(env, request, ['admin', 'editor'])
    const trashed = (await directory.listTrash()).find((item) => item.id === trashMatch[1])
    if (!trashed || !(await directory.purgeDocument(trashed.id))) {
      throw new HttpError(404, 'This document is not in the trash.')
    }
    await roomOf(env, trashed.id).destroy()
    await emit(env, request, user, 'document.deleted', trashed.id, { name: trashed.name })
    return json({ deleted: true })
  }

  // GitHub tells the server a branch changed: each file linked to it takes the new folder.
  if (path === '/api/git/webhook' && method === 'POST') {
    const secret = setting(env, 'KALKA_GITHUB_WEBHOOK_SECRET')
    if (!secret) throw new HttpError(404, 'Set a GitHub webhook secret in the server settings first.')
    const data = await request.arrayBuffer()
    if (!(await validWebhook(secret, data, request.headers.get('X-Hub-Signature-256')))) {
      throw new HttpError(401, 'The signature does not match the webhook secret.')
    }
    const event = request.headers.get('X-GitHub-Event')
    if (event === 'ping') return json({ ok: true })
    if (event !== 'push') return json({ ignored: event })
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), GitHubPush), new TextDecoder().decode(data))
    if (!parsed.success || !parsed.output.ref.startsWith('refs/heads/')) return json({ ignored: 'push' })
    const push = parsed.output
    const branch = push.ref.slice('refs/heads/'.length)
    const links = (await directory.gitLinksFor(push.repository.full_name, branch))
      // The server's own commits come back too: those it already matches are skipped.
      .filter((link) => link.commit !== push.after)
    for (const link of links) {
      await roomOf(env, link.documentId).scheduleGitSync('pull', link.documentId, directoryName(tenantOf(env)))
    }
    return json({ scheduled: links.length }, 202)
  }

  if (path === '/api/documents' && method === 'GET') {
    await requireUser(env, request)
    return json(await directory.listDocuments())
  }
  if (path === '/api/documents' && method === 'POST') {
    const user = await requireUser(env, request, ['admin', 'editor'])
    const { name } = await body(request, DocumentRequest)
    const document = await directory.createDocument(name, user.id)
    await log(user, 'document.created', document.id, { name: document.name })
    return json(document, 201)
  }
  const documentMatch = /^\/api\/documents\/([^/]+)(\/[a-z]+(?:\/[A-Za-z0-9]+(?:\/[a-z]+)?)?)?$/.exec(path)
  if (documentMatch?.[1]) {
    return documentRoute(env, request, documentMatch[1], documentMatch[2] ?? '')
  }
  throw new HttpError(404, 'Not found.')
}

async function room(env: Env, request: Request, documentId: string): Promise<Response> {
  if (request.headers.get('Upgrade') !== 'websocket') {
    return new Response('Expected a WebSocket', { status: 426 })
  }
  const ticket = new URL(request.url).searchParams.get('ticket') ?? ''
  const pass = isRoomId(documentId) ? await directoryOf(env).consumeTicket(ticket) : null
  if (!pass || pass.documentId !== documentId) {
    return new Response('Invalid or expired ticket', { status: 403 })
  }
  // A fresh request, so nothing the client sent can pose as these headers.
  const headers = new Headers({
    Upgrade: 'websocket',
    'X-Kalka-Document': documentId,
    'X-Kalka-Directory': directoryName(tenantOf(env)),
    'X-Kalka-User': pass.user.id,
    'X-Kalka-Name': encodeURIComponent(pass.user.name),
    'X-Kalka-Role': isRole(pass.user.role) && !readOnly(env) ? documentRole(pass.user, pass.document) : 'viewer'
  })
  for (const name of ['Sec-WebSocket-Key', 'Sec-WebSocket-Version', 'Sec-WebSocket-Protocol']) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }
  return roomOf(env, documentId).fetch(new Request(request.url, { headers }))
}

function davHooks(env: Env, request: Request): DavHooks {
  return { emit: (user, action, target, detail) => emit(env, request, user, action, target, detail) }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname
    try {
      if (path === DAV_PREFIX || path.startsWith(`${DAV_PREFIX}/`)) {
        const stored = await directoryOf(env).getSettings({ origin: publicUrl(env, request), tenant: tenantOf(env) ?? null })
        return await dav(withStoredSettings(env, stored), request, path, davHooks(withStoredSettings(env, stored), request))
      }
      if (request.method === 'OPTIONS') return new Response(null, { headers: CORS_HEADERS })
      if (path === '/healthz') {
        await directoryOf(env).userCount()
        return json({ ok: true, version: SERVER_VERSION })
      }
      const stored = await directoryOf(env).getSettings({ origin: publicUrl(env, request), tenant: tenantOf(env) ?? null })
      const raw = env
      env = withStoredSettings(env, stored)
      Object.defineProperty(env, RAW_ENV, { value: raw })
      // Single sign-on and what the license adds are the enterprise module's.
      if (ENTERPRISE_PREFIXES.some((prefix) => path.startsWith(prefix) || path === prefix.slice(0, -1))) {
        const response = await enterpriseRoute(env, request, path, enterpriseHost(env, request))
        if (response) return response
        if (path.startsWith('/api/')) throw new HttpError(404, 'This server does not include that feature.')
        return new Response(path.startsWith('/auth/') ? 'Single sign-on is not available on this server.' : 'Not found', { status: 404 })
      }
      const agents = await agentRoute(env, request, path)
      if (agents) return agents
      const clientMatch = /^\/p\/([^/]+)(\/prototype|\/comments|\/embed|\/version)?$/.exec(path)
      if (clientMatch?.[1]) return await clientRoute(env, request, clientMatch[1], clientMatch[2] ?? '')
      if (path.startsWith('/api/')) return await api(env, request, path)
      const roomMatch = /^\/rooms\/([^/]+)$/.exec(path)
      if (roomMatch?.[1]) return await room(env, request, roomMatch[1])
      const asset = /^\/assets\/([a-z]+\.woff2)$/.exec(path)?.[1]
      const font = asset ? FONTS[asset] : undefined
      if (font) {
        return new Response(Uint8Array.from(atob(font), (char) => char.charCodeAt(0)), {
          headers: { 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=31536000, immutable' }
        })
      }
      const texts = /^\/assets\/console-([a-z]{2})\.js$/.exec(path)?.[1]
      if (texts && Object.hasOwn(TEXTS_JS, texts)) {
        return new Response(TEXTS_JS[texts], {
          headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }
        })
      }
      if (path === '/' && request.method === 'GET') {
        return new Response(consolePage(setting(env, 'KALKA_SERVER_NAME') ?? 'Kalka'), {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy':
              "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'",
            'Referrer-Policy': 'no-referrer'
          }
        })
      }
      return new Response('Not found', { status: 404 })
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status)
      console.error('[kalka]', error)
      return json({ error: 'Something went wrong on the server.' }, 500)
    }
  },

  /** The hourly Cron Trigger: the enterprise module's scheduled work, run in the directory. */
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(directoryOf(env).scheduled())
  }
} satisfies ExportedHandler<Env>
