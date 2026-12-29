// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where the pointer is when no event says it.
use windows_sys::Win32::Foundation::POINT;
use windows_sys::Win32::Graphics::Gdi::ScreenToClient;
use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;
use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use winit::window::Window;

/// From the top left of the window.
pub fn pointer(w: &Window) -> Option<(f32, f32)> {
    let RawWindowHandle::Win32(handle) = w.window_handle().ok()?.as_raw() else { return None };
    let mut at = POINT { x: 0, y: 0 };
    // SAFETY: both write only in `at`, and the window is the one of `w`, which outlives this call.
    let told = unsafe { GetCursorPos(&mut at) != 0 && ScreenToClient(handle.hwnd.get() as _, &mut at) != 0 };
    let scale = w.scale_factor();
    told.then(|| ((f64::from(at.x) / scale) as f32, (f64::from(at.y) / scale) as f32))
}
