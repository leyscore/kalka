import { useStore } from '@nanostores/vue'
import type { Store, StoreValue } from 'nanostores'
import type { Ref } from 'vue'

import { locale, setLocale, AVAILABLE_LOCALES, LOCALE_LABELS } from '#vue/i18n/locale'
import type { Locale } from '#vue/i18n/locale'
import {
  agentsMessages,
  aiMessages,
  automationMessages,
  briefMessages,
  codeMessages,
  collaborationMessages,
  commandMessages,
  commonMessages,
  credentialsMessages,
  designCheckMessages,
  diagnosticsMessages,
  dictationMessages,
  drawingMessages,
  editorMessages,
  effectMessages,
  prototypeMessages,
  projectMessages,
  filesMessages,
  findMessages,
  fontsMessages,
  mediaMessages,
  menuMessages,
  pageMessages,
  panelMessages,
  recoveryMessages,
  welcomeMessages,
  renderingMessages,
  renameMessages,
  commentsMessages,
  reviewMessages,
  settingsMessages,
  shortcutsMessages,
  storageMessages,
  toolMessages,
  updatesMessages,
  variablesMessages,
  variableTypeMessages,
  versionsMessages
} from '#vue/i18n/messages'

export function useI18nNamespace<MessagesStore extends Store>(messages: MessagesStore) {
  return useStore(messages) as Ref<StoreValue<MessagesStore>>
}

export const useAgentsMessages = () => useI18nNamespace(agentsMessages)
export const useAIMessages = () => useI18nNamespace(aiMessages)
export const useAutomationMessages = () => useI18nNamespace(automationMessages)
export const useBriefMessages = () => useI18nNamespace(briefMessages)
export const useCodeMessages = () => useI18nNamespace(codeMessages)
export const useCollaborationMessages = () => useI18nNamespace(collaborationMessages)
export const useCommandMessages = () => useI18nNamespace(commandMessages)
export const useCommonMessages = () => useI18nNamespace(commonMessages)
export const useCredentialMessages = () => useI18nNamespace(credentialsMessages)
export const useDesignCheckMessages = () => useI18nNamespace(designCheckMessages)
export const useDiagnosticsMessages = () => useI18nNamespace(diagnosticsMessages)
export const useDictationMessages = () => useI18nNamespace(dictationMessages)
export const useDrawingMessages = () => useI18nNamespace(drawingMessages)
export const useEditorMessages = () => useI18nNamespace(editorMessages)
export const useEffectMessages = () => useI18nNamespace(effectMessages)
export const usePrototypeMessages = () => useI18nNamespace(prototypeMessages)
export const useFileMessages = () => useI18nNamespace(filesMessages)
export const useFindMessages = () => useI18nNamespace(findMessages)
export const useFontMessages = () => useI18nNamespace(fontsMessages)
export const useMediaMessages = () => useI18nNamespace(mediaMessages)
export const useMenuMessages = () => useI18nNamespace(menuMessages)
export const usePageMessages = () => useI18nNamespace(pageMessages)
export const usePanelMessages = () => useI18nNamespace(panelMessages)
export const useProjectMessages = () => useI18nNamespace(projectMessages)
export const useRecoveryMessages = () => useI18nNamespace(recoveryMessages)
export const useWelcomeMessages = () => useI18nNamespace(welcomeMessages)
export const useRenderingMessages = () => useI18nNamespace(renderingMessages)
export const useRenameMessages = () => useI18nNamespace(renameMessages)
export const useCommentsMessages = () => useI18nNamespace(commentsMessages)
export const useReviewMessages = () => useI18nNamespace(reviewMessages)
export const useSettingsMessages = () => useI18nNamespace(settingsMessages)
export const useShortcutsMessages = () => useI18nNamespace(shortcutsMessages)
export const useStorageMessages = () => useI18nNamespace(storageMessages)
export const useToolMessages = () => useI18nNamespace(toolMessages)
export const useUpdateMessages = () => useI18nNamespace(updatesMessages)
export const useVariableMessages = () => useI18nNamespace(variablesMessages)
export const useVariableTypeMessages = () => useI18nNamespace(variableTypeMessages)
export const useVersionsMessages = () => useI18nNamespace(versionsMessages)

/** Compatibility aggregate. New code should import the narrow domain composable. */
export function useI18n() {
  return {
    ai: useAIMessages(),
    automation: useAutomationMessages(),
    code: useCodeMessages(),
    collaboration: useCollaborationMessages(),
    commands: useCommandMessages(),
    common: useCommonMessages(),
    credentials: useCredentialMessages(),
    diagnostics: useDiagnosticsMessages(),
    dictation: useDictationMessages(),
    editor: useEditorMessages(),
    files: useFileMessages(),
    fonts: useFontMessages(),
    media: useMediaMessages(),
    menu: useMenuMessages(),
    pages: usePageMessages(),
    panels: usePanelMessages(),
    recovery: useRecoveryMessages(),
    rendering: useRenderingMessages(),
    rename: useRenameMessages(),
    settings: useSettingsMessages(),
    storage: useStorageMessages(),
    tools: useToolMessages(),
    updates: useUpdateMessages(),
    variables: useVariableMessages(),
    variableTypes: useVariableTypeMessages(),
    welcome: useWelcomeMessages(),
    locale: useStore(locale) as Ref<Locale>,
    availableLocales: AVAILABLE_LOCALES,
    localeLabels: LOCALE_LABELS,
    setLocale
  }
}
