/** The name a test finds an element by. The app's production build leaves these names out. */
export type TestId = string

/** Attributes that name an element for tests, to spread on it. */
export const testId = (id?: TestId | null): { 'data-test-id'?: TestId } =>
  id ? { 'data-test-id': id } : {}

/** Finds the element with a name, whatever is written in it. */
export function testIdSelector(id: TestId): string {
  // Inside quotes, CSS reads all but quotes, backslashes and control characters as written.
  const quoted = id.replace(/["\\\p{Cc}]/gu, (it) => `\\${it.charCodeAt(0).toString(16)} `)
  return `[data-test-id="${quoted}"]`
}

/** Names the parts of a kind that repeat for each item, such as the toolbar's tools. */
const partOf = (part: string) => (item: string) => `${part}-${item.toLowerCase()}`

const tool = partOf('toolbar-tool')
const flyout = partOf('toolbar-flyout')
const flyoutItem = partOf('toolbar-flyout-item')
const onBar = (id: TestId, mobile: boolean) => (mobile ? `mobile-${id}` : id)

export const toolbarToolTestId = (name: string, mobile = false) => onBar(tool(name), mobile)
export const toolbarFlyoutTestId = (name: string, mobile = false) => onBar(flyout(name), mobile)
export const toolbarFlyoutItemTestId = (name: string, mobile = false) =>
  onBar(flyoutItem(name), mobile)
export const variablesAddTestId = partOf('variables-add')
export const acpPermissionOptionTestId = (kind: string) => `acp-permission-option-${kind}`
