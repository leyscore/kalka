import { i18n } from '#vue/i18n/create'
import { agents } from '#vue/i18n/messages/agents'
import { ai } from '#vue/i18n/messages/ai'
import { automation } from '#vue/i18n/messages/automation'
import { brief } from '#vue/i18n/messages/brief'
import { code } from '#vue/i18n/messages/code'
import { collaboration } from '#vue/i18n/messages/collaboration'
import { commands } from '#vue/i18n/messages/commands'
import { comments } from '#vue/i18n/messages/comments'
import { common } from '#vue/i18n/messages/common'
import { credentials } from '#vue/i18n/messages/credentials'
import { designCheck } from '#vue/i18n/messages/design-check'
import { diagnostics } from '#vue/i18n/messages/diagnostics'
import { dictation } from '#vue/i18n/messages/dictation'
import { drawing } from '#vue/i18n/messages/drawing'
import { editor } from '#vue/i18n/messages/editor'
import { effects } from '#vue/i18n/messages/effects'
import { files } from '#vue/i18n/messages/files'
import { find } from '#vue/i18n/messages/find'
import { fonts } from '#vue/i18n/messages/fonts'
import { launch } from '#vue/i18n/messages/launch'
import { media } from '#vue/i18n/messages/media'
import { menu } from '#vue/i18n/messages/menu'
import { motion } from '#vue/i18n/messages/motion'
import { pages } from '#vue/i18n/messages/pages'
import { panels } from '#vue/i18n/messages/panels'
import { project } from '#vue/i18n/messages/project'
import { prototype } from '#vue/i18n/messages/prototype'
import { recovery } from '#vue/i18n/messages/recovery'
import { rename } from '#vue/i18n/messages/rename'
import { rendering } from '#vue/i18n/messages/rendering'
import { review } from '#vue/i18n/messages/review'
import { settings } from '#vue/i18n/messages/settings'
import { shortcuts } from '#vue/i18n/messages/shortcuts'
import { states } from '#vue/i18n/messages/states'
import { storage } from '#vue/i18n/messages/storage'
import { tools } from '#vue/i18n/messages/tools'
import { updates } from '#vue/i18n/messages/updates'
import { variableTypes } from '#vue/i18n/messages/variable-types'
import { variables } from '#vue/i18n/messages/variables'
import { versions } from '#vue/i18n/messages/versions'
import { welcome } from '#vue/i18n/messages/welcome'

/** The editor's words in English, by domain; every translation has the same shape. */
export const messageDefaults = {
  agents,
  ai,
  automation,
  brief,
  code,
  collaboration,
  commands,
  comments,
  common,
  credentials,
  designCheck,
  diagnostics,
  dictation,
  drawing,
  editor,
  effects,
  files,
  find,
  fonts,
  launch,
  media,
  menu,
  motion,
  pages,
  panels,
  project,
  prototype,
  recovery,
  rename,
  rendering,
  review,
  settings,
  shortcuts,
  states,
  storage,
  tools,
  updates,
  variableTypes,
  variables,
  versions,
  welcome
}

type Domain = keyof typeof messageDefaults

/** A domain's words in the language in use, for code to read or follow. */
const inUse = <D extends Domain>(domain: D) => i18n(domain, messageDefaults[domain])

export const agentsMessages = inUse('agents')
export const aiMessages = inUse('ai')
export const automationMessages = inUse('automation')
export const briefMessages = inUse('brief')
export const codeMessages = inUse('code')
export const collaborationMessages = inUse('collaboration')
export const commandMessages = inUse('commands')
export const commentsMessages = inUse('comments')
export const commonMessages = inUse('common')
export const credentialsMessages = inUse('credentials')
export const designCheckMessages = inUse('designCheck')
export const diagnosticsMessages = inUse('diagnostics')
export const dictationMessages = inUse('dictation')
export const drawingMessages = inUse('drawing')
export const editorMessages = inUse('editor')
export const effectMessages = inUse('effects')
export const filesMessages = inUse('files')
export const findMessages = inUse('find')
export const fontsMessages = inUse('fonts')
export const launchMessages = inUse('launch')
export const mediaMessages = inUse('media')
export const menuMessages = inUse('menu')
export const motionMessages = inUse('motion')
export const pageMessages = inUse('pages')
export const panelMessages = inUse('panels')
export const projectMessages = inUse('project')
export const prototypeMessages = inUse('prototype')
export const recoveryMessages = inUse('recovery')
export const renameMessages = inUse('rename')
export const renderingMessages = inUse('rendering')
export const reviewMessages = inUse('review')
export const settingsMessages = inUse('settings')
export const shortcutsMessages = inUse('shortcuts')
export const statesMessages = inUse('states')
export const storageMessages = inUse('storage')
export const toolMessages = inUse('tools')
export const updatesMessages = inUse('updates')
export const variableTypeMessages = inUse('variableTypes')
export const variablesMessages = inUse('variables')
export const versionsMessages = inUse('versions')
export const welcomeMessages = inUse('welcome')
