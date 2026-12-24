/** What layers snap to while they move, all of it until someone turns it off. */
export const DEFAULT_SNAPPING_PREFERENCES = { pixelGrid: true, objects: true, geometry: true }

export type SnappingPreferences = typeof DEFAULT_SNAPPING_PREFERENCES
