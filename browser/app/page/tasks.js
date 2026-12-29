// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// How a piece of the app's work waits without the page waiting with it (JavaScript Promise Integration). The program calls
// these by itself: `crates/here/src/wait.rs` says what for.
//
// Everything that waits shares one stack in the program's memory. What waits takes its part of it away, and puts it back as
// it goes on: that is always between two pieces of work, when nobody is on the stack.
const can = typeof WebAssembly.Suspending === "function" && typeof WebAssembly.promising === "function";
let program, turn, base;
const waits = new Map(), kept = new Map();

/** The program is there. To call before anything else of it. */
export function tie(exports) {
  program = exports;
  turn = can ? WebAssembly.promising(exports.kalka_turn) : exports.kalka_turn;
  base = exports.__stack_pointer.value;
}
const go = () => {
  const r = turn(can ? 1 : 0);
  // What stops the program shows as any other error of the page.
  if (r instanceof Promise) r.catch((e) => { setTimeout(() => { throw e; }); });
};
export const kalka_can = () => can ? 1 : 0;
export const kalka_ask = () => void setTimeout(go, 0);
export const kalka_ring = (id) => waits.get(id)?.();
const nap = (id, ms) => {
  const sp = program.__stack_pointer.value;
  kept.set(id, [sp, new Uint8Array(program.memory.buffer, sp, base - sp).slice()]);
  program.__stack_pointer.value = base;
  return new Promise((done) => {
    let late;
    waits.set(id, () => { waits.delete(id); clearTimeout(late); done(); });
    if (ms >= 0) late = setTimeout(() => kalka_ring(id), ms);
  });
};
export const kalka_nap = can ? new WebAssembly.Suspending(nap) : () => { throw new Error("Nobody can wait here"); };
export const kalka_back = (id) => {
  const [sp, bytes] = kept.get(id);
  kept.delete(id);
  new Uint8Array(program.memory.buffer).set(bytes, sp);
  program.__stack_pointer.value = sp;
};
