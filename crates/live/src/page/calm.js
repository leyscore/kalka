// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Runs in a page before its own scripts, which ask here whether the person wants little movement: they do.
{
  const media = window.matchMedia;
  window.matchMedia = function (query) {
    const asked = String(query);
    const said = asked.replace(/\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)/gi, "(max-width: 0px)").replace(/\(\s*prefers-reduced-motion\s*(:\s*reduce\s*)?\)/gi, "(min-width: 0px)");
    return media.call(window, said);
  };
}
