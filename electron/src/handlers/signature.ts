/**
 * Whether `codesign -dv` describes a signature that Squirrel.Mac can update in place. It installs
 * an update only when the update meets the running app's designated requirement. An ad-hoc
 * signature's names the app's own code hash, and a self-signed certificate's names that
 * certificate, which no release signed with Developer ID carries; only a Developer ID copy, whose
 * requirement names Apple's chain and the team, can take the next release.
 */
export function canSelfUpdateSignature(codesignOutput: string): boolean {
  if (/^Signature=adhoc$/m.test(codesignOutput)) return false
  const team = /^TeamIdentifier=(.+)$/m.exec(codesignOutput)?.[1]?.trim()
  return Boolean(team) && team !== 'not set'
}
