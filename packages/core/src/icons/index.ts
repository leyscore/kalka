import { createIconifyProvider, type IconProvider } from './provider'

export {
  createIconifyProvider,
  parseIconName,
  type IconProvider,
  type IconSearchOptions
} from './provider'
export { iconSubject, indexIconSet, matchIconByName, matchIconSet } from './match'
export {
  detachIcon,
  iconColor,
  placeIcon,
  recolorIcon,
  swapIcon,
  type PlaceIconOptions
} from './render'
export type { IconCollection, IconData, IconPath, IconSearchResult } from './types'

/** The Iconify icons hosts use unless they pass a provider of their own. */
export const iconify: IconProvider = createIconifyProvider()
