import { useLocalStorage } from '@vueuse/core'

import { setKeepsWrittenHTML } from '@kalka/scene-graph'

/** Has pages written as HTML drawn from their own code, in editors opened after it is turned on. */
const writtenHTML = useLocalStorage('kalka:written-html', false)

export function followWrittenHTMLSetting(): void {
  setKeepsWrittenHTML(writtenHTML.value)
}
