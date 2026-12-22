# Reading

## The archive

A `.fig` is a zip. `parseFigBuffer` takes from it the canvas (a Kiwi schema, then a message with
the records and the blobs), the images and video clips, the thumbnail, and what Kalka keeps for
itself under `kalka/`, which Figma ignores. Vector paths, glyph outlines and the like are blobs
that records name by index. Images go by the SHA-1 of their bytes.

`fig-kiwi` files carry their own schema. It is kept with the document, since a newer Figma may
know fields that ours does not, and a save has to number them the same way.

## Headers first

Opening a kit of a hundred thousand records would take gigabytes if each stayed decoded. So a
document opened from bytes decodes only the fields in `RECORD_HEADER_FIELDS`: enough to list the
pages, find a record and follow what it uses. The rest is decoded when a layer needs it:

- records of components and styles stay in memory with the document, as any page may use them;
- records of a page go once the page is built.

`document/records.ts` hides the difference. Either way a record comes out _whole_: it names
variables and styles by GUID, holds what its styles say, and has the property definitions it
takes from the component set around it. What the clipboard brings is whole from the start.

Records marked `REMOVED` are left out. The field `ancestorPathBeforeDeletion` proves nothing:
Figma leaves it on component sets that were deleted and brought back.

## What a page needs

`collectSceneDependencies` starts from the pages asked for, or from a few layers of one, and
follows what they name: components, swap choices, what fills slots, styles. It comes back with

- the records to read, each with all the layers in it;
- what holds those, without the siblings that nothing asked for;
- what is missing.

A missing parent stops the read, because nothing says where the layers go. A deleted component
does not, nor does a preferred swap that sits in a library: those are normal in files from Figma.

## Building

`interpret.ts` turns records into occurrences, see [Instances](./instances.md). `PageBuilder`
then adds them to the graph: plain layers first, then components, each after those it shows,
then instances. The last step is for what depends on other layers: variables, variant
properties, grid cells.

Ids are predictable. A layer takes its record's GUID. A layer without a record, as in an
instance, gets the next free `0:n`, so the same file always gives the same ids. When a file has a
GUID twice, only the first layer keeps it.

Most layers of a drawing need nothing but their own record. The engine converts those in bulk
(`plain-layers.ts`), on several threads for a large page, and hands back the ones it cannot do.

A layer in an instance shares the objects of its component's layer for each value that is equal
(`shared-values.ts`). Never write into a layer's paints, effects or glyphs: replace them, through
the graph.

## Saved glyphs

Figma saves the outline and place of each glyph, and Kalka draws those: the text looks right
without the font, and exactly as it did with another version of it. They are dropped as soon as
the characters, the font or anything else that moves glyphs changes. A new color, or a move,
keeps them. The list of what moves glyphs is `SHAPING` in `text-provenance.ts` for claims read
from a file, and in scene-graph's `fields/text.ts` for edits.
