// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Kalka made with Electron, up to 0.3: where its folder is, and how the system lets its keys be read. They are in
//! a file, sealed by Chromium with one secret, and that secret is in the system's own store.
//!
//! The system asks the person before it gives that secret on a Mac, and may elsewhere: only after they said yes, and
//! never on the window's thread. Nothing is written.
use crate::keys::Error;
use aws_lc_rs::cipher::{AES_128, DecryptionContext, PaddedBlockDecryptingKey, UnboundCipherKey};
use aws_lc_rs::iv::FixedLength;
use aws_lc_rs::pbkdf2;
use std::num::NonZeroU32;
use std::path::{Path, PathBuf};

/// Its folder, whether it is there or not. `KALKA_FORMER` says another one; an app whose own folder is elsewhere, as in
/// a trial, looks at none.
pub fn folder() -> Option<PathBuf> {
    let var = |n: &str| std::env::var_os(n).filter(|v| !v.is_empty()).map(PathBuf::from);
    if let Some(p) = var("KALKA_FORMER") {
        return Some(p);
    }
    if var("KALKA_HOME").is_some() {
        return None;
    }
    crate::own_folder().map(|p| p.with_file_name("Kalka"))
}

/// Where agents connected to it look for a note that says how to reach the app, whether it is there or not.
pub fn note_for_agents() -> Option<PathBuf> {
    let var = |n: &str| std::env::var_os(n).filter(|v| !v.is_empty()).map(PathBuf::from);
    if let Some(p) = var("KALKA_MCP_DISCOVERY_PATH") {
        return Some(p);
    }
    if var("KALKA_HOME").is_some() {
        return None;
    }
    let folder = if cfg!(target_os = "macos") {
        var("HOME")?.join("Library/Application Support/Kalka")
    } else if cfg!(windows) {
        var("LOCALAPPDATA")?.join("Kalka")
    } else {
        var("XDG_RUNTIME_DIR").map(|r| r.join("kalka")).or_else(|| Some(var("HOME")?.join(".kalka")))?
    };
    Some(folder.join("mcp.json"))
}

/// What opens the keys of one folder.
pub struct Opener(Way);

enum Way {
    /// By what the sealed text begins with. On Linux a store may have come later than some of the keys.
    #[cfg_attr(windows, allow(dead_code))]
    Block(Vec<([u8; 3], [u8; 16])>),
    #[cfg(windows)]
    Whole(aws_lc_rs::aead::LessSafeKey),
}

impl Opener {
    /// Asks the system for the secret of these keys. It waits, and the person may have to answer.
    pub fn ask(folder: &Path, sealed: &[&[u8]]) -> Result<Opener, Error> {
        way(folder, sealed).map(Opener)
    }
    /// One key, or nothing when it was sealed by something else.
    pub fn open(&self, sealed: &[u8]) -> Option<String> {
        let (head, rest) = sealed.split_first_chunk::<3>()?;
        let plain = match &self.0 {
            Way::Block(all) => unseal(&all.iter().find(|(h, _)| h == head)?.1, rest)?,
            #[cfg(windows)]
            Way::Whole(key) => {
                let (nonce, rest) = rest.split_first_chunk::<12>().filter(|_| head == b"v10")?;
                let mut rest = rest.to_vec();
                let nonce = aws_lc_rs::aead::Nonce::assume_unique_for_key(*nonce);
                key.open_in_place(nonce, aws_lc_rs::aead::Aad::empty(), &mut rest).ok()?.to_vec()
            }
        };
        String::from_utf8(plain).ok().filter(|k| !k.is_empty())
    }
}

/// The secret, stretched as Chromium does.
#[cfg_attr(windows, allow(dead_code))]
fn stretched(secret: &[u8], times: NonZeroU32) -> [u8; 16] {
    let mut key = [0; 16];
    pbkdf2::derive(pbkdf2::PBKDF2_HMAC_SHA1, times, b"saltysalt", secret, &mut key);
    key
}
fn unseal(key: &[u8; 16], sealed: &[u8]) -> Option<Vec<u8>> {
    let key = PaddedBlockDecryptingKey::cbc_pkcs7(UnboundCipherKey::new(&AES_128, key).ok()?).ok()?;
    let mut b = sealed.to_vec();
    Some(key.decrypt(&mut b, DecryptionContext::Iv128(FixedLength::from([b' '; 16]))).ok()?.to_vec())
}

#[cfg(target_os = "macos")]
fn way(_: &Path, _: &[&[u8]]) -> Result<Way, Error> {
    use security_framework::passwords::get_generic_password;
    /// `errSecItemNotFound`; the person is not asked for one that is not there.
    const NOT_THERE: i32 = -25300;
    /// `errSecUserCanceled`, `errSecAuthFailed` and `errSecInteractionNotAllowed`.
    const NO: [i32; 3] = [-128, -25293, -25308];
    const TIMES: NonZeroU32 = NonZeroU32::new(1003).unwrap();
    // The second is what older versions of Electron wrote.
    for account in ["Kalka Key", "Kalka"] {
        match get_generic_password("Kalka Safe Storage", account) {
            Ok(secret) => return Ok(Way::Block(vec![(*b"v10", stretched(&secret, TIMES))])),
            Err(e) if e.code() == NOT_THERE => {}
            Err(e) if NO.contains(&e.code()) => return Err(Error::Locked),
            Err(e) => return Err(Error::Failed(e.to_string())),
        }
    }
    Err(Error::Failed("its secret is not there".into()))
}

