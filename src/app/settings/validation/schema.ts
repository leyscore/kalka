import * as v from 'valibot'

export interface SettingsValidationMessages {
  requiredField: string
  invalidURL: string
}

/** A web address, without a name or password in it: those belong with the saved keys. */
export function validSettingsURL(address: string): boolean {
  if (!URL.canParse(address)) return false
  const { protocol, username, password } = new URL(address)
  return ['http:', 'https:'].includes(protocol) && username + password === ''
}

export const requiredSetting = (complaint: string) =>
  v.pipe(v.string(), v.trim(), v.nonEmpty(complaint))

export const requiredSettingsURL = ({ requiredField, invalidURL }: SettingsValidationMessages) =>
  v.pipe(requiredSetting(requiredField), v.check(validSettingsURL, invalidURL))
