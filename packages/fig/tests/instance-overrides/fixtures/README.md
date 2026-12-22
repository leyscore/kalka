# Where these records come from

Records as Figma saved them, decoded to JSON and cut down to what a test needs. The expected
values were read in Figma through its plugin API. They show how components, texts, names and
bindings resolve, and nothing about pixels.

| File                            | From                                                             | Shows                                                          |
| ------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------- |
| `accordion-instance-paths.json` | shadcn Figma kit (Community), instance `7:283`, some fields only | the same label used several times, each with its own text      |
| `accordion-source-closure.json` | the 23 records that instance needs, all fields                   | a claim for `7:93`, a layer no longer there                    |
| `stale-chevron-override.json`   | the same kit, `7:95`, `7:94` and `94:5438`                       | a stroke claimed for `7:93`, which must not go to `94:5438`    |
| `saved-swap-paths.json`         | a file made for it, saved from Figma with Save local copy        | swaps at the top and nested, with and without a text edited    |
| `name-provenance.json`          | another such file                                                | instances never renamed, renamed, and renamed to the same name |

- Blob indexes in `accordion-source-closure.json` are those of the kit, and lead nowhere here.
- Figma still lists the stroke of the chevron under `I7:95;7:93`, while the vector it draws is
  `I7:95;94:5438` and has none.
- In `saved-swap-paths.json` the component `10965:1259` is swapped for `10965:1261` in the host
  `10965:1269`. `10965:1263` was swapped as it was and `10965:1266` after an edit. Nested, `10965:1272`
  used `swapComponent()` and `10965:1276` set `mainComponent`. A text that was kept is saved
  under the GUID of the new component's layer.

## The badges of `gold-preview.fig`

The tests in `packages/core/tests/io/formats/fig/instance/gold/` edit one of three badges in the input
`1:3503`. The two others go on saying "Badge" because the badges they come from, `1:1820` to
`1:1822`, claim that text. Figma lists no change on the placed ones. A probe in Figma confirmed
that a text claimed equal to its component's stays when the component changes.
