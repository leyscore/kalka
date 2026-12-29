// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Runs in the page before its own scripts, so that what they make can still be read once they are done.
(() => {
  // A closed shadow tree could not be read.
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    return attach.call(this, { ...init, mode: "open" });
  };

  // `more.js` reads what the page has loaded, and only the first 250 are kept unless asked.
  performance.setResourceTimingBufferSize(5000);

  // The drawing of a 3D canvas is thrown away after each frame, unless asked otherwise.
  const context = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, options) {
    return /webgl/.test(kind) ? context.call(this, kind, { ...options, preserveDrawingBuffer: true }) : context.apply(this, arguments);
  };

  // Many sites show a section when it comes into view and hide it again when it leaves. The whole page
  // is read at once: what was seen stays seen.
  const Native = window.IntersectionObserver;
  if (Native) {
    window.IntersectionObserver = class IntersectionObserver extends Native {
      constructor(callback, options) {
        const seen = new WeakSet();
        super((entries, me) => {
          const told = entries.filter((e) => {
            if (!e.isIntersecting && seen.has(e.target)) return false;
            if (e.isIntersecting) seen.add(e.target);
            return true;
          });
          if (told.length) callback.call(me, told, me);
        }, options);
      }
    };
  }
})();
