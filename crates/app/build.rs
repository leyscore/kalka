// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The icon, the version and the manifest of the Windows program. Without the tool that writes them, as in a check from
//! another system, the program is made without.
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=../../tools/windows");
    let var = |n: &str| std::env::var(n).unwrap_or_default();
    if var("CARGO_CFG_TARGET_OS") != "windows" {
        return;
    }
    let version = var("CARGO_PKG_VERSION");
    let numbers = format!("{},0", version.replace('.', ","));
    let tools = format!("{}/../../tools/windows", var("CARGO_MANIFEST_DIR")).replace('\\', "/");
    let text = format!(
        r#"1 ICON "{tools}/icon.ico"
1 24 "{tools}/app.manifest"
1 VERSIONINFO
FILEVERSION {numbers}
PRODUCTVERSION {numbers}
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904b0"
    BEGIN
      VALUE "CompanyName", "Pixelers"
      VALUE "FileDescription", "Kalka"
      VALUE "ProductName", "Kalka"
      VALUE "FileVersion", "{version}"
      VALUE "ProductVersion", "{version}"
      VALUE "OriginalFilename", "kalka.exe"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x409, 1200
  END
END
"#
    );
    let (rc, made) = (format!("{}/kalka.rc", var("OUT_DIR")), format!("{}/kalka.res.o", var("OUT_DIR")));
    let ok = var("CARGO_CFG_TARGET_ENV") == "gnu"
        && std::fs::write(&rc, text).is_ok()
        && Command::new("x86_64-w64-mingw32-windres").args([&rc, "-O", "coff", "-o", &made]).status().is_ok_and(|s| s.success());
    if ok {
        println!("cargo:rustc-link-arg-bins={made}")
    } else {
        println!("cargo:warning=kalka.exe is made without its icon")
    }
}
