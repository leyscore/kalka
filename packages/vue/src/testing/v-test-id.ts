import type { Directive } from 'vue'

import type { TestId } from './test-id'

/** Names an element for the tests, for as long as the directive has a value. */
export const vTestId: Directive<HTMLElement, TestId | null | undefined> = (element, { value }) => {
  if (value) element.dataset.testId = value
  else delete element.dataset.testId
}
