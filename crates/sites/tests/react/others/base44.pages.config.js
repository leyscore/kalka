// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
import About from "./pages/About"
import Home from "./pages/Home"
import Lab from "./pages/Lab"
import __Layout from "./Layout.jsx"

export const PAGES = {
  "About": About,
  "Home": Home,
  "Lab": Lab,
}

export const pagesConfig = {
  mainPage: "Home",
  Pages: PAGES,
  Layout: __Layout,
}
