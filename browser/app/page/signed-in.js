// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Where a site leads the person back after a sign-in. The app waits in another page of this address (`crates/net/src/back_web.rs`):
// it is given what the site said, and answers with what to show.
const came = location.search, state = new URLSearchParams(came).get("state");
// The code of the sign-in leaves the address, so that it is neither on the screen nor in what the browser remembers.
history.replaceState(null, "", location.pathname);
const channel = new BroadcastChannel("kalka-signed-in");
const late = setTimeout(() => { document.getElementById("said").textContent = "Kalka is no longer waiting for this sign-in. Go back to it and try again."; }, 30_000);
channel.addEventListener("message", (e) => {
  if (!state || e.data?.state !== state || typeof e.data.page !== "string") return;
  clearTimeout(late);
  channel.close();
  document.open();
  document.write(e.data.page);
  document.close();
});
if (state) channel.postMessage({ came });
