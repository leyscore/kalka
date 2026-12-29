// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the system says about its settings.

/// How many seconds the local clock is ahead of the universal one, now.
pub fn clock_offset() -> i64 {
    clock_offset_at(kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64))
}
/// The same, at a moment told in seconds since 1970: summer has another one than winter.
pub fn clock_offset_at(at: i64) -> i64 {
    #[cfg(unix)]
    {
        // SAFETY: `localtime_r` writes in `out`, which is ours, and reads `at`; an all-zero `tm` is valid.
        unsafe {
            let at = at as libc::time_t;
            let mut out: libc::tm = std::mem::zeroed();
            if libc::localtime_r(&at, &mut out).is_null() { 0 } else { out.tm_gmtoff as i64 }
        }
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::{FILETIME, SYSTEMTIME};
        use windows_sys::Win32::System::Time::{FileTimeToSystemTime, SystemTimeToFileTime, SystemTimeToTzSpecificLocalTime};
        // Tenths of a microsecond since 1601.
        let Some(ticks) = at.checked_add(11_644_473_600).and_then(|s| s.checked_mul(10_000_000)).filter(|t| *t > 0) else { return 0 };
        let from = FILETIME { dwLowDateTime: ticks as u32, dwHighDateTime: (ticks >> 32) as u32 };
        // SAFETY: each reads one of these plain values and writes in the next one; no zone means the computer's.
        let to = unsafe {
            let (mut there, mut here, mut to): (SYSTEMTIME, SYSTEMTIME, FILETIME) = std::mem::zeroed();
            if FileTimeToSystemTime(&from, &mut there) == 0 || SystemTimeToTzSpecificLocalTime(std::ptr::null(), &there, &mut here) == 0 || SystemTimeToFileTime(&here, &mut to) == 0 {
                return 0;
            }
            to
        };
        // The way through whole milliseconds loses less than one.
        let to = (to.dwHighDateTime as i64) << 32 | to.dwLowDateTime as i64;
        (to - ticks + if to > ticks { 5_000_000 } else { -5_000_000 }) / 10_000_000
    }
}

/// The language the person asked their computer to speak, as `fr-FR`; empty when it does not say.
pub fn language() -> String {
    sys_locale::get_locale().unwrap_or_default()
}

/// The person asked their computer for fewer animations. It may start a program: not on the window's
/// thread.
pub fn wants_calm() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{SPI_GETCLIENTAREAANIMATION, SystemParametersInfoW};
        let mut on: i32 = 1;
        // SAFETY: this question writes one BOOL at the address given.
        let ok = unsafe { SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, (&raw mut on).cast(), 0) };
        ok != 0 && on == 0
    }
    #[cfg(not(windows))]
    {
        let says = |program: &str, args: &[&str]| {
            std::process::Command::new(program).args(args).stderr(std::process::Stdio::null()).output().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default()
        };
        if cfg!(target_os = "macos") {
            says("/usr/bin/defaults", &["read", "com.apple.universalaccess", "reduceMotion"]) == "1"
        } else {
            says("gsettings", &["get", "org.gnome.desktop.interface", "enable-animations"]) == "false"
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_offset_is_one_of_the_worlds() {
        let o = super::clock_offset();
        assert!((-12 * 3600..=14 * 3600).contains(&o) && o % 900 == 0, "{o}")
    }

    #[test]
    fn an_offset_is_one_a_place_can_have() {
        for at in [0, 1_782_864_000, 1_798_236_000, i64::MAX] {
            assert!(super::clock_offset_at(at).abs() <= 15 * 3600, "{at}")
        }
    }
}
