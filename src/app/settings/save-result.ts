/**
 * `partial`: the preferences were saved and the keys were not, or the other way round. They live in
 * two stores.
 */
export type SettingsSaveResult = 'saved' | 'failed' | 'partial'
