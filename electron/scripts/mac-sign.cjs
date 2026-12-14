// Signs the packaged macOS app as a whole when the build has no Apple certificate. Electron ships
// only its own binary signed by the linker; once electron-builder renames the bundle and edits
// its Info.plist, that signature no longer covers the bundle, and macOS on Apple Silicon calls
// a downloaded copy "damaged" with no way to open it. A signature over the whole bundle turns
// that into the usual unidentified-developer warning, which Privacy & Security can override.
//
// KALKA_MAC_SIGN_IDENTITY names a self-signed certificate (its SHA-1) that every release is signed
// with. Squirrel.Mac installs an update only when it meets the running app's designated
// requirement; an ad-hoc signature's names the build's own code hash, so an ad-hoc copy can never
// update itself, while one signed with the same certificate can. Without it the bundle is signed
// ad hoc. A build with an Apple certificate is signed by electron-builder right after: CI's comes
// in CSC_LINK, a Mac's own is the Developer ID Application identity in its keychain, which
// electron-builder finds unless CSC_IDENTITY_AUTO_DISCOVERY is false.
const { execFileSync } = require('node:child_process')
const { join } = require('node:path')

/** Whether electron-builder will sign the app with an Apple Developer ID certificate. */
function hasAppleCertificate() {
  if (process.env.CSC_LINK || process.env.CSC_NAME) return true
  if (process.env.CSC_IDENTITY_AUTO_DISCOVERY === 'false') return false
  const identities = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
    encoding: 'utf8'
  })
  return identities.includes('"Developer ID Application: ')
}

/** Notarization credentials electron-builder reads; without them it skips notarization. */
function hasNotarizationCredentials() {
  const env = process.env
  return Boolean(
    (env.APPLE_ID && env.APPLE_APP_SPECIFIC_PASSWORD && env.APPLE_TEAM_ID) ||
      (env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER) ||
      env.APPLE_KEYCHAIN_PROFILE
  )
}

exports.default = async function macSign(context) {
  if (context.electronPlatformName !== 'darwin') return
  if (hasAppleCertificate()) {
    // electron-builder only warns when it skips notarization, and an unnotarized Developer ID
    // copy is still blocked by Gatekeeper once downloaded. An unpacked `--dir` build stays here.
    const installers = (context.targets ?? []).some((target) => target.name !== 'dir')
    if (installers && !hasNotarizationCredentials() && !process.env.KALKA_SKIP_NOTARIZE) {
      throw new Error(
        'Signing with Developer ID but no notarization credentials: set APPLE_KEYCHAIN_PROFILE ' +
          '(see electron/AGENTS.md), or KALKA_SKIP_NOTARIZE=1 for a build that stays on this Mac.'
      )
    }
    return
  }
  const app = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  const identity = process.env.KALKA_MAC_SIGN_IDENTITY || '-'
  const keychain = process.env.KALKA_MAC_SIGN_KEYCHAIN
  const args = ['--force', '--deep', '--sign', identity, ...(keychain ? ['--keychain', keychain] : [])]
  execFileSync('codesign', [...args, app], { stdio: 'inherit' })
  if (identity !== '-') execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' })
}