#[cfg(not(any(target_os = "macos", windows)))]
fn way(_: &Path, sealed: &[&[u8]]) -> Result<Way, Error> {
    use secret_service::{EncryptionType, Error as Theirs, blocking::SecretService};
    // Without a store, Chromium seals with a word everyone knows.
    let mut all = vec![(*b"v10", stretched(b"peanuts", NonZeroU32::MIN))];
    let of = |e: Theirs| match e {
        Theirs::Locked | Theirs::Prompt => Error::Locked,
        Theirs::Unavailable => Error::NoStore,
        e => Error::Failed(e.to_string()),
    };
    if sealed.iter().any(|s| s.starts_with(b"v11")) {
        let store = SecretService::connect(EncryptionType::Dh).map_err(of)?;
        let like = [("application", "Kalka"), ("xdg:schema", "chrome_libsecret_os_crypt_password_v2")];
        let mut found = store.search_items(like.into()).map_err(of)?;
        if found.unlocked.is_empty()
            && let Some(i) = found.locked.pop()
        {
            i.unlock().map_err(of)?;
            found.unlocked.push(i)
        }
        for i in &found.unlocked {
            all.push((*b"v11", stretched(&i.get_secret().map_err(of)?, NonZeroU32::MIN)))
        }
    }
    Ok(Way::Block(all))
}

#[cfg(windows)]
fn way(folder: &Path, _: &[&[u8]]) -> Result<Way, Error> {
    use aws_lc_rs::aead::{AES_256_GCM, LessSafeKey, UnboundKey};
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptUnprotectData};
    let gone = || Error::Failed("its secret cannot be read".into());
    let state = std::fs::read(folder.join("Local State")).map_err(|_| gone())?;
    let mut sealed = secret_in(&state).ok_or_else(gone)?;
    let given = CRYPT_INTEGER_BLOB { cbData: sealed.len() as u32, pbData: sealed.as_mut_ptr() };
    let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
    // SAFETY: both blobs live through the call, and the first is as long as it says. What comes back is ours to free,
    // and is read before that.
    let secret = unsafe {
        if CryptUnprotectData(&given, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out) == 0 || out.pbData.is_null() {
            return Err(Error::Locked);
        }
        let secret = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData.cast());
        secret
    };
    Ok(Way::Whole(LessSafeKey::new(UnboundKey::new(&AES_256_GCM, &secret).map_err(|_| gone())?)))
}
/// The secret of `Local State`, as Windows sealed it.
#[cfg(any(windows, test))]
fn secret_in(state: &[u8]) -> Option<Vec<u8>> {
    use base64::{Engine, prelude::BASE64_STANDARD};
    let state: serde_json::Value = serde_json::from_slice(state).ok()?;
    let b = BASE64_STANDARD.decode(state["os_crypt"]["encrypted_key"].as_str()?).ok()?;
    Some(b.strip_prefix(b"DPAPI")?.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Sealed by Electron 45 on a Linux without a store: nothing of it is a key of anyone.
    #[test]
    #[cfg(not(any(target_os = "macos", windows)))]
    fn what_electron_sealed_is_read() {
        use base64::{Engine, prelude::BASE64_STANDARD};
        let o = Opener(Way::Block(vec![(*b"v10", stretched(b"peanuts", NonZeroU32::MIN))]));
        let sealed = BASE64_STANDARD.decode("djEwICqPKR3ZEpyM9xXi82VtDA==").unwrap();
        assert_eq!(o.open(&sealed).as_deref(), Some("fal-fake-é"));
        for bad in [&b""[..], b"v1", b"v10", b"v11abc", &sealed[..sealed.len() - 1], &[&sealed[..], b"0123456789abcdef"].concat()] {
            assert_eq!(o.open(bad), None)
        }
    }

    /// `KALKA_FORMER=folder cargo test -p kalka-sys former`, where a former Kalka has keys: says how many are read.
    #[test]
    fn keys_of_a_real_folder_are_read() {
        use base64::{Engine, prelude::BASE64_STANDARD};
        let Some(at) = std::env::var_os("KALKA_FORMER").map(PathBuf::from) else { return };
        let kept: serde_json::Value = serde_json::from_slice(&std::fs::read(at.join("credentials.json")).unwrap()).unwrap();
        let all: Vec<Vec<u8>> = kept.as_object().unwrap().values().map(|v| BASE64_STANDARD.decode(v.as_str().unwrap()).unwrap()).collect();
        let o = Opener::ask(&at, &all.iter().map(|k| &k[..]).collect::<Vec<_>>()).unwrap();
        let read = all.iter().filter(|k| o.open(k).is_some()).count();
        assert_eq!(read, all.len());
        println!("{read} keys read")
    }

    #[test]
    fn the_secret_of_windows_is_found() {
        assert_eq!(secret_in(br#"{"os_crypt":{"encrypted_key":"RFBBUElhYmM="}}"#).as_deref(), Some(&b"abc"[..]));
        for bad in ["", "{}", r#"{"os_crypt":{"encrypted_key":"YWJj"}}"#, r#"{"os_crypt":{"encrypted_key":3}}"#] {
            assert_eq!(secret_in(bad.as_bytes()), None)
        }
    }
}
