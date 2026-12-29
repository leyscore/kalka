// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use super::leave;
use std::fs::File;
use std::os::fd::FromRawFd;

/// The pipes with the app, moved away from where libraries may write or read, and every other file
/// this program was given closed.
pub fn pipes() -> (File, File) {
    // SAFETY: plain calls on the program's own numbers, before any thread or library.
    unsafe {
        let (from, to) = (libc::fcntl(0, libc::F_DUPFD_CLOEXEC, 3), libc::fcntl(1, libc::F_DUPFD_CLOEXEC, 3));
        if from < 0 || to < 0 {
            leave()
        }
        let nothing = libc::open(c"/dev/null".as_ptr(), libc::O_RDWR);
        libc::dup2(nothing, 0);
        libc::dup2(nothing, 1);
        // On a Mac the system has its own open by now, guarded: closing one ends the program. Those of the
        // app close by themselves when it starts another program, as Rust opens them that way.
        if cfg!(not(target_os = "macos")) {
            for f in (3..1024).filter(|f| *f != from && *f != to) {
                libc::close(f);
            }
        }
        (File::from_raw_fd(from), File::from_raw_fd(to))
    }
}
