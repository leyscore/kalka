import { shallowRef } from 'vue'

import type { LibraryAssetInstances } from './updates'

/** Instances of one library asset to compare with its latest version. */
export interface LibraryReviewRequest extends LibraryAssetInstances {
  /** The one to show first. */
  initialInstanceId: string
}

/** What the review window shows; it is open while there is something. */
export const libraryReviewRequest = shallowRef<LibraryReviewRequest | null>(null)

export const openLibraryReview = (toReview: LibraryReviewRequest): void => {
  libraryReviewRequest.value = toReview
}

export const closeLibraryReview = (): void => {
  libraryReviewRequest.value = null
}

/** Documents whose library updates were already announced, so a tab switch does not repeat it. */
const announcedUpdates = new WeakSet<object>()

/** Whether a document's library updates are yet to be announced, marking them announced. */
export function announceLibraryUpdatesOnce(document: object): boolean {
  if (announcedUpdates.has(document)) return false
  announcedUpdates.add(document)
  return true
}
