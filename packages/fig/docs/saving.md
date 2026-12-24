# Saving

`exportFigFile` in core changes as little of the file as it can:

1. A document no one changed is saved as the bytes it was opened from.
2. An edited one is that file with the records of what changed replaced (`record-patch/`, planned
   by `packages/core/src/io/formats/fig/patch/`). Within a record only the changed fields are
   written, and everything else is copied undecoded, fields Kalka does not know included.
3. Any other is written whole: a new document, one opened from another format, or an edit that a
   patch cannot hold, such as one inside a slot.

Few pages have to be read for a save. A patch needs those with instances of an edited component,
which the file has as they were before the edit, and loads them into the document. A whole file
needs all, and reads the visible ones that are left into a copy instead.

## GUIDs

A layer goes back under the GUID its file gave it, so that whatever names it still finds it. A copy, which remembers the same GUID, gets a new one: the archive says which layer had
it first. `ExportSession` hands them out, and everything that names a layer asks it. Never build
one from an id elsewhere.

- Siblings keep their saved order keys as long as those still sort them.
- A style from a library is named by key and version, one of the document by GUID.
- A property has one GUID in its definition, its values and the layers that follow it.

## What a layer had that Kalka lacks

A layer remembers the fields of its record that have no place in Kalka, and which of its own were
edited (`source.editedFields`). A field goes back unless an edit made it untrue; `source-metadata.ts`
says which edits spoil which fields. A value must never come from the saved record when the layer
says otherwise.

The reverse is `figmaLosses`: CSS that Figma cannot show, such as breakpoints. It is written as
plugin data, Kalka reads it back, and the export tells the person.

## Instances

An instance is written as one record. `claims.ts` goes through the changes of the instance and of
those in it, and writes each with its full path. Things that went wrong before:

- An empty layer id in `instanceOverrides` means the instance itself.
- A style taken off, or a corner put back to square, has to be written as such (`absent` in
  `fields.ts`). Left out, the component's value would come back.
- A bound color is part of its paint, so binding one claims the paint.
- Lengths go back in the component's units, `value / componentScale`. The instance's own size goes
  as it is: an instance of 100 × 40 shown at half its size has `size` 50 × 20 and claims 100 × 40.
- A property value and a variable may both be on one layer. They share a map in the record, so
  add to it.
- Current files put property values in `varValue`, and what follows a property is a `PROP_REF` in
  `parameterConsumptionMap`. Writing only the older fields gives an instance that looks right and
  whose controls do nothing.

An instance whose component was deleted would open empty. The component is made again from its
instances and put on the hidden page, where Figma keeps deleted ones too.

## Text

Figma draws the glyphs in the file, even when it has the font. So a text without them, or with
wrong ones, looks wrong in Figma until someone edits it. `derived-text/build.ts` writes them, for
files and for the clipboard:

- glyphs that a text still has from Figma, or from its path, are kept;
- any other text is shaped as Kalka draws it, by the renderer;
- when the renderer cannot say which font drew a run, no outlines are written at all, and readers
  lay the text out. Half of them would leave holes.

The size mode of a text is what its layer says. Being in an auto layout is no reason to change it.
