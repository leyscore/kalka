import type { Store, StoreValue } from 'nanostores'
import { shallowRef, type Ref } from 'vue'

import { AVAILABLE_LOCALES, LOCALE_LABELS, locale, setLocale } from '#vue/i18n/locale'
import * as words from '#vue/i18n/messages'

const followed = new WeakMap<Store, Ref>()

/**
 * A store as a ref that follows it, such as a domain's words in the language in use. Every
 * component shares the same ref, so showing words costs a component no subscription of its own.
 */
export function useI18nNamespace<S extends Store>(store: S): Ref<StoreValue<S>> {
  const known = followed.get(store)
  if (known) return known
  const value = shallowRef(store.get())
  store.subscribe((next) => {
    value.value = next
  })
  followed.set(store, value)
  return value
}

const wordsOf =
  <S extends Store>(messages: S) =>
  () =>
    useI18nNamespace(messages)

export const useAgentsMessages = wordsOf(words.agentsMessages)
export const useAIMessages = wordsOf(words.aiMessages)
export const useAutomationMessages = wordsOf(words.automationMessages)
export const useBriefMessages = wordsOf(words.briefMessages)
export const useCodeMessages = wordsOf(words.codeMessages)
export const useCollaborationMessages = wordsOf(words.collaborationMessages)
export const useCommandMessages = wordsOf(words.commandMessages)
export const useCommentsMessages = wordsOf(words.commentsMessages)
export const useCommonMessages = wordsOf(words.commonMessages)
export const useCredentialMessages = wordsOf(words.credentialsMessages)
export const useDesignCheckMessages = wordsOf(words.designCheckMessages)
export const useDiagnosticsMessages = wordsOf(words.diagnosticsMessages)
export const useDictationMessages = wordsOf(words.dictationMessages)
export const useDrawingMessages = wordsOf(words.drawingMessages)
export const useEditorMessages = wordsOf(words.editorMessages)
export const useEffectMessages = wordsOf(words.effectMessages)
export const useFileMessages = wordsOf(words.filesMessages)
export const useFindMessages = wordsOf(words.findMessages)
export const useFontMessages = wordsOf(words.fontsMessages)
export const useLaunchMessages = wordsOf(words.launchMessages)
export const useMediaMessages = wordsOf(words.mediaMessages)
export const useMenuMessages = wordsOf(words.menuMessages)
export const useMotionMessages = wordsOf(words.motionMessages)
export const usePageMessages = wordsOf(words.pageMessages)
export const usePanelMessages = wordsOf(words.panelMessages)
export const useProjectMessages = wordsOf(words.projectMessages)
export const usePrototypeMessages = wordsOf(words.prototypeMessages)
export const useRecoveryMessages = wordsOf(words.recoveryMessages)
export const useRenameMessages = wordsOf(words.renameMessages)
export const useRenderingMessages = wordsOf(words.renderingMessages)
export const useReviewMessages = wordsOf(words.reviewMessages)
export const useSettingsMessages = wordsOf(words.settingsMessages)
export const useShortcutsMessages = wordsOf(words.shortcutsMessages)
export const useStateMessages = wordsOf(words.statesMessages)
export const useStorageMessages = wordsOf(words.storageMessages)
export const useToolMessages = wordsOf(words.toolMessages)
export const useUpdateMessages = wordsOf(words.updatesMessages)
export const useVariableTypeMessages = wordsOf(words.variableTypeMessages)
export const useVariableMessages = wordsOf(words.variablesMessages)
export const useVersionsMessages = wordsOf(words.versionsMessages)
export const useWelcomeMessages = wordsOf(words.welcomeMessages)

/** The domains the editor's own panels use, with the language and how to change it. */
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
    rename: useRenameMessages(),
    rendering: useRenderingMessages(),
    settings: useSettingsMessages(),
    storage: useStorageMessages(),
    tools: useToolMessages(),
    updates: useUpdateMessages(),
    variableTypes: useVariableTypeMessages(),
    variables: useVariableMessages(),
    welcome: useWelcomeMessages(),
    locale: useI18nNamespace(locale),
    setLocale,
    availableLocales: AVAILABLE_LOCALES,
    localeLabels: LOCALE_LABELS
  }
}
