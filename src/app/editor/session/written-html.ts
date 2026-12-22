import { useLocalStorage } from '@vueuse/core'

import { setKeepsWrittenHTML } from '@kalka/scene-graph'

/** Has pages written as HTML drawn from their own code, unless this is turned off before an editor opens. */
const writtenHTML = useLocalStorage('kalka:written-html', true)

export function followWrittenHTMLSetting(): void {
  setKeepsWrittenHTML(writtenHTML.value)
}
