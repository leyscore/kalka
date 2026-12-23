# Changelog

## Unreleased

### Breaking changes

- `@kalka/vue` no longer exports `buildLayerTreeModel` and `indexLayerNodes`; `visibleLayerRows(items, open)` lists the rows of the open layers from the tree itself, and `layerSelectionForTarget(target, mode, { rows, selected, anchor })` takes the state of the selection as one object.
- A `BindingProvider` of `@kalka/vue` groups the changes of an edit with one optional `startBatch(label)`, whose batch is kept or dropped, in place of `runBatch`, `beginBatch`, `commitBatch` and `rollbackBatch`.

### Added

- A layer of a page written as HTML shows its hover, focus and pressed looks, its changes on a tablet or a phone, and what is drawn before and after its content in a “States and screens” section of the Design panel. Opening one shows the page that way on the canvas, and adding, changing or removing a property edits the page's own CSS. A layer painted anew keeps its hover.
- A page written as HTML plays its animations on the canvas: Play animations is under the selected screen and in the “States and screens” section. The page rests again when they end, or as soon as you select something else, so nothing moves while you edit.
- A page written as HTML keeps what it takes from other sites: its style sheets, fonts, pictures and videos are read once, when the page is written, and saved with the design, so the canvas shows them and works offline. No script is ever loaded, no cookie is sent, and opening a design contacts no one. For a page that came without its files, the Design panel names the sites and loads them when you ask. Videos show their first picture and play with the page.
- Pages an agent writes are drawn from their own HTML and CSS, kept as it was written: hovers, media queries, pseudo-elements and flowing layouts work as in a browser, layers edit that code, and it is what you export.
- Forms and tables of a page written in HTML are edited like in a document: type in a field, a drop-down or a cell on the canvas, set a field's type, options and rules in the Design panel, and add, move, resize, align or delete rows and columns from the panel or the right-click menu. The code stays a real form and a real table.
- The shapes and text drawn by an SVG in a page written in HTML are layers: move, color, group and retype them, icons of a shared sprite included, and the SVG's own code changes with them. A closed dialog, popover or collapsible answer has its layers too, shows open on the canvas while you work in it, and the page keeps it closed.
- Add an agent beside the others from the chat or the full-screen canvas: say what it should do and choose its model, its rights and its Internet access. The list of agents says what each was asked, and a screen an agent finished is outlined in its color.
- Choose the model and the thinking level of Claude Code, Codex or Gemini CLI from the chat: one menu lists the models your agent offers, with a search, beside how hard the model thinks. Each conversation keeps its own choice, a new one starts on the latest, and Settings › Models shows it for the Design agent.
- Select a screen and a bar under it offers what comes next: say what should change, make 3 versions, write its empty, loading, error or long text state, make its phone version, fill it with examples, have it reviewed or comment on it.
- Screens an agent finds for you, in Mobbin for instance, show in large over the canvas: touch those that speak to you, then let the agent take inspiration from them or look for others.
- An automatic agent can have its own model and its own Internet access. One that has a model reached with your key works on its own even when the chat uses Claude Code or Codex.
- Settings › Agent says how many agents work at the same time in a file, from two to six, and which model the ones you add use. Until you change it, three work at once, on the Design model.
- The welcome asks where your agent finds its ideas: Inspo, free and without an account, is switched on, and Mobbin or Refero connect with yours. It wears the new colors, and an API key can be used from its AI step.
- Automatic agents: hand over what comes back, such as reading over, translating or making other sizes. Give an agent a name, which gives it its face, say when it works (when a frame is marked ready, on request or every morning), what it does, and whether it may draw or only look. Make one from Home or from the bottom of the conversations, where a play button starts it on the open document; each works beside the main chat in its own conversation.
- The Attach button of the chat and of Home adds an image or a website, and shows where the agent looks for references: Inspo, Mobbin or Refero, connected in a click and switched on or off. Settings › MCP starts with them, with the one to look in first, and Home reminds you of them until you choose.
- Under the chat field, choose what the agent does without asking (look only, ask first, auto or full access) and whether it goes online. The same two choices are in Settings › Agent, which also covers Pi, whose own permission setting is gone. If you had set Pi to look only, it still does.

### Changed

- The pointer over the canvas is Kalka's own arrow, the same on Mac, Windows and Linux, and the move tool wears it in the toolbar.
- The toolbar goes from ten tools to seven, in the same places as in Figma, beside Ask AI: move, frame, shapes, pen, text, comment and More tools. The hand is in the move menu; inserting an icon, comparing two frames and recording a brief are under More tools. The pen wears a nib. Every shortcut stays the same.
- Agents use fewer tokens. The write that completes a screen returns its picture, its problems and its layers, so an agent no longer spends a step on looking. A coding agent connected to Kalka from your computer gets a short list of tools and searches for the others; set `KALKA_MCP_TOOL_LIST=full` to list them all.
- The skills and helper agents of Claude Code and Codex stay out of Kalka's chat, where they weighed on every reply. Settings › Agent brings them back; files, Git and the terminal work as before.
- Variables are easier to read: collections and their groups on the left, values drawn as what they are (a color, a bar, a corner, letters) in cards, and settings only when something is selected. Click the top of a column to rename a mode or say when it applies; CSS names and the stylesheet wait behind **Show the code**. An empty document offers to find variables in your screens, import a file, or start from scratch.
- The welcome is a conversation with Pebble: one question at a time with room around it, your last answer above, and an answer picked goes on by itself. It ends on your first design, written, said, or started from an idea or a site's link. Beside it, an agent builds the site of a furniture workshop, with real photographs, that your answers change.
- The editor sits in one rounded sheet, with a wider layers panel, the chosen layer in full blue and a magnifier beside Layers. The bar under a screen has a microphone. Settings › Models shows which coding agents are ready, and Settings › MCP shows each app with its logo.
- A large Figma file shows its first artboards without waiting for fonts to download: each font takes its place as it arrives, and a slow or missing connection no longer holds the file back.
- The assets tab of the editor wears the four diamonds of components instead of a puzzle piece, which looked like a plugin.
- The color picker opens on the hex code, with the eyedropper, the format and its values on one line.
- The Typography section shows the font, its marks and both alignments; paragraph, list, direction, truncation and ligature settings open from the button beside the alignments, as in Figma.
- The command palette is as tall as what it lists and stays in place while you type, with one cross instead of two. The icon search has room for its words.
- The chat is simpler. One line at the top names the agent, opens your conversations and says what the agent is doing. An empty conversation offers four things to do with your screen. What the agent may do, its Internet access and how many versions it writes are behind one button under the field, and Follow agents is in the conversation's menu.
- Keyboard shortcuts, in Settings and from Help, open on a drawn keyboard: press a key or click it to see the shortcuts that take it. Families are tabs, and each shortcut has a row of its own with keys that are easy to read. The keyboard follows your layout, such as AZERTY.
- Text is one size larger across the app: Home, Settings, the editor's panels, menus and the chat. The side panels and menus are a little wider so labels keep their room.
- Home is a house at the start of the tabs instead of the word Dashboard, which leaves more room for the open designs. Fields across the app no longer light up in blue when you click in them; the border shows only when you reach them with the Tab key.
- The Design panel keeps to what a layer uses: a name, its position, layout, appearance, fill, stroke, effects, theme and export. Frame presets, tweaks, component behaviour and usage, shader, HTML and layout guides wait in the menu beside the name until the layer has some. Blend modes are a drop beside the opacity and in the paint picker, corner smoothing opens with the corners, and a field offers its variables under the pointer.
- The right-click menu is shorter and has icons: what the AI can do, arranging and masking, and what is for developers each open from one line.
- Components of Kalka Fresh link to the work they were made from: open one in Assets and follow the name of its library.
- Share is laid out in clear steps: the link to copy, how others will see you (with **Change** beside it), a room to join, the public link and the handoff to developers. In a preview, the bar is under the screen, **View as** shows its choices side by side, and **Share** is one click away.
- Labels across the app read as plain words, with a comma or a colon where a middle dot stood.
- The editor's panels are easier to read: Comments goes from seven tabs to three, with who wrote, Reply, Ask Pebble and Resolve on each comment and what agents changed right below; versions restore in one press; Lint names each fix in words and can apply them all; Project keeps each part in its own card. The open panel's icon is grey, so color stays with your design.
- Settings › Models is sorted by provider: each connection shows whether it works and opens on its models, the model of every task is in sight, and any other provider is one search and one key away. Adding one no longer changes the model that designs.
- Settings › Dictation is a page of its own: pick what turns your voice into text, keep it on this computer or send it to OpenAI, ElevenLabs or Groq with your key, download a better model, and try a sentence.
- Settings › Usage shows what the AI cost and used: today, over 7 or 30 days, with a bar per day, then model by model and conversation by conversation, for one file or all of them. The cost comes from the agent when it gives one, or from each model's public price; it says so when neither is known.
- When an agent asks before doing something, the question sits in its conversation instead of covering the design, and says what it wants: the command, the site or the file. Tools of the MCP servers you connected ask too, unless their server says they only read.
- The gear under the chat field is gone: the agent's settings, with the time limit, open from the menu of what it does without asking.
- Large documents open about twice as fast and take far less memory: the layers no one is editing stay in a compact form until they are looked at. Turn it off with Compact large documents in Settings.
- The rest of a large page opened from a `.fig` file comes in sooner on a computer with several cores, which now read its layers side by side.
- The guide an agent reads before it writes code from a design starts from the design's own HTML, tokens and component map, and has it compare the result with a screenshot.
- The chat's conversations open as a list over the panel, each with a face, its title and when it last changed, instead of a small menu. Several agents at work show one under the other, each with its creature, what it is doing and whether it waits on you.
- Settings are sorted one page per subject (Appearance, Editing, Shortcuts, Models, Agent, MCP, Skills, Usage, Shared storage, Images, Updates and Diagnostics), each saying what it is for, with a sidebar that folds, a path at the top and arrows between the pages you opened. Kalka's skills and your own moved there from the Project panel, which keeps those of the project's folder.
- Calmer neutral greys in the dark theme and a warm white in the light one, across the editor, Home and Settings.
- The full-screen canvas keeps only what you use: each agent is a small face at the bottom left whose conversation opens above it, Ask AI takes the place of the tools while you write, properties come with a selection, rulers stay out of the way, and one button at the top leaves it.
- Home opens on one question, in the middle of the page: the request to the agent is now the chat's own field, with images, the model, up to three versions and the microphone. Paste a link there and choose to copy the page, get its design system or take inspiration from it. The sizes sit in a tidy grid, recent files show their name and how long ago you opened them under the picture, and the sidebar and the page are one panel, as in Settings.
- With an Anthropic or OpenRouter key, Kalka suggests Claude Sonnet 5.6, Opus 5.6 and Fable 5.2 in place of the versions before them.

### Fixed

- HTML that is pasted, opened from a file or a link, or brought in from Claude Design keeps the code it was written with, as pages an agent writes do.
- A page that uses components of the library keeps its own code around them.
- An artboard dragged into a page with code becomes part of that code instead of disappearing.
- `kalka import` and the tools `kalka` runs without the app lay a page out from its code. Boxes with no height were 100 px tall and their content overlapped.
- `kalka eval`, `kalka tool call` and `kalka diff apply` write their edits into the code of a page, which showed the old code once saved.
- A section written into an existing page reads every style of that page's code, also after the file was closed and opened again.
- In a page written as HTML, what you change on the canvas always shows: words typed in a list, a color or a size its styles insist on with `!important` or set in a container query, the width of a link. An embedded page or a chart keeps its room, a shadow root is drawn, and a button written alone grows with its words.
- A layer or background blur is as strong as in Figma on the canvas and in the HTML you export, where it was twice as strong: a blur of 8 is `blur(4px)` in CSS. A blur read from CSS keeps its look, so `blur(4px)` gives a layer blur of 8. Files saved by an earlier Kalka, `.fig` and `.kalka`, look the same when you open them: their blurs now say the radius Figma needs for that look.
- An image fill shows on the canvas and in exported HTML when it lies over or under another fill, or behind the layers of a frame, with its opacity, its adjustments and its blend mode. A hidden image fill is no longer drawn, and the fill above it keeps its color.
- An animation, hover or press effect set in the Prototype tab on a layer of a page written as HTML plays in the preview and in the exported page.
- Text that was too pale is easier to read: hidden layers and slots in the light theme, the file counts of Home, deleted layers in the design check, the name of a code block's language, and the message shown while you drag a file over a field.
- A table with a width of its own keeps the widths of its columns once saved as a .fig and opened again.
- Dragging an edge of the selected layer resizes it anywhere along the edge, not only in the middle, where a page in auto layout changed its padding instead. The padding is still dragged from further inside.
- Making a page written as HTML taller no longer makes it narrower when its code counts padding outside its width.
- Draw corner smoothing on the canvas, in Present and in PNG, SVG and HTML exports, as Figma does.
- When an agent changes the zoom, brings layers into view or selects layers, the canvas shows it; before, the agent was told it had worked and nothing moved.
- A web font chosen just after Kalka opens no longer waits for the lists of every font service, and a font still on its way no longer replaces one chosen after it.
- An agent you added that cannot answer says why under its conversation, such as an account out of credit, with a button to try again. The list shows it as stopped instead of ready, and an OpenAI account with nothing left is no longer reported as a rate limit.
- Escape closes the value editor of an auto layout padding or gap right after you double-click it on the canvas; it used to stay open until you clicked in its field.
- Screen readers name the close button of every dialog, tell which line a checkbox belongs to in the assistant's replies, and read the sections of Settings in order.
- Opening a design with no icons no longer asks the Internet for the list of icon sets.
- What is placed freely in a frame with a border stays where it is. In some frames it slid away by itself, and went on sliding in a `.fig` opened again.
- Draw diamond gradients as diamonds on the canvas and in exported HTML, instead of as radial ones.
- What is in a frame with a border is selected, measured and snapped to where it is drawn, no longer off by the width of the border, and a card with one thicker side, such as an accent on its left, keeps it.
- Undoing right after the arrow keys moved a layer undoes that move. It undid the step before it, which could take away the page just drawn.
- With pages drawn from their own HTML: resizing a page or painting a card keeps its other colors, grouped layers stay in their place, and a layer its page lays out stays on its element when the arrow keys push it. A new width for a page is the only thing that changes in its code, a card of a grid moves with the pointer or the arrow keys without the others, and grouping a few cards moves none of them.
- An icon swapped in an instance follows its component again once the swap is undone, and redo swaps it again.
- A reply the connection cut in the middle says Cut off under it, also once the conversation is reopened, and the message names the connection instead of the provider settings.
- A model on your own server, such as Ollama, starts without a key on a computer that has no keyring. Start did nothing there.
- The choice between Ollama, LM Studio and another server fits in the agent's panel.
- Stop, New chat and opening another conversation work at once while a connected agent, such as Claude Code, is still starting. They waited for it, up to half a minute.
- The welcome works with the keyboard alone: Tab goes round its controls instead of stopping at Continue, and no longer wanders into the illustration on the last screen. Long answers show whole.
- An instance copied before its component changed pastes as the component is now. It showed the old one until the file was opened again.
- An instance in a slot whose content was edited keeps following its main component. It stayed as it was until the file was opened again.
- A layer that follows a property of its component pastes into another window. Nothing was pasted.
- A shape starts on the point you press, whatever the width of the window. The canvas began between two pixels beside its panels, which could put the shape one pixel off.
- The copy of a slot is a plain frame instead of a second frame for the same slot, Remove frame and Ungroup leave the layers an instance takes from its component, an edit to a component inside another one reaches the instances of both, and Restore main component keeps the instances that hold the component in a saved `.fig` file.
- A copied component has properties of its own, as in Figma, so an instance of a component pasted into itself or next to a copy keeps what each slot holds in a `.fig` file.
- Restore main component brings back the slots of the component, so what its instances put in them is saved in a `.fig` file. A copy of a slot that was made a component is no longer a second slot.
- Layers placed in a cell of a grid keep their cell in a `.fig` file when the grid is in a component or an instance, and so does an instance placed in a grid.
- What an instance changes inside its component is kept in a `.fig` file for every setting: smallest and largest sizes, layout direction, grid columns and rows, scrolling, prototype links, HTML tag and classes, paragraph spacing and underline details went back to the component's, at any scale.
- What an instance puts in a slot that belongs to a component inside its component is there again when a `.fig` file is opened, files already saved included. An instance made from a component inside a deleted one keeps its layers in a `.fig` file.
- A frame turned into a group in a component becomes one in its instances too, and layers an instance takes from its component can no longer change type, be combined or be flattened there, which left `.fig` files that did not save or open. In a slot they still can.
- Making a component from a slot wraps it, so instances keep what they have in the slot, and a component can no longer be placed in its own copy inside an instance, which a `.fig` file could not hold.
- On a page with a tablet or phone version, a layer added to a component comes once in its instances, instead of twice with a `.fig` file that no longer saves, and instances keep following a component whose slot changes. Grouping layers, wrapping them in auto layout, or moving one from a version to another no longer doubles them, and undo and redo bring every version back as it was.
- What an agent changes on a layer inside an instance stays when the component changes and in a `.fig` file. Agents can no longer ungroup or move out the layers an instance has from its component, which stopped the file from saving, or ungroup a text, which deleted it.
- A duplicated button from inside an instance follows its own component, and an instance can no longer go into another one of the same component once that component is deleted, which stopped the `.fig` file from saving.
- Pointed corners of a stroke follow their miter limit, on the canvas and in SVG and HTML, and the points of a star or the square ends of a slanted line are no longer cut off at the edge of their layer. An open line drawn beside a closed shape in the same vector shows again.
- A layer set to fill its auto layout frame keeps its size once turned: it grew at each layout, without end at a quarter turn.
- Moving, duplicating or adding thousands of layers on one page is many times faster: each one had the editor look through the whole page for tablet and phone versions.
- Publishing a library from a second document no longer starts with the ID of the first.
- A new variable saved into a `.fig` always comes after the variables the file already had, instead of sometimes sharing the place of one.
- Deleting the last layer of a component used inside another component empties it everywhere, and the document can still be saved as `.fig`.
- An instance made from the copy of a component inside another instance shows the component itself, making a component of a layer that belongs to an instance no longer breaks the instance, and Restore main component links every layer again. Each of these left layers that a `.fig` file lost.
- A control you set while presenting, such as a switch, keeps its value when the document is edited elsewhere at the same time.
- An agent that copies, groups or makes a component of a layer inside an instance no longer leaves a document that cannot be saved as `.fig`.
- A file opened on the first launch loads behind the welcome, instead of its loading screen covering part of it.
- A padded frame whose HTML asks for `box-sizing: content-box` keeps its size. It grew by its padding each time the canvas drew it.
- Deleting a page, or everything on it, no longer deletes the shared styles made there from the rest of the document.
- A turned line is measured where it is drawn, so exports no longer leave blank space around it and other layers snap to it.
- A frame set left to right inside a right-to-left one is laid out left to right.
- An instance pasted into another file keeps what its component properties were set to, such as its text, for components made in Kalka.
- Importing HTML without a browser, as the CLI and the MCP server do, reads a `gap` written for rows and columns at once.
- Saving a page with thousands of layers directly on it takes under a second instead of eight.
- A stroke's weight, alignment and dashes, and Clip content, changed inside an instance are kept in .fig files instead of going back to the component's.
- Save works on a document opened from a link in the browser: it downloads a copy, where it did nothing before, and recovery keeps your edits until then.
- Cancelling the browser's Save dialog no longer opens a second box that asks for a name.
- Opening a Kalka folder while it is being saved waits for the save, and a folder whose name ends in `.kalka` saves.
- An autosave that overlaps Save or Save As never puts an older state, or another format, over the newer file, and two saves of a Kalka folder no longer mix.
- A menu taller than the window, such as Object on a laptop, scrolls to its last items instead of running off the screen.
- Publishing a library again right after publishing it remembers which library it is and shows only what changed since, instead of offering everything as new under an ID you could change.
- A rotated line opened from a `.fig` file sits where Figma has it, instead of half its length away.
- A document with a text set to cut what does not fit can be saved as `.fig` again, and a wrapping row keeps its lines spread apart there.
- Detaching an instance keeps the instances inside it linked to their own components, and detaching one inside another detaches both, as in Figma, instead of showing it twice.
- Move to page leaves the layers of an instance in place instead of taking them out of it.
- Dragging a component into another one it uses, in the layers panel, leaves it where it is instead of breaking the updates of instances. Sections stay out of frames there too.
- Undo pressed while a menu is open no longer takes back, without a word, what was typed in a field left earlier, such as a variable's new name.
- Removing a fill or stroke, swapping them, hiding other layers or changing auto layout in an instance is kept when its component changes.
- Duplicating turned frames again after moving the copies repeats the move every time, instead of only sometimes.
- Redoing a group made from separate layers of an auto layout keeps its layers in place, instead of shifting them beside the group.
- Undoing Flatten or Outline stroke puts every layer back in its place in the stack, also when other layers sat between them.
- Taking a page back to before an agent's change leaves alone the layers moved to another page since, instead of listing them on both.
- Undo takes back a link, an underline style or a font feature given to part of a text, also when nothing else in the text changed.
- Undoing an edit of a text on a path gives it back the lettering it had.
- Pasting layers with several styles into another document brings all of them, instead of keeping only the last.
- Pasting from Figma, or from Kalka in another window, works when a layer uses a style or a variable mode that is not in the copy, instead of pasting nothing. The layer keeps its look.
- Duplicating a layer in a slot is one undo step.
- An instance inside another instance keeps the color, visibility and other edits you gave it when the outer component changes, and a layer you locked or renamed in an instance stays so.
- An instance follows its component again once detaching it is undone.
- Closing a large file soon after opening it frees its memory at once instead of minutes later.
- Copying an instance that sits inside another instance, such as a button in a card, works instead of failing without a word, and the copy follows the button's own component.
- Undoing the deletion of a variable or a collection links it again to every layer that used it, instead of bringing back the variable alone.
- Instances follow the variables their component uses again after one of its variables is deleted, or after Create tweaks is undone.
- A large document in S3 storage opens over a slow connection: its download is no longer cut off after 20 seconds.
- Publishing a library no longer fails when a component uses a variant, or another component, that was never given a library key.
- One library missing on this device no longer hides the assets and updates of a document's other libraries.
- Shared libraries can be published and used when this device has no room left to keep a copy of them. Publishing used to say it failed although it had worked.
- A shared library is checked before it is published, so that one nobody could open, for example a too large one, is refused right away.
- The library updates list, with all pages shown, leaves out instances inside the document's hidden copies of library components.
- Switching documents quickly no longer leaves the assets panel with the other document's libraries.
- Publishing a component for the first time no longer takes along another library's component that has the same key.
- A component added to a file since its library was last published can be published too, instead of stopping the publication.
- Publishing after duplicating a frame, a page or a component set gives the copied components their own library keys. They kept the originals', and a shared library with two components under one key could no longer be opened.
- Instances of a component set's variants are offered their library updates again, and Update moves them to the same variant of the new version.
- Deleting the last layer inside a component's frame removes it from every instance, instead of leaving it there for good.
- Undo after Add auto layout puts the layers back where they were, instead of leaving them lined up.
- Undoing everything and redoing it brings frames back with each of their layers once, not listed twice or missing.
- Recovery still keeps your draft when it cannot be written as a `.fig`: it keeps a `.kalka` copy instead of nothing.
- A shape that an SVG turns, mirrors or stretches has an outline that follows it, also when the style sheet of the page does it, in place of a straight box around it. The gradients of the SVGs in a page show in the Design panel for shapes, strokes and text, and changing one there rewrites its own code. An exported gradient no longer has the transparency of its colors twice.
- An SVG whose clip or copies refer to themselves imports instead of failing or drawing shapes twice, and one that asks for a billion copies no longer freezes Kalka.
- Importing an SVG keeps a gradient that takes its colors from another one, instead of turning it black, and no longer draws the hidden shapes of its patterns, markers and symbols, or the text of a clip.
- Converting a document to another color space keeps the opacity of its fills and strokes, and converts gradients on part of a text too.
- Arrow keys pressed right after selecting another layer move it in a step that Undo takes back.
- HTML an agent writes keeps the colors its `:root` variables name, its page background and its SVG symbols: buttons, footers and drawings no longer turn blank or black once the page is written. `@media` rules and viewport units read the width of the screen being written, instead of the editor window.
- Redoing a drawn frame or section, or Wrap in auto layout, brings its layers back once each, instead of doubled or missing.
- Undoing the removal of a variable collection shows the mode the document was showing, such as Dark, instead of the default one.
- Variables: Rename and New group… in a row's menu leave the field ready to type in, a mode can go from a ready-made condition to Custom CSS, and changing a number's unit updates the number shown beside it.
- Renaming a style in Local styles, from its menu or with a double click, always leaves its name selected and ready to type over, instead of only the first time.
- Undoing a path drawn with the pen, then redoing it, brings back the path with its points, fill and stroke, instead of an empty layer.
- SVG exports keep all of a text styled in places: the characters outside its styled parts are no longer lost, and no space appears where two styles meet.
- Agents keep their MCP server when two Kalka apps are open and the one that started it is closed: the other starts its own within a few seconds, instead of showing Stopped until it is restarted.
- Importing design tokens reads Tokens Studio themes kept in their own `$themes.json`, with the token sets in files beside it.
- The font picker's search field speaks the language of the interface instead of always English.
- Undoing a move out of a frame, or a section taking in the layers under it, puts each layer back at its place among the others, instead of in front of them all.
- In the desktop app, Variables… and Insert Icon… in the system menu bar open their panels; before, they did nothing.
- Escape in the toolbar's zoom field puts the zoom back instead of applying what you typed.
- Opening a vector's points no longer removes the colors given to parts of its shape.
- A layer dragged in the layers panel fades while it moves, and the selected row keeps the right tint after a layer is opened, closed or moved.
- The desktop Software Update window opens on its own background instead of blank white.
- A Video action can be set back to This layer after another video was chosen; before, that choice was ignored.
- Image exports: a stroke with an odd number of dash lengths, such as 4, 2, 4, exports instead of failing; the shadow and the underline of text filled with a gradient or an image take the right color, and a dashed stroke no longer leaves its dashes on the next section or boolean shape.
- Text in title case downloads the small letters of its web font too, instead of drawing them in a fallback font.
- Fields that open to be typed in take the keyboard every time: a link or a document added in the Project panel, and the dialogs for a text link, a theme, Offset path, Simplify and the font catalogue, which gave it to their Close button.
- When an agent that runs on your computer stops by itself in the middle of a reply, or while it starts, the chat says so, keeps what the agent wrote and offers Retry, instead of staying on Working. A permission question it left open closes with it.
- In a split view, the active canvas shows its own zoom in its header, instead of the one it had when it was split.
- In the desktop app, pasting after copying layers brings the layers even when they also read as SVG code, and still works while another app keeps the clipboard busy.
- Closing one canvas of a split view leaves the sizes of the others around it as you dragged them.
- A text's line height stays as set in a `.fig` file: Auto no longer becomes a fixed height, and a line of two sizes no longer grows when the file is opened.
- A screen is marked as finished once the agent is really done. The mark came up after 20 seconds of silence, while an agent such as Codex was still writing the rest.
- Opus 5.6 and Sonnet 5.6, used with your own key, answer when thinking is off: they always think, so they now think as little as they can instead of refusing the message.

### Performance

- The Mac app is a much smaller download and takes less room on disk. A first dictation on a Mac without a speech model of its own now downloads Whisper for the app's built-in engine, which runs it natively.
- Artboards fill in faster while a large page opens: the browser is asked once for each layer whether it is turned, no longer once for every layer inside it.
- A `.fig` file full of instances opens faster: a file of 8,000 instances in about 3.5 seconds instead of 5, a large design kit in about a fifth less time.
- A `.fig` file of hundreds of pages opens much faster: loading a page no longer copies every other page of the document, so 400 pages load in about 3 seconds instead of 14.
- The variables page answers about four times faster in a large collection: with 1,000 variables, selecting one or changing a value takes about 0.1 s instead of 0.4 s.
- Comparing versions, reviewing a branch and saving a Kalka folder look for changed layers about four times faster on a 20,000-layer document, and a page with thousands of top-level layers no longer slows the comparison down.
- Opening or closing a layer in the layers panel answers about four times faster on a page of 20,000 layers.
- The home screen is ready sooner at launch: its code loads as two files instead of about 250.
- The desktop canvas draws artboard previews on the GPU, with no pixel copied back, so zooming and scrolling a large document redraws faster; it falls back to the CPU where WebGL is unavailable.
- Opening and saving a Kalka folder is faster: its pages are parsed by the Rust engine, so a 20,000-layer document opens in about a third of the time and saves in about two thirds.
- Hovering, clicking and dropping on the canvas of a large document find the layer under the pointer in an index of where layers sit instead of looking through the whole page: on a page of thousands of nested layers, such as a component library, a hover takes about a tenth of a millisecond instead of up to 20.
- Publishing a component library, and finding what changed since it was last published, takes about half the time on large files.
- The design check slows large documents less: after an edit on a page of 25,000 layers it takes about 8 milliseconds instead of about 80, and it now also follows an edited heading back to the label above it.

## 0.2.5 — 2026-12-22

### Fixed

- An artboard at rest is sharp at every zoom on a Retina screen: one with an emoji or a character its fonts lack was shown as a small stretched picture around 100 %. Artboards are also drawn again when the window moves to a screen of another density.
- Deleting the last layer of a component that another component shows no longer stops the document from being saved as `.fig`. A frame or a component emptied of its layers is empty in its instances too.
- An agent can no longer group, ungroup, flatten or move out layers that an instance takes from its component, which left a document that could not be saved as `.fig`. A copy of one goes on the page and follows its component, and so do instances in a slot with content of its own.
- On a page with a tablet or phone version, grouping layers, wrapping them in auto layout, or moving one from a version to another no longer doubles them, and undo and redo bring every version back as it was. What you change in an instance stays on the narrower versions too: they went back to the component's when it changed, or once a `.fig` file was opened again.
- Edit a component while a `.fig` file is still loading its other pages: those pages open and the document saves, even when a layer their instances changed was deleted or moved. Before, such a page stayed closed and saving failed. A small edit no longer shifts layers on the pages loaded after it.
- An instance inside another, such as a button in a card, keeps the color, visibility and other edits you gave it when the card's component changes.
- Detaching an instance keeps the ones inside it linked to their components, and undoing it links it to its component again.
- A menu, list or popover taller than the window scrolls instead of being cut at the edge, so its last entries can be reached on a small or scaled screen.

## 0.2.4 — 2026-12-22

### Fixed

- On a page with a tablet or phone version, a layer added to a component comes once in its instances, instead of twice with a `.fig` file that no longer saves. What you put in a slot there saves too, and swapping an instance on the phone leaves the wide page's as it is.
- A document with a text an agent set to cut what does not fit (`TRUNCATE`) can be saved as `.fig`, instead of the whole save failing.
- On macOS, a copy of Kalka kept outside the startup disk, such as on an external drive, offers the new version as a download instead of replacing itself: when macOS refused to write the new version there, the old one was already gone.
- What an agent creates directly in a slot of an instance, with `create_instance`, `write_html`, `render`, `import_svg` or `insert_icon`, is kept in a `.fig` file: it was gone after reopening, or stopped the file from being saved. The rest of an instance refuses new layers, with a message that says where they can go.
- Dictation uses the speech model built into macOS 26 again: the app was packaged without the tool that reaches it, and fell back to another model without a word.
- A text, a font size or a style an agent changes in an instance with `update_node`, `update_styles`, `batch_update` or `set_font_range` stays: it went back to the component's when the component changed, or once a `.fig` file was opened again.

## 0.2.3 — 2026-12-22

### Fixed

- A `.fig` file saves again after you delete a component that holds an instance of a component with another inside it. After you delete a component and detach one of its instances, the other instances keep every layer.
- A `.fig` file saves again after you delete a component with a slot that only some instances filled. An instance pasted together with some layers of its component goes on following it, so the file opens again.
- A Kalka folder that git or another app changes while it is open is read again, or, with unsaved edits, kept until you save over it or reload: the next autosave replaced those changes without a word.
- An instance that holds another one, or whose component was deleted, copies and pastes into another window and Figma.
- What an instance puts in a slot is kept in a `.fig` file when the slot is in a component drawn inside the instance's component, and a slot can no longer be made in an instance's copy of such a component, which stopped the file from saving.
- A `.fig` file saves again after you move several layers out of a component, then delete it, and an instance keeps its layers when its component was deleted along with one inside it.
- Screens an agent draws together keep the places it gives them on a page that already has some, instead of landing on top of each other, and pages that several agents draw at the same moment go side by side.
- Agents size a design's columns right the first time: their HTML counts padding and borders inside a width and leaves out the browser's margins on headings, so they no longer resize what they just drew.
- When `batch_update` refuses a sizing, it names the layer and changes nothing.

## 0.2.2 — 2026-12-22

### Changed

- Agents design a screen in far fewer steps and tokens, in the app and from any MCP client. What an agent reads before drawing is seven times shorter and comes with the state of the document, `get_screenshot` returns the lint and the layers with the picture, results are compact, and the longer guides are read by topic with `get_design_guide` when the work needs one.
- `write_html` names layers from `data-kalka-name`, and `replace_id` also takes the name of an empty placeholder, so an agent sends a frame and all its sections in one go.
- Tablet and phone versions are added on their own only once you turn them on in Settings › Preferences: an agent asked for one screen now leaves one screen.
- In an agent's questions, answers sit in slightly rounded boxes, and the Recommended tag moves to the box's top corner, so a long answer uses the full width.

### Fixed

- A PNG or JPG exported at 2x or more in the desktop app always fills the image, instead of sometimes coming out small in the corner of an empty one.
- A `.fig` file with a slot inside another slot, or a component inside a component in a slot, opens again.
- What an instance inside another one has in its slot is kept in `.fig` files, and a document whose component with a slot was deleted can be saved as `.fig` again.
- A `.fig` file saved with a component inside an instance's slot opens again, and such a component no longer stops the file from being saved.
- An autosave that overlaps Save or Save As never puts an older state, or another format, over the newer file, and opening a Kalka folder while it is being saved waits for the save.
- `@media` rules and viewport units in HTML an agent writes read the width of the screen being written, instead of the editor window. A page of one element keeps the background its `body` paints, and an SVG symbol takes the color of the icon that uses it instead of turning black.
- Publishing a library a second time in the same session shows its ID as already set and only what changed since, and publishing another document no longer starts with the ID of the first.
- Pages and HTML brought in with a recent Chrome keep what they align to the bottom or the right.
- A round button or picture that takes its size from its content or its parent stays round when an agent writes it with `border-radius: 50%`, instead of becoming a rounded square.
- A section an agent writes after its CSS classes keeps what they said: circles stay round, a border on one side stays on that side, and a corner radius set on the layer itself wins over its class.
- A section an agent writes into a frame takes the frame's text color and font, and a layer set to fill the frame fills it, as if it were nested in the frame's own HTML.
- A centered label in a pill or a button stays centered when an agent writes it with a line height, a chevron keeps its two sides when its border width is set apart, and shapes painted in the text color keep that color in later sections.
- HTML an agent writes looks on the canvas as it does in a browser in many more cases: colors, borders and sizes set with CSS variables, check marks, lines and dots drawn with `::before` and `::after`, the most specific rule winning over a later one, `width: 100%` inside a padded box, and boxes whose width leaves padding out.
- The first text written in a font is measured in that font, so a title no longer wraps or sits off center the first time.
- A section an agent writes into a page follows the page's own stylesheet and takes the width it has there. The page grows with its sections, sections written without a height no longer land on one another, and one pinned to the bottom stays there.
- The bullets and numbers of a list, a checkbox or radio button, and the background and lines of table rows show on the canvas when an agent writes them or a page is imported.
- Two pages of a document that use the same class name for different things no longer mix their styles when an agent writes the second.
- A page an agent writes without saying where goes beside the ones already there, instead of on top of them.
- A picture of the design, exported or looked at by an agent, always shows it as it is: on a large page or a busy computer it could come out at the wrong scale, cut off, or without its text.
- A skewed layer keeps its width instead of growing each time the page is laid out, a rotated layer no longer pushes its neighbors away, and a layer pinned to the right or bottom of a frame with a border sits where it should.
- The design check no longer reports readable text on a gradient button or a translucent panel as low contrast: it measures the colors as they are drawn, and leaves out gradients and pictures.
- Text an agent writes in Apple's system font (`"SF Pro Text", -apple-system`) keeps that look on the canvas instead of turning into a serif.
- When Kalka stops loading in the browser, as when one of its files never arrives, the opening screen says so after about 12 seconds and offers to reload, instead of staying blue without a word.
- Turned lines and shapes placed freely in an auto layout stay where they are: they slid by a fraction of a pixel each time the canvas drew them, several pixels after a few zooms.
- A document saves again when a text or a name holds an invisible null character, when a layer's CSS holds a value such as `color: blur(3px)`, and when a page has a very long name or one Windows keeps for itself, such as "Con".
- A layer flipped vertically stays flipped, and in place, once saved as `.fig` or copied to Figma.
- The message about fonts not saved with a document stays small however many there are: past four, their names fold into a list that scrolls. Not now closes it even while fonts download, and it stays closed when you switch to the full-screen canvas.
- Your avatar and your collaborators' in the top bar line up with the icons and Share beside them, instead of sitting about 3 px too high.
- Headings, paragraphs, lists and other layers with an HTML tag sit in Present and Preview exactly where the canvas has them, instead of being pushed down by the browser's own margins until texts overlapped.
- A document whose component was deleted saves as a `.fig` file again, and its instances keep their layers when the file is opened.

## 0.2.1 — 2026-12-21

### Added

- When an agent finishes a desktop screen, Kalka adds its tablet and phone versions beside it, with smaller type and padding, a phone navigation that keeps its logo and button, and cards stacked into a column; when it finishes several screens, the buttons and links that name another screen (in English, French, German, Spanish, Italian or Russian) and the logos lead there, and the first screen starts a flow. One notification offers Undo and the flow map; both can be turned off in Settings › Preferences.
- The Prototype tab, with nothing selected, links the page's screens in one click, opens a flow map of its screens by clicks from the start with where each button leads, and exports the prototype as one HTML file that plays offline in any browser, on the phone or tablet version that fits the window. A phone version in a preview now follows links to the phone version of the next screen.
- Ten more live shaders for frames and shapes, from Paper Shaders: Swirl, Noise bands, Metaballs, Light rays, Smoke ring, Glowing border, Neural noise, Waves, Spiral and Dithering, each with its own settings and starting in Kalka's colors. In the presets that draw on a background, the first color is the background.
- Change the icon set of a whole page or selection in one step: the Icons section lists the sets in use and switches every icon to Lucide, Phosphor, Tabler or any other Iconify set, keeping each icon's size, place and color. Icons with no counterpart stay as they were and are counted, and Undo brings every icon back.
- Switch themes in one click: with nothing selected the Theme section shows a theme on the whole file, and with a frame selected it sets the frame's own theme or gives it back the file's. Create theme adds a theme from the file's named colors, with Make it dark to start from their mirrored lightness; in a file without one it starts a Theme collection from a few named colors, with a dark theme made from them.
- Brief: record a walkthrough from the toolbar. Talk while you click layers; each thing you say is kept with the layers shown at that moment, you fix the transcript in a review card, and the agent gets the brief moment by moment.
- Automations when a frame is marked ready: ad sizes, translations, a brand check or your own instruction. Set them up from the frame's right-click menu or the Code panel; the agent makes them as drafts beside the frame and never touches the frame itself; without an AI provider, Kalka opens the chat to connect one instead.
- Client links can follow the file: turn on "Follow the file" and every change is sent to the link, and the open page updates by itself. Copy an embed code or embed link to put the prototype in Notion, a site or a doc.
- Arrange the editor around the canvas: drag the toolbar by its grip to any edge of the canvas, where it stands vertical on the sides, and make each side panel docked, a floating card you move and resize, or hidden, from the Layout menu in the top bar. **View › Full-screen canvas** (Ctrl+Shift+\\ or ⌘⇧\\) puts the canvas edge to edge with the editor in islands over it: the rail on the left opens its panel as a card, the properties open while something is selected, and a pin keeps them open. The layout is remembered across documents and windows.
- Ask the agent right under the selection: /, Ask AI in the toolbar or Ask the agent about this in the context menu opens a field just below the selected layers, with the model that answers and the microphone. Enter sends the request about those layers without leaving the canvas, where the agent's work shows as it lands; Continue in the chat takes the draft to the conversation. With nothing selected, / still opens the chat.
- Dictating in that field shows a live wave of your voice, a timer and a green edge while it listens.
- A design started with + or New design opens on a field that asks what to make: one sentence starts it with the agent, and Start from an empty canvas or Escape puts it away. On the first design, it waits for the tour to end.
- When an agent finishes, each screen it wrote carries a tag in its color, such as "Fern finished", until you select the screen or click the tag. Beside the agent button, a pill shows what waits on you (questions to answer and finished screens to review) and opens on a list that goes to each one.
- Agents can recommend one of the answers they offer when they ask you something: it comes first, marked Recommended, so agreeing takes one click. `ask_user` takes a `recommended` option.
- Kalka Server links a file to a folder of a GitHub repository: it commits the file as a Kalka folder after Kalka saves it, sending only what changed, and takes back what people push to that folder through a webhook or Pull, as a version Kalka applies. Set a GitHub token under Server › GitHub, then link a file from its menu on the Files page.
- The CLI is published on npm as `kalka` (`npx kalka`, `npm install -g kalka`), one package that runs on Node 20 or later. `--write` and `--output` on `eval`, `tool` and `diff apply` save a Kalka folder in place, or a `.kalka` file, instead of always writing a `.fig`.

### Changed

- Agents build a new page section by section: the frame with a placeholder per section first, then each section, so the page grows on the canvas instead of appearing at once after a minute. Claude Code, Codex and Gemini in the chat write their HTML in their reply, and the canvas draws it as it streams, as with the built-in agent. A connected agent also starts as the chat opens, so the first message no longer waits about half a minute for it.
- `batch_update` takes CSS `styles` for each layer, so an agent fixes many layers in one call.
- A Kalka folder keeps what Kalka does not edit: scripts, styles, links and meta tags, comments, custom elements, templates and SVG drawn by hand, in a page's head or among its layers, are written back as they were, in their place, instead of being dropped when the folder opens. They do not show on the canvas.
- Saving a Kalka folder leaves alone what did not change: a page whose layers are as the folder had them keeps its file byte for byte, with the comments, spacing and elements written by hand, and so do `styles.css`, the tokens and `project.json`. A file already as saved is not written again, so Git shows only what the save changed. The desktop app and `kalka convert -f folder` into an existing folder both do this.

### Fixed

- Text set in a system font stack (`-apple-system, BlinkMacSystemFont, …` or `system-ui`) draws in the system font instead of a serif, and no longer reports its faces as unavailable or substituted.
- A right click on the name above a frame, a section or a component selects it and opens its menu, as a left click selects it, instead of a menu for nothing selected.
- Shortcuts follow the keyboard layout: on AZERTY, QWERTZ or Dvorak, Ctrl+Z (⌘Z) undoes with the key marked Z, and keys marked with a sign run the shortcut for that sign, so the QWERTZ minus zooms out without opening the shortcuts panel, and / asks the agent on AZERTY and QWERTZ, where it is typed with Shift. Layouts without Latin letters, such as Cyrillic, keep the US key positions, and signs typed with AltGr run no shortcut.
- Number fields, export scales and number variables accept a decimal comma: 12,5 is 12.5.
- A Video action can be set back to This layer after another video was chosen; before, that choice was ignored.
- Image exports: a stroke with an odd number of dash lengths, such as 4, 2, 4, exports instead of failing; the shadow and the underline of text filled with a gradient or an image take the right color, and a dashed stroke no longer leaves its dashes on the next section or boolean shape.
- Text in title case downloads the small letters of its web font too, instead of drawing them in a fallback font.

### Performance

- Comparing versions, reviewing a branch and saving a Kalka folder look for changed layers about four times faster on a 20,000-layer document, and a page with thousands of top-level layers no longer slows the comparison down.
- Opening or closing a layer in the layers panel answers about four times faster on a page of 20,000 layers.
- The home screen is ready sooner at launch: its code loads as two files instead of about 250.
- The desktop canvas draws artboard previews on the GPU, with no pixel copied back, so zooming and scrolling a large document redraws faster; it falls back to the CPU where WebGL is unavailable.
- Opening and saving a Kalka folder is faster: its pages are parsed by the Rust engine, so a 20,000-layer document opens in about a third of the time and saves in about two thirds.
- Saving and opening large `.fig` files is faster: writing the records of an 87,000-layer file takes about 1 second instead of 9, and reading them about 30% less time.
- Hovering, clicking and dropping on the canvas of a large document find the layer under the pointer in an index of where layers sit instead of looking through the whole page: on a page of thousands of nested layers, such as a component library, a hover takes about a tenth of a millisecond instead of up to 20.
- Publishing a component library, and finding what changed since it was last published, takes about half the time on large files.
- The design check slows large documents less: after an edit on a page of 25,000 layers it takes about 8 milliseconds instead of about 80, and it now also follows an edited heading back to the label above it.

## 0.2.0 — 2026-12-18

### Breaking changes

- The canvas is drawn only as DOM: the CanvasKit renderer no longer draws on screen. `@kalka/vue` drops `CanvasRoot`, `CanvasSurface`, `useCanvas`, `useCanvasContext`, `useTextEdit` and `supportsWideGamutPresentation`; draw a page with `useDomScene` and its editor feedback with `useSVGOverlay`. `@kalka/core` drops `RenderProfiler` and the frame profiling classes, and `SkiaRenderer` keeps only what raster exports, thumbnails, previews and boolean geometry use: `render`, `renderFromEditorState`, the overlay drawers and label hit tests are gone.

### Added

- Make a design system from a site opened by its link: the notification after the import, or right-click on the imported artboard, adds a System page with its colors, text sizes, fonts, spacing, corner radii and shadows as variables and styles, and its buttons, fields and cards as components. The imported layers use them, Undo removes everything in one step, and a second notification adds the system to the project rules for agents.
- The design check compares spacing, text sizes and corner radii with the document's design system and offers to use the nearest variable in one click. It also finds copies of a component that are not instances and replaces them, keeping their text.
- Right-click a list, a card or a screen and choose Fill with examples to replace its placeholder text with names, prices, ratings, dates, reviews and descriptions that read like a real product, in the design's language. Hard cases tries very long names, 999+ counts and zero ratings, Empty list keeps one item, From the brief asks the AI chat, and Your own data… takes pasted CSV or JSON, a file or an API address (with an optional Authorization header), matches columns to texts by name and content, and adds or hides items so each row gets one. One Undo restores the text.
- In a preview, View as shows the screens as a new user (empty lists), a loaded user, in dark mode when the file has a dark variable mode, or on a phone, where the screen narrows its paddings and wraps its text, without changing the file. It is offered on any page with a frame, flow or not, and presents the selected or first screen.
- The Prototype tab has an Animation section for the selection: Appear, Slide in from any side, Zoom, Blur in, Turn in, Cascade, Infinite scroll and Parallax, previewed on hover, tuned with Duration, Delay, Distance, Bounce (a spring) and Smoothness, replayed on the canvas, and exported as plain CSS keyframes in HTML, code and `.kalka` files. A Hover and press section makes a layer grow, lift or brighten under the pointer and push in when clicked, in the preview and on exported pages.
- Watch HTML and CSS take shape on the canvas as the built-in chat streams a design, in the fonts and browser styles it will keep. The draft stays local and becomes editable in a single undo step when the call completes.
- Share a page with a client through a public link: turn on **Share › Public link** in a file on Kalka Cloud or a Kalka server, and the client opens the prototype in any browser without an account, clicks through its screens, tries the settings you share, and pins comments anywhere. Shared settings can be sliders (with a colour-wheel track for hues), colour swatches, switches or lists of choices. Their comments reach the Comments panel with a **Client** label, ready to hand to an agent. Turning the link off ends it; turning it on again gives a new address.
- **Share › Prepare for developers** gathers what a developer needs about the page: its screens, the components and states they use, where each click goes, and the project's decisions, as a Handoff page with every screen exported as HTML. Write it next to the design, download it as a `.zip`, or, for a design in a Git repository, send it on a new branch after seeing how many files and lines it changes, and open the pull request.
- While an agent works, a strip over the chat's field shows what it is on, how long it has run, its tokens, and the page's sections as a bar that fills, opening on a checklist with ✓ for each section built and an estimate of the time left. A finished reply keeps its duration and tokens beside its actions; tokens show for built-in AI and for ACP agents that report them, counting what the model read for the first time and wrote, not the conversation it reads again from its prompt cache at every step.
- On the desktop app, an agent's progress shows outside the window too: a bar on the Dock or taskbar icon, a star in the menu bar or notification area with the clock and a menu to show Kalka or stop the reply, and, on request, a small floating window that stays over other apps.
- A time limit for replies in the chat's gear and in Settings › Chat: stop after 2 minutes, 10 minutes, or never (the default). It applies to the main chat and each named agent; time spent answering the agent's questions does not count; a reply it stops says so and offers Continue.
- Dictate a message: the microphone in the chat's field, or Space held in an empty field, writes what you say into the field, never sending it by itself. It needs no account and what you say never leaves the computer: Chrome and Safari transcribe on the device when they can; the desktop app uses the speech model built into macOS 26, or a Whisper model another dictation app already downloaded (MacWhisper, VoiceInk, Buzz, Handy, OpenWhispr); otherwise Kalka's own Whisper model does, downloaded once with its progress in the field. An OpenAI connection is only a fallback.
- A new welcome: a few short steps (your name, what you do and your team, how you heard of Kalka, your agents, and on the desktop app your voice), then a screen that says all is set. Beside them, a corner of Kalka plays each step with its real components: Pebble writes the Learn the basics demo section by section, your cursor carries your name, your team's avatars and cursors join, an edit asked in the chat lands on the canvas, several agents build in parallel in their tabs, and the camera follows what is happening. The voice step looks for a speech model already on the computer and offers three to download picked for your language and precision (Parakeet for European languages, Whisper large-v3 turbo, small or base); the download goes on in the background and dictation uses it once done. In the browser the chat dictates on its own, so there is no voice step.
- Get a review from the chat once an agent has made a design: a second agent, on the Review model when one is set, critiques it without editing and pins numbered notes on the canvas with a score out of 10. Each note offers Fix, which hands it to the chat's agent, or Ignore, and Fix all takes the rest; both go to the project's decision journal and can be undone.
- Compare in the toolbar shows two frames at the same width side by side, overlaid with a transparency slider, or with the areas that differ outlined. It starts with the project's reference when there is one, and with nothing selected it opens on the page's first frame, such as version A of a set.
- The Project panel shows what Kalka knows about a project and lets you change it: a brief (for whom, the problem, the goal) the agent can help fill in, one-line rules, a journal of decisions with what was kept, what was set aside and why, and references (images dropped in, links, and sites opened by their link). It is saved in the document, in the browser as on the desktop, every agent reads it at the start of a conversation, and a line above the chat says what Kalka knows. Agents read and add to it with `get_project_memory` and `update_project_memory`.
- A component's Design tab has a How to use it section (when to use it, what to avoid, accessibility) that agents read before they use it.
- Tweaks restyle a whole screen with a few sliders: select an artboard and choose Create tweaks in the Design tab to get sliders for Spacing, Corners, Headings, Text size, Contrast, Shadow and Accent, color swatches, a Dark mode switch and a Font list, each bound to the screen's own variables so the canvas follows as you drag and exports keep the values. Save positions as presets, mark one to share with a client, hide tweaks you don't need, and undo any change in one step.
- Ask the chat for 2 or 3 versions of a design with the new versions pill beside the agent picker, or right-click a layer and choose Make 3 versions of this. Each version is written on its own artboard, side by side and in a different direction (classic, bold, minimal), in parallel when the Design model is connected directly and one after the other with Claude Code or Codex. A bar under them keeps one in a click, setting the others and the old screen aside on a Set-aside versions page and noting the choice in the project's decisions, keeps them all, or mixes picked versions into a new one; Undo brings the choice back. The choice is saved with the document, so it is still offered after reopening it or recovering it from a crash, and closing the bar when the agent wrote nothing takes the empty artboards away.
- Make a screen's states (empty, loading, error, long text) from its context menu or the versions pill: each is written on a copy of the screen beside it.

### Changed

- An agent's page shows as a still dashed outline beside the designs until its first layer lands, with no animated placeholder bars, cursor or "next section" outline under the page while it builds, fills or checks it.
- Notifications arrive one at a time at the top center of the canvas, above the font notices, then wait in a bell left of Share. The bell shows how many are unread and lists them newest first, with the offers still open, such as Make design system, as buttons. An offer has a heading, a filled button for its main action and a close button, and stays fifteen seconds while not hovered.
- Settings no longer offer Progressive rendering, the View menu no longer has Profiler, and the `?renderer=skia`, `tiled` and `retained` addresses open the DOM canvas: all three only applied to the CanvasKit canvas, which is gone.
- Pop-ups, menus, dialogs and the bottom toolbar cast a smaller, softer shadow in both themes.
- The Mac app is signed with Pixelers' Apple Developer ID and notarized by Apple, so it opens with a double-click, without a trip to Privacy & Security. Copies of 0.2.0-rc.4 and earlier cannot update themselves to it and need to download it once from kalka.design; from then on releases update in place.
- Home and Settings drop the night sky for the editor's neutral grey in both themes, Home's text reads in the light theme, and switched-on buttons such as Follow agents show a grey background instead of a blue border.
- Several agents working at once each show in their own color, with one name tag each on the canvas, and the chat's banner folds the others into a chip that lists what each is doing and follows one on click.
- A draft's recovery snapshot waits longer in a large document: the next one comes after twenty times what the last took to build, a minute for a hundred thousand layers, instead of every ten seconds while edits keep coming. A document that builds in under half a second is snapshot as often as before.
- Agent edits fade in without blur. Even for deeply nested layers, the animation lasts under half a second including up to 100 ms of queueing.
- The welcome's opening film is new, rendered in 3D: night turns to day over the pixel sky, with twinkling stars and a shooting star, while Kalka's agent cursor draws the mark in space, dragging out its stem and pulling the rest closed with the pen, before the mark rises into a solid block and the camera dives through it as before.
- The welcome is silent after its opening film: the ticks as layers land and the notes on each step and pick are gone, and so is the guide's sound switch. The film keeps its own sound.

### Fixed

- Typing in the text of an imported page no longer shows the site's own focus outline around it.
- A page saved as `.fig` keeps the design style its agent chose, so `read_style` reads it back after the document is reopened.
- Unsaved work is offered back after a reload or crash a second after the last edit, where the last three seconds of edits were lost.
- The design check no longer asks for a shared style on a layer whose shadow already uses an effect style.
- Quitting or reloading during the welcome no longer offers to recover the welcome document on the next launch.
- HTML written onto a page as several sibling elements, such as a nav and sections, becomes one Page frame laid out like the page's body, with its `body` styles, instead of a stack of overlapping layers.
- The packaged desktop app stops offering agents the two script tools its content policy blocks. Design JSX remains available.
- Chat counts successful agent calls with an empty error field correctly and shows the reason for failed calls when the agent supplies it.
- On the Mac, typing a letter such as I in the agent chat, a text field or a text layer no longer also runs that key's menu command.
- Codex in the AI chat reaches Kalka's own tools even when its Codex already has the hosted Kalka connector under the name `kalka`.
- A presented prototype paints fills bound to a colour variable, such as a dark button that showed only its light text.
- Starting or leaving a preview keeps the frames where they were on screen instead of shifting them by the width of the hidden panels.
- Zooming in on an artboard you left no longer shows it blurred until the zoom stops: past what its picture holds, it switches to the page itself during the zoom.

### Performance

- Codex and Claude Code in the AI chat run Kalka's own tools without asking before each change to the design: with Codex's Auto-review on, that review took about a third of the time a page took. Every change stays in Kalka's undo history.
- The editor waits until it displays Markdown to load the parser and code highlighter.
- The local MCP server loads the tool catalog when a client connects or Settings requests it.
- Reading a selection, searching for layers and writing HTML no longer start the raster engine just to run the tool.
- The canvas limits the images it keeps between draws and releases idle preview workers after a minute.
- An opened `.fig` file stops holding its reader in memory once every page is loaded or the document is edited: a 20 MB file now keeps 24 MB in the background instead of 155 MB.
- Zooming out over a document of photos no longer copies each embedded image again for every artboard pictured: on a 20 MB `.fig`, the page allocates about 1 GB during the zoom instead of 5 GB, and its memory peaks at 1.5 GB instead of 2.6 GB (Mac mini M4).
- In the desktop app, the hidden windows that read an artboard's layout no longer paint it: during a zoom out over a 20 MB `.fig`, the graphics process peaks at about 350 MB instead of 1.7 GB, and the whole app at 3 GB instead of 4.1 GB (Mac mini M4).
- An agent's or MCP client's edit costs what it writes, not the size of the page: `write_html` of a 1,333-layer screen into a document of 100,000 layers takes 0.2 s instead of 1.5 s, and building 77 such screens takes 25 s instead of 100 s (Mac mini M4). Undo records only the artboards an edit touches, the layers panel lists only those again, fonts are checked for what was written, and HTML becomes layers without the copies it made on the way.
- Agents design a page in a few large steps: they write it in one or two calls, ask only what the request leaves open, and check it once it is written instead of after each section, so a page takes far fewer round trips.
- The desktop app is smaller: it ships only the Chromium languages Kalka is translated into, only the code grammars the chat highlights, and on the Mac no longer carries the software GPU fallback.
- The desktop app keeps the code it compiled, so launches after the first parse less.
- In the desktop app, typing in a text layer no longer captures the artboard's preview again at every key: it is taken once the edit ends. Typing in an artboard of 1,500 layers drops no frames instead of one in thirteen, and lays out only the text being typed (Mac mini M4).

## 0.2.0-rc.4 — 2026-12-11

### Added

- The editor's toolbar has an Ask AI button, a quiet chip that shows its / key, that asks the agent about the selection, the same as pressing /.
- Home's sidebar folds to its icons and back, with each place named in a tooltip, and remembers the choice; the Kalka server's console sidebar folds the same way, and its signed-in pages share the app's calm sky and corner radii.

### Changed

- Frame names are hidden below 10 % zoom, where names cut to a few letters lay over the frames of the row above; a name not shown is no longer a click target.
- Open from a URL opens a web page as a browser shows it, after its scripts have built it, the way Kalka Snapshot copies a page: the page loads at 1440 px wide, scrolled through so what loads on sight is there, and its body comes in with the styles the browser computed, its fonts and pictures, and its WebGL canvases as pictures. The desktop app loads the page in a hidden window of its own that shares no cookies or storage with the app; the web app asks its own `/api/capture`, served on the development server and, once deployed, on demo.kalka.design. What covers the page is left out: cookie and consent banners, newsletter and promotion pop-ups with their backdrops, chat widgets and bars pinned to the bottom of the screen, while the site's own header stays and the page scrolls again where a pop-up had locked it. Where the page cannot be loaded that way, it opens from its server's HTML as before.
- A web page opened from its link keeps its pictures: each image it shows, including one a lazy loader holds back and the sharpest fitting one of a `srcset`, comes with the document, and SVG logos and AVIF photos are drawn as PNG. The web app's page reader now also passes on a page's images.
- The editor is calmer: a document's panels, page and text are neutral grey in both themes, the panels and top bar lose their outlines, the Dashboard tab and the screen switcher turn blue only when they are the one in use so Share is the bar's one blue button, the interface uses fewer type sizes and corner radii, hovers and small changes share one short motion, new tabs grow in, and the screen switcher's chip slides to the screen on show. Home and Settings keep the night sky without its dot grid and stars, and the sample file's tile is a soft blue gradient.
- The canvas's right-click menu is shorter: Ask the agent about this comes first when something is selected, stacking order and flips move into an Arrange submenu, and Flatten, Outline text, Outline stroke and Convert to vector into a Convert submenu.
- Settings and Home mark the open page with a soft neutral pill instead of a blue one, as does the Kalka server's console; the theme picker fills its row, and Usage shows its figures as four tiles under one title.
- The canvas's compact sidebar sits each icon in a square hover and current-place pill, and its hover is neutral grey.
- Up to three agents work in a document at once: the main chat and two named with @name. Naming a new agent when both are taken hands the task to one that has finished, instead of starting another; the chat says which agent took it. The agent strip shows each agent in full and counts the ones at work, with no overflow list.
- Notifications are frosted glass like the other floating panels, with their color on the icon instead of a solid blue or red slab.
- Settings' icon tiles are neutral instead of blue, and a primary button waiting for input turns quiet grey instead of a washed-out blue.
- Warnings and errors in Settings sit on the panel's own glass with the color on their icon, and the MCP client entry is a quiet code block in a matching card.
- Settings: the AI page says when no model is ready yet and marks each model to set up; Usage moved to the bottom of the AI page; the hand-written MCP entry folds away once clients connect in one click; a browser without WebMCP is shown as information, not a warning; Storage marks a connection to set up and offers Open workspace only once it is configured.
- The welcome opens with a short film, the Kalka mark born from the pixel sky with its own sound, while the welcome loads behind it, then dives through the mark into a design tab of its own: each step is a night frame in Kalka's real layers that Kalka's agent cursor draws live, layer by layer, the questions sit in a guide beside the canvas, every answer draws on its frame as you give it (your name, your pixel creature and cursor, the designs you pick), and the canvas glides to the next frame at each step. Soft sounds go with it and can be muted from the guide. Claude Code, Codex and Gemini CLI show their own logos, in the guide and on the frame, and a fresh install opens straight on the film, without the usual launch screen. The agents' frame shows each agent's terminal command and whether Claude Code, Codex and Gemini CLI are on this computer. Leaving the welcome closes its tab.
- Zoom to fit, Zoom to selection and the next and previous frame keys glide to their view instead of jumping, unless the system asks for reduced motion.
- Layers slide to their new place in the layers panel when they are reordered, expanded or collapsed, and the left panels and the Prototype tab fade in when they open. The rulers' band under the selection is lighter.
- The font issues notice is a small chip in the canvas's corner instead of a yellow bar over the design: it opens to select the affected layers, retry or replace fonts, and closes until another font goes missing.

### Fixed

- The editor tour no longer stays on screen over Settings; it picks up where it was once Settings close.
- Starting a document from Home no longer leaves the empty Untitled tab the web editor opened on.
- An HTML page, opened from its link or a file, opens on its first screen with its width across the view, no closer than 100 %, instead of the whole page shrunk until nothing in it reads.
- The canvas stays sharp while it zooms: the page is drawn again each time the zoom has moved half again past the scale it was drawn at, and a page shown as a picture when zoomed far out comes back to life as the zoom closes in, instead of both staying blurred until the zoom stopped.
- An imported HTML page draws closer to the page itself: fonts the page embeds come with the document and draw its text, including the text of its inline SVGs; a drop-down shows its chosen option and a text area its placeholder; what sits inside a `display: contents` element stays where the page put it; a line height tighter than the font no longer shifts its text; text set in `pre` keeps the space after its words; line numbers and list steps a page counts with CSS counters are drawn; layers a box draws behind its content stay above its background; icons drawn from a sprite with `<use>` come with their drawing; a button keeps the text color and font it takes from its parent; words a page hides inline, such as text still to fade in, stay hidden; and a page opened from its link comes in at rest, its animations ended or held where they were.

### Performance

- Opening a very large `.fig` file no longer freezes the app for most of a second when the parsed document arrives.
- The version kept automatically after edits no longer freezes the app while it is written: on a very large document the freeze went from six seconds to under one.
- In the desktop app, a large document whose artboards use variable fonts or photos opens again much sooner: its instant preview shows at once, each photo is kept once instead of with every artboard, far artboards are pictured with their text laid out in the document's own fonts and their thin borders kept, and the preview stays until every artboard is drawn instead of leaving empty boxes.
- Panning and zooming a page of thousands of artboards stays smooth: on a page of 2,230 artboards a pan went from 9 to 76 frames a second, because pictures far from the screen no longer take part in rendering and an artboard that wakes no longer reads every font file. Opening such a document again takes about a third less time, because an artboard is recognised without reading the file's own record of its layers.
- Selecting every artboard of a very large page is about twice as fast, and panning with all of them selected no longer drops to a third of the frame rate.
- A click or Select all outlines the selection on the canvas before the properties panel is built for it, so the canvas answers a frame sooner, most of all on large documents.
- In the desktop app, a document opened before shows its first page at once: one picture of its artboards, kept from the last time, stands on the canvas within a fraction of a second while the file is read and decoded, can be panned and zoomed meanwhile with its artboards drawn sharp where you zoom, and gives way to the artboards once each is drawn, where you left the view and with the artboard you clicked selected, with no empty box in between. A file changed since is read as before. Settings › Rendering › Instant previews turns both off.
- In the desktop app, artboards shown as pictures are drawn from a description of what Chromium painted rather than by the page: a large document's overview fills in off the page's thread, a picture is redrawn sharp while the zoom moves instead of after it rests, and what was described once is kept for the next time the document opens. An artboard using something the description does not cover yet, such as a filter, a blend mode or an SVG, is pictured by the page as before.
- A large document opens to a full overview faster: artboards are pictured several at a time in short slices that leave the page free between them, those on screen first and those a pan heads toward next, instead of one per idle moment. Every artboard keeps a small thumbnail, so none falls back to an empty box of its fill after a zoom, a pan or hiding the interface. In the desktop app, thumbnails are kept on disk by what each artboard draws, so a document opened again shows its whole overview within a second or two of loading, and at most 16 artboards near the screen hold a live page at once, which lowers memory on large documents.

## 0.2.0-rc.3 — 2026-12-09

### Added

- Kalka's MCP server is on npm as `kalka-mcp` (`npx -y kalka-mcp`) and in the official MCP Registry as `io.github.leyscore/kalka`, and each release attaches the Claude Desktop bundle `kalka.mcpb`; all three still need the desktop app open. Settings and the MCP server's own install hint name `kalka-mcp` when the stdio bridge is missing.
- Kalka is a Claude plugin: `plugins/kalka` bundles the Kalka skill with the local `kalka-mcp` server, for Claude Code and Claude Cowork, ready for Claude's plugin directory. The skill moved from `skills/kalka` to `plugins/kalka/skills/kalka`.
- Kalka AI on Kalka Cloud: in the app a Cloud serves, the agent's panel offers Kalka AI first, Claude with no key to paste, paid with the workspace's AI credits. The plan page shows the month's credits, the credits bought on top, and lets owners and admins buy 1,000 more for $10.
- A prototype can play in a window of its own, to keep on a second screen while you edit: View › Preview in New Window, or Open in a new window from the preview's bar. It follows your edits live and closes with the document's tab; in a browser, the site needs pop-ups allowed.
- Open from a URL takes a web page's address, such as `https://example.com/`, and imports the page as layers with the stylesheets it links; its scripts do not run. The desktop app reads any page; the web app reads a page that does not let other sites read it through its own page reader at `/api/page` (on demo.kalka.design and the development server), which passes on only web pages and stylesheets from public addresses.

### Changed

- The plan page lists what Pro and Business include, their monthly Kalka AI credits among them, with their price per editor as on kalka.design, and no longer counts editors where they are unlimited.
- Kalka's MCP tools each carry a title and say whether they only read, may overwrite or remove something, or reach outside your documents, so agents can ask before a change (replying to a comment or marking a frame ready counts as a change, and asking you a question as reaching outside); their descriptions no longer compare Kalka with other tools or send agents to other connectors; a remote agent on your computer that signs in to a Kalka server from another local port each time is no longer refused.
- While the desktop app is closed, a Kalka server's remote MCP still answers an agent's connection and lists Kalka's tools, so agents and agent directories can see what Kalka offers; a tool call then answers that Kalka has to be opened with Remote agents on, instead of the whole connection failing. Remote agents are no longer offered `use_figma`, which runs any script; agents on your computer keep it.
- Signing in to a Kalka server in the desktop app turns on Remote agents, so an agent you allow can reach Kalka without a trip to Settings › MCP; if you turn them off there, they stay off until you sign in again.

### Fixed

- On Windows and Linux, typing in a text field such as the agent's chat no longer triggers the editor's single-key shortcuts: an `i` no longer opens the eyedropper, and Backspace no longer deletes the selection.
- The web app no longer looks for a local MCP server, which it never connects to, so Chrome no longer asks visitors to allow access to devices on their network.

## 0.2.0-rc.2 — 2026-11-30

### Added

- Remote agents: AI agents that run elsewhere, such as a hosted assistant, use Kalka on your computer through your Kalka server's `/mcp` address, after you sign in and allow them (OAuth). Turn it on in the desktop app under Settings › MCP, which lists the agents you allowed, lets you remove them, says which one is working and logs the tools each one called since Kalka opened; it needs the matching Kalka server.
- Kalka server: `KALKA_VERSION_MAX_AUTO=unlimited` keeps every automatic version of a file, thinned as they age, instead of the latest 50; each member's remote agents are limited to 300 requests a minute (`KALKA_MCP_RATE_PER_MINUTE`), their tool calls are counted by the week, and `KALKA_MCP_WEEKLY_CALLS` sets an optional weekly limit, for each member or, with `KALKA_MCP_WEEKLY_SCOPE=server`, for all of them together.
- Kalka Cloud's plan page follows the new plans: Pro and Business per editor, unlimited editors on Free, storage that counts version history, the week's remote MCP tool calls against the workspace's limit, and a notice when a plan has ended or a workspace is read-only. It still reads a Cloud that calls Business "Team".

### Changed

- The file lists (local files, cloud storage, a server workspace, trash) sit in a centered column, like Home and the team pages.
- Settings › Usage shows the AI's requests and tokens as settings rows, with one row per model, like the other settings pages.
- Kalka server's console looks like the app's settings: each page on one light panel beside the sidebar, its content in a centered column.

### Fixed

- Files on a Kalka server say when the server refuses to save them (storage full, a read-only plan, a file too large) or the workspace is suspended, instead of only writing it to the console.
- Signing in to another Kalka server or Cloud workspace no longer makes the tabs open from the first one say their file was deleted: they ask to sign in to their own server again.
- The web editor on Kalka Cloud keeps its workspace after a reload when credentials are kept for the session only.
- The team page on Kalka Cloud no longer offers to turn people's accounts off, which the Cloud does by removing them.
- Kalka server: on a read-only server, the room ticket gives the viewer role, so Kalka no longer lets people edit a file whose changes the server then drops.
- The desktop app opens files shared on a Kalka server reached over HTTPS, such as Kalka Cloud, instead of retrying with "Can't reach the room's servers": its content policy now allows secure WebSockets (`wss:`).

## 0.2.0-rc.1 — 2026-11-27

### Added

- Text styles: create a style from a text in Typography, then apply, edit, detach, rename, reorder and delete it, with every text using the style updating when it changes.
- Colour, effect and grid styles join text styles: create one from a layer, apply it from the Fill, Stroke, Effects and Layout guides sections, edit it in place with every layer following, and manage it in Local styles or from its right-click menu; styles take a description and can be duplicated, and a colour or effect style bound to a variable keeps that binding on the layers using it.
- Line height and letter spacing take a percentage of the font size, typed as `150%`, and keep it when the size changes, as in Figma; text also has paragraph spacing and a first-line indent, and `.fig` files keep them.
- Text paragraphs become bulleted or numbered lists from the Typography panel or by typing `- ` or `1. `, with Tab to nest, exported as real `<ul>` and `<ol>` lists; List spacing, set next to the List buttons, spaces the items of a list apart from Paragraph spacing, on the canvas, in exports and in `.fig` files.
- Find and replace (Cmd+F, or Edit > Find and Replace…) searches text and layer names on the current page or all pages, goes to each result, and replaces text one match at a time or all at once in one undo step.
- Hovering a selected rectangle or frame shows corner radius handles: dragging one rounds every corner, and Option rounds one.
- The shape menu has an Arrow tool (Shift+L), and the stroke settings set the start and end points of lines to none, a line arrow or a triangle arrow.
- Polygons and stars show Count, and stars Ratio, in the Appearance section.
- Double-clicking a point in vector edit mode makes it smooth with mirrored curve handles, or sharp again.
- An open gradient picker shows the gradient on the layer, with end, width and stop handles to drag.
- The Absolute position button beside X and Y takes a layer out of its auto layout flow, keeps it in place and pins it with constraints.
- Shift+A wraps a selection in an auto layout frame that keeps its current spacing, direction, order and alignment.
- The gap and paddings of a selected auto layout frame can be dragged on the canvas.
- A layer's variable mode is set from its Appearance section, so a whole screen switches to Dark with the layers inside it.
- A Keyboard shortcuts panel opens with Ctrl+Shift+? or Cmd+/, from the Help button, from View or from the command palette.
- The Share panel says who can edit, before and after sharing.
- Unsaved documents appear in Home's Recents as drafts, and opening one returns to its tab or restores it after a reload; a draft can be deleted from its menu, with Undo.
- A shadow's colour, blur, spread and offsets and a blur's radius can be bound to variables, which follow their mode and round-trip through `.fig` files.
- Instances can reset all their changes or one kind of change, push their changes to the main component and every other instance, and make a deleted main component again with Restore main component, from the Object menu, the canvas menu or the instance's reset menu.
- Create multiple components turns each selected layer into its own component, a component playground tries variant, boolean and text properties without changing the file, and Hide when publishing keeps a component out of a published library, as does a name starting with `.` or `_`.
- The Edit menu selects all layers with the same fill, stroke, effect, text properties, font, instance or properties, and Select matching layers (Cmd+Option+A) selects the layers of the same type and name.
- Figma's text shortcuts set alignment, size, weight, line height, letter spacing, strikethrough and lists.
- Cmd+K while editing text adds a link to the selected characters; links survive `.fig` import and export and become `<a>` elements in HTML and JSX export.
- The Object menu adds Remove frame, Resize to fit, Swap fill and stroke, Remove fill and stroke, rotate 180° and 90°, Hide other layers, Collapse layers and Rasterize selection, which turns the selected layers into one image.
- N and Shift+N move between frames, Page Up and Page Down between pages, and pages can be duplicated.
- Paste over selection, Copy link to selection, Copy as CSS, Place image/video and Set default properties are available, and default properties carry over to new files and later launches.
- The eyedropper (I) picks a colour from the screen in Chromium and the desktop app.
- Settings choose the nudge amount, whether a tool stays selected after drawing, and whether duplicated layers are numbered.
- The File menu adds Duplicate, Revert to saved, Export frames to PDF, Color profile, Save to Version History (Cmd+Option+S) and Set as thumbnail, which picks the frame shown as the file's preview and is kept in `.fig` files and Kalka folders; Home duplicates a draft or local file from its card.
- The View menu adds Outlines, which shows every layer or only the selection as outlines, with options for hidden layers and object bounds; Mask outlines and Frame outlines; Pixel preview at 1x or 2x; Layout grids; and Reset panel widths. About Kalka opens in the browser too.
- The desktop app opens more editor windows with File › New Window (Cmd+Shift+N): a Window menu lists each window's documents and brings the one you pick forward, a design tab moves to a new or another open window from its context menu, native menu check marks follow the window in front, AI agents work in the window in front, and Quit and update restarts ask each window with unsaved documents in turn.
- A Vector menu has Join, Smooth join, Delete and heal, Simplify, Reverse path direction and Offset path, as in Figma; Simplify and Offset path preview their result live as their settings change.
- The pencil (Shift+P) draws smooth freehand vector strokes.
- The Scale tool (K) scales layers with their strokes, radii, effects and text in proportion, by dragging or by a percentage about a chosen anchor in the Design panel.
- The Shape builder (Shift+M) merges or removes the regions overlapping shapes make, treats strokes as regions of their own so lines and open paths cut shapes, and previews the result while dragging.
- Strokes take a width profile from presets or the Variable width tool (Shift+W), where Delete removes the picked width point, or Kalka's own stretch and scatter brushes, drawn the same on the canvas and in SVG, PNG and `.fig` export.
- The Text tool writes along a path or line when pressed on it, shows a text-on-a-path cursor over one, and names the new text after what it says.
- Arrange › Tidy up (Ctrl+Option+T on macOS) lines selected layers up in a grid with even spacing; three or more evenly spaced layers show Figma's smart selection handles, to drag a gap to respace them all or a layer's centre to reorder it, and an uneven selection shows a Tidy up button on the canvas; scattered layers are tidied into a balanced grid.
- The auto layout settings choose whether strokes take space, which child stacks on top, and alignment to the text baseline; grid children can be placed left, center or right within their cell, and grid layouts export to `.fig` files.
- Image fills take Figma's adjustments (exposure, contrast, saturation, temperature, tint, highlights and shadows) with sliders, imported from and exported to `.fig` files.
- Noise, texture and glass effects are drawn on the canvas, with glass dispersion splitting colours at the glass's edges, and import from and export to `.fig` files, keeping the glass's bevel size and reflection distance.
- Layer and background blurs can be progressive, growing from a start blur to an end blur across the layer, with start and end points dragged on the canvas.
- Raster exports draw progressive blurs, glass refraction and highlights, and textures clipped to their shape.
- A file on a Kalka server can be shared to edit or to view: whoever made it, or an administrator, chooses in the Share panel or the server console, and the server enforces it. People who may only view open it read-only, with drawing tools, canvas edits and editing shortcuts stopped up front, can still export, and can comment, reply and react; their comments reach the file through an editor, even one who opens it later. Live rooms say they have no access control.
- Comments take emoji reactions and @mentions of people, and show unread threads and a For you list with notices for new mentions and replies; Home shows the Kalka server's notifications for mentions and replies in any file, and opening one opens its file at the thread.
- Version history: files not kept in Git keep automatic and named versions on the device, live-room files on each device, and files on a Kalka server on the server, with a version every 30 minutes kept as long as the administrator chooses; each version opens as a preview in its own tab and can be restored after a confirmation.
- Compare changes shows the layers, components, styles and variables a version differs by from the file now, with what changed on each, side by side or overlaid, for versions kept on the device, on a server or in Git.
- Branches: Kalka folders create, open, review and merge Git branches from the History panel, and server files can be branched and merged back, with Home listing a server file's branches under it. Merging reviews the changes layer by layer, flags layers both sides changed, and takes only the layers and properties you tick, keeping what changed in the main file since; Update from main brings the main file's changes into a branch the same way.
- Annotate layers for developers with Shift+T: a note, a category from Figma's or the file's own (made in Manage categories with a label and a colour) and pinned properties, shown live on the canvas and in the Code tab, imported from and exported to `.fig`.
- Measurements between layers stay on the canvas, kept from the Code tab's Handoff section or by Option-clicking a distance shown while measuring.
- Frames and sections can be marked ready for dev or completed, and filtered in the comments panel's Ready for dev list.
- Layers take dev resource links in the Code tab, edited in place; instances show their main component's links.
- Annotations, measurements and dev statuses undo and redo like any other edit, and follow their layers when they are copied, pasted, duplicated or pasted from the system clipboard.
- The properties panel has a Prototype tab to add interactions (trigger, one or more actions in order, destination, animation, easing and duration), scroll behaviour, overlay settings, flow starting points and a prototype device; custom bezier and spring easings are edited with a curve editor.
- Prototype connections are drawn on the canvas while the Prototype tab is open; dragging a layer's handle onto a frame connects them, panning towards frames out of view at the canvas edge.
- Preview presents pages with interactions as a prototype: navigation, back, overlays, swap, scroll to, change to variant and links, with dissolve, move, push and slide transitions, easing curves and springs; Smart animate moves and resizes layers matched by name and hierarchy between screens and variants, and a layer whose On drag interaction smart-animates follows the pointer.
- Presented frames scroll horizontally or vertically, keeping fixed and sticky layers in place; clicking where nothing happens shows the hotspots, the presenter switches between flows, and interactive components run the After delay interactions of the variant they change to.
- Presenting on a phone, tablet or laptop draws the device around the screen, and the Prototype settings set the presenter's background and rotate the device.
- Comment on a presented prototype: pins show on the presented screen, and C or the comment button pins a new thread on the layer clicked.
- Prototype interactions can set variables to values or expressions such as `count + 1`, switch a variable mode, branch with If / Else if / Else, and read or pick a variable in a given mode, as in `accent[Dark]`.
- An Open overlay interaction sets a manual overlay's position from the layer that opens it, or by dragging the overlay's preview on the canvas, which snaps to the screen's layers with guides.
- Videos: add them to layers from the fill picker's Video tab, Place image/video, or by dropping or pasting a video file; trim them, take a scrubbed frame as their poster, and choose Autoplay, Loop, Muted and showing the player's controls. Presented prototypes play them, the Video action plays, pauses, mutes and skips them, and Video hits and Video ends run interactions at a time or at the end.
- Prototype interactions, flows, variable and video actions, scroll and overlay settings and video trim and controls import from and export to `.fig` files, and legacy Figma prototype start frames open as a flow.
- The Plugin API manages local paint, text, effect and grid styles and their folders, links layers to them, reads and sets `reactions`, `flowStartingPoints`, `annotations`, `devStatus`, `variableWidthStrokeProperties` and `complexStrokeProperties`, and manages dev resources; a custom spring keeps its initial velocity from the Plugin API and `.fig` files.
- MCP tools add noise, texture, glass and progressive blurs with `set_effects`, set width profiles and brushes with `set_stroke_draw`, and read and write prototypes with `get_interactions`, `set_interactions` and `set_prototype_flows`.
- Design JSX writes layer stacking order, strokes included in layout, grid cell alignment, width profiles and brushes (`strokeWidthProfile`, `strokeBrush`), and prototype interactions with the `interactions` prop, naming layers, variables and modes by name.
- Shift+Cmd+T reopens the last closed document tab.
- Home has an Import from Figma action that opens a `.fig` file.
- Cmd+Shift+C copies the selection as a PNG image.
- The Typography section edits several selected texts at once.
- Replace font covers a missing style of a family, letting you choose the style that replaces it.
- A file whose libraries changed says so when it opens, with a button to review the updates.
- The comments list shows how many replies each thread has.

### Changed

- The layers panel lists layers front to back, as Figma does: the layer drawn on top of the others is first in its list, and dropping a row above another puts it in front.
- The desktop app's editor has a single top bar, as on the web: the Dashboard button and the document tabs sit in the editor's bar, next to the window controls, instead of in a separate bar above it.
- Keyboard selection works as in Figma: Enter selects a layer's children, Shift+Enter or \ its parent, Tab and Shift+Tab its next or previous sibling, and undo or redo selects the layers each step changed.
- Shift+0 zooms to 100% and Shift+2 fills the view with the selection, as in Figma; the zoom menu shows these shortcuts and offers Zoom to selection.
- Duplicating again after moving a copy repeats that offset, as in Figma.
- The fills and strokes lists show the paint in front at the top, as in Figma.
- Adding auto layout to a frame keeps its size: an empty frame stays fixed, and a frame with layers hugs them with the padding and spacing they already have.
- Distribute horizontal and vertical spacing sit in a menu beside the align buttons, with Figma's shortcuts Option+Shift+H and V.
- In the browser, Figma's shortcuts that the menus already showed now work: Option+A, H, D, W, V and S to align, Option+Shift+U, S, I, E and F for booleans and Flatten, Cmd+Option+G to frame the selection, Cmd+Option+] and [ to bring to front and send to back, and Cmd+Option+O for Outline stroke.
- Escape closes the color picker and keeps the new paint.
- Enter sends a comment and Shift+Enter starts a new line.
- A second press on a panel's icon in the left rail closes it and shows the layers again.
- Cmd+E flattens the selection, as in Figma.
- Missing-font notices float over the canvas instead of pushing the editor down.
- The comment tool stays on after posting a comment, as in Figma.
- Duplicating several frames places the copies to the right of the whole selection.
- Masking several layers puts them in a Mask group.
- Double-clicking into an icon stops at the icon instead of its paths.
- A line or stroke added on a dark page is white instead of black.
- Tailwind JSX export leaves out layer names unless you ask for them.
- Imported text layers are named after their text.
- The File menu names the shared storage in Open and Save.
- The welcome's AI step offers Later beside Back.
- The auto layout gap menu names its Auto option Space between.

### Fixed

- A rotated line in an auto layout frame takes the space of its rotated bounds, so the frame hugs it and its neighbours stay clear, and turned layers keep the position the layout gives them.
- Text whose font family is bound to a variable changes family when the mode or the variable changes.
- Figma files keep their grid layouts and their "strokes included in layout" setting on import.
- The recovery dialog no longer offers documents that are open in another window or tab.
- Renaming a page by double-click takes the typed name.
- Keys typed right after a click with the Text tool go into the new text instead of being lost, and Escape pressed at once removes the empty text.
- Text created outside any frame grows with what you type and shows in full, instead of staying one pixel wide.
- A font size or other text style changed while typing shows on the canvas at once instead of when the edit ends.
- A text layer left empty when you finish editing it is removed, as in Figma, and choosing another tool ends text editing.
- Changing the fill while editing text with characters selected colors only those characters.
- The font picker no longer changes the text when it opens or while you search; it previews only the family you hover or reach with the arrow keys.
- Switching a text to a weight its family has, such as Bold, no longer shows a "font unavailable or substituted" warning.
- A text or shape drawn inside an auto layout frame takes its place in the flow where you started drawing, instead of at the end.
- Locked layers can no longer be selected or hovered on the canvas; clicks pass through them to the layers below.
- Dragging a layer into or out of a frame in the layers panel keeps it in place on the canvas.
- Typing a frame's width or height moves and stretches its layers by their constraints, as resizing it on the canvas does.
- Outline stroke turns a stroke into a shape filled with the stroke's color instead of an invisible shape.
- Paste properties applies the copied look in Chromium browsers instead of reporting that the clipboard has no design data, even after another app replaced the clipboard.
- Insert icon places the icon in the selected frame, or the frame under the middle of the view, instead of outside it.
- A number typed in a variable's side panel is saved, opening Apply variable no longer applies one before you choose, and a new variable's name opens for typing.
- One click on a hex value selects it for typing.
- Library components can be dragged from the assets panel onto the canvas, and their names show in full in the grid.
- Clicking a collection shows its modes even while a variable is selected, and double-clicking a mode's name selects the whole name.
- The comment field stays in view near the edges of the canvas instead of hiding its send button under the panel.
- A breakpoint added from the Design panel is brought into view.
- Pasting with nothing usable in the clipboard shows a message.
- The unsaved-changes dialog keeps the document's name while it closes.
- The sample tile on Home no longer covers its step labels with its decorative shapes, and the opacity field shows its full value.
- The AI setup messages agree: Settings and the agent panel name the step that is missing, such as the key for the design model's provider, and the Modes help no longer mentions a per-layer mode control that does not exist.
- A hidden layout guide's row fades in the properties panel.
- In the dialog that asks to save before closing, "Don't save" and "Discard all" are outlined red buttons instead of plain text that was easy to miss.
- A layer moved or resized near the edges or the center of the frame it is in snaps to them, as in Figma; it snapped only to the layers beside it.
- Deleting a breakpoint artboard, such as Tablet or Phone, removes that breakpoint alone; the main artboard and the other breakpoints stay, and undo brings it back.
- Picking a tool in the toolbar, or with its shortcut, leaves comment mode, as moving between the other tools does, instead of keeping the comment tool on until it is clicked again.
- An exported HTML page carries the fonts its text uses, each script's file included, so it draws the same on a machine without them; before, only fonts added to the document shipped, and text in Inter fell back to the browser's default font.
- An exported HTML page leaves out rectangles of no size, which some browsers drew as a black blot, names a class after what the layer is when its name has no Latin letter or digit instead of a run of dashes, and has a `<title>`.
- The canvas no longer shows a shimmering "next section" placeholder under a page while the agent only changes layers that already exist, such as the buttons of a dashboard it built.
- In Settings, a model opens on the same frosted surface as the list instead of a flat grey panel.
- Review, Fast tasks and Vision follow the design model again when you switch back from an agent such as Claude Code to a regular model, instead of staying on "None", which blocked sending images.
- The HTML/CSS code panel shows the page's code read-only and asks for a selection when none is made, instead of replacing the document with what you type.
- The Tailwind JSX panel draws vector layers as SVG.
- Comment pins stay on their layer when it moves, and picking another tool closes the open thread.
- Effect types, the image fill picker and the export button follow the chosen language.
- The stroke weight stays readable in a narrow properties panel.
- Leave room stays inside the Share panel.
- Polygons and stars have their own icons in the layers panel.
- Shortcuts keep working while the editor tour is open.
- Publishing a library without an ID says what is missing.
- A variant value no variant uses any more leaves the property's list.
- Shift-clicking in the layers panel extends the range from a layer selected on the canvas.
- Variables outside any group are listed first, and the panel labels its variable and collection counts.
- A grid track's size field stays beside its sizing menu.
- Cmd-dragging inside a nested frame draws a selection marquee.
- Setting a child to Fill in a hugging parent makes the parent fixed instead of leaving a broken layout.
- A frame whose flow becomes a grid keeps its hugging and gaps.
- A selected layer can be dragged from where another layer covers it, and a right-click inside the selection keeps it.
- A new instance of a variant is placed beside its component set.
- Discarding a document from the recovery dialog offers Undo.
- A pasted page's background gives way to a new fill, and a pasted table widens a column when a cell grows.
- Pasted HTML fills the artboard's width when the system shows classic scrollbars.
- Open from URL accepts http links and explains why a link cannot be read.
- A desktop design started from Home is 1440 × 1024, as the Frame tool's Desktop preset.
- The Home prompt says AI needs connecting before you type, and the agent banner no longer shows Ready without an AI provider.
- Typing a negative value in a number field replaces it instead of subtracting it.
- An image fill without an image shows a checkerboard.

## 0.2.0-beta.10 — 2026-11-24

### Added

- Settings has a workflow type with three levels: "Design without AI" hides the agent, its chat and the AI features, "Balanced" opens a document on its layers, and "AI-centered" opens it on the chat.
- While the agent designs, the chat shows its steps (questions, references, style, building, check) and the sections of the page it announced, each marked as built or to come.
- The chat offers to connect a reference library (Inspo, Mobbin or Refero) over MCP, and the agent picker groups the Kalka agent apart from the connected agents.

### Changed

- In the browser, the document tabs sit in the editor's top bar next to a Dashboard button, instead of in a second bar above it.
- The welcome's cards are glass over the sky instead of flat black or white, and its AI step shows "Connect my agent" and "Drive over MCP" one above the other, with "Skip setup" as the only way to pass.
- The "External agents" settings tab is named "Agents and MCP".
- A beta of the desktop app is offered release candidates as updates, and a release candidate is offered the next one or the stable release, never an earlier-stage build.
- The design agent takes its references from the design libraries connected over MCP first, and works without them when none is connected instead of asking for a stock-photo key.

### Fixed

- The agent's questions wait for the answer instead of giving up after 20 seconds, and questions left by a stopped agent go away.
- While an agent designs, its placeholder shows only once it really starts, has the size of the page to come, and settles onto the design where it lands. The view glides to the work instead of jumping.
- The choices of an agent's question wrap inside its card instead of running past its edge.
- In a variable picker, "Create variable from" and "Detach" use the field's own value instead of the value of the variable last previewed in the list.
- The people in the top bar, the presence list and the page hover show their photo or pixel creature, the same one as in Settings, instead of initials. Collaborators see each other's pixel creature.
- The Code tab shows the new language's code when you switch from HTML/CSS with a large selection, instead of keeping the HTML.

## 0.2.0-beta.9 — 2026-11-23

### Added

- The design agent picks a style from ten (Editorial, Swiss Grid, Warm Organic, Dark Precision, Corporate Trust, Bento, Blueprint, Cinematic, Bauhaus, De Stijl) when one fits the subject, or builds its own direction when none does, and reads the chosen style's full guide with the new `read_style` tool. While it gathers information, it offers two or three fitting styles with screenshots of real websites and apps from a design-reference library you connected, or photos from the Pexels or Unsplash key set in Images and photos, credited to their photographers, through the new `find_references` tool (a switch there turns the photos off, and without either the agent offers the styles in words). You pick those you like in the chat, refuse them all, or send a picture of your own; the agent then sees the pictures you picked or sent. MCP connections in Settings suggest these libraries in one click: Inspo, free and without an account, and Mobbin and Refero, which need a paid account of theirs. The page remembers the chosen style, and `read_style` reads it back in a later session. The anti-slop catalogue and the style rules now reach the chat agent too, and allow rounded cards, pills and one large radius outside the Blueprint, Swiss Grid and De Stijl styles.
- A photograph still to come, `<img data-photo="…">` in `write_html`, shows as a dashed placeholder drawn at the layer's size in the page's text colour, with a person or a landscape depending on the description and the whole description under it, instead of a grey box. It keeps its description when exported to HTML.
- Design check flags a small label in spaced capitals above a heading, a display heading set tighter than -0.03em or with lines closer than 0.95 once it wraps, and an image whose source cannot load, and a button floating on a colored shadow, with a fix for the tight heading. The agent's design guide asks it to keep the key content on the first screen, take colors from the subject's real materials instead of its sector's cliché, and never leave a placeholder image.
- Kalka Snapshot's panel can be dragged anywhere on the page or docked along its right edge, and remembers where it was. Before an element is hovered it sums up the page: its title, preview image, the typefaces of its headings and text and its most used colors, each copied with a click, and its images, each opened at full size to be saved. The element path along the bottom now runs the page's full width.

### Fixed

- Pasted HTML keeps text that starts after an inline box, such as a code chip in a sentence, on its own line start instead of drawing over the box. A placed picture limited by `max-height: 100%` keeps its height instead of collapsing to nothing when the box it measured against sits further up the page. Kalka Snapshot brings the pictures a style draws, such as a background or a mask, inside the copy, so they show in Kalka instead of staying a link the app cannot load. It keeps a grid's named areas, so cards placed by `grid-area` stay in their row instead of leaving the artboard. It keeps the point a scaled or rotated box turns about, so a shrunk mock-up stays where the page puts it. A pasted column keeps its blocks in their order when one of them sets a `z-index`. A whole page copied with Kalka Snapshot makes an artboard as tall as the page instead of one window tall with the rest hanging below it. A copy also carries the fonts a page loads from a font service or from a stylesheet on another site, so its text is drawn in the page's typeface. A centered line of text in a column stays centered instead of moving to the left. Text whose font list starts with a family the page never loaded, or spells a family in another case than its font file, keeps the typeface the page draws. A bar fixed to the window, such as a sticky header, no longer shows a second time in the pictures a copy takes from the screen. A background placed over a section with `z-index` goes under the section's content when the page paints part of that content over it, such as a hero's title, instead of covering it.
- Kalka Snapshot keeps the size and placement of an element's icons, so the checks of a list no longer come out at different sizes. Pasted Tablet and Phone breakpoints keep the page's margins on both sides instead of an empty strip on the right. A copy carries the stylesheets, fonts and images a site shows but refuses to hand to the page a second time, such as a font served from another address without sharing it, so the text keeps its typeface instead of falling back to another. A WebGL drawing copied from the screen is clear where the page shows through it and comes with the Tablet and Phone breakpoints too, instead of an opaque picture that covered the text beside it at the desktop width and an empty box at the others.
- Pasted HTML looks as the page does: values written with CSS variables in a shorthand such as `background: var(--paper)` are kept, a whole page lays out at a 1440 px desktop width so `vw` sizes match, and text is measured in the page's Google Fonts, also at each Kalka Snapshot breakpoint, so headings and navigation wrap where the page wraps them and a lede no longer overlaps its title once the font loads. An element a page hides at a breakpoint, such as a navigation row on phones, stays hidden there. Kalka Snapshot copies a `<picture>` as one image layer with the page's images inside the copy, a `<canvas>` at its real box, an element faded out to nothing as a hidden layer, an icon centred with `translate(-50%)` where the page draws it, and grid content the page centres with `justify-items` centred.
- A Kalka Snapshot copy of an element the page pins or places, such as a `position: fixed` hero, pastes with its Tablet and Phone breakpoints drawn instead of empty artboards, and an image the page shows only at one width comes with that breakpoint instead of an empty outlined box. A copy of the whole page keeps the page's width, font and background instead of pasting 1000 px wide in a fallback font. A page narrower or shorter than its window, such as one whose content is all placed over it, pastes as wide and as tall as the window shows it. An element the page makes only at a narrower width, such as a carousel a script adds on tablets, shows at that breakpoint, and one the page removes there is hidden. A heading the page cuts to its first sentence on phones reads that sentence at the Phone breakpoint, and buttons that grow in a row that wraps each take a line there as on the page.
- The Kalka server's console works on phones and tablets: the sidebar becomes a bar with a menu button that opens the navigation over the page, figures sit two per row, and the settings and people rows no longer overflow the screen.

## 0.2.0-beta.8 — 2026-11-21

### Changed

- The editor's panels, bars and menus take a faint tint of Kalka's blue, cool grey in the light theme and night blue in the dark one. The canvas behind the artboards stays a neutral grey, so colors in a design look as they are.
- The sidebar and pages around Home and Settings are glass on the sky, as on kalka.design: white glass in the light theme and night-blue glass in the dark one, instead of opaque white and grey. In the sidebars the highlight glides from place to place under the pointer and to the current place, as in the rest of the app.

### Fixed

- In the desktop app on macOS, Settings starts below the window's buttons instead of under them.

## 0.2.0-beta.7 — 2026-11-21

### Fixed

- File lists, the trash and the team pages fill the space beside the sidebar, as Settings does, instead of sitting in a centered panel.
- In the browser, Home and its pages start at the top of the window: the tab bar appears once a document is open, since the space it kept was for the desktop app's window controls.

## 0.2.0-beta.6 — 2026-11-21

### Added

- On Kalka Cloud, opening app.kalka.design signed in shows Home with your workspace's files, without going through the console.
- On Kalka Cloud, Plan and billing under Team shows the workspace's plan, its renewal or end date and what it uses (editors, files, storage), lets a free workspace choose Pro or Team, monthly or yearly, through Stripe Checkout, and opens Stripe's billing portal once it pays; in the desktop app it opens billing on Kalka Cloud in the browser.
- Deleted files on a Kalka server or Cloud workspace go to the trash for 30 days instead of being erased at once: Move to trash from a file's menu on Home, then Trash under Files lists them with who deleted them, to restore them or delete them for good. Deleting over WebDAV and from the server's console moves files to the trash too.
- An administrator signed in to a Kalka server or Cloud workspace manages the team from Home's sidebar: People lists everyone with their role, which they change in place, and lets them disable or remove an account, send a password link, invite people by email or with a link to share, and revoke a waiting invitation; Team settings changes the team's name and whether people may sign in with a password, and opens the server's console for the rest.
- Kalka Fresh, a built-in component library of 28 design-forward pieces ported to HTML and CSS from Paper Shaders, Fancy Components, Cult UI and Codrops: live shader backgrounds, headline effects, glass and paper cards, buttons with rest and hover variants, hero devices and separators. Enable it in Manage libraries and insert its components from Assets; their colours follow the document's variables named ground, ink, accent, muted and line, and each one credits its source and licence. The design agent finds them by intent with `search_library_components` and places them with `insert_library_component`, as an optional toolbox for a page's strong moment.

### Changed

- Home has a sidebar: your workspace (this computer, or the Kalka server or Cloud workspace you are signed in to), Home, the places your files live, the documentation, and your account leading to Settings. On a phone it opens from a menu button. Home itself shows your recent files from every place, server files included; each place in the sidebar (Local files, Cloud storage, your server) lists its files in full at its own address.
- Settings opens in the same frame, its sections grouped as people look for them: Account (your picture, a pixel creature drawn for you until you choose a photo or draw another, your name with a live preview of your cursor as teammates see it, and the server or Cloud you're signed in to), Preferences (the theme picked from small windows, language, snapping, recovery), Shared storage, Images and photos, Kalka AI (connect an AI first, then the model that designs, with a model per task and the chat options folded below), External agents (your coding agents, browser agents, and Choose tool by tool as a page of its own, with the local server under Advanced settings), Usage and Diagnostics (now with rendering performance). Each section opens with a sentence on what it is for, in a column centered beside the sidebar; copy buttons are an icon in the corner. On a phone the sections open from the menu button and a close button leaves Settings.

### Added

- Documents carry their own fonts. Add font… in the font picker searches every Google Fonts family and other open-licence ones, previews each on your selected text, and saves the chosen family in the document with its licence file, so it draws the same offline, for teammates, and in exported HTML, which now embeds the fonts instead of naming a font service. You can also drop your own `.woff2`, `.ttf` or `.otf` files, with a reminder that their licence is yours to check, and the desktop app can install a family on the computer too. Fonts are saved in a `fonts/` folder of a Kalka folder or `.kalka` file and inside a `.fig` that Kalka writes. When a design you open or import names fonts it does not carry, a prompt offers to add those the free catalogue has in one click, and fonts it cannot find can be replaced from the font issues list. Agents find and add fonts with the `search_fonts` and `add_font` tools, and scripts with `kalka.searchFonts` and `kalka.addFont`.

## 0.2.0-beta.5 — 2026-11-21

### Breaking changes

- The self-hosted Kalka server now lives in this repository, under `server/`, and its image is still `ghcr.io/leyscore/kalka-server`. A server run in Docker behind a reverse proxy needs `KALKA_TRUSTED_PROXIES` set to the number of proxies in front of it (`1` for a single Caddy, Traefik or nginx, `2` with Cloudflare in front): without it the server no longer trusts `X-Forwarded-For`, so behind a proxy on a private network the rate limits on sign-in, setup, registration and password reset count every client together.
- A self-hosted server with single sign-on in Docker needs `KALKA_LICENSE_KEY` passed to the container at run time as well as to the build, since the image no longer contains the key; a server deployed from your own machine with `npm run deploy` needs it as a Worker secret.
- On a self-hosted server, single sign-on no longer links to an existing password account or administrator with the same email unless the identity provider created that account through provisioning or `KALKA_OIDC_LINK_LOCAL_ACCOUNTS=true` is set, and a linked account takes its role from the provider. An invitation created for an email address registers only that address, and making a viewer an editor or administrator needs a free seat.

### Added

- The user documentation is one click away: a Documentation button on Home and in the editor's left rail, and View › Documentation, open kalka.design/docs in the app's language.
- Connect Kalka to a self-hosted Kalka server in Settings › Server, signing in with a password or the server's single sign-on. Save on <server> in the Share panel puts a file on the server, where teammates open it from the new Server tab on Home and edit it together in real time, even when the person who shared it is offline; Kalka also keeps a Kalka file of each server document up to date for the server's export, WebDAV and backups, saving it as soon as the tab closes or is hidden; a file put on the server over WebDAV or restored from a backup opens in Kalka, a version uploaded over an open file replaces it for everyone in it, a rename reaches the server and the whole team, people appear under their account's name, and a file deleted on the server, or an address of one that does not exist, says so instead of waiting. A chip beside a server file's name shows its server, or View only for a viewer, whose edits are put back with a notice; Save on <server> confirms and, in the browser, copies the file's address. A link to a server file opened by someone not signed in keeps its address and asks them to sign in to the server it names, then opens the file; Settings › Server and Home's server list explain themselves and show errors in your language. A `kalka://server?url=…` link, such as the one a server's invitation carries, opens Settings › Server with the address filled in. Each server document has its own address, `/design/<id>/<name>`, which reopens it after a reload and opens it for a signed-in teammate; `?node-id=` shows one layer.
- In the browser, Back and Forward move between the documents you opened in tabs, as they do between pages.
- The web editor opens from a Kalka Cloud workspace already signed in to it, on one of its files or on a new file saved there, which can start from a frame size or a request to the AI agent.
- Kalka Snapshot, a Chrome extension, inspects any web page: hover to see an element's size, type, colors and layout, click to select it, ↑ for its parent, then ⌘C to copy it as layers that paste into Kalka with their styles, fonts, images and class names, or ⌥⌘C to copy it as HTML and CSS. With Tablet or Phone turned on, the copy also takes the page at 810 or 390 pixels wide and pastes as an artboard with those breakpoints, each layer showing what the page shows at that width.

### Changed

- Home's lists of files have their own addresses, `/files/recent`, `/files/storage` and `/files/server`, so a link or a reload opens Home on that list, in the web editor too; `/storage` still opens the storage workspace.
- The welcome is a page at `/welcome` with a few optional questions after the name: what you do, your company, position and team size, what you will design first and how you heard of Kalka, then connecting your AI or leaving it for later. Answers stay on this device and are sent nowhere. A link that opens Settings, such as a server invitation's, opens it and leaves the welcome for the next launch.
- Settings is a page of its own at `/settings/<section>`, filling the window instead of a dialog, with its content kept to a readable width: Back closes it, a reload or a link opens it on that section, and the open documents stay as they were behind it.

### Fixed

- Pasted HTML keeps a paragraph or heading hidden with `visibility: hidden` as a hidden layer instead of showing it.
- An address that names no page, such as `/files` or a mistyped one, opens Home instead of an empty window.
- Home's Storage tab is called Cloud storage, as in Settings.
- Errors and warnings in the Publish library, Rename selection and library update dialogs, variant authoring and Diagnostics show in the theme's error and warning colours instead of the default text colour.
- On the Variables page, moving from one variable to the next no longer blanks the inspector for a moment: it shows the new variable in place.

### Security

- The desktop app runs on Electron 44.10.2, which distrusts the compromised eMudhra intermediate certificates. The local MCP server uses MCP SDK 2.4.0, which fixes messages that could reach another session sharing a transport and fixes oversized requests that could exhaust memory. Chat replies and release notes are rendered with markdown-it 14.3.3, so crafted Markdown can no longer freeze the editor.
- In the desktop app, windows other than the editor, such as Software Update, can no longer navigate to a page outside Kalka or open new windows. Native calls from any page that is not Kalka's own are refused.
- The desktop app ignores `NODE_OPTIONS` and `--inspect`, loads its code only from its packaged archive (on macOS, after checking the archive against its hash), and encrypts its cookies on disk. Another program can no longer use these to run code as Kalka.

## 0.2.0-beta.4 — 2026-11-20

### Breaking changes

- Layers opened from a `.fig` file keep the GUIDs the file saved them under as their IDs, instead of `0:1`, `0:2`, and so on in reading order, so an ID stays the same after a save and reopen. IDs printed by `kalka tree` or MCP before this release no longer find their layers.

### Added

- Import a Claude Design project: drop its exported `.zip` on Kalka, choose File → Import Claude Design project…, or click Import Claude Design project… on Home; the desktop app also imports an unpacked project's folder through Open Folder. Each board becomes an artboard where the canvas had it, on its page, with its title; holes, loops, conditions and imported components are filled from the board's own logic, run in a sandbox as the board shows five seconds after it opens, or from its defaults when that logic cannot run. Uploaded images and fonts, and images kept as files of the project, come along, text fields show their placeholder, design system tokens become variables, and canvas titles and sticky notes become text.
- Hovering a choice in a property list shows it on the canvas before you pick it, for the layer and fill blend modes, the font family and weight, the text case, the horizontal and vertical text alignment, the shader preset, and the color and number variables of a field. Leaving the list puts the design back as it was, and nothing reaches undo, autosave or collaborators until you choose.
- Agents interview you before a new design: the agent asks what it needs, such as the business and its name, who the page is for, its sections, and colours to use or avoid, and each question appears in the AI panel one at a time with suggested answers you pick in one click, a field for your own, and Skip to let the agent decide. Agents over MCP, such as Claude Code, ask through the new `ask_user` tool.

### Changed

- An agent's work on the canvas loads calmly, block by block: each edit waits for its previous one to finish, then its new blocks load in order, a frame's background before what it holds and top to bottom, each first a soft cloud of pixel dots in the style of kalka.design, Kalka blue on a light backdrop and white on the dark canvas, with a few dots twinkling, which then lifts away as the content comes into focus; before an agent's first layer, the same cloud marks where its work will land. While it builds, the agent shows as a badge with a small loader on what it builds instead of a cursor flying about, Follow agents moves the view only when the work leaves the middle of the screen and no longer shows its banner (following someone on purpose still does), and the pulsing and green rings around an agent's layers are gone. With reduced motion or Reduce agent animations, edits still show at once.
- Agents check their designs against a larger anti-slop catalogue, now also returned by `get_design_guide` and shipped with the installable agent skill: besides stock gradients, glass and identical icon cards, it names coloured glows under buttons, middle dots between short phrases, 01 / 02 / 03 on things that are not steps, boxed closing calls with checklists and drawn look-alikes of the product, says what replaces each, and gives the page a world of its own instead.
- In the dark theme the pixel sky of the loading screen, the welcome screen and Home is the night of kalka.design's footer, night blue with fine stars and glowing four-point stars, and switching themes lets the night fall over the welcome screen and Home from the top like a veil, or lift for the day. The loading screen shows Kalka's K over that sky instead of blurred blue and white light, in the theme the app opens in. With reduced motion the sky switches at once.
- Variables open as a page in the desktop editor, over the panels and the canvas, instead of a dialog: the Variables button in the rail stays pressed while it is open and closes it on a second press, and choosing another panel or pressing Escape gives the canvas back as it was. Picking a variable for a property still opens the small list beside the field, and on phones and with the interface hidden variables stay a dialog.
- The welcome screen matches kalka.design: the pixel sky with drifting dot clouds whose dots twinkle on and off, the agent's cursor named Pebble and yours named as you type, and the name and agent buttons in a framed card, in light and dark themes.
- Home opens on the kalka.design pixel sky: the greeting and the request to the agent, the sizes to start a design with as chips drawn to their proportions, and Join room, Open, Open folder, Paste HTML and Open from a URL under them. Below, Recent and Storage tabs show files like frames on the canvas, with the last file opened in a double tile to continue it and the sample file listing the tour, the code view and the AI agent.
- Kalka's agent is called Pebble: the first agent working in a document always answers to Pebble, in its cursor label, comments (`@Pebble`) and version history, and agents beside it keep a callsign such as Fern.
- The agent avoids the look that reads as machine-made: it checks its brief against a list of generated-design habits, such as a cream ground with a serif display and a terracotta accent, purple gradients, reflex fonts, identical icon cards and an eyebrow above every heading, and picks again when its palette or type matches one.

### Fixed

- Exporting a frame that sits in a section, or a layer from inside a frame, as HTML, or as an image or PDF from the CLI, draws it where the page starts instead of moved by its position in its parent and cut off.
- Saving a Kalka folder writes every file aside before replacing any, so a crash or power loss during a save leaves the folder as the last save or the new one, never pages from both; a save cut short after it was all written is finished when the folder next opens.
- A document restored after a crash goes back to the `.fig` or `.kalka` file it was opened from, so saving it writes that file instead of asking where to save an untitled copy.
- In Chromium browsers, turning on Autosave for a file opened from disk asks for permission to write it then, so the first autosave is not refused for lack of a click.
- Native menu commands reach the editor when another Kalka window, such as Software Update, is in front, where Close closes that window; on macOS with no window open, a menu command opens an editor window instead of doing nothing.
- A Save As whose write fails leaves the document where it was, with its name and format, instead of pointing it at the file that was not written.
- When another program, such as a Kalka development server left running, already holds the local MCP server's port, Settings › MCP says that port 7600 is in use and what to do, instead of reporting that the server did not respond in time.
- When another app, git or a sync tool changes the open file while you have unsaved edits, Kalka keeps your edits and offers to reload the file instead of reloading it silently and dropping them with the undo history; with no unsaved edits it still reloads.
- The desktop app's native menu shows Autosave, Pixel Grid, Multiplayer Cursors, Rulers and the theme choices as they are; they all started checked, and clicking Autosave showed it off when it was on.
- On macOS, opening a document from the Finder, a `kalka://` link or the command line while Kalka has no window open opens an editor window with it, instead of keeping it waiting unseen; documents are never handed to the Software Update window.
- When several agents edit the same document at once, such as named agents in the chat and agents over MCP, undoing one agent's edit no longer also undoes what another agent changed while it ran.
- Undoing an agent's edit no longer deletes or brings back comments and frame reviews written while it ran, the agent's own included; comments stay outside the undo history.
- Recording or restoring a version stops when the document cannot be saved first, instead of recording what was on disk or reloading over the unsaved edits.
- The Versions panel shows why recording, restoring, fetching or publishing a version failed, such as a push the remote rejected, instead of clearing the message as soon as it appeared.
- Versions of a `.fig` or `.kalka` file kept in a Git repository record and restore that file only; recording a version used to commit every changed file in its folder, and restoring one put the whole folder back, discarding work in progress beside the document.
- Strokes thinner than a pixel, such as the 0.25 px borders common in imported `.fig` files, draw on the canvas and in image exports as faint as in Figma, getting stronger as you zoom in, instead of as full one-pixel lines; saved files keep the same CSS.
- Layers inside a mask that reach far past it, such as light rays in an imported page's masked background, are cut at the mask on the canvas and in HTML and image exports, instead of showing beside the page.
- Tailwind JSX and Storybook exports mask with a rectangle or ellipse mask's own paint, so a gradient mask fades the layers above it and a half transparent one lets them half through, instead of masking with the plain shape.
- Exporting a layer to PNG, JPG or WebP in the web app, or when the desktop renderer is unavailable, no longer draws neighbouring layers into the image when the layer holds a background blur or a blend mode; it is drawn alone, as Figma exports it.
- `kalka export` to PNG, JPG or PDF draws a layer whose shadow, outer stroke or overflowing children reach above or left of it in its place, instead of drawing it too high or too far left and cutting that part off.
- A group fits its layers again after one of them is resized with its handles, rotated, or given a new size or position in the properties panel, as in Figma, in the same undo step; undoing a rotation also lays its auto layout parent out again.
- Undoing the removal of the variable mode the document was showing shows that mode again, so layers bound to its variables take back its values.
- Showing, hiding, locking, unlocking and renaming layers, from the layers panel or with their shortcuts, can be undone, as in Figma; hiding or locking several layers at once is one step.
- Move to page can be undone, putting the layers back on their page in their place.
- Wrapping layers in auto layout puts the new frame where the topmost of them was in the stack instead of on top of everything, undo puts the layers back in their order, and redo lays them out in the same order as the first time.
- Undoing the binding of a colour variable to a fill or stroke gives the layer back its own colour instead of keeping the variable's.
- Redoing the creation of an instance brings back its layers as they were, so redoing a later edit to one of those layers applies again instead of doing nothing.
- Pressing Delete while the selection holds a page or the document itself, as an agent can select them, deletes nothing instead of recording a step whose undo froze the app.
- Deleting a page can be undone, bringing the page back with its layers where it was, and adding, renaming and reordering pages are undo steps too, as in Figma; a page deleted by mistake used to be lost.
- Undoing the deletion of several layers puts them back in their stacking order, also when they were selected from bottom to top, as in Figma; replacing a selection by pasting undoes the same way.
- An autosave that ends after a manual save started later no longer writes the older document back over the file, and no longer marks the document unsaved.
- A failing autosave says so, once until a save works again, instead of failing silently, and the changes the file is missing are kept for crash recovery meanwhile.
- Undoing an agent's edit no longer also undoes what you changed on the canvas or typed into a text layer while that edit was running; your change stays its own undo step.
- Restoring a version of a Kalka folder shows the restored document instead of failing to read it and keeping the old one on screen, which the next save then wrote back over the restored files; a `.kalka` file changed by another app reloads instead of failing to open.
- Saving a large document in the desktop app or a browser with file access no longer reloads it as if another app had changed the file, which cleared the undo history and dropped edits made while it was being written.
- Saving in the desktop app can no longer leave a damaged or empty file: a document, a Kalka folder's files and the app's own data are written beside the file and swapped in whole, so a crash, a full disk or a failed write keeps the file as it was.
- In the desktop app, a document open from a file reloads when the file is changed by an app that replaces it, such as git or many editors, every time instead of only the first time.
- A document saved to a file with autosave off is protected from a crash again: its unsaved changes are kept for recovery, where only unsaved new documents used to be.
- A variable mode an outer instance in a `.fig` sets on a nested layer for one collection keeps the modes that layer has in its other collections, and an override that clears a collection's mode lets the layer take its parent's mode again.
- A multicolour vector saved to `.fig` keeps each region's colour when it is edited in Figma, instead of Figma refilling every region with the layer's fill.
- A multicolour vector pasted from Figma keeps each region's colour instead of coming in all one colour.
- Duplicating a frame that holds a component and its instances keeps the copied instances on the copied component, and `appendChild` on a layer's own child moves it to the end, as in Figma.
- Component sets from `.fig` files that save no variant values, such as older community kits, list their variant options in Figma's order, and a variant property's default is the top-left variant's value, as in Figma.
- Component sets saved to `.fig` open in Figma as component sets with their variant values in order, and variants renamed or given a new property no longer leave Figma reporting the set as broken.
- Resaving a `.fig` keeps a change to the libraries it enables, instead of keeping the libraries it was opened with.
- Zoomed out, artboards show all their words: a snapshot taken while its fonts were still loading left their text out.
- Pasted or imported HTML draws as the page does: what its stylesheets say that a layer cannot, such as tiled dot patterns, masks, gradients with many stops and text filled by its background, is kept as CSS; inline SVG icons keep their drawing; a block pulled over a positioned one by a negative margin keeps its background under it, as CSS paints it; an open `<details>` stays open and a closed one's content stays hidden; text for screen readers only is a hidden layer; and words wrap and sit where the page put them.
- Pasted or imported HTML no longer moves blocks: one centered with `margin: 0 auto` drifted further off its artboard on every layout, a scaled or translated box was transformed twice, and a child of a box with a border sat a border's width off.
- In the web app, fonts with an optical size axis, such as Bricolage Grotesque or Fraunces, draw at the optical size of each text, as they do on the web, instead of one size drawn for small text.
- Files handed over by the kalka.design tools, such as Open .fig files, open in the web app; the tab ignored them because it did not recognize the site that opened it.
- The comment button in the toolbar shows as pressed while comment mode is on, instead of turning blank white while the move tool kept its highlight, including in the web demo, where it stayed unlit.
- Save as Folder asks for the new folder's name and place, as saving a file does, and creates it, instead of writing the document's files straight into the folder you pick; a folder that already holds other files, such as Downloads or a website project, is refused with a message instead of having its files under `pages/` and `assets/images/` replaced; an empty folder or a Kalka folder still works.
- An agent's reply over ACP, such as Claude Code, reads in the order it worked: each passage of text sits between the thoughts and actions around it instead of all the text joining into one block at the top, and a thought arrives as one block instead of a "Thought for 1s" row per fragment.

### Performance

- Typing and other edits no longer rebuild the app menu and command palette on every change, and the properties panel, Typography and Layout guides included, re-renders only the fields an edit changed instead of every field, with variable pickers, the HTML tag list and the export settings no longer redrawn on each keystroke, and dragging or resizing a layer no longer forces a layout of the whole editor on every frame, so typing, gestures and agents editing other layers stay smoother on slower computers.

## 0.2.0-beta.3.2 — 2026-11-19

### Added

- Named agents: start a chat message with `@Name`, such as `@Fern build the pricing section`, to add an agent that works at the same time as the main chat, in a tab of its own, with up to three agents per document. Each works under its name on the canvas, and an agent that tries to edit a frame another one is building is told who holds it and works elsewhere or waits. Named agents use the Design model through a direct connection (an API key or a gateway), and their conversations last until the document is closed.
- Agents manage Kalka's settings while they design: `kalka settings list` and the `list_settings` MCP tool show every setting they can change with its accepted values, and `kalka settings set` and `update_settings` now also switch Follow agents, the canvas background, the Code panel's first view, the AI chat's model profile (among those already set up) and its thinking level, applied at once in the open app. API keys, connections, and tool access stay out of reach.
- Kalka on the web opens a `.fig` file handed over by the free tools on kalka.design: choose a file there, press Open in Kalka, and it opens in a new tab without being uploaded.

### Changed

- The Comments panel's tabs are easier to read and wrap instead of cutting off Changes, and an empty tab shows its message centered under an icon.
- The canvas toolbar no longer has a "Describe a change…" field, which only opened the AI panel: press / to ask the agent about the selection, C to comment, or open the AI panel from the rail.
- The agent in Kalka's own panel follows an explicit design process: it reads the document, names its references, writes a brief, sets up variables, shared classes and components, lays out the page skeleton, builds and checks one section at a time, then adapts the phone layout. Agents over MCP read the same process with `get_design_guide`, and the chat now has the variable, page and component tools it needs on by default.
- `batch_update` applies all of its operations or none, as one undo step: a missing layer, a wrong value, or an unknown prop fails the whole call and leaves the document unchanged, where it used to apply the rest, write a wrong value as 0 or an empty name, and list errors.

### Fixed

- Nested instances in an imported `.fig` keep their own align, grow, absolute positioning and constraints instead of taking their main component's, so a component that fills its parent no longer stretches every nested copy of it.
- A `.fig` with a NaN or infinite number in a layer's size, position, stroke weight or other field opens with that field at its default instead of breaking the bounds of its page; wrapped auto layout lines saved as following the item spacing keep that spacing.
- Text ranges in an imported `.fig` are drawn in the paints of the fill style they name, also when an instance overrides the range.
- Saving a `.fig` after moving a component that has an instance in slot content no longer writes the component twice, so the file opens again.
- Layers in an imported `.fig` follow only the component property bindings Figma applies, from their parameter map, so a stale legacy reference no longer hides or retexts a layer that Figma draws.
- Variable modes from a `.fig` open in Figma's order with Figma's default mode, and keep that order, a newly chosen default included, through export; undoing the removal of a mode puts it back in its place.
- Saving a `.fig` with a vector mask, such as an imported SVG clip path, no longer fails: the mask is written as Figma's OUTLINE and reads back as a vector mask.
- Very large or deeply nested documents no longer overflow the stack when their layer tree is listed, and a parent cycle in bad data no longer hangs it.
- `get_jsx` with a `path` writes the complete JSX to the file instead of cutting it at 12,000 characters; a cut reply says how long the JSX is, and the MCP server with a root adds how to get all of it.
- A `.fig` whose component encloses another component holding an instance opens instead of failing with "Missing component", and a component enclosing one placed on another page is built whole when its own page loads.
- A `.fig` saves again after a layer of one of its components is deleted, instead of failing with "Missing checkpoint occurrence", and a page whose instance encloses a layer deleted inside a frame of its component loads.
- Saving a `.fig` after editing a component no longer moves the component above the other layers on its page, and loading pages no longer reorders the layers on the pages they read components from.
- A dashed stroke set in the properties panel keeps its dash pattern when a `.fig` is saved and reopened.
- Removing, adding or reordering a fill, stroke or effect in the properties panel keeps each variable binding on its own item instead of moving it to the next one.
- `save_file`, `new_document` and `close_file` refuse a path that does not end in `.fig` or `.kalka`, and name the `.fig` path to use, instead of writing a `.fig` file under another extension that could not be opened again.
- A layer pasted from Figma to replace one inside a rotated or flipped frame keeps the angle it was drawn at instead of turning with the frame.
- A `.fig` whose layer visibility is bound to a boolean or text variable opens instead of failing on Figma's `IS_TRUTHY`, the layer shows or hides as the variable says (text other than empty, "false", "no" or "off" shows it), and saving writes the binding as Figma does.
- A `.fig` with a variable whose value is a Figma expression, such as a formula or `VAR_MODE_LOOKUP`, opens instead of failing: Kalka keeps the expression without computing it, layers bound to it keep the values the file saved, and saving, copying and pasting carry the expression and the variables and modes it names.
- SVG export clips a frame's children to its rounded corners, and draws a corner radius larger than half a side as the canvas does instead of letting SVG flatten it.
- SVG export draws an exported flipped or rotated layer where the canvas does, instead of shifting it out of the image, and turns a rotated and flipped layer the way the canvas does.
- The MCP HTTP server no longer runs out of sessions after failed initializations, session-less GET requests, or cancelled tool calls: a session that does not initialize is closed at once, only an initializing POST opens one, a cancelled call is answered, and a session still answering a call is neither expired nor evicted.
- Video fills from a `.fig` draw their poster frame, as Figma does, on the canvas and in image and SVG exports, instead of nothing; saving keeps the clip and the poster.
- SVG export draws a background blur as Figma does, blurring what lies behind the layer within its outline, instead of blurring the layer itself.
- Instance texts in an imported `.fig` that keep their component's text style draw the style's size, font, line height, letter spacing, decoration and case and its variables, as Figma does, instead of values an override saved beside the style.
- A `.fig` whose components lead back into themselves opens instead of failing: a swap that points a nested instance at its enclosing component expands that component once more with its defaults, as Figma does, and an instance whose component would contain itself is left out.
- Pages of a `.fig` loaded after the first come in as the file has them, instead of resetting assigned icon swaps, variable modes and sizes by syncing each instance with its component when nothing was edited.

### Performance

- A large `.fig` page that takes the background reader more than 30 seconds to load is no longer abandoned and loaded a second time on the main thread, which froze the editor: the load reports progress and is only given up once it stops advancing.

## 0.2.0-beta.3.1 — 2026-11-19

### Changed

- Comment pins rest as small dots so the design stays in view, and grow to show their author when pointed at or open.

### Fixed

- The comment tool and C now work in a document opened after the editor started, such as the web demo.
- A comment that asks the document's agent by the name it answers under, such as `@Wren`, reaches it instead of waiting forever, and threads offer that agent once instead of as both `@agent` and `@Wren`.
- Images attached in the chat reach Claude Code and other coding agents that read images, instead of being refused for want of a Vision model.
- Resolving a comment from its thread on the canvas closes the thread and removes its pin.

## 0.2.0-beta.3 — 2026-11-18

### Added

- Comments: press C (or the comment button in the toolbar) and click a layer or a spot to pin a thread; it moves with its layer, answers and resolves in place, and the Comments panel in the rail lists threads open and resolved. Mentioning `@agent` asks the document's agent, whose answer lands in the thread; with no agent set up in the app, the request waits on its pin for an agent connected over MCP, which receives it in its next tool result. Shift+C shows or hides pins, and comments are saved with the document.
- Press / to ask the agent about the selection: its conversation opens with the selection attached and the field ready. The canvas context menu offers the same, and Comment.
- Watching agents work: agents say what they are doing with `set_status`, shown after their name on the canvas and listed in the Agents tab, and are reminded to until they do; a dashed frame shows where an agent's work will land until it starts, and after a request the view goes to the first thing it makes when that lands out of view.
- In the desktop app, the History panel restores a version in one click: what the folder holds now is recorded as a version first, so nothing is lost, and the document reopens as it was. Versions name the agents whose changes they hold, and the history groups them in stretches of work by person, with those agents.
- The Changes tab lists each agent's changes, a burst per agent and page, and puts a page back to before one in a step undo takes back.
- A top-level frame can be marked ready for development from its context menu; a badge shows who approved it, and it goes back to needing review as soon as anything in it changes. Agents read it with `get_frame_reviews`.
- A `/design-system` skill and a design guide every agent can read (`get_design_guide`) have agents decide a direction, set up variables and components, and compose screens from instances; `write_html` places a component with `<kalka-instance component="Button">`, and `create_instance` takes a parent.
- Agents change part of a layer with `edit_html`, an exact find and replace in its HTML, instead of rewriting the whole section.
- After an agent writes, its tool results name the artboards it changed and has not looked at yet, with what to check (fit, spacing, hierarchy, contrast, alignment, real content), until it takes a screenshot of each.

### Changed

- A conversation with Claude Code, Codex or Gemini CLI reopened from history continues: the new session is given the conversation so far, instead of the conversation being read-only.

### Fixed

- In the desktop app, agents' JSX (`render`, `node_replace_with`) and the Code panel's live preview run again; the app's content policy blocked them.
- The History panel works for a document whose folder is reached through a symbolic link; git reported it as outside its own repository.
- Agents' writes no longer stall until they time out when the Kalka window is hidden or behind other windows.
- An element with a margin in a flex column written by an agent stays in place, instead of moving further down with every layout.
- Classes in a `<style>` block written by an agent are all kept, also those its first HTML does not use yet, and style HTML written in later calls.
- `update_css_class` reads shorthands such as `padding: 0 28px` and `background`, and line heights and letter spacing relative to the font size; what a class cannot hold, such as a width on a box class, is reported to the agent instead of dropped silently. HTML that arrives with its tags escaped is decoded instead of drawing its source.

## 0.2.0-beta.2 — 2026-11-16

### Fixed

- A coding agent such as Claude Code ends its turn in the conversation when it has replied, so you can write the next message instead of waiting on a reply that never finished.
- A conversation is named after what you wrote, and reopens showing it, without the project instructions sent along with it.

## 0.2.0-beta.1 — 2026-11-16

### Added

- Agents can be given skills, rules and documents. Kalka comes with seven design skills, asked for in the conversation with a slash: `/direction`, `/landing-page`, `/copy`, `/critique`, `/responsive`, `/polish` and `/anti-slop`. You can turn any of them off and add skills of your own, kept in the app and offered in every document. A Kalka folder keeps, in an `instructions` folder it starts with, a summary and rules read with every conversation, its own skills, which add to the others or replace one by name, and documents cited with an at sign (`@brief.md`). Typing `/` or `@` in the conversation lists them, a line under your request says how many instructions went with it, and the Instructions panel, under the agent in the rail, shows them all. Markdown files open as they read, with their text one press away to write them; in the desktop app the project's files are written there.
- The Folder panel lists a document's files as a tree, each kind with its own icon and color, and opens one in place of the canvas when clicked: code with line numbers, or the picture. A page opens on its clean HTML, as exported, with the file as saved one press away. While a file is open, the top bar shows its path and the way back in place of the screens, zoom, and preview. In the desktop app it is the folder the document is saved in, with what Git says changed; in a browser, or for a document not saved as a folder, it is the folder Kalka would write. In the desktop app, **Save As Folder…** there writes that folder to the computer, which is how an imported `.fig` becomes a Kalka folder.
- In the desktop app, the History panel keeps a folder's versions in Git, as a timeline, and publishes them online: paste the address of an empty GitHub repository (or any `https://` or `git@` Git address) to connect it, then each recorded version is published too. When Git has no name and e-mail to sign versions with, the panel asks for them and keeps them in the folder. Signing in uses the Git already set up on the computer, and a history Kalka starts ignores `.DS_Store` and `Thumbs.db`.

### Changed

- The sample document, opened from the home screen and on demo.kalka.design, is now Learn the basics: one page of six lessons drawn on real layers, from selecting and moving to the agent and the folder, with the shortcuts to keep. Kalka's landing page is no longer the sample.
- The editor has a new shell. A top bar holds the logo, which opens the File, Edit, View, Object, Text, and Arrange menus outside the macOS desktop app, the document's name with undo and redo, the screens of the page in the middle with a plus to add a tablet or phone breakpoint, then the agent, zoom, preview, and sharing. An icon rail at the left edge switches the left panel between the agent, Instructions, Layers, Assets, Code, Folder, History, and the design check with its problem count; the right panel is Design alone. The highlight glides to the entry chosen in the rail and its lists, as in the page list.
- The editor is neutral: no colored light behind the canvas, opaque panels, and greys without a blue tint in both themes, so the app's own colors never tint the design. Its icons come from Hugeicons instead of Lucide.
- The agent's conversation opens in the left panel, from the rail, the sparkle in the top bar, or a field at the end of the toolbar. It reads calmer: the agent's replies sit on the panel as plain text, and a run of tool calls is one line, with Kalka's loader and what the agent is doing while it works, then the number of actions; the calls open on a click.
- Connecting an AI takes one choice instead of four steps: pick an agent already on this computer (Claude Code, Codex, Gemini CLI, Pi) and it connects, or pick a provider, paste its key, test it, and start. The same choice is in the agent's panel, in Settings › AI, on Home, and after the welcome; guided setup stays in Settings for several models and roles.
- Cursors on the canvas are a plain arrow with a filled name tag. An agent's has a sparkle before its name, and is orange when you work alone, so it never reads as yours.
- A layer whose name differs from its HTML shows its first class, or its tag, beside its name in the layers panel.
- Design check markers are off on the canvas until you turn them on from **View › Design Issues**.
- Home opens on the Kalka mark, the greeting, and the request to the agent centered on the brand backdrop, with joining a room, opening a file, and a new blank design under it; settings are a button in its corner.
- The welcome is one screen instead of three steps: your name, with Kalka drawn as a selected layer, and one button that connects the agent already on your computer, with driving Kalka over MCP beside it and skipping in the corner. Theme and code format stay in Settings.
- The editor tour goes through what is new for someone coming from another design tool: layers as elements, live code, screens, the agent, the folder and its history.

### Fixed

- On macOS, a copy of Kalka that cannot install updates because it is not signed offers to download the new version instead of a Restart Now button that did nothing, and a refused update is reported when restarting.
- Following an agent survives a click on the canvas and zooming, so you can select and edit beside it; scrolling the view away still stops following.
- On a demo site such as demo.kalka.design, the root opens the demo document and no welcome, AI setup, or recovery dialog appears, including on later visits answered from the browser's cache. The demo opens on the first screen of Kalka's landing page instead of the whole page at 11%.
- The two center pins of the constraints diagram cross in the middle of the box instead of sitting side by side.

## 0.1.0-beta.6 — 2026-11-06

### Changed

- Classes HTML export shares between layers named differently are named after what the layers are, such as `row` or `box`, or the one declaration they share, such as `flex-shrink-0`, instead of after the first layer, and a layer's own class reads apart from a class it already carries (`logo-link` beside `logo` instead of `logo-2`).

### Fixed

- OpenAI- and Anthropic-compatible servers on your own machine or network, such as LM Studio, Ollama, and llama.cpp, connect without an API key, and a base URL without a path, such as `http://localhost:1234`, uses its `/v1` API. In the desktop app, replies from any model stream in as they are written instead of being cut off after 30 seconds, so slow local models finish; a request ends only when the server sends nothing for five minutes (#1).

## 0.1.0-beta.5 — 2026-10-19

### Changed

- On Windows and Linux the minimize, maximize, and close buttons sit on the app's own backdrop instead of a band of solid color.

### Fixed

- The macOS app downloaded from the website opens instead of being reported as damaged: builds without an Apple certificate are now signed ad hoc as a whole, so macOS asks once to allow an unidentified developer, in System Settings › Privacy & Security › Open Anyway.
- The macOS installer window shows its whole footer instead of cutting it under the window's bottom edge, and tells how to allow the first launch on current macOS.
- Parts of the canvas, such as whole blocks of a large imported page or the page's own background, no longer go missing at low zoom on some graphics cards: the canvas becomes a single compositor layer only while it pans or zooms.

## 0.1.0-beta.4 — 2026-10-19

### Added

- The Export panel exports HTML: a standalone page saved as a zip with its stylesheet and images in a `<name>.assets` folder beside it, in the browser and the desktop app, or as one self-contained `.html` file with **Single file, images embedded**.

### Changed

- `kalka export -f html` writes images as files in `<name>.assets/images/`, named by their content and linked relatively, instead of embedding them as Base64 data URLs; a standalone page links its CSS from that folder too. `--assets inline` keeps the previous single file. The Code panel's HTML/CSS shows image paths instead of data URLs, and small SVG pattern tiles and masks stay inline everywhere.
- `get_html` names images `kalka-image:<hash>` and lists their type and size instead of returning their Base64, and `write_html` takes those references back as the same images.
- HTML, Tailwind JSX, and Storybook exports read like hand-written code and draw the same in Chromium: styles several layers repeat become named classes (in a `<style>` at the start of an HTML fragment) while each layer keeps its own size and place inline; measured lengths keep two decimals at most, only where the browser lays them out at the same place (`7482.765625px` becomes `7482.77px`); declarations the browser applies anyway, such as `min-width: 0` outside flex lines, go; padding, borders, and growth become their shorthands; children of a free-layout frame that already sit in a row or a column are laid out with flex; and the editor's `data-kalka-*` attributes are left out, a shader layer's settings now travel in `data-shader`. Generated class names no longer take a class the markup already uses, which restyled other layers on standalone pages, and pretty standalone pages no longer re-indent multi-line text.
- The desktop app draws its tab bar up to the top of the window, where it acts as the title bar: drag it to move the window or double-click it as you would a title bar. The macOS traffic lights sit inside it, and on Windows and Linux the minimize, maximize, and close buttons are drawn over its right end in the app's light or dark theme.

### Fixed

- The sample document's headings and paragraphs draw as designed instead of with stray indents, lines pushed down, and text hidden under the next section.
- An imported `.fig` frame set to hug whose layers all fill it keeps its size, as in Figma, instead of collapsing and emptying galleries and image grids.
- An imported `.fig` frame with more padding than size, as captured scrolling tickers have, keeps its size and shows its content where Figma does instead of growing and pushing the content out of view.
- Images set to Crop in an imported `.fig` file show the part of the picture Figma shows instead of the whole picture squeezed into the layer, and save back as Crop.
- A rotated layer in auto layout takes the space of its rotated bounds, as in Figma, so tilted cards in imported files no longer squeeze or overlap their row.
- Imported `.fig` text keeps the line height it sets where Figma laid it out with it, instead of the font's own taller line, so headings no longer grow and push the content below them down.
- Auto layout set to Auto spacing ignores the item spacing it keeps, as Figma does, instead of adding it and pushing the last layer out of the frame.
- PNG, JPG and PDF exports of a layer whose content reaches past it no longer show scrollbars.
- PNG exports from the desktop app and the CLI are transparent where the layers draw nothing, as in Figma, instead of white.
- Symbols a text's font lacks, such as ✕, ◆ or ⚙, draw in Noto Sans Symbols 2 as in Figma, on the canvas, in its layout and in image exports, instead of in a system font of another width that moved the text after them.
- Pages laid out out of view, exports, and the CLI measure text with its web font for every character, instead of a fallback for characters the text loaded first did not use, which set some text narrower and moved the layers beside it.
- Images in `.fig` files saved by older versions of Figma, which keep them inside the document itself, show instead of an empty layer.
- Imported `.fig` text with Auto or a percentage line height sets its lines whole pixels apart, as Figma does, so a 12.5px text is 16px a line instead of 16.25px and lists no longer drift down.
- Text in `.fig` files saved by older versions of Figma keeps the line height Figma laid it out with, also in instances that set another font, instead of shrinking to its font size and pulling the layers below it up.
- Inter text in documents imported from `.fig` files or pasted from Figma uses Inter 3.19, the version Figma lays text out with, on the canvas, in its layout and in exports, so words no longer run together and headings no longer wrap where Figma keeps them on one line; Kalka folders save the choice, and documents made in Kalka keep Inter 4.

### Performance

- The desktop app's home screen can be used after about 0.7 s instead of 1.9 s on a recent Mac, and 1.2 s instead of 2.1 s on a machine four times slower without a GPU: the boot splash fades for 160 ms as soon as the first screen is painted instead of staying at least 1.3 s, and the home screen loads 4.1 MiB of JavaScript instead of 8.4 MiB, since the editor, the AI chat and its model SDKs, collaboration, CodeMirror and the settings, setup and library dialogs load when they are first used. A document opened at launch shows in place of the splash.
- The MCP server starts once the app is idle after its first screen, at most 3 s later, instead of before the files passed at launch open; clients still find it on the same port while Kalka is open, and **Settings → MCP** or an ACP agent starts it at once if it is still waiting.
- CanvasKit, 7 MiB of WebAssembly, loads only when a feature needs it, such as a boolean operation, flattening, a raster export or thumbnail drawn with Skia, an agent's tool call, a layer attached to a chat message, or the recovery snapshot of an unsaved document with text, instead of with every document: an empty document's page holds about 30 MiB less, and about 50 MiB less without a GPU.
- Only artboards on screen or about to be keep a live page: those a few screens away show a snapshot, farther ones a placeholder of their fill, and on a view zoomed out to 25 % or less artboards small enough show a full-resolution snapshot, except the one holding the selection. They come back as the view rests near them, and edits to them are laid out and drawn as before. On a machine four times slower without a GPU, panning and zooming a page of 20,000 layers drops 0.6 % and 0 % of frames instead of 24.5 % and 20.5 %, and a page of 500 frames opens in 0.8 s instead of 6.2 s and holds 513 MiB instead of 1.3 GiB.
- An idle editor no longer redraws its canvas and overlay every frame: idle CPU stays near 0.1 % whatever the document's size, down from 1.1 % on documents of 2,000 to 20,000 layers.
- Without hardware acceleration, or with the system's reduced transparency, panels and menus drop their background blur and turn nearly opaque, and the backdrop's lights become gradients instead of blurred discs: on a machine that draws in software the page holds about 100 MiB less on the home screen and every repaint costs less.
- Typing in a text keeps up on large documents: on a page of 20,000 layers, 95 % of frames take at most 23 ms instead of 85 ms on a recent Mac, and 38 ms instead of 294 ms on a machine four times slower without a GPU. The Lint panel, the missing-font warning, the design check, the shared style pickers and the canvas overlay's labels, layout grids and component set borders now follow the layers an edit touched instead of going through the whole page or document on every keystroke, and the Lint panel does nothing while it is hidden.
- Panning and zooming a page of 20,000 layers drops no frames on a recent Mac instead of about a quarter of them: the canvas moves as one compositor layer instead of placing every artboard's layers into compositor layers again each frame, which also keeps dragging, resizing and typing from slowing down as a page grows.
- Dragging and resizing a layer costs what the layer moves, not what its artboard holds: dragging a card on a page of 20,000 layers drops 3 % of frames instead of 54 % on the slower machine, and none instead of a quarter on a recent Mac.
- Large `.fig` files open faster and hold less memory: a file of 20,000 layers opens in 1.6 s instead of 2.3 s on a recent Mac and in 3.1 s instead of 6.3 s on the slower machine, one of 2,000 layers in 0.38 s instead of 0.53 s and 1.05 s instead of 1.52 s, and the open document holds about 270 MiB less on a recent Mac. The page shown is laid out once, by the canvas, instead of first in hidden frames, a page switch on the canvas does the same, and the reader sends the editor only the fields that differ from a new layer's.

## 0.1.0-beta.3 — 2026-10-18

### Breaking changes

- `@kalka/core/editor` records an AI or automation edit as a `DocumentChange` instead of a `PageChange`: `isEmptyPageChange` and `graphFromPageChange` are now `isEmptyDocumentChange` and `graphFromDocumentChange`, the editor's `capturePageChange` and `restorePageChange` are `captureDocumentChange` and `restoreDocumentChange`, and `pushUndoStep` records such an edit as an undo step of its own.
- `VectorizedPath` from `@kalka/core/vector` replaces `clipNetworks` with `clips`, each the clip path's `id` and one network per clip shape, and adds `elements`, the groups and shape a path was drawn from. `SVGVectorizeResult` adds `texts`, the SVG's text placed in the target space, and `SVGImportData` from `@kalka/core/io` adds the root `name` and whether the SVG is `sized`.
- `@kalka/core/layout` no longer depends on Yoga (`yoga-layout`) and computes no layout itself: `computeLayout` and `computeAllLayouts` hand layers to the browser engines installed with `installLayoutEngine`, the latest first, and leave layers as they are without one. `BrowserLayoutEngine` lays layers out in any browser page, `scriptLayoutPage` in one reached by script, and uninstalling an engine gives layout back to the one installed before. The CLI drops `KALKA_LAYOUT=yoga`: without the desktop app's render host, or with `KALKA_LAYOUT=stored`, `kalka export`, `eval`, `convert`, `lint` and `tool` keep the layout the document saved and say so.

### Added

- `find_nodes` finds layers by CSS value or variable for bulk edits and token migrations: a color in any notation (hex, rgb, hsl, oklch, with alpha and a tolerance), lengths in px or rem, any declaration of a layer's CSS, the layers bound to a variable directly or through an alias, and the layers holding a variable's value without binding it, each with the field to bind. Names and text take `*` and `?` wildcards, searches cover the current page, another page, the selection, a layer, or the whole document, and results are capped with a total count. It also works while Kalka shares only the selection.
- MCP clients that support elicitation are asked for the user's decision where an agent should not guess: `close_file` on a document with unsaved changes offers save, discard, or keep open, and `delete_collection` asks before removing a collection whose variables layers are bound to, since undo does not bring them back. Clients that support sampling also get `name_layers`, which renames layers still called "Frame 12" or "Rectangle 3" with names the client's own model suggests, sending it only each layer's type, size, layout, child types, and first texts, in one undoable step. Clients without these capabilities keep the previous behavior. `list_documents` reports whether each document has unsaved changes.
- Settings › MCP connects Antigravity, Kiro, and Zed in one click, and Claude Desktop can install Kalka as an extension from the `.mcpb` bundle the desktop app ships with.
- Switch a frame, group, or section to another of the three from the layer type menu in the properties panel header, as in Figma: a frame becomes a group that keeps its layers, effects, and opacity and fits them; a group becomes a frame of its bounds that clips; a frame or group on the page or in a section becomes a section that keeps its fill, strokes, corners, and layers where they are; and a section becomes a frame that clips. Section is unavailable inside a frame, and a section holding a section cannot become a frame.
- `kalka export -f storybook --framework vue` or `react` also generates Slider, Progress, Number field, Text field, and Textarea components: number controls bind their value within the range the behaviour sets, with a range control and a story at each end, and text fields draw a native `input` or `textarea` whose empty design is the placeholder.
- Storybook export opens each story file with a `Default` story and tags the other stories `variant` and the file `kalka` and its page, so Storybook's tag filter can show one story per component or hide a page; a rules file (`kalka.stories.json`, or `--rules`) leaves components out, keeps `Default` alone, lays a set out as a gallery, or renames titles, matched by page and component name. Stories ship the fonts their text uses and the document's design variables as custom properties, in `kalka/<document>/` (`--fonts none` ships no font files), and static variants draw as they stand alone.
- With `--framework vue` or `--framework react`, Storybook export makes every component set or component a Vue or React component, also without a behaviour: variant properties are `data-*` props, boolean properties show or hide their layers, and slot properties are a named `<slot>` or a `ReactNode` prop; a rule's `"generate": false` keeps static stories. A set whose file records no default variant rests at its top-left variant, and exporting again into a folder holding generated components works.
- Paste SVG markup copied as text, such as from a code editor or Figma's Copy as SVG, as layers.
- Import SVG markup with `figma.createNodeFromSvg(svg)` in the plugin API, as in Figma: it builds the same layers as pasting the SVG, on the current page at its origin.
- Copy properties and Paste properties (<kbd>⌥</kbd><kbd>⌘</kbd><kbd>C</kbd>, <kbd>⌥</kbd><kbd>⌘</kbd><kbd>V</kbd>, in the Edit menu and under Copy/Paste as in the canvas menu) carry the look of one layer to the selected layers through the system clipboard, to and from Figma, as in Figma: fills, strokes, effects, opacity, blend mode, corners, linked styles and variables, auto layout between frames, and text style between text layers, plus the CSS the layer keeps as written, apart from what places it such as margins, its live shader, and its HTML classes. Position, size, rotation, content, and the HTML tag stay.

### Changed

- The desktop app asks whether to save changes before closing a tab, the window or the app in Kalka's own dialog instead of the system's message box: <kbd>Return</kbd> saves and <kbd>Esc</kbd> cancels, and quitting with several unsaved documents asks once, listing them, with Save All, Review (each in turn) and Discard All. If the editor stops responding, the system box offers to close anyway.
- Size cards and recent documents on the home screen no longer cast a blue shadow on hover.
- On Windows and Linux the desktop app shows Kalka's own menu in the sidebar, as on the web, instead of the native menu bar across the window; its keyboard shortcuts still work.
- The macOS installer window is titled Kalka and shows Kalka's own design: the mark, an arrow from the app to Applications, and how to open an unsigned beta the first time.
- Pages other than the one in view, export copies, previews and artboards still loading are laid out by the browser in hidden frames, as the canvas lays out the page in view, instead of by a second engine that could place layers differently.
- With the system set to reduce motion, the outline of a layer an AI agent is working on holds steady instead of pulsing, and a finished layer's glow shows without fading, like the agent's other animations.
- Connecting an MCP client keeps the comments and layout of its configuration file, including Codex's TOML and JSON with comments, backs the file up before changing it, and writes nothing when Kalka's entry is already current. On macOS and Linux the desktop app reads the whole login-shell environment to find agent CLIs, so a banner printed by a shell profile no longer hides them.
- MCP clients and the built-in AI chat get `use_figma`, on by default, which runs a Figma Plugin API script on the open document as Figma's tool of that name does, so scripts and skills written for it run locally. It returns the script's value with the layers it created, changed, and removed and its console output, records each call as one undo step, and names any Plugin API member Kalka lacks; `KALKA_MCP_DISABLED_TOOLS=use_figma` turns it off for MCP. Scripts also get Figma's `figma.variables`, `node.setBoundVariable`, `node.boundVariables`, paints bound with `setBoundVariableForPaint`, explicit variable modes, `figma.setCurrentPageAsync`, `getStyledTextSegments`, and `{ unit, value }` line height and letter spacing.
- In scripts, `setProperties` switches an instance's variant alongside its other properties, and fails without changing anything when no variant has the values or a swap is unknown, with Figma's messages; `resize` places a frame's layers by their constraints while `resizeWithoutConstraints` leaves them, and an instance's layers follow their constraints either way. `kalka eval -o` lays out a script's edits before saving, and `@kalka/core/figma-api` exports `flushPendingLayout` for hosts that save scripts' results.
- The Layout guide section follows Figma: each guide is a row with a summary such as "5 columns" or "Grid 10px" that switches between grid, columns, and rows, with its settings behind the row's icon, including Auto counts. With several frames selected it lists their guides while they match and edits every frame in one undo step, and offers Add, which gives each frame one new guide, while they differ; a new guide is Figma's 10 px grid.
- A click up to 3.5 screen pixels outside a shape selects it, as in Figma, so hairlines and small dots are easy to pick; a frame's edge stays exact. A click on a section's empty area selects the section while a drag there still selects the layers inside it, and a right-click over the empty area of a frame with layers, or of a section, selects it for the menu.
- With nothing selected, a layer copied out of a frame or section pastes back into it, or onto the page in the middle of the view when that place is out of view, as in Figma.
- In scripts, new frames and components hug along their main axis, which auto layout keeps when a script turns it on, a resize fixes a hugging auto layout frame's axes, and a grid fixes both, as in Figma. `instance.overrides` lists each layer edited in an instance with Figma's field names, `resetOverrides()` returns the instance to its component while keeping component property values, setting a field to the value it has no longer counts as an override, and `counterAxisAlignContent` is refused on a layer inside an instance.
- Double-clicking an auto layout gap on the canvas edits it like a padding, as in Figma, in an editor over the gap's tick; padding and gap values show in pills as wide as their value in Figma's colors, and the value editor closes and keeps its value when the selection, page, or document changes or the frame is deleted.
- Trackpads and mouse wheels pan and zoom the canvas as in Figma. A two-finger pan moves the canvas twice as far, up to 120 px per scroll event. A pinch zooms as far in the desktop app and Safari as in other browsers, where it zooms a little less than before, and in the desktop app and Safari a pinch over Preview's live controls now zooms the canvas, where it did nothing. On Windows each mouse wheel notch pans 16 px instead of 100 px, and notches less than 50 ms apart pan up to 120 px each.
- Import SVG as editable layers, as pasting it into Figma does, from `import_svg`, dropped files, and pasted markup ([#734](https://github.com/open-pencil/open-pencil/issues/734)). Each `<g>` becomes a group, each shape its own vector, and each `<text>` a text layer with its fonts, loaded before it is placed, `<tspan>` styles, alignment, and rotation, named after its `id`, element opacity is kept, and clipped content sits in a clip path group whose mask is drawn from the clip's shapes, on the canvas and in HTML exports. The imported frame is white, clips its content, and is named after the root `<svg>` `id`; an SVG without a size imports as a group. Shapes are no longer merged into one multi-color vector, and a group with a mask spans the mask and the layers below it, not the masked layers.

### Fixed

- Sharing a document for collaboration works again: starting a room failed with "action type string \"agent-preview\" exceeds byte limit", because the channel for agents' previews had a name longer than the peer-to-peer library accepts.
- Connecting Claude Code from Settings › MCP works in the Windows desktop app when the `claude` CLI was installed with npm, instead of failing with "Claude Code refused to add Kalka": the CLI now runs through `cmd.exe`, Kalka is added with `claude mcp add-json` in place of an earlier entry, and when the CLI still fails Kalka edits `~/.claude.json` itself and shows the CLI's output under Details. Errors while connecting a client appear in the app's language.
- When a coding agent's or provider's sign-in expires, as with Claude Code's "OAuth session expired", the AI chat and its notice offer Reconnect instead of a Retry that cannot work: a coding agent signs in again over ACP, or the chat shows the terminal command that signs it in, such as `claude` then `/login`; OpenRouter runs its sign-in again; other providers open Settings › AI & agents on the model whose key was rejected. The chat then offers to resend the message. Diagnostics keep the agent's error message and code instead of `[object Object]`.
- The sample document opens in the Windows desktop app instead of failing with "A page is missing: pages/english.html": the bundled archive named its files with Windows separators.
- Wrapped auto layout rows stay packed at the top of a taller frame, as in Figma, instead of spreading over it on the canvas and in HTML exports, and rows a frame wraps keep no gap between them unless one is set.
- A layer set to fill along a frame that hugs that axis keeps its own size, as in Figma, instead of collapsing to nothing on the canvas, as some layers of imported `.fig` files did, and shrinks to the space left when that frame is itself stretched or grown by its parent.
- Layers inside a flipped frame keep their place when the canvas lays the frame out, instead of moving to their mirrored position.
- Pattern fills draw on the canvas, in HTML exports as a repeating background, and in SVG exports as an SVG pattern, instead of not at all, and the copies a hexagonal pattern offsets by half a tile draw whole instead of cut off where tiles meet.
- Tiled image fills repeat on the canvas and in HTML and SVG exports at the image's own size times the paint's scale, as Figma's `scalingFactor` does, instead of stretching one copy over the layer on the canvas, one copy in SVG exports, or tiles sized by the image transform in PNG and PDF exports, which Figma uses only for cropped images.
- Selecting text set on a path shows its curve, a band along the lettering, and a handle where the text starts, with the resize handles on the box the lettering fits, instead of a plain box around the layer.
- Text set to align to the middle or bottom of a fixed-height box draws there on the canvas, while editing, and in HTML exports, instead of at the top. Older browsers without `align-content` on blocks (before Chrome 123, Firefox 125 and Safari 17.4) still draw it at the top.
- A quick click or trackpad tap with the text tool on an empty part of the canvas opens the new text for typing, instead of leaving an empty layer that took no input.
- A copy inside an instance that sizes itself to its own content, such as a badge's count or an auto layout frame that hugs layers the instance shows differently, keeps its size through a component edit and as a `.fig` file opens, and text an instance property sets is measured again. An instance that clears a fill, stroke, effect, or text style its component applies keeps it cleared after a `.fig` save.
- Layout guides set in the panel or by a script save to `.fig` files, including Auto counts, and scripts read and set `layoutGrids` in Figma's shape whichever shape a file gave them.
- Resizing an instance by a handle no longer makes the size of every layer its constraints move an override, so a later component edit still resizes them.
- A text copy restyled in an instance keeps its own size through a component edit, a layer that fills its parent takes the size layout gives it rather than the component's, and frames that hug their layers paste and save into Figma at their size, stretched children included.
- Path editing closes when its vector is deleted, by undo or a script, or another document opens, instead of staying open on a layer that no longer exists.
- Undo takes back what the AI chat, an MCP client, or the CLI changed on other pages, to pages themselves, and to variables and collections, not only on the page the edit ran from, and the chat's change review shows a change made on another page or one that removed the page it ran on. A script's `null` result reaches the agent as `null`, and every script result is sent as the JSON MCP and the CLI print.
- The AI chat's agent, its cursor, and its working note show on the page a call edited, such as a script that edits another page, while the chat keeps working on its own page and your view follows only when following agents is on.
- Crash recovery, chat history, diagnostics, local files, libraries, saved credentials, and the sync outbox keep saving after Safari suspends the tab. Safari closes their IndexedDB connections without telling the page, and every later write failed with "The database connection is closing" until the page was reloaded.
- Undoing or redoing back to the last save shows the document as saved again, unless a collaborator or another change outside undo changed it since.
- Tailwind exports keep corner radius: Tailwind JSX and HTML with Tailwind classes write radius from Tailwind's radius scale, such as `rounded-xl` for 12px, instead of classes like `rounded-3` that Tailwind v4 does not generate, and other values as `rounded-[20px]`.
- The AI provider list labels its "Your agents" and "Providers" groups in the app language instead of always in English.
- People who join a shared room see and edit the document's variables: collections, modes, and values reach everyone in the room, layers bound to them follow, and two people editing different modes of one variable both keep their change. Which mode a collection shows stays each person's own.
- SVG markup that starts with a byte-order mark imports instead of reporting no supported elements.
- `figma.loadFontAsync` in scripts and `use_figma` loads the font, so text measures with it, instead of doing nothing; a font that cannot load is skipped rather than failing the script.
- Editing a layer of a damaged file whose layers name each other as parents no longer freezes the editor.
- On laptop screens the layers and properties panels keep a readable width, 216 and 240 pixels at least, instead of shrinking with the window to where labels were cut off and spilled over each other, including when a layout saved on a wider screen opens. Layer names use the room a row's lock and visibility buttons left empty until the row is hovered, and the File and Assets switch and search fields end long translated labels in an ellipsis.

### Performance

- Desktop installers are less than half the size: the macOS DMG is about 140 MB instead of 330 MB, and the installed app about 330 MB instead of 1 GB, because the app no longer carries the repository's `node_modules` next to the code it already bundles.
- Joining a shared room is faster: the document a person receives on joining is compressed, about a twelfth of its size before, and edits travel in Yjs's more compact encoding. Rooms of earlier builds and this one no longer meet.

## 0.1.0-beta.2 — 2026-10-17

### Breaking changes

- The app renders `render` JSX itself and no longer accepts the pre-rendered tree that earlier versions of `kalka-mcp` send, so an older `kalka-mcp` fails to render into this app version; update it with the app.
- `exportFigFile` from `@kalka/core` takes one options object, `exportFigFile(graph, { ck, renderer, rasterize, pageId, renderHeadlessThumbnail, documentName })`, instead of positional CanvasKit, renderer, page, thumbnail, and rasterizer arguments.
- `computeImageHash` from `@kalka/core` and `@kalka/scene-graph` returns the hex SHA-1 of the bytes, the name Figma gives an image, instead of a Kalka-only hash of the same length. New images are stored under that name, so `.fig` files and the Figma clipboard carry it as it is; images in documents saved before keep their names.
- Every process mints new layer, variable, and collection IDs in a random session, as the editor already did, so `generateId()` no longer starts at `0:1` in the CLI, MCP, or scripts using `@kalka/scene-graph`. Layers that separate CLI or MCP runs add to copies of one `.fig` file are saved under their own GUIDs instead of the same `1:n` ones, while layers read from a file keep the same IDs on every run. Code that needs fixed IDs calls `setIdSession`, which now returns the previous session and takes only non-negative 31-bit sessions, or gives the `SceneGraph` its own generator (#770).
- A paint's `gradientTransform` follows Figma's convention everywhere: it maps the layer's unit square onto gradient space, where a linear gradient runs from (0, 0.5) to (1, 0.5). Gradients made before this release, which used the inverse, draw differently; code that builds gradients by hand should use `linearGradientTransform` and `ellipticalGradientTransform` from the new `@kalka/scene-graph/gradient`, which also has Figma's default transform and stops.

### Added

- Retry an AI message that failed before any reply, from the message or its error notice. Each AI edit you undo marks its tool call _Undone_, a reply says how many of its edits were undone, and the AI is told which of its edits were undone or redone since it last heard.
- Masks hide the layers above them outside their shape on the canvas, and HTML exports draw them with `mask-image`.
- Every MCP tool result that runs on a document ends with the document it ran on, its page, and a short fingerprint of its tokens, as a text block and in `_meta` under `kalka/document`, so an agent notices when it works in the wrong file or when the variables changed since it last read them. The tool's own result is unchanged.
- `get_screenshot`, `export_image`, `export_pdf`, and `diff_visual` over MCP also return a link to a copy of the file on the local server, `http://127.0.0.1:<port>/assets/<id>.<ext>`, kept for 5 minutes, with the image's size and other metadata as text. Images stay inline by default so clients such as Claude Code still show them; `delivery: "url"` returns only the link, and files too large to inline come back as a link instead of failing. PDFs come as an embedded file instead of as an image.
- MCP clients and the built-in AI chat get `get_metadata`, `get_variable_defs`, and `search_design_system`, named and answering like the tools of Figma's Dev Mode MCP server, so prompts and agent skills written for Figma work on Kalka: an XML outline of a layer or the selection, the variables and styles it uses with their values in each mode, and a search of the components, variables, and styles of the document and its libraries. The first two also work while Kalka shares only the selection.
- The conversation menu saves a chat's trace as a JSON file: every message, reasoning step, and tool call, and each run's model, settings, usage, timing, and errors, with enough to rebuild and check every request the model received.
- Settings › Diagnostics saves the diagnostics report as a JSON file, next to Copy diagnostics.
- Read what a frame says without rendering it: the `query_nodes` and `get_page_tree` AI and MCP tools return the text of text layers, and XPath selectors match `@id`, so `//*[@id='1:2']//TEXT[not(ancestor-or-self::*[@visible='false'])]` lists a frame's visible text in layer order with each layer's ID (#861).
- Enter opens a selected vector's path for editing, as a double-click does, as in Figma.
- `kalka export`, `eval`, `convert`, `lint` and `tool` lay layers out with Chromium, as the canvas does, when the desktop app is built beside it, so CSS a layer keeps as written, such as `width: 50%`, sizes it as on the canvas; they use Yoga otherwise or with `KALKA_LAYOUT=yoga`.
- See what AI agents are still building: the layers the built-in chat or an MCP agent writes keep a dashed outline in its color with its name until it calls the new `finish_working_on_nodes` tool, goes a minute without a tool call, or its reply or session ends, and collaborators in a room see the same marks. Kalka remembers which agent last read and last wrote each layer, outside the document and its undo history. An agent's new layers stay hidden until they animate in instead of showing first, and MCP agents are asked to build one section per call so a design takes shape in view.
- Settings › General › Reduce agent animations shows agents' new layers and text at once without turning off the app's other animations; animations set to Off and the system's reduced motion still do the same.

### Changed

- Settings › Diagnostics also records AI chats that were stopped, not only those that failed.
- Following an AI agent stops when it finishes, is stopped, or fails, and an agent you chose to follow keeps you with it while it rests.
- An MCP client that starts the stdio server while Kalka is closed still sees Kalka's tools, and each call answers that the user should open Kalka and a document, then call again, instead of failing. The first call after the app opens goes through without restarting the client, and the tool list then follows the app's tool access and selection settings.
- The design JSX reference, which the AI chat, MCP clients, and the agent skill read, says to build repeated content such as a calendar's days with JavaScript inside `{}`, `{days.map(…)}` or `Array.from(…)`, instead of writing each item out. When JSX with several top-level elements uses an undefined name, the error now adds that a statement such as `const` before the JSX does not run, and how to compute the value inside it, instead of only `days is not defined`.
- `.fig` files Kalka writes carry the `meta.json` Figma writes: the document's name, the thumbnail page's background, and the thumbnail's size and the page area it shows, instead of a Kalka version, app name, and creation time. The name is the `documentName` write option, else the exported file's name, else Untitled; an opened file saved unchanged under another name keeps its archive and records the new name.

### Fixed

- The document loading screen reports its progress to screen readers again, as a progress bar, instead of only filling the K.
- The canvas preview of what an AI agent is still writing draws at the layer's place in the page's stacking order, such as behind a frame it goes under, instead of over every layer.
- Flipped frames, shapes, text, and images draw mirrored on the canvas and in HTML exports, and a flipped layer that is also turned draws at its angle, instead of unflipped or, for vectors, turned the other way.
- Dragging a layer's rotation handle turns the layer on the canvas as you drag, instead of only its selection box until you let go.
- Boolean operations draw the shape their layers combine into on the canvas, instead of a filled box; HTML and SVG exports draw the shape a `.fig` file saved for them.
- A rotated top-level layer draws at its place on the canvas, and in PNG and PDF exports drawn by Chromium, instead of shifted toward where its turned corner lands.
- `import_svg` and SVG vectorizing accept files that start with an XML declaration, a doctype, or comments, as editors save them, instead of finding no shapes.
- Drop shadows on text layers draw on the canvas and in HTML exports, every one of them, instead of being dropped as invalid CSS.
- The canvas draws gradient strokes in their gradient instead of black, lines and arrowheads instead of nothing, a turned line about where it starts, strokes centered on or outside the edge and drop shadows past a top-level layer's box instead of cutting them off, and each stroke at its own alignment; HTML and SVG exports draw gradient strokes, arrowheads, inside and outside strokes, and angular and diamond gradients the same way.
- Turning Automatically preserve unsaved work on or off in Settings › General is saved instead of failing with an error.
- The agent of a Pi or ACP chat in the desktop app leaves the canvas as soon as a reply finishes, is stopped, or fails, instead of staying at work for up to 20 seconds and keeping your view following it. A tool call already in progress still finishes, but no longer puts the agent back to work.
- Stopping an AI chat reply ends it cleanly. The reply is marked _Stopped_, its reasoning stops showing _Thinking…_, and a tool call that never reported back stops spinning and tells the AI on your next message whether it changed the document, also in conversations saved mid-reply. A tool already running finishes, and calls still waiting for their turn change nothing.
- Use an API key saved in Settings for the open AI chat right away, including when asking again after a failed request, instead of only after reloading; the failure's notice closes once the request is sent again.
- AI chat and ACP agents are told to draw on the canvas rather than write HTML or run terminal commands, to name the document they mean when several are open, and to revert their own changes with undo.
- Stopping a Pi reply in the desktop app cancels that turn and keeps the session. Pi remembers the conversation and its sandbox for your next message. Before, the stop raised an error, dropped the connection, and started a new Pi process, leaving the old one running.
- `export_image` says why it returned no image: an ID that is not in the document, layers that are all hidden, a render that came back empty, or, in the app, a document that neither the canvas nor CanvasKit could draw, instead of always answering "No visible nodes to export".
- Keep design variable bindings and honor `replace_id` and `insert_index` when `render` runs through the stdio MCP server (`kalka-mcp`) against the desktop or web app, as it already did through the HTTP endpoint (#830).
- People in a shared room see the overrides of instances in the shared document: text, slot content, and every other overridden field arrived empty, and editing such an instance could throw. Rooms opened by earlier builds do not meet rooms opened by this one.
- Fill and stroke bindings to variables made in Kalka survive a paste into Figma, which keeps them as remote variables as it does for variables copied from another Figma file.
- Instances pasted into Figma keep their names and no longer carry their component's library identity.
- Saving an opened `.fig` file writes a variable's new value into every layer that uses it, through an alias too, so Figma shows the edit. Before, layers bound through an alias, or any layer read from the file, kept the color Figma had saved.
- CLI `eval` and the CLI tools measure text in the document they edit, so text with line breaks or a fixed width gets its real height.
- Showing or hiding a layer of an instance that a boolean component property drives sets the property, as in Figma, so every layer it drives follows and Figma shows the instance as Kalka does. Before, only that layer changed, which Figma ignored.
- In scripts, a vector inside an instance refuses `vectorPaths`, `vectorNetwork`, `setVectorNetworkAsync`, and `handleMirroring` with Figma's errors, such as `in set_vectorPaths: This property cannot be overridden in an instance: vector-data`, since its path always follows the component.
- A path edited in a component reaches its instances, as in Figma, scaled with each copy where constraints or a resized instance changed its size; copies whose instance overrides their fill or stroke keep those. A vector inside an instance no longer opens for path editing, which would have been undone by the next component edit. Straight lines in resized instances of `.fig` files open at the length Figma draws them instead of their component's.
- The plugin API refuses to move, rotate, constrain, or mask a layer an instance takes from its component, with Figma's errors, such as `in set_x: This property cannot be overridden in an instance: relative-transform`. Those fields always follow the component. Slot content stays editable, and editing a slot's default content makes the instance own it, as in Figma.
- Instances opened from a `.fig` file keep the style overrides Figma gives them, such as corner radius, stroke weight and alignment, line height, letter spacing, font, effects, and fill, stroke, and effect styles. Editing their component used to overwrite them on the canvas while the saved file kept them, and a later edit to one of these fields in the instance was not saved. Text edited in an instance is saved with its styled ranges, as Figma writes it; saving kept only its characters.
- A component edit reaches every field its instances do not override, as in Figma: stroke weight, alignment, caps, joins, and dashes, corner smoothing, blend mode, layout grids, letter spacing, line height, text case, decoration, alignment, truncation, styled ranges, and the position, rotation, and flips of layers outside auto layout. Such a layer is placed by its constraints when the instance has another size than its component.
- Paste here and Paste to replace land where they should inside a frame that is offset, rotated, or flipped: Paste here centers on the cursor, and Paste to replace starts the replacement at the target's top-left corner, as in Figma, instead of centering it on canvas coordinates read as the frame's own.
- Size auto-width and auto-height text, and the Hug frames around it, with its real font once the face loads; text laid out while its weight, style, or characters were still loading kept a fallback size.
- Never let a component contain itself, as in Figma: an instance dragged, dropped or inserted into its own component, or into a component it shows, lands in the nearest frame that can hold it, and the plugin API's `appendChild` and `insertChild` throw Figma's cycle error.
- Instances follow their component's structure as in Figma: wrapping a layer of the component in auto layout or a frame, or moving it into another frame of the component, moves the layer's copy in every instance with its overrides instead of adding a fresh copy beside the old one, and moving a layer out of the component or deleting it removes its copy from every instance, while undo brings the copies back with their overrides.
- Rounded points in a vector imported from a `.fig` file keep their own corner radius and join when the file is saved, and the plugin API reports their radius instead of 0.
- `.fig` files whose text content is bound to a number or boolean variable, as Figma's UI binds one, open instead of failing with "Unsupported variable expression STRINGIFY". The text follows the variable as Figma writes it, a whole number as an integer and others with two decimals, and saving keeps the binding (#1110).
- The thumbnail in a `.fig` file shows its page's own background between layers when CanvasKit draws it, as in files written from the CLI, which always showed light grey.
- Saving an opened `.fig` file writes only what an edit changed in a layer or variable, and keeps the rest as Figma saved it. That includes data Kalka does not model, an instance's library link and saved overrides, and an edited text's letter spacing in percent and font names. Before, saving rewrote each edited layer whole. Importing design tokens or adding a mode also rewrote every layer and variable in the file that uses variable modes.
- Variables that alias library variables still point at the library after a save, and a collection's modes keep their order in Figma.
- Importing design tokens adds them to the file's own collections, never to a collection copied from a library, where Figma did not show them. A token collection named like a library's, such as Tokens in Preline UI files, becomes a new collection of the file.
- Figma shows images from older documents in `.fig` files Kalka writes: every image is stored under the SHA-1 of its bytes, the only name Figma reads, and an image stored under two names is written once.
- The properties panel shows the shared styles layers use in opened `.fig` files, where it listed them as missing styles.
- Styles made in Kalka, by importing design tokens or by pasting layers from another document, are saved in `.fig` files as styles, and layers reopen with them. Saving wrote their references empty, so reopening dropped the styles, and saving into an opened file made them layers of the page in Figma.
- Layers that use a library style keep it in Figma after Kalka saves them, where Figma showed them with no style.
- Layers made in the editor paste into Figma: about half the editor's sessions minted GUIDs above the signed 32-bit range Figma reads, and Figma dropped those layers from the paste.
- Requests the app makes while web fonts load, such as storage reads and writes or AI chat calls, no longer go through the font proxy and fail: only requests to the font providers' own hosts are proxied.
- Gradients from Figma files and Figma pastes draw as they do in Figma on the canvas, in thumbnails, and in HTML and SVG exports: they ran backwards or sat in the wrong place unless they were symmetric, because Figma's gradient transform was applied the wrong way round. SVG export and import keep a gradient exactly, and a new gradient starts as Figma's does, top to bottom from the fill colour to a darker shade, keeping its transform when switched between linear, radial, angular, and diamond.
- HTML, CSS, and Tailwind exports draw a solid fill or stroke whose color is itself translucent with that transparency combined with the paint's opacity, instead of dropping the color's own alpha.

### Security

- Refuse local MCP server requests, CORS preflights and WebSocket handshakes from web pages: an `Origin` other than the app's own, or a `Host` that is not a loopback name, gets `403`, so a site cannot drive the server or reach it through DNS rebinding even with authentication off. MCP clients and scripts, which send no `Origin`, are unaffected; `KALKA_MCP_CORS_ORIGIN` lists the exact origins to allow. OAuth discovery probes (`/.well-known/oauth-*`) get an empty `404`, so clients use the bearer token instead of starting an authorization flow.

## 0.1.0-beta.1 — 2026-10-17

### Breaking changes

- `SceneNode` from `@kalka/scene-graph` has `style`, the layer's CSS declarations, which the scene graph keeps in step with the fields it maps and which also holds CSS no field can, so code that builds `SceneNode` objects itself must include it. The mapping between fields and CSS moved from `@kalka/dom-css` to `@kalka/scene-graph/css-model`.
- The workspace packages are named `@kalka/*` instead of `@open-pencil/*`, such as `@kalka/core`, `@kalka/scene-graph` and `@kalka/vue`; update imports accordingly.
- The commands are `kalka`, `kalka-mcp`, `kalka-mcp-http` and `kalka-harness` instead of their `openpencil` names, environment variables start with `KALKA_` instead of `OPENPENCIL_`, the browser API is `window.kalka`, and exported HTML and plugin data use `kalka` names. Settings, chats, recovery snapshots and libraries saved under the previous names move on first launch, and files, tokens and clipboard data written before still open. Reconnect MCP clients from Settings › MCP so their configuration uses the new commands.
- `SceneNode` from `@kalka/scene-graph` has `htmlTag` and `htmlClasses`, the HTML tag and class names a layer is written with, `cssClasses`, the document's CSS classes on its root, `responsiveSource`, the primary layer a breakpoint copy mirrors, and `shader`, its live shader layer, so code that builds `SceneNode` objects itself must include them.
- `SceneNode` from `@kalka/scene-graph` has `isExposedInstance`, whether an instance inside a component shows its properties on instances of that component, so code that builds `SceneNode` objects itself must include it. In the plugin API, `isExposedInstance` and `exposedInstances` follow that flag and Figma's rules instead of treating an instance whose swap is bound to a property as exposed: only an instance in a component's own layers whose component has properties can be exposed, and its copies in instances report it but cannot change it.
- `usePosition` from `@kalka/vue` reports and edits `x`, `y`, and `rotation` as Figma's properties panel does: the turned layer's box on the canvas, measured from its frame or page, and its counterclockwise angle. `getDefaultCanvasBgColor` and `CANVAS_BG_COLOR_DARK` are removed from `@kalka/core/constants`; new pages use `PAGE_DEFAULT_BACKGROUNDS`, keyed by interface theme.
- `SkiaRenderer.hitTestFrameTitle` no longer takes the selected IDs: it finds the name of any frame on the page or in a section under a point, selected or not.
- `SceneNode` from `@kalka/scene-graph` has `strokeWeight` and `strokeAlign`, the stroke weight and alignment a layer keeps without strokes, so code that builds `SceneNode` objects itself must include them. `SECTION_DEFAULT_FILL` from `@kalka/core/constants` is replaced by `SECTION_DEFAULT_FILLS`, keyed by interface theme.
- `SceneNode.booleanOperation` is a required key whose value may be `undefined`, like every other scene node field, so code that builds `SceneNode` objects itself must include it.
- `useVariables().collections` from `@kalka/vue` returns copies of the document's collections instead of the graph's own objects, so components see modes added or renamed in place; change collections through the editor's actions rather than by mutating the returned objects. `addVariable` returns the new variable's ID.
- `useVariablesEditor`, `useVariablesTable`, and `useVariablesDialogState` are removed from `@kalka/vue`, together with the `formatModeValue`, `parseVariableValue`, and `shortName` helpers `useVariables()` returned for them, and the package no longer depends on `@tanstack/vue-table`. Build variable editors on `useVariables()` and the editor's variable actions.
- The editor's shared state has a required `canvasVersion`, which the canvas redraws on; `sceneVersion` still counts every document change. Code that creates editor state itself must set it, and code that bumped `sceneVersion` to redraw the canvas calls `requestRender()` instead; `requestRefresh()` records a change the canvas does not draw.
- `sceneNodeToDesignDocument` from `@kalka/dom-css` takes an options object, `{ includeSourceIds, tokens }`, instead of a boolean third argument; `tokens: false` writes literal values instead of variable references.
- `randomHex`, `randomInt`, and `randomIndex` moved from `@kalka/core/random` and the `@kalka/core` barrel to `@kalka/scene-graph/random`.
- `Stroke` from `@kalka/scene-graph` extends `Fill`, so every stroke states a paint `type` that code constructing one must set to `'SOLID'`, and `copyStroke` deep-copies the paint fields a fill already copied.
- The `design_to_tokens` AI and MCP tool writes a stylesheet of CSS custom properties built from the document's variables. Its `tailwind` format is a Tailwind v4 `@theme` instead of a JavaScript object, and the `json` format is removed. Names come from the variable's code syntax or from Tailwind namespaces (`--color-gray-50`) instead of the collection name, aliases stay `var()` references instead of resolving through the first mode, and non-default modes go under their condition (`[data-theme="dark"]` by default) instead of a class named after the mode. The result lists the tokens it left out under `issues`.
- The editor state's `remoteCursors` is now `presenceCursors`, typed `PresenceCursor[]` from `@kalka/core/canvas`, and each cursor has a `kind` of `'person'` or `'agent'`.
- `VariableBinding` and the `colorVariableBinding` paint field are gone from `@kalka/core`, `@kalka/core/kiwi`, and the Kiwi `Paint` type. `fig.kiwi` never defined the field, so only `.fig` files Kalka itself wrote before `colorVar` contain one; reopening such a file leaves the paint's colour unbound, and binding it again records it the way Figma does.
- `encodeNodeChangeWithVariables`, `encodePaintWithVariableBinding`, and `encodeVarint` are removed from `@kalka/core` and `@kalka/core/kiwi`. They spliced a colour-variable binding into encoded bytes because the field had no schema entry; exports now write `colorVar`, which `fig.kiwi` defines, so nothing needs them. `parseVariableId` is unchanged.
- The desktop app now requires macOS 13 or later; the web app supports Chrome 111, Edge 111, Firefox 128, and Safari 16.4 or later.
- `.fig` reading moved to one reader, so the previous importer's exports are gone. `importNodeChanges` (`@kalka/core` and `@kalka/core/kiwi`) and `importClipboardNodes` (`@kalka/fig/clipboard`) are replaced by `parseFigFile` and `parseFigmaClipboard`; `populateLazyFigImportRoots` and `populateAllLazyFigImportRoots` (`@kalka/core/kiwi`) are replaced by `populateFigPage` and `populateAllFigPages` on `@kalka/core/io/formats/fig`; `populateAndApplyOverrides` (`@kalka/fig/instance-overrides`) is replaced by `interpretInstance` with `materializeInstance`. `FIG_PACKAGE_STATUS` now reads `document-reader`, and `assertFigPackageReady()` is gone, because `@kalka/fig` reads an archive into a SceneGraph itself rather than directing callers to Core.
- `sceneNodeToJSX` and `selectionToJSX` in `@kalka/core` produce only Kalka JSX, and `JSXFormat` and `JSXExportOptions` are removed. For Tailwind JSX, use `sceneNodesToTailwindJSX(graph, nodeIds)` from `@kalka/dom-css` or the browser-safe `@kalka/dom-css/export`.
- Color conversion and management and text/layout direction helpers moved from `@kalka/core/color` and `@kalka/core/text` to `@kalka/scene-graph/color` and `@kalka/scene-graph/text-direction`, and `@kalka/core/bytes` is removed in favor of `js-base64`; the `@kalka/core` root exports are unchanged. `@kalka/dom-css` no longer requires `@kalka/core`, and `exportHTMLBundle` takes a font resolver in `fonts` instead of `'assets'`; pass one built on `exportWebFontFaceAssets` from `@kalka/core/text/web-font/assets` to keep font files in standalone exports.
- Design JSX moved from `@kalka/core` to the new `@kalka/design-jsx` package, which depends only on `@kalka/scene-graph`. Import elements, paint and effect helpers, variables, `JSX_REFERENCE`, `buildComponent`, `sceneNodeToJSX`, and `selectionToJSX` from `@kalka/design-jsx`; `@kalka/core/design-jsx` now exports only `renderJSX` and `renderTree`, which render with Kalka's icons and layout. The `@kalka/core` root keeps `renderJSX` and `renderTree` and drops the other design JSX exports, `renderTreeNode` is removed in favor of `renderTree`, and the `@kalka/core/io/formats/jsx` subpath is removed.
- `diff_create` and `diff_show` patches list changed JSX attributes per node, such as `-rounded={8}` and `+rounded={12}`, instead of `key: value` property lines, so they cover every property the JSX export writes and report reordered children as moves. `diff_show` takes JSX attributes in `attributes`, such as `w={200} bg="#FF0000"`, instead of a JSON `props` object, and patches in the old format no longer apply.
- `kalka documents` is now a command group: list open documents with `kalka documents list`.
- The MCP `close_file` tool no longer asks in the app whether to save unsaved changes, a question an agent could not answer and that left the call timing out. With unsaved changes it now fails unless `unsaved` is `"save"` or `"discard"`, and it is marked as a write tool.
- Kalka's plugin-data keys are defined once in `KALKA_PLUGIN_DATA` from `@kalka/scene-graph`, each with the schema that reads and writes it, and read or replaced with `readPluginData` and `withPluginData`. `@kalka/fig/node-change` no longer exports `KALKA_PLUGIN_ID` (now in `@kalka/scene-graph`), the `*_PLUGIN_KEY` constants, `upsertPluginData`, `removePluginData`, or `getKalkaPluginValue`; read a `.fig` record's value with `readNodeChangePluginData`. `@kalka/core` no longer exports `SOURCE_LIBRARY_PUBLICATION_PLUGIN_KEY`, and `SourceLibraryPublication` moved to `@kalka/scene-graph`.
- `fractionalPosition`, `orderKeyBetween`, and `siblingOrderKeys` moved from `@kalka/fig/node-change` to `@kalka/scene-graph/order-keys`; the `@kalka/core` root still exports `fractionalPosition`. `orderKeyBetween` now always returns a key: when no printable key sorts between its bounds it returns a key above `lo`, which `hasOrderKeyBetween` detects, and it takes an optional suffix that `siblingOrderKeys` can request through `{ suffix }`.
- Shared rooms record the layer tree in a new format, so people on this version and on earlier versions can no longer join each other's rooms. A room this browser saved with an earlier version converts when you open it again.
- `SceneGraph.hitTestFrame` is now `hitTestDropTarget`, which returns only layers that take a drop, as in Figma: it skips groups, boolean operations, component sets, and locked layers, follows rotation, and respects clipping. The editor's `adoptNodesIntoSection` is now `adoptCoveredLayers`, which also takes a frame, and leaves locked layers out.
- `SceneNode.primaryAxisSizing` and `counterAxisSizing` are `AxisSizingMode` (`'FIXED' | 'HUG'`) instead of `LayoutSizing`: fill is stored only on the child, as `layoutGrow` along its parent's primary axis and `layoutAlignSelf: 'STRETCH'` across it, as Figma stores it. Read and change a node's per-axis sizing with `layoutSizing`, `layoutSizingOptions`, and `layoutSizingUpdates` from `@kalka/scene-graph`. A frame that an earlier version stored as filling through its own sizing, which `.fig` files never kept, is fixed until it is set to fill again.
- `buildDerivedTextDataV4` is removed from `@kalka/core`, and `sceneNodeToKiwi` no longer writes glyph outlines by itself: pass the `runtime` that `withFigExportRuntime(graph, canvasKit, write)` hands its callback. In `@kalka/fig/node-change`, `FigNodeChangeExportRuntime` takes `shapeText(node)` instead of `getGlyphOutlineMetrics`, `buildDerivedTextData` takes the `baselines` it writes, and `convertFigmaDerivedTextGlyphs` takes the text's characters.
- The `updates` messages from `@kalka/vue` no longer include `availableTitle`, `installPrompt`, `installedTitle`, and `downloading`, which only the system update dialogs and download toast used; `installed` now takes only `{ version }`, and `install` reads "Install Update". The Software Update window uses the new `windowTitle`, `currentVersion`, `whatsNew`, `installAndRestart`, `restartNow`, and related messages.
- `fetchIcon`, `fetchIcons`, `searchIcons`, `searchIconsBatch`, and `clearIconCache` are removed from `@kalka/core`. Icons come from an `IconProvider` instead: `iconify` is the default Iconify provider, `createIconifyProvider()` makes one with its own cache, and `placeIcon` places an icon that keeps its name. A custom provider also implements `previews()`, `collections()`, and `browse()`, which give pickers each icon's SVG markup, the sets, and a set's icons.
- `defineTool` from `@kalka/core/tools` takes its `input` as a `v.strictObject` instead of a `v.object`, and `ToolDef.input` is a strict object schema, so a tool rejects arguments it does not declare.

### Added

- `kalka export` draws PNG, JPG and PDF, and the thumbnail of `.fig` files, with Chromium, as the canvas does, when the desktop app is built beside it, and with CanvasKit otherwise or with `KALKA_RENDERER=canvaskit`.
- The desktop app exports PDF drawn by Chromium, as the canvas draws it, and saves `.fig` files with a thumbnail drawn the same way; the web app keeps jsPDF and CanvasKit.
- Plugin scripts can read a layer's CSS with `node.getCSSAsync()`, as in Figma; it is the CSS the layer is drawn with, including CSS it keeps beside its fields.
- Layers keep CSS a Figma-style layer has no field for, such as `width: 50%`, `padding: 1.5rem`, `transition` or `cursor`, when it comes from the MCP `update_styles` and `write_html` tools, an HTML import, `kalka import` or pasted HTML: the layer draws, exports, copies, saves in Kalka folders and `.fig` files and returns it from `get_html` as written, and a later value for the same property, from the properties panel, a move or a resize, replaces it.
- The desktop app checks for updates at launch and from Kalka › Check for Updates, downloads them in the Software Update window and installs them on restart. Installers exist for macOS (Apple silicon and Intel), Windows and Linux (AppImage).
- Exported HTML files are indented with one CSS declaration per line, and render exactly as the compact output; `kalka export --no-pretty` keeps them compact. The base styles can go in a `reset.css` file of their own or be left to the project (`--reset file` or `--reset none`, `reset` in the export options).
- Saving as `.fig` in the app, and `kalka export` or `kalka convert` to `.fig`, warn about the CSS Figma will not show: class rules, breakpoints, mode switches, `calc()` and `clamp()` values, shaders, HTML tags and right-to-left layout, and CSS kept beside the layers' fields. The file keeps them, so Kalka reads them back.
- Kalka saves and opens documents as a folder: one HTML page per page with inline CSS and `data-kalka-*` editor attributes, `styles.css`, the variables as W3C design tokens in `design-system/tokens.json` with their CSS variables in `design-system/tokens.css`, images under `assets/`, and `project.json` for page order, artboard positions, and what CSS cannot hold. Saving an unchanged document writes the same bytes, pages and tokens edited outside Kalka open with the edits, and the desktop app opens and saves folders from the File menu and Home. The same folder zipped is a `.kalka` file that the browser app opens and saves too, and `kalka convert` converts to and from both (`--format folder` or `kalka`).
- MCP and the AI chat can work in HTML: `write_html` adds HTML and CSS to the design as editable layers, `get_html` reads a layer back as HTML, `update_styles` changes a layer with CSS declarations, and `get_screenshot` shows the result as an image.
- Frames and rectangles can carry a live shader from Paper Shaders (mesh gradient, grain gradient or warp) with its own colors, speed and settings, added from the Shader section of the Design panel. It animates on the canvas behind the layer's content, is saved in `.fig` files, and exports to HTML as its settings with a CSS gradient in its place; reduced motion holds it still.
- Layers choose the HTML tag and the class names they are written with, from the HTML section of the Design panel or the new `set_html_element` AI and MCP tool: an `h1`, `nav`, `a` or `button` keeps the layer's look on the canvas and in exports, since Kalka clears the browser's default styles for those tags. Tags and classes survive HTML export and import, Kalka folders, Tailwind JSX and `.fig` files, and `write_html` keeps the ones it is given. Vectors, icons and images stay `<svg>` and `<img>`. An HTML fragment that uses such tags starts with a `<style>` reset scoped to its own elements, so pasting it into another page leaves that page's headings alone.
- Class names carry shared styles. Typing a new class on a layer makes it a class with the layer's look, typing an existing one gives the layer that look, and changing a class restyles every layer that has it except where a layer keeps a value of its own; the HTML section shows those values, pushes them up to the class or drops them. Classes are written once as rules in standalone HTML exports and in a Kalka folder's `styles.css`, where a class edited by hand opens on every layer that has it, and layers keep only their own values inline. They are saved in `.fig` files, `write_html` turns a `<style>` rule for one class into a document class, and the new `get_css_classes`, `update_css_class` and `edit_css_class` AI and MCP tools list, change, rename and delete them.
- The Code tab's HTML/CSS view shows the selected layers as the HTML and CSS Kalka exports, read only and following the canvas; with nothing selected it writes new HTML onto the canvas.
- HTML pasted on the home screen or imported as a page lays out as a browser renders it: Kalka lays the page out at desktop width and makes one artboard of it, places blocks, grids and positioned elements where they render, keeps flexbox without margins as auto layout, turns a paragraph with links or emphasis into one text with style runs, keeps rotations, stacking order, blurs, corners given in percent and linear gradients, including gradient text, keeps padded boxes at the size the browser drew them, reads styles written with CSS variables, and waits for the page's fonts before measuring.
- On desktop, Google Fonts families with an optical size axis, such as Bricolage Grotesque and Inter, load with that axis, so large text uses the display cut the font is drawn for.
- The desktop app opens Kalka folders and `.kalka` archives given on its command line or dropped on its icon.
- Top-level artboards take breakpoints: the Breakpoints section of the Design panel, or the `add_breakpoint` AI and MCP tool, adds a tablet (810px) or phone (390px) artboard beside it that shares its layers. Each breakpoint follows the next wider one until a layer is changed there, such as its direction, font size or visibility; the panel counts those values and resets them. Adding, deleting or moving a layer in any of them changes them all. Standalone HTML exports write the page once, filling the window, with each breakpoint's changes as `@media (max-width: …)` rules, and Kalka folders keep the breakpoints; `.fig` files keep them as separate artboards without the link.
- The desktop app keeps a document's versions with Git in a Versions tab beside File and Assets: start tracking the folder, see what changed, record a version with a message (unsaved edits are saved first), browse the history, and get or publish updates when the branch has a remote. A design inside a larger repository records only its own folder.
- Agents can read the CSS the browser computed for a layer with the `get_computed_styles` MCP tool, such as resolved widths, flex settings and fonts, to check why a layout looks the way it does.
- MCP connections in Settings › MCP can be local servers started by a command, such as `npx -y @notionhq/notion-mcp-server`, with secret environment variables, and remote servers can sign in with OAuth in the browser. The desktop app asks before running a command line for the first time, and keeps environments, tokens and sign-ins in the system credential store. ACP agents get local servers too; the Pi agent keeps to remote ones.
- The built-in AI chat uses the MCP servers connected in Settings › MCP, as ACP and Pi agents already did: their tools appear in the chat as `server` › `tool`, so it can read your docs, tickets or data before it designs. In the desktop app the requests go through the main process, so servers without CORS headers work.
- The desktop app includes its MCP server and starts it itself, so connecting an agent, including a coding agent in the AI chat, no longer needs `@kalka/mcp` installed globally; agents see the server as `kalka`. The server tells every client to gather specs, docs and data from its other MCP servers before designing.
- `bun run package:desktop` builds an installable Kalka desktop app: a DMG and ZIP on macOS, an installer on Windows, and an AppImage on Linux, which opens `.fig` and `.pen` files and `kalka://` links.
- Pasting HTML copied from a web page, or HTML source copied as text from a code editor, adds it to the canvas as editable layers.
- A three-step welcome on first launch asks what you came for, sets the theme and the code the Code tab opens on, and connects your agents, with a live connection status. In the desktop app, **Connect** adds Kalka to Claude Desktop, Claude Code, Cursor, VS Code, Windsurf, Codex, Gemini CLI, LM Studio or opencode, keeping their other servers and a backup of the previous file; any other MCP client gets a server entry to paste. The same list is in Settings › MCP.
- The home screen starts a design at a device size, opens a `.fig` or `.html` file, a pasted piece of HTML or a file from a URL, and opens the sample file or a one-minute tour of the editor.
- Show the pixel grid when zoomed in, as in Figma: from 800% on a standard display and 400% on a Retina one, toggled with **View → Pixel Grid** or <kbd>⇧</kbd><kbd>'</kbd>. <kbd>⇧</kbd><kbd>⌘</kbd><kbd>'</kbd> toggles **Snap to Pixel Grid**. The zoom menu in the properties panel lists both, with Figma's shortcuts, and labels its shortcuts for zoom to fit (<kbd>⇧</kbd><kbd>1</kbd>) and 100% (<kbd>⌘</kbd><kbd>0</kbd>); <kbd>⇧</kbd><kbd>R</kbd> toggles rulers and <kbd>⌥</kbd><kbd>⌘</kbd><kbd>\\</kbd> multiplayer cursors.
- Set a component's text, boolean, and swap properties on a design JSX `<Instance>` by name, as variants are set, such as `<Instance of="Card" Title="Hello" Badge={false} />`; `properties` accepts names too. An instance written this way still works after the document is saved to `.fig` and reopened, which gives each property a new ID ([#750](https://github.com/open-pencil/open-pencil/issues/750)).
- Save the open document to cloud storage with **File → Save to storage…**. The tab stays bound to the stored copy, so Save and auto-save write to the bucket; before storage is configured, the command opens its settings. A new Cloud Storage guide covers connecting a bucket, CORS, syncing, and provider notes.
- Add a variant to a standalone component from the header's **Add variant** button, as in Figma (#847): it becomes a component set named after it, whose existing instances and properties carry over, with a `Property 1=Variant2` copy below. A set's variant properties are rows of its **Properties** list, each opening to rename it and add, rename, reorder, or remove its values; removing a value variants still use moves them to another value. Variants that share a combination of values are named in a notice that selects them.
- Create and edit a component's text, boolean, and instance swap properties from the properties panel, as in Figma (#847). A layer in a main component links its text content, visibility, or swapped component to a new or existing property from the Typography and Appearance sections and the instance header, and shows the linked property in place of the value. The component lists its properties, each opening to rename it, change its default, see and unlink the layers it drives, or delete it, and reorders them by dragging. Expose nested instances so their properties show, grouped under the instance's name, on instances of the component. Typing into text a property drives sets the property: its default in the main component, the instance's value in an instance.
- An icon picker searches Iconify's open-source sets from the toolbar, the Object menu, and the command palette, and inserts the chosen icon at the middle of the view. It starts with the icons already in the file and the ones picked lately, and a set button in the search field narrows it to one set. Placed icons keep their name, so the Design panel's Icon section can swap the glyph or change its color in one undo step, and design JSX and HTML exports write them as icons. Icons show as icons in the layer tree, are named after the icon, such as `cat`, go without a frame title on the canvas, and scale their paths when resized. An icon whose paths were edited is marked Modified, exports as the paths it draws, can be reset to the original icon, and asks before a swap discards the edit; **Detach icon** in the Icon section, the canvas menu, and the Object menu makes any icon plain artwork.
- Attach images to an AI chat message by dropping them anywhere on the chat panel: an outline over the composer shows where they go, or why they cannot be attached while a reply is running or four images are already attached. SVG images are drawn as PNGs when dropped, pasted, or chosen. Documents dropped on the chat still open in a new tab.
- Share only the selected layers with MCP clients: **Share only the selection** under **Settings → MCP → Local server**, or `KALKA_MCP_SCOPE=selection` for a server you start yourself, limits clients to `get_selection`, `get_node`, `get_page_tree`, `describe`, and `export_image` on the selected layers and what they hold, enforced by the server for MCP sessions, stdio clients, and `/rpc` alike.
- Set up AI in a few steps with guided setup. On first launch Kalka asks what AI should help with and what you already use: a coding agent on this computer (Claude Code, Codex, Gemini CLI, or Pi, in the desktop app), an API account (Anthropic, OpenAI, Google AI, OpenRouter, DeepSeek, Z.ai, or MiniMax), or a local or company server such as Ollama or LM Studio. Sign in to OpenRouter from the browser or the desktop app instead of pasting a key. In the desktop app, setup checks whether the agent, its Kalka adapter, Kalka's MCP server, and Pi's Harness companion are installed and match the app, installs or updates them with one click through npm, and links a [setup guide](https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/coding-agents.md) or copies a prompt that asks the agent to set itself up. Setup tests each connection, proposes a model for each role that you can change, and keeps anything configured by hand. Skip it to start designing, or run it again from **Settings → AI & agents**.
- Print the installed version of Kalka's MCP server and Harness companion with `kalka-mcp-http --version`, `kalka-mcp --version`, and `kalka-harness --version`. The desktop app asks it to check that they match the app on every platform, including npm `.cmd` shims on Windows and version managers such as Volta and mise.
- Make main components behave like real controls and try them in preview. The Behaviour section turns a component or component set into a Button, Text field, Textarea, Number field, Toggle, Switch, Checkbox, Radio, Radio group, Toggle group, Slider, Progress, Tabs, Collapsible, or Accordion, after Reka UI's primitives: its values bind to the component's variant, boolean, and text properties, a slider or number field keeps its own number range, its parts are its slots (a group's items slot holds its radios, toggles, or collapsibles), and a variant property can draw its default, hover, pressed, focus, and disabled states. Rows are named for the control, and an empty row creates what it needs: a text layer and text property, Off and On variants, a slot in every variant, or a variant for each interaction state, turning a lone component into a component set when it needs variants. View > Preview (⌥⌘↩) runs each top-level layer holding controls as live Reka UI components over the canvas, drawn by the component's variants: real inputs with the browser's caret, selection, and paste, keyboard focus and navigation, and layout that grows as collapsibles open, all without changing the document, its history, or what collaborators see; Esc or the pill returns to editing.
- Build controls from scripts, tools, and design JSX. Scripts run by `eval`, `kalka eval`, and app automation get an `kalka` global next to `figma`, in the Figma API's style: `kalka.setBehaviour(set, { kind: 'switch', values: { value: 'State' }, parts: { thumb: 'Thumb' }, states: 'Interaction' })` or `.bindValue()` and `.bindPart()` by property and slot names, `getBehaviour`, `behaviourKinds`, and `createSlot`. MCP and AI chat get `set_behaviour`, `get_behaviour`, and `create_slot`. Design JSX writes controls with Reka UI's element names, such as `<Switch.Root modelValue="State">` with `<Switch.Thumb>`, `<TextField.Input>`, and `<Tabs.List>`, in JSX strings or in TSX through the typed `Switch`, `Slider`, `Tabs`, and other namespaces `@kalka/design-jsx` exports, and exports components with behaviours the same way. A part holding layers with no layout of its own, such as a `Tabs.Content` panel, stacks them in a column that hugs them.
- Open a `.fig`, `.pen`, or other supported document by dragging it onto the window, where it opens in a new tab as File → Open does. Images and SVG files dropped on the canvas are still placed, and other files report that they can't be opened instead of being ignored.
- Pass an ID generator to `new SceneGraph()` from `@kalka/scene-graph` to choose the IDs of the nodes, variables, collections, and modes the graph creates, including modes added later with `createMode`; generated IDs skip any node, variable, collection, or mode ID already in the graph, and an exhausted generator throws instead of hanging. `createComponentPropertyId` gives new component properties the `prop:` IDs the editor, plugin API, and design JSX share.
- Diagnose failures from Settings → Diagnostics. Uncaught errors, unhandled rejections, component errors, failed AI chats, and AI tool calls that broke inside Kalka are recorded with their message and stack, and other failed tool calls as warnings. Messages and stacks are scrubbed of URL queries and credentials, API keys and tokens, email addresses, and home folder names, and provider errors keep no message. Each event has a specific label, such as _Tool: render · 162 ms_ or _Error: TypeError_, expands to its details, and can be filtered by level and category and paged; copied diagnostics include the app version and browser.
- Import `resolvePasteTarget` from `@kalka/core/editor` to place ordinary pasted or dropped content in an embedding app in the same container the editor would choose. It takes the editor `createEditor` returns. Replacement paste is not covered: it inserts into the selected target's parent.
- Import `flattenNodesToVectorProps`, `outlineStrokeNodesToVectorProps`, and the `VectorFlattenProps` type from `@kalka/core/canvas` to compute Flatten and Outline stroke geometry in an embedding app without going through the editor's own write path.
- Check designs from the new Lint tab in the right panel: issues on the page, in the selection, or across the document are grouped by rule, hovering one highlights its layer on the canvas, clicking selects it and brings it into view, and one-click fixes bind colors to the variable they match and round subpixel geometry for a row or a whole group, and snap radius, spacing, and small text to the scale, convert groups to frames, and delete hidden layers one row at a time. Rules can be turned off individually or switched between the Recommended, Strict, and Accessibility presets.
- See which layer the code is about in the Code tab's Design JSX and Tailwind JSX: the element around the cursor marks its opening and closing tag and shows its layer on the canvas as a tinted box, apart from canvas hover, and design issues are underlined on the property that causes them, including while you edit Design JSX live.
- Fix lint issues outside the app: `kalka lint --fix -o fixed.fig` binds colors to the variable they match and rounds subpixel geometry, and the `lint` and `lint_fix` tools let MCP clients and AI chat check a page and apply those fixes, plus radius, spacing, text size, group-to-frame, and hidden-layer suggestions on request. Lint messages carry each fix as data in `fix` and `suggestions`.
- Mark layers with errors and warnings on the canvas while you work, and pin those outside the view to the canvas edge in their direction, with matching marks in the Layers panel and error and warning counts in the page list; hover a marker or pin for its issues or click it to open them in Lint, and turn markers on or off with View → Design issues.
- Follow collaborators and their AI agents from the avatars in the toolbar: an avatar counts that person's agents, hovering lists what each is doing and on which page, and clicking follows. The view glides after whoever you follow, a frame in their color and a “Following …” bar show whom you follow, and Escape, clicking, scrolling, zooming, or switching pages stops it. Your own agents, the AI chat and MCP clients alike, are followed automatically while they work; turn this off with the crosshair button at the top of the AI panel. Your own avatar renames your agents and leaves the room.
- See where AI agents are working: the built-in AI chat, ACP and Pi harness chats, and every MCP client each show a cursor whose outlined label shows a sparkle and a callsign such as _Fern_, at the layers they read or edit, and an MCP agent leaves when its session ends. While the chat streams JSX, its cursor moves through the elements as they appear and outlines them. People's and agents' cursors glide to each new position instead of jumping. In a shared room, collaborators see each other's agents in the color of the person running them, and watch what the AI chat builds take shape on their own canvas while its JSX streams, not only once it is done.
- Watch AI agents edit live on the canvas: when the built-in AI chat or an MCP client adds layers, its cursor moves through them as they appear one after another, text it writes types itself out, and the layers an MCP agent edits pulse while it works, then glow. The animation is only visual, the document holds the whole edit at once, and with reduced motion edits show at once as before.
- Copy the document's variables as a CSS stylesheet or a Tailwind v4 theme from the variables dialog, or print them with `kalka tokens`. Each collection's default mode goes in `:root` (or `@theme`, with a `@custom-variant` per mode), other modes override under their condition, `[data-theme="dark"]` unless the mode names a selector or `@media` query, and aliases stay `var()` references that follow the mode. Variables CSS cannot express, such as booleans, are named instead of written.
- Import and export variables, text styles, and effect styles as W3C design tokens. **Export as design tokens** in the variables dialog's copy menu and `kalka tokens --format dtcg --out <folder>` write one file per collection mode in the shape Figma imports, typography and shadow tokens for styles, and a DTCG resolver for tools such as Style Dictionary. **Import design tokens** reads files from Figma, a resolver with its files, Tokens Studio themes, or a zip of them, shows where each collection and mode goes before anything changes, updates variables and styles by name without deleting any, and undoes in one step; agents and MCP clients import with the `import_design_tokens` tool, and `design_to_tokens` takes `format: "dtcg"`.
- Edit variables as design tokens in the redesigned variables dialog, opened from View → Variables…, the command palette, or the Design panel, and expandable to most of the window. Collections and the groups inside them are listed in a sidebar with counts; picking a group, a type filter, or a search, which matches names, CSS names, descriptions, and values with the command palette's typo-tolerant matching, narrows the list, which shows each variable's type, CSS name, and a value per mode. Names and number or text values edit in place, rows reorder by dragging, and Shift- or Cmd-clicking selects several to duplicate, move into a group, or delete from the context menu, the Delete key, or the side panel. Selecting one edits its name, CSS name (checked against CSS before it is saved), unit, per-mode values or CSS expressions such as `clamp()`, scopes, description, and publishing, and points a value at another variable of the same type or detaches it again. The collection settings rename and delete the collection, add, rename, duplicate, delete, and choose the default mode, and choose when each mode applies in plain words, such as _System is in dark mode_ or _Screen is narrower than 640px_, with the CSS it writes shown underneath and a custom selector or `@media`, `@supports`, or `@container` query when no preset fits. Manually switched modes use an attribute named after the collection, such as `data-theme`, or one the collection names to match an existing codebase; it is saved in `.fig` files and used by exported code. The active collection's stylesheet updates live below the list, and copying offers CSS or a Tailwind v4 theme. Undo and redo work in the dialog as they do on the canvas, with one step per change and one per color picker session, while a field with uncommitted text keeps its own undo. The dialog lays out by its own width: in a narrow window or on a phone it shows one mode at a time and opens a variable, the collection settings, or the stylesheet over the list.
- See where the built-in AI chat is working: while it replies, a cursor whose outlined label shows a sparkle and a callsign such as _Fern_ marks the layers it edits. In a shared room, collaborators see each other's agents in the color of the person running them.
- See which pages people and AI agents are working on: the Pages panel marks those pages in their colors and, on hover, shows who is there with what their agents are doing and a button to follow them; the command palette names who is there, and the chat offers **Go to page** while its reply works on a page you're not viewing. On phones, the room pill shows the people in the room as avatars beside the room's status.
- Hide, lock, and constrain layers in design JSX with `visible={false}`, `locked`, and `constraints={{ horizontal, vertical }}`, set italic text with `italic`, and describe strokes fully with `strokes`, `strokeWeights`, `strokeCap`, `strokeJoin`, and the node-level `dashPattern`. JSX export now writes these together with stacked, gradient, and image fills, every effect, absolutely positioned children, size limits, vertical text alignment, masks, and variable bindings, so rendering exported JSX reproduces them and `diff_jsx` reports changes to them.
- Jump between pages from the command palette: it lists the pages you visited recently in the tab, **Go to page…** lists every page, and typing a page name finds it.
- Choose how much an AI model thinks for each message from the chat composer, from Off to Extra high or the provider default. Anthropic, Google, DeepSeek, OpenAI, OpenRouter, and compatible models apply it, where reasoning effort previously reached only OpenAI and OpenRouter models. A model profile's thinking level, which replaces its free-text reasoning effort, sets the starting choice, and finished reasoning shows how long the model thought.
- Read AI tool calls at a glance: each call shows a one-line summary and buttons that bring the layers it touched into view, even on another page. Expanded, it shows highlighted JSX, scripts, and JSON input and output, and exported images inline. A render call's JSX streams in as the model writes it, and a long run folds its earlier steps into one row that lists them by name and counts failures.
- Review what each AI edit changed from its tool call in the chat: a before and after image split by a draggable divider, or the changed pixels highlighted, and a diff of the layers' JSX. Both are saved with the conversation. Settings → Chat → Change previews sets the image size (240, 480, or 960 px) or turns images off to keep only the JSX diff. The chat AI can check its own work the same way with `diff_changes`, which compares the page or a layer with its state before the run edited it as a patch that `diff_apply` can replay.
- Revert an AI reply's edits from the chat while nothing has been edited since, regenerate the last reply, or edit the last message and send it again; regenerating and resending undo the replaced reply's edits first when they can. A reverted reply stays in the chat, dimmed and marked _Changes reverted_, also after reopening the conversation, and your next message tells the AI that those edits are gone, so it does not build on them; **Restore changes** on the reply, or Edit → Redo, brings the edits back and removes the mark while nothing has been edited since.
- Preview designs progressively on the canvas as direct AI providers stream JSX, without saving partial designs or adding intermediate undo steps. A preview stays with its page: it hides while you view another page and returns when you come back.
- Write design trees as TSX with `@kalka/design-jsx` as the JSX import source, and render them with `renderTree`.
- Swap the component behind an instance with `instance.swapComponent(component)` in the plugin API, as in Figma.
- Detach an instance from its component with `detachInstance()` in the plugin API, as in Figma, from scripts run through `eval`.
- Run scripts written for Figma's dynamic-page mode that call `figma.getNodeByIdAsync()` or `getMainComponentAsync()`; both resolve to the same nodes as their synchronous forms.
- Export components to Storybook with `kalka export -f storybook`: one CSF3 story file per component set or component for React, Vue, or HTML, titled by the document and, when several have components, its page, with a story and `select` controls per variant (a component with a behaviour gets boolean `checked`, `pressed`, `open`, and `disabled` controls instead, and each interaction state stays a story; with `--framework vue` or `--framework react`, a Button, Switch, Checkbox, Toggle, Collapsible, Tabs, Radio group, Toggle group, or Accordion becomes a Reka UI or Radix UI component whose variants are compiled into state styles and whose text properties are string props with a text control, tabs and groups choosing a value named after each tab's or item's label, each tab's trigger drawn with the chosen tab's look while it is active, and groups writing an item component they use once per item with the words each item shows; inside it, an instance of another generated component uses that component, also where a state draws it in place of another layer, operable from the value the design draws, and an icon is an `@iconify/vue` or `@iconify/react` component; with stories whose play function operates it), a design image per variant, and an `kalka://` link that opens the variant in Kalka. `--watch` re-exports on every save and removes stories of deleted components, and `--beside` writes each document's stories next to it, for many documents at once (#727).
- Export HTML and Tailwind JSX from the app's export options and through the IO registry, and export Tailwind JSX from the CLI with `-f tailwind-jsx` (`-f jsx --style tailwind` still works). HTML export of a single layer now includes the layer itself, as other formats do. Vector shapes, booleans, stars, and polygons export as inline SVG with their fills, gradients, strokes, and shadows, in HTML, Tailwind JSX, and Storybook stories.
- Choose PPTX in the Export panel's format list, alongside PNG, JPG, WEBP, SVG, and PDF.
- Let AI and MCP agents verify and replay their edits with diff tools: `diff_visual` returns a pixel diff of two rendered nodes with the changed region, and `diff_apply` applies a `diff_create` or `diff_show` patch, including moved, added, and removed children, only when every node still matches it. The built-in AI chat enables `diff_create`, `diff_jsx`, and `diff_visual` by default.
- Compare designs from the terminal with `kalka diff`: `create`, `jsx`, `show`, `apply`, and `visual` work on a file or the running app, and `diff files` compares two documents page by page and exits with status 1 when they differ.
- Create and fill slots as in Figma. **Create slot** turns a frame of a main component into a slot, or wraps other selected layers in a new one, and the Slots section sets its name, description, layer limits, and preferred components or removes it. In instances, drop, paste, or move layers into a slot, or add components from **Add instances** in the properties panel, which shows each slot as Default or Modified with its item count and limits; **Reset slot** brings back the component content and **Delete contents** empties it. Slots are outlined in pink on the canvas and marked in the layers panel, and parts of an instance outside its slots cannot be dropped into, grouped, wrapped, or deleted, as in Figma.
- Create and inspect slots from scripts run through `eval` and from AI and MCP tools, as in Figma: `component.createSlot()` adds a slot frame and its `SLOT` property, slot frames read `type: 'SLOT'` with `resetSlot()` and `limitViolations`, `appendChild`, `insertChild`, and `remove()` work inside slots and refuse the rest of an instance, and `addComponentProperty` and `editComponentProperty` take a `description` and `slotSettings`.
- Control the running app from the CLI and MCP: `kalka documents` opens, creates, saves, closes, and brings documents to the front, `kalka undo` and `redo` step back through changes made through the CLI and MCP, refusing to revert edits made in the editor, and `kalka settings get` and `set` read and change theme, language, animations, snapping, canvas rendering, recovery, chat, and design check settings. MCP clients get the same through `activate_document`, `undo`, `redo`, `get_settings`, and `update_settings`; credentials, models, MCP connections, storage, and tool access stay out of reach. `kalka tool list`, `describe`, and `call` run any MCP tool from the shell, against the running app or headlessly on a file.
- Be in several shared rooms at once, each in its own tab and syncing in the background. Join a room from Home with **Join room…**, and from a browser on a computer open it in the desktop app with **Open in desktop app** (`kalka://join?room=<id>`).
- See how auto layout arranges layers, as in Figma: hovering a horizontal or vertical auto layout frame outlines its visible direct children with dotted lines, and selecting a single layer dots the border of its auto layout parent, in purple for components and instances. The outlines, and the padding and gap markers of a selected frame, hide while layers move, resize, or rotate.
- Join a shared room right away under a generated name such as _Teal Fox_, and set the one name every room shows in Settings or the share panel.

### Changed

- The `/demo` document is Kalka's own landing page, drawn in Kalka in nine languages, and opens as a `.kalka` file.
- The canvas draws variable-bound values with real CSS variables, defined in every artboard for each mode, so editing or renaming a variable restyles every layer that uses it at once, as the exported page does.
- Standalone HTML exports keep auto layout as flex instead of placing every layer at fixed coordinates, so only layers that are really fixed keep pixel sizes; classes are named after the layers, layers styled alike share one, and the page has no wrapper or editor attributes.
- HTML export no longer marks each element with `data-kalka-node-id`; the editor's layer IDs stay out of exported files. The `get_html` AI and MCP tool still includes them so agents can map the HTML back to layers.
- The interface is calmer and sharper: text renders antialiased, selected layers get a blue tint instead of a solid fill, selection, text selection and agent marks on the canvas use Kalka blue, the toolbar floats with a frosted background, and menus and popovers cast softer, deeper shadows.
- The canvas shows Kalka's own color behind the artboards instead of the page color a document saved, such as Figma's greys; Settings › General › Page's own background shows the page color again, and choosing a page color turns it on. Pages load behind Kalka's glass K filling with blue, as at startup, and document tabs are pills that float clear of the panels.
- PNG and JPG exports in the desktop app are drawn by the browser from the same HTML and CSS as the canvas, so they match what you see; copies as PNG and agents' screenshots use it too. WebP and the web app still draw with CanvasKit.
- The app is now Kalka: its blue and paper colors, the Geist, Bricolage Grotesque and Geist Mono fonts, its name, icons, window and menu titles, `kalka://` links, and the folder where the MCP server finds the running app (`Kalka` on macOS and Windows, `kalka` on Linux).
- The editor and Home are redesigned. The layers panel, the canvas and the properties panel are separate rounded panels of frosted glass inset over Kalka's soft blue backdrop, with the document tabs above them; property fields are taller with monospaced values, sections are set apart by space instead of rules, and the selected layer takes a blue row. Home has a floating sidebar, size cards with device outlines, import links in one sentence, recent files with large thumbnails (the sample file when there are none yet), and a prompt that opens a new document and asks the AI chat to design the described page, or offers AI setup when no model is configured. Settings, dialogs, menus, popovers, the welcome screens and tour, banners, the mobile controls and the update window share the same frosted surfaces, quiet section labels, fields and buttons.
- With **Snap to Pixel Grid** on, moved layers and resized edges land on whole pixels at any zoom, and drawn layers start and end on whole pixels, as in Figma; zoomed in, moves and resizes could leave fractions before, and drawing was not snapped.
- Layers inside components and instances are outlined in purple when hovered or selected, with a purple size label, as in Figma; they were blue.
- The properties panel's variable picker groups variables by collection and shows each color variable's swatch, and the variables dialog points a value at another variable with the same picker, detaching it from the picker's footer.
- **Add variant** on a component set copies its last variant below it, 20 px apart, with the next free value such as `Variant3`, and grows the set to hold it, as Figma does. It used to place a copy with the same values to the right, which made a duplicate combination.
- The `get_selection` tool returns the selected layers with their direct children by default instead of their whole subtrees, and takes a `depth` for more or fewer levels, so agents can start from what the user selected without reading the full tree.
- The width and height menus in the properties panel offer Hug only for auto-layout frames and text, as in Figma; on a frame without auto layout it had no effect.
- Confirm deleting an AI conversation in the standard confirmation dialog, which names the conversation, instead of a prompt inside the chat panel.
- Run Pi with the providers you signed in to in the Pi CLI and Pi's default model, so an AI Gateway key and a model ID are optional. The Pi model editor shows whether the Harness companion and MCP server are installed and match the app, and a chat whose Harness companion is missing, or whose companion or MCP server does not match the app, says what to fix and offers guided setup instead of failing with a generic error, and the message and its attachments stay in the composer.
- Point Codex install instructions at `@agentclientprotocol/codex-acp`, which replaces `@zed-industries/codex-acp` and provides the same `codex-acp` command.
- The desktop app shows an available update in a Software Update window with formatted, scrollable release notes, a link to the full notes, and download progress you can cancel, instead of a system dialog that showed raw Markdown and could grow taller than the screen (#743). On macOS and Linux the update installs first and you choose when to restart; restarting, and on Windows installing, first asks about unsaved documents as Quit does.
- Show Go to main component and Detach instance as buttons in an instance's panel header instead of a row of links below it.
- `kalka eval` prints the value of a script's last expression, as the `eval` tool and app automation already do, so `-c 'figma.currentPage.children.length'` prints the count without a `return`.
- In scripts, children of groups and booleans report `x`, `y`, and `relativeTransform` in their container's space, as in Figma, and a group refits whenever a script moves, resizes, rotates, adds, or removes one of its children; a group left without children is removed. The canvas and the plugin API share the refit.
- The properties panel shows and edits X, Y, and rotation as Figma's does: X and Y are the top-left of a turned layer's box on the canvas, measured from its frame or page through any groups, rotation is counterclockwise, and a typed rotation turns the layer about its center. Previously a layer Figma shows at 30° read −30°, and a turned layer's X and Y were those of its unturned box.
- New pages and new documents take Figma's background for the interface theme: #1E1E1E in the dark theme and #F5F5F5 in the light one, from the canvas and from scripts. Existing pages keep theirs.
- In scripts, layers turn, move, and resize as in Figma: `rotation` turns a layer counterclockwise about its top-left corner, `x` and `y` are that corner in the parent, `resize()` keeps it in place, `relativeTransform` can be set, and `absoluteBoundingBox` covers the turned layer. `appendChild()` and `insertChild()` keep a layer's `x`, `y`, and rotation in its new parent, so it moves with that parent, instead of keeping its place on the canvas. The AI and MCP `create_shape`, `create_slice`, and vector tools likewise place a layer given a `parent_id` at `x` and `y` inside that parent, and `reparent_node` keeps its position inside the new parent.
- A layer keeps its stroke weight and alignment without strokes, as in Figma: a weight or alignment set before adding a stroke, or kept after removing them, applies to the next stroke, survives `.fig` export and import, and scales with `rescale()`. `strokeWeight` and `strokeAlign` in scripts apply to every stroke rather than the first, and a stroke added from the panel takes the layer's weight and alignment. New strokes align inside, centered on lines and vectors, and outside text.
- Boolean operations take the size of the shape they produce, as in Figma, from the canvas and from scripts when a renderer is attached, and refit when an operand moves; an empty result keeps its operands' size.
- New sections look as in Figma: white, or #444444 in the dark theme, with a faint white outline and 2 px corners, 496 px square from scripts. Sections and component sets are drawn with their own corner radius instead of a fixed 5 px.
- Layers drawn on the canvas and the groups, frames, and components it wraps layers in are numbered as in Figma, one past the highest number used for that name on the page, as in "Rectangle 2" or "Group 10"; scripts keep plain names.
- Group, Frame selection, Create component, and boolean operations match Figma from the canvas and from scripts, through one shared implementation. From the canvas, the new layer takes the topmost selected layer's place in the layer list, Frame selection adds no fill and does not clip, a component wrapped around layers is white and takes a single layer's name, and a boolean is filled like its topmost operand, or its base for Subtract, without strokes. In scripts, `figma.ungroup()` leaves the children in the group's place instead of moving them to the top, booleans are named Union, Subtract, Intersect, or Exclude with the default grey fill, and `figma.createComponentFromNode()` turns a frame or group into a component that keeps its children instead of copying them, and wraps any other layer. Undoing a group or boolean returns each layer to its own place in the layer list.
- Combine as variants matches Figma: the set pads its variants by 20 px and has a dashed purple stroke instead of a grey fill and 40 px of padding, and `figma.combineAsVariants()` in scripts wraps the components exactly with no fill or stroke, as Figma's plugin API does. Both share one implementation.
- New layers start as in Figma, whether drawn or created by a script: frames are white and clip their content, components are white, shapes are #D9D9D9, and lines and vectors get a black 1 px stroke. The Line tool draws a line from the start point to the cursor by its length and angle, as in Figma, instead of an invisible box, and Shift snaps it to 45° steps. A stroke a script adds through the plugin API now gets Figma's 1 px default weight instead of none.
- `createInstance()` and `detachInstance()` in the plugin API return the node type they built, so reading `componentProperties`, `setProperties`, or `isExposedInstance` from a new instance no longer needs a cast; `FigmaInstanceNode` is exported alongside the other node types.
- Name the tool and list every invalid argument with where it is when AI chat, the CLI, or WebMCP calls a tool wrongly, as MCP clients already saw, as in `Invalid arguments for create_shape:` followed by `× Invalid type: Expected ("FRAME" | …) but received "CIRCLE"` and `→ at type`. Design JSX component properties and gradient stops report their problems the same way. Previously only the first problem was named, without the tool or the argument.
- HTML and Tailwind JSX export write variable-bound colors, spacing, radii, borders, sizes, type sizes, and opacity as the tokens they come from, such as `var(--color-primary)` or `bg-primary`, and put layers set to another mode in it with an attribute such as `data-theme="dark"`. Values CSS would not resolve as the canvas draws them stay literal, and standalone HTML includes the stylesheet for the tokens it uses.
- Clicking selects layers as in Figma: inside a top-level frame or section, a click selects the frame's direct child rather than the deepest layer, the empty part of a top-level frame or section that holds layers selects nothing, while the gaps and padding of a top-level auto layout frame select, highlight, and drag it, and a frame inside a top-level frame, or an empty frame, is selected by its empty area even without a fill, which ⌘-click looks through, so every top-level frame shows its name above it, in the selection color while selected or hovered, and clicking or dragging the name selects or moves the frame; once a layer is selected, clicks reach its siblings and cousins. Double-click goes one level deeper, as does another click inside a selected frame, component, or instance, so repeated clicks at one point reach the layer under it; ⌘-click (Ctrl-click on Windows and Linux) selects the deepest layer, which holding ⌘ highlights. Double-clicking a frame's or component's name renames it in place. A layer is never selected together with its own parent or child: Shift-clicking one replaces the other. A marquee started inside a top-level frame or section selects that container's layers, and from the page it selects a frame or section that holds layers only when fully enclosed.
- Drag, draw, duplicate, and paste follow Figma. A dragged layer lands in the frame under the cursor and leaves its frame as soon as the cursor does; groups and locked frames never take a drop, a component set takes back only its own variants, and a layer inside a group stays in it unless dropped on another frame. Groups and booleans fit their children after a move or nudge, and a group whose last layer leaves is removed. Pressing inside a selected frame, group, or component set drags it rather than the layer under the cursor, and an auto layout child dragged out lands where you drop it. Hold Space while dragging to keep layers in their parents, Shift to move along one axis, or Control to drop into auto layout as an absolute-positioned layer. Locked layers stay put when the rest of the selection moves. Shapes drawn inside a frame, auto layout, or slot go into it, a frame drawn over layers takes in the ones it fully covers, and a section does so when moved or resized too. Wrapped auto layout inserts on the line under the cursor. Duplicates keep their names, and duplicating a main component with ⌘D or Alt-drag creates an instance. ⌘D duplicates in place, placing a lone top-level frame's copy to its right, and ⌘V keeps the copied position, in the browser too, centering an axis that doesn't fit the selected frame, and an instance pasted into its own main component, or into a layer inside it, lands over that layer in the component's parent instead of inside it; **Paste here** still pastes at the cursor.
- Give popovers, menus, dropdowns, and pickers one look and motion: the same rounded panel with a thin outline that reads in light and dark themes, a short fade and grow from the side they open on, and an immediate close; with reduced motion they appear at once.
- Add and remove items the same way across the properties panel: a section's + adds an item and a row's − removes it, now including grid columns and rows and variant properties. The + of a component set adds Property 1 ready to rename instead of showing a form, and a variant is removed with Delete like any layer.
- Pick variables, shared styles, and swap components from one searchable list that groups preferred components first and works with the keyboard.
- Recommend the latest models in the AI model picker: Claude Sonnet 5.5 (the new Anthropic and OpenRouter default), Claude Opus 5.5, GPT-6.1 Sol (the new OpenAI default), GPT-6 Astra, and GPT-6 Luna, and replace the free OpenRouter models OpenRouter retired with Qwen3.8 27B and Gemma 4 31B. Saved profiles keep the model they chose.
- The Linux AppImage no longer bundles `xdg-open`; opening links relies on the system's `xdg-utils`, as most desktop distributions provide.
- With nothing selected, the Code tab explains that it shows the selection's code and offers Write JSX for new layers, instead of showing a template frame that looked like a real layer.
- Design lint reports far fewer false positives in `kalka lint` and the app: `no-hardcoded-colors` flags only colors that match a color variable and names it, `no-deeply-nested` flags only the layer that crosses the depth limit, `touch-target-size` checks the WCAG 2.2 AA minimum of 24 × 24 in the Recommended preset (Strict and Accessibility keep 44 × 44), matches control names as whole words (a layer named "Rectangle" is no longer a call to action) and ignores icons and controls inside other controls, `consistent-spacing` accepts multiples of 4, `color-contrast` checks text bound to color variables, and layers inside instances are checked once through their main component. The Recommended preset reports unbound colors, deep nesting, mixed text styles, and off-scale spacing as suggestions instead of warnings. Lint messages carry the measured values in `data`.
- Keep the Share button labeled Share while you are in a room, instead of turning it into a Connected status; a green dot on your avatar shows the room is live.
- Show Flatten, Outline text, and Outline stroke in the canvas context menu without icons, like every other item there.
- Keep an AI chat working on the page where it started when you switch to another page, instead of sending its next edits to whichever page is on screen. When the AI switches pages itself, your view follows.
- `kalka://` and web `?node=` links select the layer on another page when the current page has none, switching to that page.
- Generate Tailwind JSX with the same class mapping as Tailwind HTML export, so both describe a design the same way, and write opaque colors as hex in HTML, CSS, and Tailwind output. `kalka export -f jsx --style tailwind` now exports a whole page when no `--node` is given.
- Show download progress with a percentage and transferred size while installing a desktop update, instead of an indeterminate message that lasted until the restart.
- Opening a share link or joining a room opens it in a tab of its own, so a document you already have open is never changed. Until the room's file arrives the tab says it is joining or, when nobody who has the file is online, explains why it is waiting; reloading rejoins, and leaving a room you joined keeps its file as a local unsaved copy.
- Text in the dark and light themes meets the WCAG AA contrast ratio of 4.5:1. The dark theme's blue fills are deeper, and its blue, purple, pink, and red text is lighter. Light-theme secondary text and warning amber are darker, and hidden layers in the Layers panel dim less.

### Fixed

- Standalone HTML exports with external assets load their web fonts: the stylesheet named them from the wrong folder.
- An HTML export of several layers defines the CSS variables its styles reference, in each mode, instead of referencing variables the page never declares.
- An MCP client that crashes without closing its session no longer locks other clients out for 15 minutes once ten sessions are open: a new client takes the place of the session idle the longest, after a minute idle.
- Opening a page with Chinese, Japanese or Korean text no longer exhausts memory: each installed fallback font, such as Hiragino Sans or PingFang, is read once instead of once per text.
- A layer placed absolutely inside an auto layout frame stays in place on the canvas and in HTML exports instead of drifting far off its frame, and the layers beside it paint in layer order.
- Tailwind exports keep corner radius: Tailwind JSX and HTML with Tailwind classes write radius from Tailwind's radius scale, such as `rounded-xl` for 12px, instead of classes like `rounded-3` that Tailwind v4 does not generate, and other values as `rounded-[20px]`.
- ⌘Z right after arrow-key nudges undoes the nudges instead of the edit before them.
- <kbd>⇧</kbd>-dragging a corner handle follows the side the pointer stretched most relative to the layer's size, as Figma does, instead of the side it moved more pixels along.
- The AI provider list labels its "Your agents" and "Providers" groups in the app language instead of always in English.
- Tooltips no longer appear when a popover such as the colour picker focuses its first control on open; they still show for keyboard focus. Moving the pointer along a row of buttons switches tooltips at once instead of blinking out, and tooltips centre on their control instead of sitting a few pixels off.
- A layer that ignores auto layout follows its constraints when its auto layout frame resizes, as in Figma: a badge pinned to the right of a Hug button stays on its corner as the label grows or shrinks, a centred one stays centred, and one set to Left & right or Scale stretches with the frame, also inside a Fill frame and for the layers in a stretched overlay. Layers in a reopened `.fig` file keep the places the file saved until an edit resizes their frame.
- Polygons and stars draw and export to SVG with their corner radius and smoothing as Figma rounds them, inner star corners included, and copy to and from Figma with their point count and a star's inner ratio; they were drawn with sharp corners, also from `.fig` files, and pasted into Figma as empty shapes.
- The font picker opens at the current font instead of the top of the list.
- Undo after adding, switching, or removing auto layout, or wrapping layers in it with <kbd>⇧</kbd><kbd>A</kbd>, puts back every layer the layout moved or resized, and the new frame takes the place of the topmost layer it wraps, as in Figma. Setting the layout a frame already has, or aligning layers that auto layout places, no longer records an undo step, and undoing a drag out of an auto layout frame puts the layer back in its slot.
- A Fill child in a Hug frame keeps its size, as in Figma, instead of collapsing the frame: along the layout the frame hugs the child as it is, and across it the frame hugs the other children, keeping its size when every child fills. A Fill line stays a line, placed where its row aligns the other layers.
- A frame in a reopened `.fig` file lays out again when you resize it, add auto layout, padding, or a gap to it, or add, move, or remove a layer in it or in an auto layout inside it, instead of keeping its layers where the file had them; a Fill layer fills a resized frame while you drag.
- A Hug frame grows with its text while the text is typed, as in Figma, instead of only when editing ends.
- `figma.currentPage.backgrounds` in the plugin API and `eval` scripts takes Figma paints, as `fills` does.
- Cmd+Z and Shift+Cmd+Z undo and redo while a fill, stroke, or colour picker is open, as in Figma, and undo reverts the picker's latest change rather than the edit before it.
- A frame's name reads on the section it sits in: on a dark page, frames in a white section had white names on white. Names now fade more on light backgrounds than on dark ones, as Figma's do.
- `lineHeight` and `letterSpacing` in the plugin API and `eval` scripts read and write Figma's `{ unit, value }`, including percent of the font size and `{ unit: 'AUTO' }`; assigning those objects used to leave the text undrawn.
- Gradients from Figma files and Figma pastes draw as they do in Figma: they ran backwards or sat in the wrong place unless they were symmetric, because the canvas applied Figma's gradient transform the wrong way round. SVG export and import keep a gradient exactly, and a new gradient starts as Figma's does, top to bottom from the fill colour to a darker shade, keeping its transform when switched between linear, radial, angular, and diamond.
- Changing stroke position, per-side stroke weights, or an effect with several layers selected changes all of them, not only the first.
- Draw layer blur, drop and inner shadows, and background blur with Figma's falloff. They spread about 15% too far, with a long faint edge Figma does not draw; SVG export keeps Figma's own `stdDeviation` of half the radius.
- Load the fonts of SVG text before placing it from `import_svg`, so centred and right-aligned text sits where Figma puts it; `figma.loadFontAsync` in scripts now loads the font instead of doing nothing.
- Gradient stops in the fill picker show their full position and opacity, such as 100%, instead of cutting them off; each stop's colour, hex, and opacity share one field as in the properties panel.
- Keep design variable bindings and honor `replace_id` and `insert_index` when `render` runs through the stdio MCP server (`openpencil-mcp`) against the desktop or web app, as it already did through the HTTP endpoint (#830).
- Draw layers masked by a group, such as Figma's clip path groups, instead of hiding them; a group used as a mask masks with what its layers draw.
- Draw what a mask masks through the mask's opacity and layer blur, as Figma does, so a half-transparent or blurred mask fades or softens its layers instead of masking them fully. An outline mask ignores how opaque its fill is, and a luminance mask counts its opacity twice, as in Figma.
- Import SVG files that start with an XML declaration or doctype, such as Illustrator and Inkscape exports, instead of reporting no supported elements.
- Keep `fill-opacity` and `stroke-opacity` when importing SVG instead of drawing those paints opaque.
- Use an API key saved in Settings for the open AI chat right away, including when asking again after a failed request, instead of only after reloading; the failure's notice closes once the request is sent again.
- Renaming a section title on the canvas keeps the title's size, weight, and place. Section titles draw in Inter SemiBold rather than an emboldened regular weight, and labels that are not rotated sit on whole pixels, so they stay crisp.
- Reject an argument an AI, MCP, CLI, or WebMCP tool does not take, such as `properties: { y: 500 }` for `update_node` or `font: { family }` for `set_font`, and name it, instead of reporting success without changing anything (#977).
- Choose an instance's variant by its variant property in design JSX, such as `<Instance component="Button" State="Pressed" />`, without a warning that the property is unsupported.
- Keep memory flat while the AI chat or an MCP client edits a document (#587). Each edit kept two copies of its whole page in the undo history, about 10 MB a call on a 400-layer page, until the 200-step history limit, so long sessions grew until the app ran out of memory; an edit now keeps only the layers it changed, and undoing it leaves the other layers as they are.
- Keep the new-tab button and the active tab in view when many documents are open. Tabs shrink before the tab bar scrolls, the clipped side fades with a chevron that scrolls to hidden tabs, and the new-tab button is a compact button beside the last tab instead of scrolling away with the tabs.
- Show when the browser menubar has more menus than fit in the left panel. The clipped side fades out and a chevron scrolls to the hidden menus; before, Arrange and Text could be cut off with no sign the bar scrolls.
- List storage documents as soon as storage settings are saved. The home tab kept asking to configure storage until it next refreshed, which happened on window focus or up to a minute later.
- Keep a Figma file's exposed nested instances when it is saved from Kalka; their properties stopped showing on the outer component's instances in Figma.
- Offer only components that fit in an instance swap's list: one that would contain itself, such as the component the swapped layer sits in, is left out, and a variant is named with its set, as in `Badge / State=Info`.
- Undo a change to a property that drives several layers of an instance on all of them, and show an instance's value on a layer linked to that property after the instance was made.
- Open S3 storage documents and show their previews on servers that answer a byte-range read with `200` instead of `206`, such as `rclone serve s3`. Previews failed to load, and the browser cached the partial reply as the whole document, so opening it failed with "Invalid fig-kiwi container". Storage requests now skip the browser cache, and a `200` whose `Content-Range` matches the request is accepted.
- Keep a layer's `.fig` ID the same across saves (#890). Layers created in Kalka were numbered in tree order on each save until the file was reopened, so inserting a layer shifted the IDs of the layers after it; variable collections and modes could also be renumbered.
- Store crash recovery snapshots of documents over 127 MiB, and in Safari Private Browsing. Those snapshots failed to save to IndexedDB and stayed in memory for the rest of the session.
- Keep browser-stored documents over 127 MiB: Chromium refused to save them to IndexedDB. Binary data is stored as Blobs where the browser allows it, and as plain bytes in Safari Private Browsing, where IndexedDB cannot store Blobs.
- Keep an opened `.fig` file saved until it is edited. Laying out its first page, which recomputes auto-layout sizes and positions, and showing another page for the first time, which loads its layers from the file, marked it unsaved, so closing it asked to save changes nobody made.
- Save variable edits to an opened `.fig` file. After changing only variables, variable collections, or the document's color profile or libraries, saving wrote the original file unchanged.
- Run crash recovery and autosave after edits, not whenever the canvas redraws. Opening a document, laying out a page, or loading a font started a recovery snapshot or an autosave, which encoded the whole document again once another page had loaded. In Safari, where every opened file gets recovery snapshots, a large page froze the browser for minutes after it first appeared.
- Open image-heavy `.fig` files without the canvas running out of memory (#924). Decoded images stay within a fixed budget, and documents with many large images draw previews sized to the view, decoded in the background a few at a time, while exports keep the full images.
- Show tables in AI chat replies at the chat's text size and weight, with a light header and copy as their only action, and task lists with a checkbox in place of the bullet. Tooltips, the copy menu, and the confirmation before opening a link follow the app's style, and links no longer load each site's favicon.
- Fill one axis of a grid cell: a grid child set to fill its width or its height no longer fills both, and an auto-layout child of a grid keeps its own size unless it fills, as in Figma. Design JSX renders and exports `w="fill"` and `h="fill"` in grids, and HTML and Tailwind export leave out the size a child fills, so it stretches in the browser too.
- Resize auto-layout frames that fill across their parent with it: one with a fixed size on that axis kept its old size. A filling child still counts toward a hugging parent's size, as in Figma.
- Set `layoutSizingHorizontal` and `layoutSizingVertical` in scripts as Figma does: Fill is recorded on the child for that axis instead of on the frame's own sizing, which `.fig` export dropped, text switches its `textAutoResize`, and sizing Figma refuses, such as Hug on a frame without auto layout, throws Figma's error.
- Read geometry in scripts after an edit without waiting for the script to finish: `x`, `y`, `width`, `height`, `relativeTransform`, `absoluteTransform`, `absoluteBoundingBox`, and `absoluteRenderBounds` lay out what the script changed first, as in Figma, so a hugging parent reports its new size right after a child is added.
- Size text from scripts as Figma does: `figma.createText()` makes empty 12px text that sizes itself to its content instead of a fixed 100px box, auto-sizing text resizes when its characters, font, or size change, and `resize()` fixes its size.
- Draw segmented controls in the properties panel at the height of the fields beside them.
- Keep saving AI chat history in Safari Private Browsing after a message with an image or a reply that changed the document. Safari cannot store image data that way in a private window, so the conversation stopped saving from that point and showed "Chat history could not be saved".
- Keep a component set's dashed border one pixel wide at every zoom; zooming in after opening a page scaled it into thick dashes until the page was redrawn.
- Keep a layer's blend mode, such as Multiply or Screen, when saving to `.fig`; it was dropped and the layer reopened as pass-through.
- Stop the underline of saved or Figma text where the text ends instead of running to the edge of its text box.
- Keep the content of an imported auto layout frame centred, or otherwise aligned, within the width its parent stretches it to, instead of laying it out as if the frame hugged its content.
- `figma.combineAsVariants` derives variant properties from components named as Figma names variants, such as `State=On, Size=Large`, as Combine as variants in the editor now does too; before, only slash-separated names gave the set any properties.
- HTML and Tailwind export place layers of frames without auto layout at their coordinates instead of stacking them, leave the size of hugging auto layout frames and auto-sizing text to their content, and round ellipses.
- Show the blinking caret in a new, empty text layer before the first character is typed.
- Frames and instances that fill their auto layout parent keep filling it when saved to `.fig` or copied to Figma, instead of shrinking to their content there, as a filled title row or full-width button did.
- Text saved to `.fig` or copied to Figma keeps its layout in Figma: it wraps at the layer's width with its alignment and line height, and keeps ligatures and contextual forms such as Inter's arrows, where Figma previously drew every saved Kalka text layer on one unwrapped line (#914). Text copied to Figma also keeps growing with its content, instead of keeping the width Kalka measured, which clipped or wrapped labels Figma draws wider.
- Release a document's memory when its tab closes. Every closed tab kept its scene, canvas, and editor panels alive until reload, so memory grew with each document opened and closed. Menus and shortcuts now also follow the active document, so Undo and Redo are offered according to its history rather than the first document opened.
- Put a deleted variable back in its place in its collection when the deletion is undone, instead of at the end.
- Start Pi chats with Kalka's MCP tools when the Harness companion runs on Node 22.15 or later; the companion now installs the dependency Pi's MCP adapter needs and loads its TypeScript sources. A reopened Pi session starts fresh instead of failing to resume its in-memory sandbox, and npm output from Pi no longer mixes into the companion's protocol.
- Keep a chat message in the composer when the chat cannot start, instead of discarding it.
- Import HTML and CSS with the right shadow and border colors. A shadow whose color follows its lengths, as CSS usually writes it, and a `border` with a color function such as `rgb(226, 232, 240)` came in black. Every layer of a `box-shadow` list now imports, `inset` ones as inner shadows, and lengths in `%`, `em`, or `vh` are no longer read as pixels.
- Accept a CSS `box-shadow` list in design JSX's `shadow` prop: the color may come first, a fourth length sets the spread, several layers add several shadows, and `inset` makes an inner shadow. A color before the lengths or a spread made the shadow black.
- Read `repeat()` and `minmax()` in design JSX grid tracks, such as `columns="repeat(7, 1fr)"`, which collapsed the grid to near-zero columns. A track the grid cannot express sizes to its content instead of to 0.
- Lay out text set to fill its container the way Figma does: fill text in an auto-layout row now shares the free space with its siblings instead of keeping its old width and overflowing the row.
- Report what `linearGradient`, `radialGradient`, `angularGradient`, and `diamondGradient` expect when design JSX passes them something other than an array of stops, such as `linearGradient('#3b82f6')`, instead of failing with `stops.map is not a function`, so an AI agent can correct the call.
- Keep the canvas context menu open when you right-click again right after closing it, which could close it again at once, especially with reduced motion.
- Show and edit the component properties of an instance nested inside another instance; they were missing because the nested instance was read as its own component.
- Read and set `componentPropertyReferences` in the plugin API with property keys such as `Label#prop:1a2b`, as `componentPropertyDefinitions` lists them and Figma uses them, instead of internal property ids.
- Open Figma files that use slots with each instance's own slot content instead of its component's default, keep slot properties, their settings, and instance content when saving back to `.fig`, and keep an instance's slot content, and that of instances nested in it with the same names, when you switch its variant or swap it.
- Report a failed MCP `save_file` or `new_document` save as an error instead of success, and ask for a path rather than opening a Save dialog when the document has never been saved.
- Undo layers that MCP clients and the CLI create, delete, or rearrange in the running app, including `render` and `eval` changes, with Edit → Undo. Previously only their property edits were undoable.
- Save a `.fig` file that was opened and not edited yet. In the app the save never finished, and MCP `save_file` timed out without writing the file.
- Show the text, visibility, or swapped component an instance sets when the component gains that layer after the instance was placed, instead of the component's default ([#849](https://github.com/open-pencil/open-pencil/issues/849)).
- Show `.fig` thumbnails in the desktop app's recent files, which the app was not permitted to read.
- Give paints set through the plugin API, `eval`, and AI and MCP scripts an opacity of 1 and make them visible when the script leaves those out, as Figma does. Such paints were stored without them, which the Design panel could not show.
- Keep a layer's other plugin data when you pick or clear a colour in OkHCL. Picking one rewrote every plugin-data entry on the layer, including other plugins' and its export settings, as OkHCL data.
- Keep a model picker in Settings → Models open when you open it while the model editor is still sliding in. Focus jumped to the editor's first field once the animation ended, which closed the picker.
- Show variable-bound colours and numbers correctly when a `.fig` exported from Kalka opens in Figma. Figma draws the value a bound field stores until something makes it resolve the variable again, and exports stored the colour from before the binding, so a bound fill appeared in its old colour. Each bound field is now written as it resolves in its layer's mode, or in the collection's default mode when the layer sets none.
- Give strokes the same paints fills have. A `.fig` file's gradient or image stroke imported as opaque black, because a stroke could hold only one color; it now keeps its stops, transform, and image, and renders and saves the way the same paint does as a fill. The stroke panel opens the fill picker, so you can give a stroke a gradient or an image and its weight, align, cap, join, and dashes stay as they were ([#797](https://github.com/open-pencil/open-pencil/issues/797)).
- Stop showing a “signal is aborted without reason” error when you switch pages again before the previous page has finished loading.
- Export layers with two shadows as one `effects` prop instead of repeating the `shadow` attribute, background blurs as `backgroundBlur` instead of a layer blur, hidden children with `visible={false}` instead of leaving them out, and per-corner radii even when the uniform radius is 0.
- Apply `strokeAlign`, `strokeDash`, `minH`, and `maxH` in design JSX, which were accepted but ignored, and make `minW` and `maxW` set the layer's minimum and maximum width rather than only clamping its initial width.
- Keep the text, visibility, or swapped component an instance sets through a component property when a page it appears on loads on its own, instead of resetting it to the component's default.
- Run XPath queries from `kalka query` and the MCP `query_nodes` tool under Node, which failed with `evaluateXPathToNodes is not a function` (#787).
- Render the canvas with the Vue SDK's `CanvasRoot` and `CanvasSurface`; CanvasKit never started there and the canvas stayed blank.
- Keep the view centered on what you were looking at when zooming to 100% or another fixed level, instead of jumping elsewhere whenever the zoom changes.
- Draw collaborators' names on their cursors with proper letter spacing and fallback fonts, and end long names with an ellipsis.
- Keep one layer tree in a shared room when people move layers into each other at the same time. Both moves used to apply, making each layer the other's parent, which hid both and froze the editor of anyone in the room; now every peer undoes the latest move that would close the loop, a layer moved into a parent someone else deleted returns to its previous parent, and a layer left without any parent goes back to its page ([#888](https://github.com/open-pencil/open-pencil/issues/888)).
- Show every peer in a shared room the same layer list in the same order. A layer moved to another parent stayed listed under its old one for others, reordering layers did not reach them, and layers added at the same time could end up in different orders or drop out of the Layers panel; now moves, reorders, and additions by different people merge, and only two people moving the same layer at once have one move win ([#889](https://github.com/open-pencil/open-pencil/issues/889)).
- Keep every layer two people add at the same time in a shared room. Each editor window started its layer IDs from the same counter, so layers added at once could get the same IDs and one person's would replace the other's; each window now mints IDs under a random session of its own, while the CLI and MCP server keep giving a file's layers the same IDs on every run.
- Keep line breaks in multi-line text when exporting Kalka JSX, so `get_jsx` output and `kalka export -f jsx` render back to the same text instead of joining the lines with spaces.
- Announce unavailable commands in the command palette as disabled to screen readers.
- Show an imported Figma page's background, and keep a background you change when you switch pages or save the document.
- Keep fixed-size text from collapsing and clipping beside smaller siblings in a Hug auto-layout container.
- Keep the text and icon an instance was given when a page loads on its own, instead of resynchronising it back to the component's defaults.
- Keep the ordering keys a `.fig` gave its layers when saving one again, instead of renumbering every sibling, and give every layer on a canvas its own key. Shared styles, variables and the canvas's own layers were numbered in separate passes that each restarted, so Figma saw siblings claiming the same position and ordered them arbitrarily.
- Keep a `.fig` variable's description, scopes, code syntax, publishing visibility, and plugin data when saving the file, and a collection's plugin data and default mode. Saving previously wrote every variable as published to all scopes with no description or code names, and made the first mode the default.
- Clear a `.fig` fill or stroke's colour-variable binding when you unbind it, instead of exporting the variable the layer was imported with and rebinding it on reopen. An emptied binding record is no longer written into the file either.
- Keep an AI reply running in the chat panel, with its Stop button, when you switch pages, instead of detaching the panel from the reply in progress.
- Undo an AI edit while another page is on screen; undo previously did nothing until you returned to the page the AI changed.
- Type `parameterConsumptionMap`, `propRefValue`, and `expressionValue` in the Kiwi `NodeChange` codec, which `fig.kiwi` declares but the TypeScript definitions omitted, so reading them no longer needs a cast.
- Read `.fig` text bound to a string variable, in a component and through an instance override, and keep the bound value where Figma does instead of applying a literal override the layer's binding retires. Text bindings also survive export. Bound text and visibility then follow the variable when its value or the shown mode changes, on the canvas and in saved `.fig` files; a bound font family still changes only when the file is reopened.
- Draw a `.fig` fill or stroke bound to a colour variable at the variable's own transparency, which was previously ignored in favour of the paint's own opacity — so a translucent token drew opaque, and an opacity left over from an override the binding supersedes drew in its place.
- Export the instance overrides you make in Kalka to `.fig` beyond text and fill colour — strokes, size, padding and spacing, sizing modes, text styles, visibility, name, opacity, and variable bindings, including the variable bound to an overridden fill — addressed through nested instances so Figma applies each one to the right layer.
- Reject malformed effects assigned to `node.effects` in the plugin API with an error naming the invalid field, as Figma does, instead of storing them. `node.effects` now reads back in Figma's shape: layer blurs are `LAYER_BLUR` with `blurType`, and blurs no longer carry shadow fields (#786).
- Render fragments (`<>…</>`) nested inside other elements in JSX from the AI and MCP `render` tool, which previously failed with `Unknown element: <>`.
- Judge text contrast in the AI and MCP `describe` tool by its WCAG 2 ratio (4.5:1, or 3:1 for large text), the same ratio the `color-contrast` lint rule computes. It no longer reports passing dark text on mid-tone backgrounds as "dark on dark", now reports low-contrast light text, measures translucent and faded text as it is drawn, skips text whose color is bound to a variable, and says the ratio and the threshold it missed (#735).
- Keep the Code tab and the canvas in sync while you edit Design JSX. Canvas edits patch only the values, text, layers, and layer order that changed, under the property names you wrote (such as `width` for `w`), keeping your comments, formatting, and expressions; an expression or loop the canvas has changed is marked instead of overwritten. Code edits update the existing layers instead of recreating them, and each edit is one undo step. Before, canvas changes did not reach edited code until the tab was reopened.
- Warn about options the paint and effect helpers ignore when rendering JSX instead of dropping them silently, and point `blur` in effect helpers at `radius`, the name Figma uses (#736).
- Size groups and boolean operations made through the AI and MCP `group_nodes` and `boolean_*` tools to what they contain, as the editor's commands already do, instead of a default 100 × 100 box or the first operand's box (#738).
- Keep a layer where it is drawn when it moves into or out of a rotated or flipped parent, instead of shifting it and leaving it at its old angle (#737).
- Size auto-width text from `.pen` files to its content in CLI exports, instead of a 10000px placeholder that stretched hugging frames in HTML and Storybook output, and keep narrow widths a `.pen` file sets explicitly instead of widening multi-character text.
- Keep grid layouts, rotation, inner shadows, every shadow of a layer, layer and background blur, flex grow, right-to-left direction, and sections in HTML export, which previously turned grids into columns and dropped the rest.
- Show what to update instead of a blank window when the browser or system WebView is too old, naming the detected macOS, Safari, Chrome, Edge, Firefox, WebKitGTK, or WebView2 version and linking a prefilled bug report, and explain a failed start the same way (#744).
- Start on macOS 13 with WebKit older than Safari 17.4, which previously failed with `Promise.withResolvers is not a function` (#744).
- Evaluate the `**` operator in the AI and MCP `calc` tool, which its own description advertised but which the tool rejected. `calc` now accepts exactly the arithmetic it documents — `+ - * / % **`, parentheses and `min max floor ceil round abs sqrt pow` — and no longer evaluates undocumented expressions such as `random()`, factorials, trigonometry, strings, arrays, or property access.
- Show Chinese, Japanese, Korean, and Arabic characters in a fallback font when the text's own font is unavailable and another font substitutes for it, instead of drawing missing-glyph boxes (#746).
- Explain in the font issues banner when an installed font, such as PingFang on macOS 15 and later, stores outlines in a format Kalka cannot draw yet, instead of spending over a second trying to load each of its styles (#746).
- Render the Medium, Semibold, Bold, and other styles of variable fonts at their named weights instead of drawing Regular or a synthetic bold.
- Load the Bold, Medium, and other styles of macOS system fonts packaged as font collections, such as Menlo, Helvetica Neue, and Avenir Next, instead of reporting them as substituted or drawing a different style (#746).
- Load the Medium, Semibold, Bold, and other styles of installed variable fonts such as SF Pro on macOS instead of reporting them as substituted (#752).
- Ship the MIT license text in every published npm package, and add READMEs for `@kalka/core`, `@kalka/cli`, and `@kalka/mcp` on npm.
- Draw unchecked checkboxes in the Publish library dialog as empty boxes instead of filled squares, which were nearly black in the light theme.
- Show a saved AI key the browser can no longer read as Unavailable on its model in Settings, instead of a "Browser credential operation failed" error each time Settings or the app opens.
- Reject malformed vector network JSON in the AI and MCP `path_set` tool with an error instead of storing it on the node, where later path tools failed on it.
- Keep image bytes when the CLI reads a component library revision back from its catalog, instead of restoring every image empty.
- Work with pages other than the one on screen through MCP, `eval`, and the CLI against the running app without switching to them: `kalka export --page` and `--page-id` export that page instead of the selection, `export_image` and `kalka export --node` export layers from any page instead of failing with "Raster export selection must stay on a single page", and a `.fig` page that has not been shown yet gets its layers, fonts, and layout before a command reads or changes it.
- Fill the open subpaths of filled, unstroked SVG paths as if they were closed, as SVG does, in icons from `insert_icon` and Design JSX `<Icon>`, inline Design JSX `<svg>`, SVG from `import_svg` or dropped and pasted files, and SVG clip paths. Icons that cut holes with open subpaths, such as some Font Awesome icons, no longer render with those holes filled in, and filled `<polyline>` elements render filled instead of not at all.
- Keep round and other stroke caps and joins after saving and reopening the file on icons from `insert_icon` and Design JSX `<Icon>`, and on vectors from inline Design JSX `<svg>`, `import_svg`, and dropped or pasted SVG files. They were set only on the stroke paint, which `.fig` does not store, so outline icons such as Lucide's reopened with butt caps and miter joins and showed gaps where their strokes meet.
- Join the right room from a pasted link that ends in a query, `#`, or `/`, and say so when pasted text is not a room link instead of joining an empty room.
- Name the layer and page rename fields, the command palette list, and picker lists for screen readers, and announce disabled picker options as disabled.
- Show a fill's whole hex value and the whole opacity in the Design panel; the last hex digit and the opacity were cut off beside the variable button.

### Performance

- Open large `.fig` files with a fraction of the memory: records stay in the file's bytes except for the few fields indexing needs, and are decoded whole when read, kept only for the pages being read and the components they use. Opening the Nuxt UI design kit takes 0.7 GB instead of 2.2 GB, and its first twelve pages 1.2 GB instead of 2.6 GB.
- Save an edited `.fig` file by rewriting only the layers that changed and copying the rest from the file it was opened from, as it is stored, without decoding it; in the browser that work runs off the main thread. Saving the 109 MB Preline UI kit after an edit takes about 3 seconds instead of over two minutes, and crash recovery no longer freezes Safari after the first edit to a large file. Editing a component also rewrites its instances on pages that were not opened yet.
- Open `.fig` design kits with less memory: layers inside instances hold their component layers' paints, glyphs, and other unchanged values instead of a copy each, about a third fewer objects and an eighth less memory per loaded page.
- Save large `.fig` documents with less memory: once every page is loaded, the first save releases the decoded original file, and saves write from the document instead of a copy of it, about 1.5 GB less on a 74 MB design kit.
- Save edited `.fig` documents with many component instances faster: each overridden layer is addressed and its variables resolved once, overrides merge through an index instead of a scan per override, and the components Figma keeps off-canvas are read once instead of on every save. Saving a 74 MB design kit after an edit takes about 8 seconds instead of 13, and later saves about 7.
- Open and draw large pages faster: guides no longer scan every layer of the page on each frame, a layout pass only writes the layers it moved and asks for one redraw, and opening a `.fig` keeps one copy of the file on the main thread instead of three.
- Edit variables in large documents without stalls: renaming, reordering, or adding a variable, or changing its CSS name, unit, scopes, or conditions, no longer redraws the canvas, and changing a value or mode updates only the layers bound to those variables or to variables aliasing them instead of re-resolving and laying out every bound layer in the document.
- Open large `.fig` files with less memory in the macOS desktop app and Safari: imported layers now share one object layout in JavaScriptCore instead of each being stored as a slower, larger dictionary.
- Open multi-page `.fig` documents faster: the archive is indexed once rather than once for every page, each page resolves only the layers it adds instead of rescanning the whole document, placing an instance no longer re-synchronises every other instance of its component, and archive records are copied directly rather than through `structuredClone`. A 33-page file loads about a fifth quicker, and a page of repeated components opens three to four times faster once a document is already open.
- Lay out documents with many text layers and component instances without long freezes: text checks whether its fonts cover every glyph and measures itself at each width once rather than on every layout pass, and layout updating sizes no longer re-synchronises the components it touched.

### Security

- Imported and pasted HTML loses scripts, event handlers, script URLs, embedded frames and objects before Kalka lays it out, so nothing in it can run.
- The desktop app serves its pages under a strict Content Security Policy: scripts load only from the app itself, and frames, forms and plugins cannot reach other sites.
- Refuse writes from the desktop app to places where a written file would run: login items and startup folders, PowerShell profiles, global package and executable folders such as Homebrew, `/usr/local`, npm, Volta, and Scoop, and the MCP discovery files coding agents trust. On Windows, hidden files and folders such as shell profiles and agent settings are now off-limits too, as on macOS and Linux, except a document you open there yourself, which can still be saved.
- Limit the programs the desktop app may start to the exact command lines of the supported coding agents, the MCP server, and the Harness companion. On Windows the app could run any command through `cmd /c`, so any code running in the editor's webview could start arbitrary programs.
- Update the desktop app to Tauri 2.12, which binds large IPC channel responses to the webview that requested them instead of letting another webview fetch them (GHSA-w28w-mhc8-qvjv).
- Install a desktop update only when its signature names the version the update server announces, so a tampered update manifest cannot pair a newer version number with an older signed build.
- Update `@xmldom/xmldom` to 0.9.12, which fixes quadratic-time and quadratic-memory parsing of crafted SVG and XML and reports malformed end tags instead of accepting them.
- Validate cursors, selections, and names that collaborators send before drawing them, and cap their size, so a broken or hostile peer cannot crash or flood the canvas.
- Evaluate `calc` expressions through `jsep` and an arithmetic allowlist that never compiles input into JavaScript, replacing the `expr-eval` dependency and its unpatched critical code-execution advisory (GHSA-q9v2-7m5w-4693).
- Escape layer names and other text properties in JSX and Tailwind JSX export, so text from a document can no longer add attributes or JavaScript expressions that the AI and MCP `render` and `replace` tools would execute, and names containing `&` no longer change when the JSX is rendered back.
- Validate Kalka and Figma clipboard data before pasting, so malformed or hostile clipboard content is ignored instead of throwing out of paste or writing mistyped layers into the document.
- Validate component library revisions from shared storage and from CLI catalogs before reading them, and run the CLI's revisions through the same size, identity, and content-hash checks as the app, so a malformed or tampered revision is rejected instead of crashing or entering the document.
- Validate MCP and automation WebSocket messages and the MCP discovery file, so a malformed message or a non-string auth token is rejected instead of being used unchecked.
- List AI models when the models.dev catalog returns a malformed entry: the curated list is shown instead of model listing failing until the app restarts.

## 0.15.1 — 2026-09-18

### Added

- Configure built-in AI and local MCP tool access independently on a Tool access page, including optional extended AI tools, searchable read-only and side-effect groups, and per-target defaults (#584).
- Set the built-in AI's maximum steps per message in Chat settings, including a custom number, with consistent stopping and remaining-step warnings (#573).
- Open documents and jump to a named layer from `openpencil://open?file=&node=` links, resolving the file against open tabs or a one-time file picker. Path segments match the way the filesystem does: case-insensitively on macOS and Windows, exactly on Linux.
- Open documents and jump to a named layer in the web app from `?file=&node=` links, fetching the file from an `https:` URL without credentials, ignoring the URL fragment, and refusing a document larger than 64 MiB — a ceiling the automation bridge's `openFile` now shares.

### Changed

- Create new documents with the sRGB colour profile, so Display P3 is reserved for documents that declare it.
- Export diagnostics from Settings only, with a retention count you choose. AI requests and tool activity now carry conversation and request identifiers, while chat no longer offers a separate diagnostic log or includes transcript content.
- Replace the demo's legacy reference page with a component library on the first page, including component sets, linked instances, component properties, and the variable collections, and show the standard canvas loading overlay and tab indicator while it is generated instead of an empty canvas.

### Fixed

- Store colours edited in the colour picker in the document's colour profile, and convert them on the way to the display, so a Display-P3 document no longer looks different on an sRGB display than on a wide-gamut one.
- Keep Display-P3 documents rendering correctly in wide gamut where the browser supports it and in sRGB elsewhere, fixing the black rectangles and incorrect blend colours, with a dismissible notice when wide gamut is unavailable.
- Classify MCP `open_file` and `close_file` operations as read-only hints, and close opened document tabs through the new `close_file` tool with the usual unsaved-change prompt.
- Let the desktop app use an MCP server you started yourself by allowing the app's own origin by default, instead of requiring `OPENPENCIL_MCP_CORS_ORIGIN`.
- Explain why the local MCP server did not start — a missing `@open-pencil/mcp` install, a denied command, an early exit, or an unreachable address — with translated guidance, and find a globally installed server when the desktop app is launched from the system shell.
- Animate the AI chat tool-call disclosure, which expanded and collapsed without motion because its animation classes were misspelled.
- Mark unsaved documents and ask whether to save before closing a tab, the desktop window, or the application, rather than relying on recovery alone.
- Defer AI provider connections and system credential reads until you send a message or use a connected feature, so opening documents and browsing chat history no longer trigger unexpected credential prompts.
- Save and recover documents whose text uses disabled numeric, fraction, or small-caps OpenType features, which previously failed to write a `.fig` file.
- Update instance text properties on the canvas while typing, with grouped undo for rapid edits.
- Point Homebrew installation instructions to the official `openpencil` cask and document separate CLI installation.
- Reach the custom model option in the model picker for providers with large model catalogs instead of requiring a search for it.

### Performance

- Reduce editor pauses while generating recovery snapshots and exporting text-heavy `.fig` documents.
- Recompute layout only for the pages an edit affects, instead of every page, when editing a component or its instances.

## 0.15.0 — 2026-09-16

### Breaking changes

- Use MCP SDK v2 server/client types for programmatic MCP integrations. Define custom tools with native Valibot `input` schemas and execution metadata instead of `params`, `ParamDef`, or `paramToZod()`.
- Replace Scene Graph `overrides` records with `instanceOverrides`, using separate `self` and `descendants` maps. Rename `figmaDerivedLayout`, `figmaDerivedTextGlyphs`, and `FigmaDerivedTextGlyph` to `derivedLayout`, `derivedTextGlyphs`, and `DerivedTextGlyph`.
- Update custom Vue SDK binding providers to implement `getBindingId()` and handle `unresolved`. Replace `setValue()` with `prepareEdit()`, returning a stable edit key, captured value, setter, and restoration callback.
- Replace Vue SDK `useDialogMessages()`, `dialogMessages`, and their catalog keys with the corresponding product-domain message composables and catalogs.
- Use Vue 3.5.41 or newer within Vue 3 for the Vue SDK, and CanvasKit 0.41.1 or newer when supplying its optional CanvasKit peer. Update custom CanvasKit integrations to use `PathBuilder` and immutable `Path` operations.

### Added

- Expose design inspection and undoable layer-property and variable edits to browser agents through experimental WebMCP in supporting browsers, with explicit Off, Inspect, and Edit access controls in Settings.
- Control custom tool exposure independently through `mcp`, `ai`, and `webmcp` exclusions. Tools are included by default, subject to execution support and user permissions.
- Bind Design JSX spacing, sizing, corners, and typography directly to numeric document variables.
- Define component properties and assign instance values in Design JSX using stable property IDs.
- Save AI conversations and attachment previews locally, switch between chats, rename or delete them, and browse saved transcripts across documents. Choose whether reasoning stays collapsed, expands while thinking, or stays expanded, with animated disclosure controls that respect reduced motion.
- Add a searchable command palette for editor and application actions.
- Search current AI provider catalogs from model pickers, with curated recommendations, recent compatible models, and offline fallbacks.
- Render triangle and line arrow stroke caps on lines and open vector paths, and choose them from the stroke cap picker.
- Expose component properties and instance-swap targets through the Figma API and automation.
- Create, select, move, duplicate, transfer, and delete canvas and frame guides directly from rulers, with undoable edits, measurements, context-menu actions, and `.fig` round-trip fidelity.
- Open to a unified home with recent and configured storage documents in grid or list layouts, and open multiple selected design files in separate tabs.
- Snap vector points, moved layers, and resized edges to nearby geometry, guides, frame and canvas bounds, and whole-pixel coordinates, with visible alignment guides and persistent snapping preferences.
- Run Pi through AI SDK HarnessAgent as a configurable desktop provider with saved model profiles, secure credentials, existing MCP design tools, and per-profile thinking and permission settings.
- Combine components into variant sets through Figma API scripts and automation.
- Add local AI usage and technical diagnostics, including token telemetry, provider/model summaries, recent failures, configurable retention, export, and clear controls (#588).
- Import, render, edit, resize, select, and export Figma text-on-path layers while preserving their curved glyph layout.
- Show temporary Figma-style distance measurements between selected and Option/Alt-hovered layers (#491).
- Edit Design JSX and HTML/CSS previews in CodeMirror, with theme-aware highlighting, Tailwind viewing, completion, diagnostics, bounded execution, and session-level undo (#130).
- Set provider-specific reasoning effort on supported AI model profiles (#454).
- Show unavailable or substituted document fonts with affected-layer selection and retry actions, and expose font fidelity through the Figma API, MCP, and `openpencil fonts [file] --json`. Choose `warn`, `strict`, or `allow` font-substitution policies for file-backed CLI raster and PDF exports with `--font-policy` (#503, #625).
- Add reusable remote MCP connections for ACP agents, with Streamable HTTP endpoints and credential-backed bearer tokens.
- Author and manage multidimensional component variants and published component libraries, including revision previews, linked-instance updates, stable library identities, offline catalogs, storage-backed catalogs, and read-only library definitions (#239).
- Recover unsaved and pathless documents locally, including after closing their tabs, with options to disable recovery and restore or discard retained snapshots (#487, #505, #574).
- Inspect selected designs with a configured Vision model and attach images to AI chat with bounded analysis and previews (#232, #471).
- Pin selected layers as explicit AI chat context, show collapsible reasoning, copy individual responses, and grow the composer with multiline prompts (#13).

### Changed

- Refresh the OpenPencil mark across the editor, documentation, browser tabs, installed web apps, and desktop icons, with small-size and dark-background adaptations.
- Explore editable component, typography, and paint comparisons in the demo, with the original examples preserved on a reference page.
- Use compact desktop Home search actions with consistent responsive layout and control sizing.
- Keep pixel-grid rounding invisible while showing alignment guides only for real geometry, objects, and canvas/layout guides.
- Embed images when copying selections into Figma, and preserve geometry, text sizing, component links, variables, modes, and shared styles when pasting within OpenPencil.
- Choose the app theme and whether animations follow the system or stay off under Appearance in General Settings, with live updates and persistent preferences.
- Simplify property panels with fill and stroke style pickers in section headers, concise effect style rows, and collapsed equal corner fields when all four share a variable. Preserve applied and missing styles and remove the redundant Dimensions heading for text layers.
- Open variable pickers below their trigger when space permits, flipping above near the viewport edge.
- Keep AI chat preferences with the model overview and edit models in a fixed-size Settings pane with explicit Save and Cancel actions.
- Match page-list density to the layer tree and add subtle, reduced-motion-aware dialog transitions.
- Fade in streaming Markdown list items and code lines without animating completed responses.
- Vertically center shaped section titles and allow renaming a section by double-clicking its canvas label.
- Load supported online fonts before revealing imported pages, preserve substituted text during editing, and shape canvas labels with Inter typography and shared Arabic/CJK font fallback.
- Complete translated app, accessibility, font, color, file, clipboard, collaboration, chat, vectorization, storage, recovery, component-library, and connection feedback across supported locales, and synchronize document language with the selected locale.
- Separate local MCP server controls, browser WebMCP access, and remote connections in Settings, with inline searchable tool permissions.
- Show translated field errors, hints, and consistent contextual alerts in Settings forms, focus the first invalid field on submission, and explain missing requirements instead of silently disabling Save or Test.
- Pan horizontally with Shift+wheel while preserving native horizontal trackpad movement.

### Fixed

- Render four-point diamond gradients, preserve text layout across fill types, and keep image colors accurate on sRGB displays.
- Keep newly created and edited objects visible during zoom instead of replaying outdated scene content.
- Keep property fields and paint previews live during editing, rotated selection labels readable and aligned, and object edges stable when previews settle.
- Show compact bordered section labels with inset nested titles and clearer hover feedback.
- Keep Undo and Redo commands available as edit history changes, without requiring another scene edit.
- Avoid recursive desktop HTTP proxy requests when font downloads intercept Tauri IPC traffic.
- Keep FIT image fills proportional, centered, and fully visible without stretching or cropped edges.
- Preserve edited instance text, including cleared labels, when saving and reopening `.fig` files.
- Honor `.pen` frame layout defaults and sizing and padding shorthands so imported auto-layout frames keep their computed dimensions and child positions (#564).
- Avoid macOS Keychain prompts during credential status checks and pause repeated credential access after failures until explicitly retried from Settings.
- Honor explicit Design JSX instance dimensions and preserve authored overrides through component synchronization.
- Route browser Command/Ctrl plus and minus shortcuts to canvas zoom instead of page zoom.
- Resolve `$name` references in imported `.pen` fills, stroke fills, font families, dimensions, and spacing without requiring a `--` prefix (#563).
- Resolve bound fields in each layer’s mode, keep variable edits scoped and undoable, and make broken bindings visible and recoverable.
- Display letter spacing in pixels and support explicit automatic line height.
- Prevent the stock photo tool from replacing text, lines, structural layers, or containers with content while supporting closed shape geometry.
- Preserve imported Figma text alignment metadata, explicit normal blend modes on text and vectors, and implicit fixed text sizing in auto-layout frames across save and reload.
- Render imported Figma strokes with odd-length dash patterns correctly.
- Stop showing a misleading desktop-only warning when web font loading or catalog lookup fails.
- Resolve fallback fonts reliably for cached characters, mixed-language text, and text-case transformations.
- Preserve imported Figma divider-line geometry during auto-layout recomputation, preventing half-pixel shifts on save and reload.
- Resolve package imports under Node and Bun from ordinary tarballs while preserving Bun source-first workspace execution (#663).
- Use the user's home directory as the default MCP file root on Windows, avoiding the caller's unreliable working directory.
- Open legacy raw `.fig` files that store the Kiwi document and thumbnail without a ZIP wrapper (#582).
- Preserve a frame's auto-layout HUG sizing, variable bindings, and variable modes when converting it into a component through the Figma API or automation (#595).
- Run `openpencil import` on Node so npm-installed CLI users no longer encounter `Bun is not defined` (#575).
- Generate recent-file previews from the conventional `Cover` page without modifying the source file.
- Resolve Vue SDK semantic test selectors correctly in non-browser runtimes (#397).
- Commit vector vertex and Bézier-handle edits when the pointer is released and keep transformed vector-edit overlays aligned (#586).
- Preserve app-created component properties and instance-swap targets across `.fig` save and reload cycles (#548).
- Reconnect desktop automation to an already-running MCP server through its discovery file (#546).
- Keep text-editing carets, hit testing, and selection highlights aligned with vertically centered or bottom-aligned text (#539).
- Match AI chat code-block colors and backgrounds to the active theme, and let desktop users select and copy chat text without replacing it with canvas layers (#537, #538).
- Restore visible above, below, and child drop feedback while dragging layers in the Layers panel.
- Place editor-created instances beside nested source components in world space, including transformed parents.
- Prevent malformed collaboration updates from corrupting synchronized nodes or derived text rendering.
- Transfer native `.fig` exports over binary Tauri IPC, preventing large desktop saves from being truncated or exhausting WebView memory (#484).
- Decode zstd-compressed FIG containers and reject invalid compressed payloads (#397).
- Compose caller CSS with Tailwind defaults when importing DOM/CSS documents (#397).
- Preserve desktop HTTP timeout, abort, and empty-response semantics (#397).
- Report whether missing Figma clipboard images were actually fetched (#397).
- Report exhausted provider credit, request failures, and output-token limits through localized chat toasts and copied diagnostics (#451, #454).
- Prevent Windows desktop crashes when loading large system fonts for non-Latin text.
- Preserve open vector segments when the same vector network also contains filled regions (#450).
- Match Figma Plugin API behavior for `rescale()`, page `backgrounds`, and nullable visual `absoluteRenderBounds` (#442).
- Keep imported and pasted Figma instances linked to their remapped source components so later component edits update existing instances (#385).
- Restore native copy, cut, and paste shortcuts in desktop text inputs while preserving design clipboard handling on the canvas.
- Preserve committed desktop text input when the WebView supplies text through the input event before updating the hidden text field (#607).
- Preserve selected layers when browser clipboard serialization fails during cut operations, and fall back to the session clipboard when system clipboard access is unavailable (#568).
- Treat MCP tool results with an omitted `isError` field as successful while preserving explicit MCP errors (#583).
- Preserve effective nested instance text overrides when importing complex Figma component hierarchies (#102).
- Preserve SVG clip paths, including clip shapes referenced through `<use>`, when importing editable vectors.
- Preserve circles, ellipses, rectangles, lines, polylines, and polygons supplied as JSX children of inline SVG elements (#452).
- Stop local MCP servers after the app disconnects instead of leaving orphaned background processes (#494).
- Prevent unbounded instance duplication when editing Figma-imported or pasted components with serialized or renamed children, keep extra instance children in their intended order, and avoid pasted instances re-linking pre-existing instances during clipboard import.

### Performance

- Reduce pauses after repeated frame creation without leaving hidden property edits or popups active.
- Reduce repeated text shaping and scene invalidation while moving and resizing objects, and reuse fitting canvas labels during zoom.
- Reduce unnecessary layout work after automation and Figma API edits by updating only affected layers and containers.
- Keep rapid trackpad zoom reversals and effect-heavy document navigation responsive by cancelling obsolete reconstruction and reusing safe raster snapshots.
- Show the FIG page list from a lightweight Kiwi scan before materializing the full document.
- Avoid redundant collaboration writes when synchronized node fields have not changed.
- Release completed streaming-response state to reduce retained chat memory (#544).
- Open large documents faster by reducing repeated position calculations when finding layers under the pointer (#527).
- Avoid redundant autosaves while a `.fig` export is in progress, while ensuring newer edits are saved afterward (#528).
- Defer JSX generation and syntax highlighting until the Code panel is active, keeping large canvas selections responsive (#500).
- Paste large, flat Figma selections faster by avoiding repeated scans of clipboard layers (#500).
- Reduce peak memory during `.fig` export by sharing immutable binary resources with the isolated export graph.

### Security

- Protect new real-time collaboration sessions with stronger invitation credentials.

## 0.14.0 — 2026-08-10

### Breaking changes

- **Core SDK:** Import scene graph types, geometry, coordinate, matrix, snapping, undo, and path helpers from `@open-pencil/scene-graph`; import `.pen` parsing from `@open-pencil/pen`; import synchronous Kiwi decompression from `@open-pencil/kiwi` instead of the `@open-pencil/core` compatibility barrel; use uppercase acronym casing in exported identifiers, including `JSONObject`, `JSONArray`, `JSONValue`, `RPCCommand`, and `executeRPCCommand`; and use the renamed tool exports `importSVG`, `exportSVG`, `exportPDF`, `getJSX`, `diffJSX`, and `setPexelsAPIKey`.
- **Vue SDK:** Replace the removed color-picker model helpers with `useColorModel()`; replace the deprecated `FillPickerRoot` and `useFillPicker()` APIs with `FillRoot`, `FillSwatch`, `useFill()`, and a consumer-owned popover; rename `FontPickerUi` to `FontPickerUI`; and remove the exported `testId` prop helper types in favor of semantic component anatomy.
- **CLI and MCP SDKs:** Use uppercase acronym casing in exported identifiers, including `AppTargetCLIArgs`, `appTargetRPCArgs`, `loadRPCData`, `prepareDocumentForRPC`, `RPCSender`, `createBrowserRPCBridge`, `createMCPSessionManager`, and `createStdioRPCBridge`.

### Added

- Export selections, pages, and documents as editable PowerPoint (`.pptx`) files from the File menu, CLI, and SDK. Text, rectangles, ellipses, and lines remain editable; visually complex layers are embedded as images.
- Import HTML, CSS, Tailwind, and JSX as editable documents from the app, CLI, and SDK, and export standalone browser-ready HTML with compiled CSS and optional external assets.
- Drag image files into the desktop app and paste Figma layers with their remote image fills.
- Import dropped SVG files as editable vector layers, preserving compatible multi-color fills and transparent paints. (#386, #392, #394, #446).
- Convert image layers into editable vectors with Recraft or fal.ai from the canvas context menu. (#322).
- Browse document components as thumbnails or a list in the Assets panel, group them by page, and drag instances directly onto the canvas. (#424).
- Create centered frames from Figma-style device and asset presets, or resize selected frames to a preset while preserving their names. (#418).
- Manage pages by renaming, deleting, and dragging to reorder them in the Pages panel.
- Create text by dragging a fixed-size text box or clicking for auto-width text.
- Create and edit layout grids for frames and components, including columns, rows, counts, gutters, margins, visibility, and grid size.
- Inspect and edit constraints, stroke caps and joins, corner smoothing, shared styles, component properties, blend modes, masks, advanced typography, text resizing, and per-node export settings from the Design panel.
- Edit solid fill colors by entering hex values directly in the Design panel.
- Use Figma-style number-key opacity shortcuts: `1`–`9` set 10%–90%, `0` sets 100%, and two-digit sequences set exact values.
- Access more common design actions from the browser and desktop menus, including visibility, locking, masks, flipping, components, z-order, distribution, selection, rulers, multiplayer cursors, and Settings.
- Find overlapping layers and overflowing children from the CLI, AI tools, and MCP.
- Target a specific open document and page from live CLI and MCP automation, including sessions with multiple documents.
- Connect local MCP clients through automatically discovered private Unix sockets on macOS and Linux, with localhost TCP fallback. (#338).
- Test OpenAI-compatible provider connections from AI settings with clearer setup errors.
- Configure separate Design, Review, Fast, and Vision models, providers, endpoints, and credentials from AI settings.
- Manage AI, agent, media, and storage credentials from unified Settings, using the system credential store on desktop and encrypted browser storage by default, with a session-only browser option.
- Connect an S3-compatible storage workspace with local-first saves, background synchronization, embedded `.fig` previews loaded without downloading full documents, and automatic refresh while the workspace is active.
- Add Japanese localization and improve menu translations across the existing supported languages. (#367).
- Author richer Design JSX with components, instances, variables, gradients, structured fills, shadows, blur effects, masks, and inline SVG vectors.
- Build custom property panels and document workspaces with new Vue SDK number fields, bindable values, property sections, responsive grids, segmented controls, property lists, color models, fill controls, gradient primitives, and the headless `useDocumentWorkspace()` composable.
- Use `useColorModel()` in the Vue SDK for extensible color formats and shared RGB, HSL, HSB, and OkHCL channel behavior.
- Add dedicated SceneGraph, Pen, Kiwi, Fig, and DOM/CSS packages with documented public entry points for building on OpenPencil.

### Changed

- Simplify AI model setup with clearly separated model, connection, and advanced settings, automatic compatibility and output-limit defaults for recognized models, and an explicit custom-model option.
- Redesign the editor chrome and Design panel with denser, better-aligned controls, clearer selection and section states, improved menus and overlays, consistent light/dark theming, and better keyboard and screen-reader support.
- Choose Freeform, vertical, horizontal, or grid flow directly from the contextual Layout section, with sizing controls grouped alongside it.
- Choose Auto width, Auto height, or Fixed size directly from the Layout section for text layers.
- Scale the Layers panel to documents with thousands of nodes through virtualized rows, faster incremental updates, stable expansion, range selection, and scroll-to-selection.
- Open and save large `.fig` documents substantially faster while preserving original metadata and user edits, and switch between large pages with fewer Layers panel stalls. (#420).
- Resolve fonts before text appears, with language-aware CJK and Arabic fallbacks, character-specific remote subsets, and more reliable rendering as fonts load.
- Use MiniMax M3 as the default model for MiniMax AI connections. (#431).
- Center empty and setup states consistently across panels, dialogs, and workspaces.

### Fixed

- Keep desktop startup clean when optional MCP automation is unavailable, retain startup diagnostics for MCP-dependent features, and load JSX syntax highlighting without browser globals.

- Preserve Figma’s imported glyph outlines through layout and appearance updates so text keeps its intended weight and shape.
- Keep swapped image avatars and thin stepper dividers at their effective imported size and position.
- Scale proportion-constrained `.fig` instance geometry through fixed wrapper layers so imported logos and icons retain their intended size.
- Match Figma auto-layout spacing, padding, min/max constraints, scalar variable bindings, CanvasKit-shaped generated text, imported text bounds, and nested instance geometry more closely.
- Match Figma Plugin API vector path and network editing, including bounds, transforms, winding rules, region fills, validation, and handle mirroring. (#444).
- Let AI and MCP tools create arbitrary vectors from SVG path data, validating input without leaving blank layers behind. (#440).
- Improve AI design accuracy by exposing every supported shape, including visible stroke colors and weights in visual descriptions, and accepting supported inline SVG attributes without false warnings. (#445, #447, #448).
- Restore Anthropic AI connections in the web app instead of failing with a browser endpoint error. (#438).
- Reconnect live CLI and automation sessions automatically after an unexpected bridge disconnection.
- Keep MCP file access inside its configured root when paths contain symlinks, and strengthen local authentication token checks. (#338).
- Start globally installed ACP agents correctly on Windows instead of reporting them as unavailable. (#361).
- Resume pending cloud saves after restarting the app or temporarily losing credentials, without reviving deleted documents or overwriting newer local changes.
- Handle S3 object listings, pagination, and escaped names more reliably, and explain required CORS setup without modifying bucket rules.
- Show HTML, CSS, Tailwind, and JSX import errors instead of failing silently.
- Preserve inline SVG attributes, nested transforms, and explicit icon dimensions when rendering Design JSX artwork.
- Save auto-layout frames that stretch their children to `.fig` without failing. (#427).
- Preserve nested instance text, visibility, paint, geometry, clipping, variable modes, and component swaps in `.fig` files.
- Improve `.fig` import and rendering fidelity for groups, booleans, instances, rotated vectors, complex text fills, auto-sized text, layout grids, page guides, patterns, noise effects, masks, and canvas backgrounds.
- Preserve pages, components, prototype and library metadata, export settings, unsupported effects, and other unrelated Figma data when editing and resaving `.fig` files.
- Prevent duplicate generated IDs from corrupting `.fig` round trips.
- Preserve the whole document when exporting FIG unless a page is explicitly requested, populate unopened pages for file-mode CLI inspection, and expose vector paths and variable modes to Plugin API scripts.
- Report corrupted compressed `.fig` data as an error instead of opening it as valid content.
- Match Figma auto-layout reflow after deleting children, hiding optional instance slots, or syncing component changes.
- Make group and boolean-operation children scale with their parent during resize.
- Edit vectors in opened documents at the correct position, with live fill updates and working undo and redo. (#390).
- Keep duplicated layers independent instead of sharing mutable fills, strokes, bindings, overrides, or vector data, and remove stale bindings when paints are deleted.
- Keep desktop text visible across scene and overlay canvases, refresh it after local fonts load, and preserve rendering when an italic face is unavailable. (#395).
- Vertically center text correctly when an explicit line height adds space above and below its glyphs. (#422).
- Preserve Hangul IME composition while editing text.
- Restore desktop copy, cut, and paste when browser clipboard events are unavailable.
- Finish pasting Figma layers promptly even when remote images are slow or unavailable, and hydrate their image fills when downloads complete.
- Reuse the existing tab when reopening a file through its desktop path or browser file handle, avoiding duplicate watchers and conflicting saves. (#297).
- Share public app links from the desktop collaboration panel and send the current document to newly joined collaborators.
- Show only the most specific tooltip when property controls contain nested actions.
- Match regional browser languages to supported locales without selecting a lower-priority language. (#417).
- Improve Simplified Chinese translations and correct localized menu terminology.
- Resolve published package types correctly for TypeScript consumers and keep file-backed CLI commands working under Node.

### Security

- Update the collaboration WebSocket dependency to address a protocol-length advisory.

## 0.13.2 — 2026-05-30

### Changed

- Update the Homebrew install command to use the published `openpencil` cask.

### Fixed

- Fix the published MCP package so global installs include the `openpencil-mcp` and `openpencil-mcp-http` launchers required by desktop app integrations.

## 0.13.1 — 2026-05-29

### Fixed

- Fix the npm package contents for the CLI so Bun installs include the built `openpencil` binary and runtime bundle.

## 0.13.0 — 2026-05-29

### Fixed

- Fix the published CLI package so Bun global installs run the built `openpencil` binary instead of raw TypeScript sources.

- Greatly improve importing Figma `.fig` files with complex component systems: badges, avatars, icons, links, input fields, lists, date pickers, nested instances, component swaps, and variant properties now open much closer to their original Figma appearance.
- Fix missing or white content in imported `.fig` files caused by unresolved Figma variable bindings, including image/avatar badges, icon colors, text colors, and variable-backed component overrides.
- Preserve more Figma document details when opening and saving `.fig` files, including internal component pages, component ordering, page metadata, canvas backgrounds, text layout, glyph rendering, vector geometry, effects, shadows, and instance overrides.
- Keep user edits after opening an imported `.fig` file: changing size, position, fills, text, or layout now wins over preserved Figma round-trip data when the document is saved again.
- Fix `.fig` exports so files reopened in Figma or OpenPencil keep their pages, components, instances, text wrapping, icons, avatars, and preview thumbnail intact.
- Fix live canvas updates during move/resize/edit previews so visible scene changes repaint immediately.
- Fix accidental duplicate creation when Alt-clicking without dragging.
- Fix MCP startup in the browser.
- Fix CanvasKit loading outside the browser when project paths contain spaces.
- Render imported Figma layer and fill blend modes such as multiply, screen, overlay, difference, hue, saturation, color, and luminosity.
- Render common imported Figma mask stacks so visible layers above alpha, vector, or luminance masks are clipped by the mask shape, including consecutive mask layers.
- Render Figma-style smoothed rectangle corners, including independent corner radii, and effect blend modes from imported Figma files.
- Improve imported tiled image fills by applying Figma image transforms when repeating image patterns.
- Keep imported Figma boolean operations editable as boolean-operation nodes instead of flattening them to vectors.
- Apply imported variable font axes from Figma `fontVariations` when rendering text.
- Render more imported Figma visual metadata, including text decoration styles, leading trim, pattern fills, layout grids, page guides, and deterministic fallbacks for raw noise effects.

### Performance

- Open large `.fig` files faster by deferring work for pages you have not viewed yet while still preparing all needed content before export.
- Improve canvas responsiveness during zooming, panning, dragging, and editing by reusing cached scene backing where safe.
- Speed up `.fig` export for documents with many preserved Figma paint and variable payloads.

## 0.12.2 — 2026-05-19

### Added

- Allow OpenRouter users to enter any model ID from provider settings with cached autocomplete suggestions for tool-capable models, while keeping the curated dropdown as the default when no custom model is set.

### Changed

- Use localized app tooltips instead of native browser titles across editor controls, panels, and menus.
- Update Claude Code MCP setup documentation and the docs landing screenshot.
- Ignore non-source Markdown files in the app dev watcher so documentation edits do not reload the running editor.

### Fixed

- Route Claude Code stdio MCP requests through the live OpenPencil app connection, including immediate disconnected errors when no document is connected.
- Keep MCP disconnected guidance focused on starting OpenPencil and opening a document.
- Improve agent-rendered JSX compatibility with Figma-style text, alignment, and rotation aliases; strip HTML comments; and report unsupported props from render tools.
- Load exact text font styles after MCP and AI tool mutations so newly created bold/weighted text renders immediately.
- Include text style fields in MCP `get_node` output so agents can verify generated text accurately.
- Keep provider settings tooltip/popover composition working in WebKit.

## 0.12.1 — 2026-05-19

### Fixed

- Fix `.fig` round-trips for OpenPencil component sets and variable bindings, and recompute imported layouts after opening documents.
- Report desktop/MCP package version mismatches explicitly and include package-manager-aware install guidance from the MCP server.
- Support scoped MCP `save_file({ path })` workflows while keeping file saving in the desktop app.
- Use native Tauri path handling for save parent directories so Unicode and Windows paths are handled correctly.
- Fix the web font picker so Google Fonts remain available in Safari, local font access is requested on first open when supported, font sources are labeled, and Google font previews load lazily for visible rows.
- Fix background blur rendering so it blurs the backdrop behind a layer instead of applying a no-op content filter, and keep effect parameter controls visible in the properties panel.

## 0.12.0 — 2026-05-18

### Added

- Assets panel — browse, search, and insert document components directly from the left sidebar.
- Component variants — switch instance variants from the right inspector; default variant respects property definitions.
- Figma library metadata — component keys, source libraries, version IDs, descriptions, and docs links are preserved on import/export.
- Desktop file associations — double-click `.fig` or `.pen` files in Finder/Explorer to open them in OpenPencil.
- Auto-update — startup update checks and a Check for Updates menu item on desktop.
- Light theme with theme-aware canvas rulers.
- PDF export — available in the export panel, CLI (`--format pdf`), and MCP.
- SVG import tool for automation workflows.
- DeepSeek AI provider.
- Variable modes — create, rename, duplicate, delete, and set defaults per collection.
- Variable binding controls for fills, strokes, sizing, min/max, and typography fields.
- Auto-layout inspector controls for min/max dimensions, auto gap, wrap gap, and two-axis padding.
- Stroke dash/gap controls.
- Font settings — local font access, fallback predownloads, and downloaded font cache management.
- Editor commands for frame selection, paste to replace, Boolean operations, flatten, outline text, and outline stroke.
- Boolean operations panel control and canvas context-menu entries for flattening and outlining supported selections.

### Changed

- Smaller domain modules across core, app, Vue SDK, CLI, MCP, docs, and desktop with enforced package boundaries.
- Separate scene and overlay canvas layers — rulers, labels, and selections no longer cause scene redraws.
- Shared menu schema between browser and native Tauri menus.
- Editor command metadata now drives shortcut display across browser menus, native menus, tooltips, and context menus.
- Text-to-vector conversion now uses shared loaded-font outline geometry across Boolean, flatten, and outline commands.

### Fixed

- Fix `.fig` export of component variant properties and text stretch alignment so designs round-trip correctly through Figma.
- Fix CJK and Arabic text rendering — fallback fonts now load before the first paint instead of showing blank text.
- Fix large `.fig` files freezing on open — parsing runs in a worker, and the viewport fits to content after loading.
- Improve Figma import fidelity — variable aliases, nested instances, avatar swaps, badge internals, and input text alignment are preserved.
- Improve Figma export fidelity — flipped vectors, stroke geometry, visual overflow, and stroked-shape drop shadows are preserved.
- Fix variant switching so instances update their contents, not just the component reference.
- Fix text editing inside components and instances on double-click.
- Fix paste into selected containers and entered frames.
- Fix clipboard parsing to safely ignore invalid data.
- Fix undo/redo for duplicate, state restore, and modifier-key release.
- Prevent browser from intercepting app-level undo/redo shortcuts.
- Fix font loading and bundled font resolution.
- Show the startup loader until fonts load and the first render completes.
- Improve light theme polish and canvas ruler colors.
- Normalize browser zoom speed.
- Fix variable picker popovers and color binding swatches.
- Fix dashed strokes on vector nodes and gradient fills on text.
- Fix inner shadow rendering on text nodes.
- Fix imported Figma-derived underlined text rendering.
- Fix exponential `.fig` file growth on repeated save/load cycles.
- Fix opening large `.fig` files so every page populates component instances, preventing missing nested content when switching pages.
- Fix canvas size badges scaling with zoom.
- Fix layout inspector dropdown anchoring and spacing/padding icon clarity.
- Fix section drawing and color input forwarding in the property panel.
- Fix asset insertion coordinates inside entered containers.
- Fix MCP stdio handshake and eval return values.
- Fix `@open-pencil/vue` npm imports referencing an unexported core subpath.
- Fix Figma clipboard text compatibility — pasted OpenPencil text keeps editable fixed bounds, line wrapping, baselines, glyph offsets, and Figma edit-mode layout.
- Fix local font matching so requested upright and weighted faces do not fall back to italic or regular faces.
- Fix CanvasKit paragraph rendering to preserve requested text weights and slants.
- Fix nested text editing interactions — drill double-click enters nested text edit mode, and clicking another text node switches edit targets while editing.
- Fix auto-height text edit commits so text bounds and undo state stay in sync.
- Fix Boolean, flatten, and outline operations to reject unsupported image/complex-script sources safely instead of silently dropping geometry.
- Fix outline stroke enablement for stroked descendants inside groups and containers.

### Performance

- Event-driven canvas rendering — scene and overlay layers only repaint when their inputs change, replacing continuous polling.
- Shared RAF scheduler coalesces scene and overlay frames into a single animation frame per editor.
- Font-family fallback arrays and downloaded remote fonts are cached to avoid repeated work.
- WebGL draw-call instrumentation only runs while the profiler is active.
- Instance override resolution is cached and `.fig` pages load lazily for large files.
- Live drag/resize uses repaint-only previews to skip layout during interaction.

## 0.11.8 — 2026-04-23

### Fixed

- Fix MCP server not spawning on Windows — use `cmd /c` to resolve `.cmd` wrappers from npm global installs.
- Fix MCP server and automation WebSocket not connecting on Windows/Linux — inline `__TAURI_INTERNALS__` check at call time instead of using stale module-level `IS_TAURI` constant.
- Fix shell PATH not inherited by GUI app on macOS/Linux — add `fix-path-env-rs` to read shell config.

## 0.11.7 — 2026-04-22

### Added

- Add stdio transport for MCP server — `openpencil-mcp` now works as a proper stdio MCP server for Claude Code, Cursor, etc. HTTP server available as `openpencil-mcp-http`.
- Default canvas background to dark when system prefers dark color scheme.
- Add `list_available_fonts` MCP tool for font discovery.
- Copy node ID / XPath from context menu; CLI selection command.
- Arrow key nudge for selected nodes (1px, Shift+arrow for 10px).
- JSX renderer: `position="absolute"`, `top`, `left` props for absolute children inside auto-layout containers.
- MCP server sends `notifications/tools/list_changed` when the desktop app connects or disconnects.
- Headless text measurement via opentype.js per-glyph advance widths — no CanvasKit needed.
- Add `open_file` and `new_document` MCP tools with `OPENPENCIL_MCP_ROOT` path scoping.
- Optional `path` param on `export_image`, `export_svg`, `get_jsx` — write output to disk instead of returning base64/string.
- Multi-root JSX support — multiple top-level elements auto-wrapped in a fragment.
- `Component` and `Instance` tag aliases in JSX renderer.
- JSX prop reference doc — copy to clipboard via book icon in Code panel.
- Prompts (`CODEGEN_PROMPT`, `JSX_REFERENCE`) moved from embedded strings to markdown files.

### Fixed

- Fix Backspace not deleting selected nodes after clicking on canvas — canvas now receives focus on click so keyboard shortcuts aren't blocked by stale input focus.
- Support Cmd/Ctrl+click for additive multi-select in layers panel (previously only Shift+click worked).
- Fix macOS Tauri build — move `NSAllowsLocalNetworking` ATS config from invalid `tauri.conf.json` property to a proper `Info.plist` file.
- Fix tab order and keyboard handling in inspector panel.
- Fix design token variables not resolved before passing to yoga-layout.
- Suppress keyboard shortcuts while editing property panel inputs.
- Fix tooltip competing with popover trigger on Windows.
- Fix hit area for nodes with rotated parents.
- Error toasts auto-dismiss, deduplicate, and cap stack at 5.
- Bump yoga-layout to 3.3.0-grid.3 with `Node.free()` support.
- Bump PWA precache limit for canvaskit-webgpu.
- Fix color picker dragging flooding the undo stack — fill/stroke/effect color and opacity drags now collapse into a single undo entry per interaction via debounced batching in `PropertyListRoot`.
- Fix .fig import crash on alias variables without a GUID.
- Fix `save_file` crash on vectors with missing tangent control points — default to straight segments.
- Validate `create_vector` path JSON upfront with clear error messages for malformed input.
- Fix MCP/AI tools rejecting string-encoded numeric arguments from MCP clients (`"42"` → `42`).
- Fix "Create Instance" context menu item always grayed out — inverted disabled flag.
- Show "Create Instance" instead of "Create Component" in context menu when a component is selected.
- Fix headless layout: use stored .fig dimensions instead of rough text size estimates (26K → 11K mismatches on material3.fig).
- Fix `--help` output with huge vertical gaps between commands — remove inline examples from query description.
- Fix `openpencil-mcp` npm package missing `dist/stdio.js` — explicitly list entry points in tsconfig.
- Show toast when MCP server fails to start instead of silently swallowing the error.
- Fix provider settings popover not appearing — tooltip wrapper broke floating-ui positioning.
- Fix `set_font_range` producing invalid style runs that crash `.fig` export — use `applyStyleToRange`, apply color and fontWeight from style name.
- Fix MCP "app not connected" error — message now instructs the agent to stop and inform the user.
- Fix external links in AI panel blocked by Tauri ACL — use opener plugin instead of shell.

## 0.11.6 — 2026-04-08

### Fixed

- Switch `@open-pencil/core` build from `tsgo` + `fix-esm-import-path` to `tsdown` — fixes bare directory imports that broke Node.js and Bun consumers.

## 0.11.5 — 2026-04-08

### Fixed

- Fix published npm packages resolving to TypeScript source instead of compiled JavaScript — `publishConfig.exports` overrides are now applied during CI publish.
- Fix Windows CI build failures caused by backslash file paths in custom lint rules.

## 0.11.4 — 2026-04-08

### Fixed

- Fix `@open-pencil/core` published package containing stale import paths from before the domain module restructuring — CLI and MCP installs from npm now resolve correctly.
- Add `save_file` MCP tool for saving the current document to disk.
- Clipboard text export now writes richer v4 `derivedTextData` payloads with glyph outlines for better paste fidelity.

## 0.11.3 — 2026-04-08

### Fixed

- Show actionable install errors in the chat panel when a required local AI CLI is missing.
- Fix inline layer rename so clearing the name restores the default name, and Backspace/Delete inside rename inputs no longer delete the layer.
- Fix rotated frame hit testing, hover highlights, and selection overlays so interactive areas and overlay labels stay aligned during rotation.
- Fix text edit undo so it restores both the original text and `styleRuns`.
- Pressing Enter with a selected text node now starts text editing and selects all text.
- Fix `ScrubInput` Enter handling so committing a value no longer triggers a second blur-based commit that overwrites it.
- Show the auto-layout panel for `COMPONENT`, `COMPONENT_SET`, and `INSTANCE` nodes.
- Fix missing layout direction icons in the auto-layout controls.
- Fix nested text selection inside gradient cards.
- Unify the size control into a single inline sizing input/dropdown with shorter localized labels to prevent overflow.

## 0.11.2 — 2026-03-30

### Fixed

- Stabilize npm publishing with isolated temp publish directories instead of mutating tracked package manifests in CI.
- Strip build-time scripts and dev dependencies from generated publish manifests so tarballs pack from verified artifacts only.
- Fix `@open-pencil/mcp` release packaging so the published npm tarball includes its built `dist/` CLI and server entrypoints deterministically.
- Fix `@open-pencil/core` release build configuration so CI publish jobs include Node and Bun ambient types when compiling package artifacts.

## 0.11.1 — 2026-03-30

### Fixed

- Fix npm publishing pipeline to publish packed tarballs instead of raw package folders.
- Attempt to fix `@open-pencil/mcp` npm package contents so the published CLI includes its built `dist/` entrypoints.
- Fix `@open-pencil/vue` npm package metadata and build output so the published package resolves from `dist/` while local workspace development keeps using source aliases.

## 0.11.0 — 2026-03-30

### Added

- Lock and visibility toggle buttons in layers panel (hover to reveal, always shown when active).
- Figma-style selection scope — double-click to enter groups/frames/components, Escape to exit.
- Nested container navigation — each double-click goes one level deeper.
- Dashed border around entered container for visual feedback.
- Layer panel click syncs canvas scope automatically.
- Vue SDK internationalization primitives — `useI18n()`, locale detection, persisted locale selection, lazy-loaded locale JSON files, and exported locale metadata for custom editor shells.
- Vue SDK docs and public API audit — documented advanced exports (`useOkHCL()`, variables helpers, viewport and locale APIs), aligned docs with the actual `provideEditor()` injection model, and expanded release-ready SDK guidance.
- npm release pipeline now publishes `@open-pencil/core`, `@open-pencil/cli`, `@open-pencil/mcp`, and `@open-pencil/vue` together on version tags.
- App language picker in the menu bar — switch UI locale without reloading.
- Added a vector curve editor and improved drawing experience with the pen tool.
- Resume pen drawing from existing open path endpoints — click an endpoint to continue the curve.
- Close open paths by dragging one endpoint to the other.
- Align selected anchor points relative to each other in vector edit mode — the standard alignment buttons in the position panel now operate on selected vertices when 2 or more are selected.
- Unified core IO format registry — `.fig` is now modeled as the native document format alongside shared export adapters for PNG, JPG, WEBP, SVG, and JSX.
- Export selection or current page as `.fig` from the app export UI and app menu.
- New CLI commands: `open-pencil convert` for document conversion, `open-pencil formats` to inspect readable/writable/exportable formats, and `open-pencil lint` for design consistency, structure, and accessibility checks.
- CLI export now supports `.fig` output and routes PNG/JPG/WEBP/SVG/JSX/`.fig` through the shared IO layer.
- `Open…` now supports `.pen` Pencil documents through the shared document reader pipeline while keeping `.fig` as the native save format.
- Display‑P3 document color space pipeline — documents now default to Display‑P3, `.fig` import/export preserves document color profiles, the live canvas requests P3 surfaces with sRGB fallback, and raster/SVG export paths accept explicit color-space targets.
- Color picker overhaul — unified `RGB` / `HSL` / `HSB` / `OkHCL` field formats, slider-space-aware track/thumb previews, and better neutral-color editing behavior for fills, strokes, gradient stops, and component fills.
- OkHCL metadata now round-trips through `.fig` plugin data and integrates directly into the main fill/stroke color workflow with preview gamut diagnostics.
- Vue SDK now exposes reusable color-picker model helpers and solid fill/stroke commit helpers for custom editor shells.
- Update built-in Z.ai and MiniMax model lists — Z.ai now uses the Anthropic-compatible endpoint for GLM coding models, adds GLM-5.1, and MiniMax adds M2.7 / M2.7-highspeed.
- Arabic and RTL support across text rendering, editing, layout, export, and AI tooling — text nodes support `Auto`/`LTR`/`RTL`, auto-layout frames support `Auto`/`LTR`/`RTL` flow, and JSX/AI prompts/tools can now generate and edit both explicitly.

### Fixed

- Fix shortcuts, now work on non-English keyboard layouts.
- Fix imported `.fig` file open and page-switch regressions — loaded documents now keep graph/store state in sync, remap imported canvas/page children correctly, and recompute imported auto-layout descendants when switching pages.
- Fix first canvas render happening before fonts load — wait for fonts before the initial draw to avoid Safari and text measurement glitches.
- Preserve `fig-kiwi` version on `.fig` roundtrip — imports keep the original header version instead of rewriting everything to a hardcoded value; new files default to version 101.
- Normalize auto-layout text export for Figma — text children inside auto-layout frames now serialize with `NONE` auto-resize to match Figma behavior and avoid overflow on reimport.
- Fix keyboard editing regressions after the refactor — canvas shortcuts no longer fire while editing text, and Delete/Backspace no longer delete nodes during text entry.
- Fix MCP page switching persistence — `switch_page` now survives across tool calls in the same session.
- Improve CJK font fallback coverage — load multiple Google Fonts for broader Han/Japanese/Korean text support.
- Normalize more visible UI strings for localized app chrome — menus, panels, variables dialog, code panel, chat setup, and editor controls now respect the selected locale instead of falling back to English in common flows.
- Fix imported text rendering in browser and headless export — preserve stored bounds until fonts are ready, restore missing font-loaded guards, use natural width for `WIDTH_AND_HEIGHT` text, and clip text to node bounds.
- Fix browser/headless rendering mismatch for imported toolbar/instance content by correcting runtime imported layout recomputation instead of diverging browser rendering behavior.
- Fix `set_layout` tool not defaulting to HUG sizing when enabling auto-layout — frames now shrink/grow to fit children instead of keeping fixed dimensions.
- Normalize font family names on `.fig` export — strip optical size suffixes (e.g. "DM Sans 9pt" → "DM Sans") so Figma recognizes the font.
- TEXT nodes now default to a solid black fill — previously exported with no fill, making text invisible when opened in Figma.
- Fix save crash when COLOR variable is missing alpha channel.
- Fix console error spam on deployed web app from automation WebSocket reconnect loop.
- Fix headless CLI font fallback — bundled Inter font now ships with `@open-pencil/core` and loads without a web server.
- Locked nodes now block move, resize, rotate, and delete on canvas.
- Locked containers block double-click enter.
- Marquee selection skips locked and hidden nodes.
- COMPONENT/INSTANCE containers are now enterable via double-click.
- Replaced the alignment and reflection icons with the correct ones.

## 0.10.0 — 2026-03-15

### Added

- ACP agent support — use Claude Code, Codex, or Gemini CLI as AI assistants in the desktop chat panel.
- Permission confirmation dialog — ACP agents request user approval for file/shell operations, MCP design tools auto-approved.
- Unified MCP server — single HTTP + WebSocket proxy replaces Vite SSR bridge.
- Stock photo integration — `stock_photo` tool fetches images from Pexels or Unsplash and applies to design nodes. Provider adapter supports custom providers.
- Skeleton-first AI workflow — 4-phase design process (plan → skeleton → content fill via `replace_id` → polish) for more reliable AI-generated layouts.
- Batched AI tools — `calc` accepts arrays of expressions, `stock_photo` fetches all images in parallel, `batch_update` applies multiple property changes in one call, `describe` accepts `ids` array for multi-node inspection.
- AI visual feedback — blue pulsing border on nodes being modified, green flash on completion.
- Auto-depth `describe` — adapts inspection depth to subtree size (small block → deeper, large page → shallower).
- `set_fill` gradient support — linear gradients with `color_end` and `gradient` direction params.
- `render` tool `replace_id` — atomically swap skeleton placeholders with real content.
- MCP `export_image_file` tool for headless PNG rendering.
- Grid layout in AI chat — JSX renderer supports `grid`, `columns`, `rows`, `gap` props.
- Configurable max output tokens in AI provider settings (default 16384).
- Z.ai AI provider with GLM-5, GLM-4.7, GLM-4.6, GLM-4.5 model families.
- MiniMax AI provider with M2.5, M2.1, M2 models.

### Fixed

- Resolve variable-bound fill colors through alias chains.
- Fix SCALE constraint resizing for auto-layout instances.
- Propagate SCALE constraints through instance clone chains.
- Skip self-referencing symbolOverrides on nodes with explicit kiwi properties.
- Fix DSD resolution for swapped instance children.
- Fix instance swap override propagation through clone chains.
- Fix component property override resolution through clone chains.
- Fix text/property overrides clobbered by second transitive sync.

- Fix text rendering with wrong fonts on file open — all font weights (including default family) are now loaded before the first render.
- Fix `weightToStyle` mapping: weight 400 now correctly maps to "Regular" instead of "Medium".
- Fix detached ArrayBuffer crash when switching pages after saving — export worker now copies image buffers before transferring.
- Show warning toast when fonts fail to load, error toast when file open fails.
- Fix FillPicker crash when selecting image fills (missing `ref` import from #92).
- Fix Google Fonts TLS/network errors not cached — failed families no longer retry on every render.
- Fix CJK text garbled when font is unavailable — fallback now renders through paragraph shaper instead of raw `drawText`, preserving CJK characters via the fallback font chain.
- Fix auto-layout overflow in AI-generated designs — text wrapping, min/max constraints, absolute positioning, and FILL sizing now work correctly.
- Fix `layoutAlignSelf` limited to STRETCH — full range supported (CENTER, MAX, MIN, BASELINE).
- Fix hidden auto-layout children losing their dimensions on layout recompute.
- Fix ProviderSettings popover not visible in AI chat.
- Fix paste/copy/cut intercepted by canvas in AI chat input.
- Strip TypeScript casts from AI-generated JSX (`as any`, `as const`).
- Fix parsing complex .fig files crashing on missing GUIDs in component overrides.
- Fix headless text layout using 100×100 default size instead of estimated dimensions — multi-line wrapping now estimated correctly.
- Fix clipboard roundtrip losing properties — clipsContent, constraints, arcData, strokeCap/Join, layoutAlignSelf, textAutoResize, autoRename now preserved in Figma Kiwi serialization.
- Fix MCP headless export crashing on `window.queryLocalFonts` in non-browser runtimes (Bun/Node).
- Fix MCP `export_image` rendering blank text — fonts now loaded before rasterization.
- Fix text always using paragraph rendering with Inter fallback chain (no more missing-font garbling).
- Clip children to rounded corners when `clipsContent` is true.
- Use child shape for drop shadows on transparent containers.
- Treat `FOREGROUND_BLUR` as layer blur wrapping children.
- Fix radial, angular, and diamond gradient rendering.
- Fix .fig export roundtrip: variable GUIDs colliding with document.
- Fix file open dialog not working on first click in Safari.
- Skip variable fonts from local font access, use Google Fonts instead.
- Disable autosave by default.

### Performance

- Offload .fig parsing (unzip + Kiwi decode) to a Web Worker — main thread stays responsive during file open.
- Offload .fig compression to a Web Worker during save (was blocking 450ms+).
- Add instance index (`componentId → Set<nodeId>`) — `getInstances()` is O(1) instead of scanning all nodes.
- Defer graph event subscription until after layout computation during file open — eliminates redundant `syncInstances` calls.
- Cache label collection (sections/components) per scene mutation instead of walking the full tree every frame.
- Blocking font loading — fonts load before first render to ensure correct glyphs.

## 0.9.0 — 2026-03-09

### Added

- XPath query command — `open-pencil query design.fig "//FRAME[@width < 300]"` to find nodes by type, attributes, and tree structure using XPath selectors.
- CSS Grid layout mode — select a frame, click the grid icon in the auto layout toolbar to switch from flex to grid. Configure column/row tracks (fr, fixed px, auto), column and row gaps, and per-side padding. Powered by a [Yoga fork](https://github.com/open-pencil/yoga/tree/grid) with cherry-picked CSS Grid PRs from upstream.
- JSX and Tailwind CSS export for grid layouts — `grid grid-cols-N`, `gap-x-*`/`gap-y-*`, child `col-start-*`/`row-start-*`/`col-span-*`/`row-span-*`.
- Multi-provider AI support — connect to Anthropic, OpenAI, Google AI, or any OpenAI-compatible endpoint directly, in addition to OpenRouter. Per-provider API key storage, provider settings popover, automatic migration from single OpenRouter key.
- Anthropic-compatible provider for custom API endpoints.
- New AI tools: `get_jsx` (JSX roundtrip view), `diff_jsx` (structural diff), `describe` (semantic role, visual style, layout, design issues).
- AI visual verification — `export_image` returns image content to the model for vision-based review.
- API type toggle (Completions/Responses) for OpenAI-compatible providers.
- Figma zoom shortcuts — ⌘0 (100%), ⌘1 (zoom to fit), ⌘2 (zoom to selection), ⇧1/⇧2 alternatives.
- XPath query tool — `query_nodes` for AI/MCP with attribute selectors, tree traversal, and type filtering.

### Changed

- Padding on a frame auto-enables vertical auto-layout.
- AI tools run `computeAllLayouts` after execution — layout updates immediately.
- Enhanced AI system prompt with full JSX prop reference and verification workflow.
- Chat panel preserves messages when toggling UI visibility.
- SceneGraph event bus (nanoevents) — `node:created`, `node:updated`, `node:deleted`, `node:reparented`, `node:reordered` events replace monkey-patching in collab sync and manual render invalidation.
- Replace esbuild-wasm (14 MB) with sucrase (201 KB) for JSX transform — `buildComponent()` and `renderJSX()` now synchronous and browser-compatible.
- `useMagicKeys` keyboard shortcut system — replaces tinykeys with VueUse built-in, cross-platform Meta/Control handling, modifier exclusion for combo conflicts.
- Dev-only debug toolbar for copying chat logs.
- Auto-layout icons in layer tree — vertical (rows), horizontal (columns), and grid icons for auto-layout frames; components keep their purple diamond.
- Frame titles on canvas are now draggable — clicking a selected top-level frame's name label starts a drag.
- Compact layout controls — icon-based gap (↔/↕) and padding (T/R/B/L) inputs instead of text labels.
- Auto-detect horizontal vs vertical direction when wrapping in auto layout (Shift+A).
- Fix alignment grid for vertical layouts — visual positions now match spatial axes.
- Fix grid switch from HUG-sized frames — frame expands to fit children.
- Remove unwanted white fill when wrapping in auto layout.

### Fixed

- Serialize variables, collections, and bindings to `.fig` files — previously lost on save (#65).
- Text nodes created via MCP now render in Figma — emit `derivedTextData` with font metadata and layout size (#64).
- Double-click on layer tree no longer toggles expand/collapse — use the chevron instead.
- Page rename input matches layer rename styling.
- Fix `w="fill"`/`h="fill"` in JSX renderer — now direction-aware based on parent flex axis.
- Fix text auto-resize defaulting to fixed 100×100 — text without explicit width uses `WIDTH_AND_HEIGHT`.
- Fix `clipsContent` not propagated to Yoga — frames with clip enabled now set `Overflow.Hidden`.
- Fix `COUNTER_ALIGN_MAP` mapping stretch to `MIN` instead of `STRETCH`.
- Fix JSX export omitting x/y for absolute-positioned children.
- Fix JSX export ignoring `textAutoResize` for text sizing.
- Fix drag terminating on mouseleave — drags now continue outside the canvas.
- Fix `export_image` stack overflow on large nodes — chunked base64 encoding.
- Undo support for auto-layout reorder, layer tree reorder, and drag reparent.
- Page snapshot undo for AI tool mutations.
- Fix collab sync for same-parent reorder — `node:reordered` events now propagated to Yjs peers.
- Fix orphaned instances on clipboard paste — detach to FRAME when component is missing.
- Fix text typography lost on Figma clipboard import — preserve fontFamily, fontWeight, fontSize, lineHeight.
- Fix `copyFill` missing `gradientTransform` and `imageTransform` — gradient fills now round-trip correctly.

### Performance

- Event-driven rendering and component sync — `SceneGraph` emits typed events on mutations; `requestRender()` calls reduced from 94 to 22, component instance sync uses microtask batching with deduplication.
- Replace `structuredClone` with typed copy helpers for fills, strokes, effects, and style runs (~24× faster in hot paths).
- Filter .fig unzip to only decompress canvas and image entries, skipping metadata cruft.

## 0.8.0 — 2026-03-07

### Added

- Mobile layout & PWA — responsive editor with touch-optimized toolbar, swipeable bottom drawer (layers/properties/design/code), HUD overlay, and installable PWA with icons and service worker.
- Tailwind CSS v4 JSX export — export selections as HTML with Tailwind utility classes (`<div className="flex gap-4 p-3">`) from the Code panel, CLI (`bun open-pencil export --format jsx --style tailwind`), or programmatically via `sceneNodeToJSX(id, graph, 'tailwind')`. Supports layout, sizing, colors, border radius, opacity, rotation, overflow, shadows, blur, and typography. Uses v4 spacing semantics (px/4 multiplier) with automatic fallback to arbitrary values.
- Code panel format toggle — switch between OpenPencil (custom components) and Tailwind (HTML + utility classes) output.
- Homebrew tap — `brew install open-pencil/tap/open-pencil` for macOS (arm64 + x64), auto-updated on each release.
- Double-click to rename layers — inline rename in layer panel, shared `useInlineRename` composable.
- New AI/MCP tools: `analyze_colors`, `analyze_typography`, `analyze_spacing`, `analyze_clusters`, `diff_create`, `diff_show`, `get_components`, `get_current_page`, `arrange`, `node_to_component`.
- CLI-to-app RPC bridge — all CLI commands work against the running app when no file is specified. Start the app, then run `bun open-pencil tree` to inspect the live document.
- VitePress docs site — user guide, reference, architecture, and development docs at openpencil.dev with 6 locales (en, de, fr, es, it, pl), SEO (OG tags, hreflang, JSON-LD, sitemap), and dark theme.

### Changed

- Refactor mobile drawer tabs, layout sizing dropdowns, and inline rename to use Reka UI primitives.
- Add shared UI style helpers with tailwind-variants for menus, selects, buttons, and surfaces.
- Unified tool definitions — define once in `packages/core/src/tools/`, automatically available in AI chat, CLI, and MCP.
- Harden FigmaAPI — hide internals via Symbols, freeze arrays, fix `layoutSizing`, 30+ new properties and methods.
- Split tools into domain files (read, create, modify, structure, variables, vector, analyze) — easier to navigate and extend.
- Replace inline type definitions with named types (`Color`, `Vector`, `SceneNode`) across the codebase.
- Split 3200-line `renderer.ts` into `packages/core/src/renderer/` with 10 focused files (scene, overlays, fills, strokes, shapes, effects, rulers, labels).
- Centralize all color utilities in `packages/core/src/color.ts` — `colorToHex8`, `colorToCSSCompact`, `normalizeColor`, `colorDistance`; remove 5 duplicate implementations across the codebase.
- Add `geometry.ts` with shared rotation math (`degToRad`, `radToDeg`, `rotatePoint`, `rotatedCorners`, `rotatedBBox`).
- Extract `isArrayMixed()` helper for multi-selection property panels.

- Add `motion-v` for declarative animations — used in mobile drawer (spring-animated height with pan gestures) and toolbar (layout-animated category switching with directional slide transitions).
- Mobile drawer: replace `useSwipe` + manual rAF animation with `motion.div` `:animate` + `@pan`/`@panEnd`; always-on tab state (no more null `activeRibbonTab`); content stays rendered when closed.
- Mobile toolbar: replace manual `scrollWidth` measuring + inline CSS transitions with `motion.div layout` + `AnimatePresence` directional slide variants.
- Mobile UI cleanup: extract shared `colorToCSS` util to core, `initials` to `src/utils/text`, `toolIcons` to `src/utils/tools`; replace hand-rolled dropdowns with reka-ui Popover/DropdownMenu; narrow `mobileDrawerSnap` type to string union; move magic numbers to constants; disable PWA service worker in dev mode.
- 83 new E2E tests (57 → 140): design panel, code panel, components, copy/paste, multi-page, text editing, keyboard shortcuts, context menu.
- 150 new unit tests (588 → 738): color, undo, snap, vector, style-runs, text-editor.
- 48 new E2E tests (9 spec files) + 26 mutation unit tests + store/canvas test helpers.
- Add `data-test-id` attributes to AppearanceSection, LayoutSection, TypographySection, VariablesDialog, EditorView.

### Fixed

- Fix drawer animation jump on close — single spring transition instead of two-phase.
- Fix `ALL_TOOLS` registry missing newer tools (`analyzeColors`, `diffCreate`, `exportImage`, `arrangeNodes`).
- Fix `renderJSX` typo in tool definitions (`renderJsx` → `renderJSX`).
- Fix all oxlint warnings and tsgo errors — replace `!` non-null assertions in `use-collab.ts` with local const captures.
- Fix broken test imports — stale `../../src/engine/` paths updated to `@open-pencil/core`.
- Fix flaky E2E tests: layers panel navigates to `/demo`, zoom-to-fit test zooms in first, snapshot rendering stabilized with `workers: 1` and `colorScheme: dark`.
- Fix bogus .fig import mappings for `expanded` and `strokeMiterLimit` fields.
- Fix PWA manifest error in dev mode, handle invalid font data gracefully.
- Fix eval response unwrapping and `export_jsx` page selection in RPC bridge.
- Fix automation commands not recomputing layouts after mutations.
- Fix workspace dependency not resolved when installing from npm (switch CI to pnpm publish).

## 0.7.0 — 2026-03-05

### Added

- SVG export — export selections as SVG from the export panel, context menu, CLI (`bun open-pencil export --format svg`), or MCP/AI tools (`export_svg`). Supports rectangles, ellipses, lines, stars, polygons, vectors, text with style runs, gradients, image fills, effects, blend modes, clip paths, and nested groups (#46).
- Copy/Paste as submenu in context menu — Copy as text, Copy as SVG, Copy as PNG (⇧⌘C), Copy as JSX.
- Stroke align (Inside/Center/Outside) with clip-based rendering matching Figma behavior.
- Individual stroke weights per side (Top/Right/Bottom/Left) with side selector dropdown.
- Google Fonts fallback — automatically loads fonts from Google Fonts API when not available locally.
- Auto-save toggle in File menu — disable to prevent automatic writes to the opened .fig file.
- Renderer profiler with in-canvas HUD overlay, GPU timing, and phase instrumentation.

### Changed

- Replace custom color picker with Reka UI Color components (ColorArea, ColorSlider, ColorField) — adds keyboard navigation and accessibility to the color area, hue, and alpha controls.

### Fixed

- CJK text rendering — load a system CJK font (PingFang SC, Microsoft YaHei, Noto Sans CJK) as fallback; falls back to Noto Sans SC from Google Fonts when no system font is available (#48).
- Font registration errors no longer cache invalid font data — `loadFont` only caches after successful CanvasKit registration.
- Fix `render` tool failing on Windows + Bun with "Cannot find module" error (#43).
- Fix hover highlighting nodes from internal component pages — scope hit-test to current page.
- Fix hit-testing on transparent frames and groups — empty containers without fills or strokes are now click-through, clipping parents reject hits outside their bounds, matching Figma behavior.
- Fix instance overrides on .fig import and clipboard paste — resolve guidPaths by overrideKey, handle component swaps (`overriddenSymbolID`), propagate through nested clone chains. Import and paste now share a single override engine.
- Apply Figma component property assignments on import — boolean visibility toggles and instance swaps via `componentPropRefs`/`componentPropAssignments`.
- Apply `derivedSymbolData` sizes on import — containers now shrink correctly when component properties hide children.
- Fix override resolution for nested instance targets — check the current node before searching descendants.
- Fix component property assignments for nested instances — resolve scoped `componentPropAssignments` inside `symbolOverrides` via guidPath, handle `guidValue` for instance swaps, reorder phases so transitive sync doesn't clobber visibility.
- Pixel-perfect vector rendering using pre-computed `fillGeometry`/`strokeGeometry` blobs from .fig files — eliminates white gaps between adjacent stroked shapes.
- Stroke outlines on clipboard paste — convert vectorNetwork paths to filled outlines via CanvasKit when geometry blobs are unavailable.
- Apply `derivedSymbolData` transforms and geometry during import — instance children render at correct scale and position.
- Fix internal pages becoming visible after .fig round-trip — preserve `internalOnly` flag on export.
- Scope layout recomputation to current page for paste/undo/font-load (major speedup on large multi-page files).
- Show loading overlay until all document fonts are loaded (no more partially rendered text).
- Load fonts when switching pages (previously only loaded for the first page).
- Always show visibility toggle on fill, stroke, and effect rows (matches Figma).
- Fix renderer crash on double destroy when closing files quickly.
- Fix .fig page ordering — use deterministic byte comparison for fractional index positions.
- Fix text truncation using `textTruncation` field instead of `textAutoResize`.
- Fix horizontal scrollbar on design and pages panels.
- Style scrollbars for Tauri (thin dark overlay instead of default OS chrome).
- Enable file watcher in Tauri — `watch` feature was missing from `tauri-plugin-fs`.

## 0.6.0 — 2026-03-04

### Added

- Multi-selection properties panel — edit position, size, appearance, fill, stroke, and effects across multiple selected nodes.
- Shared values display normally, differing values show "Mixed".
- W/H inputs in multi-selection mode.
- Flip horizontal/vertical using scale transform instead of rotation.
- Single-node alignment aligns to parent frame bounds.
- ACP agent package — Agent Communication Protocol server for AI coding tools, reusing core ToolDefs.

### Changed

- Apple code signing and notarization for macOS builds.
- Git LFS storage moved from GitHub to Cloudflare R2.

### Fixed

- Fix Figma clipboard paste: extract shared kiwi→SceneNode conversion, fixing broken auto-layout, missing gradient/image fills, effects, style runs, and text properties.
- Fix vector rendering on paste — scale path coordinates from Figma's normalizedSize to actual node bounds.
- Fix pasted instances having no children — populate from component via symbolData when both are in clipboard.
- Detect component sets on import — promote FRAME nodes with VARIANT componentPropDefs to COMPONENT_SET.
- Skip internal canvas on paste — components on Figma's hidden internal page populate instances but are not pasted as visible nodes.
- Apply instance overrides on paste — text content, fills, visibility, layoutGrow, and textAutoResize from symbolOverrides.
- Fix auto-layout child ordering — sort by geometric position instead of z-order position strings.
- Load fonts on paste and .fig import — collect font families from text nodes and load into CanvasKit.
- Text measurement in auto-layout — use CanvasKit paragraph metrics for WIDTH_AND_HEIGHT text nodes.
- Recompute layouts after font loading completes.
- Fix PERCENT line height conversion — was stored as raw value instead of pixels.
- Fix InvalidCharacterError when copying nodes with non-ASCII text.
- Load all font weight/style variants needed by pasted text nodes.
- Fix font loading not registering in core cache.
- Fix halfLeading applied to text measurement — enable only for rendering.
- Clear hover on zoom/pinch to keep scene picture cache valid.
- Fix flip buttons using rotation math instead of actual mirroring.
- Fix flip transform encoding — scale first matrix column only (was incorrectly producing 180° rotation).
- Decode flip state from .fig transform matrix on import.

## 0.5.1 — 2026-03-03

### Fixed

- Fix File → Save crash when document has layer blur effects.

## 0.5.0 — 2026-03-03

### Added

- Effects rendering: drop shadow, inner shadow, shadow spread, layer blur, background blur, foreground blur.
- Text shadows render on glyphs instead of bounding box.
- Multi-file tabs — open multiple documents in tabs within a single window.
- Tab bar with close buttons, middle-click to close, and new tab (+) button.
- Keyboard shortcuts: ⌘N/⌘T new tab, ⌘W close tab, ⌘O opens in new tab.
- Native Tauri menu: File → New and File → Close Tab wired to tab actions.
- Render text from SkPicture cache when fonts are missing — pixel-perfect display without the font installed.
- Missing font indicator (⚠) next to font picker in the sidebar.
- Right-click context menu on layers panel — same actions as the canvas context menu.
- 40+ new AI/MCP tools ported from figma-use:
  - Granular set tools: `set_rotation`, `set_opacity`, `set_radius`, `set_minmax`, `set_text`, `set_font`, `set_font_range`, `set_text_resize`, `set_visible`, `set_blend`, `set_locked`, `set_stroke_align`
  - Node operations: `node_bounds`, `node_move`, `node_resize`, `node_ancestors`, `node_children`, `node_tree`, `node_bindings`, `node_replace_with`
  - Variable CRUD: `get_variable`, `find_variables`, `create_variable`, `set_variable`, `delete_variable`, `bind_variable`
  - Collection CRUD: `get_collection`, `create_collection`, `delete_collection`
  - Boolean operations: `boolean_union`, `boolean_subtract`, `boolean_intersect`, `boolean_exclude`
  - Vector path tools: `path_get`, `path_set`, `path_scale`, `path_flip`, `path_move`
  - Create tools: `create_page`, `create_vector`, `create_slice`
  - Viewport: `viewport_get`, `viewport_set`, `viewport_zoom_to_fit`, `page_bounds`
  - Misc: `flatten_nodes`, `list_fonts`
- `set_text_properties` tool: alignment, auto-resize, decoration.
- `set_layout_child` tool: sizing, grow, align_self, positioning.
- 13 MCP server integration tests via `InMemoryTransport`.

### Changed

- Resizable pages/layers split in left panel with reka-ui Splitter.
- Layers tree auto-expands and scrolls to reveal selected node.
- Loading overlay on canvas while opening .fig files.
- Hide internal-only pages (e.g. "Internal Only Canvas" in design systems).
- Render page dividers — pages named with only dashes/asterisks/spaces show as horizontal lines.
- Only show component labels for COMPONENT and COMPONENT_SET, not instances.
- Replace all native `<select>` dropdowns with reka-ui `AppSelect` component.
- Smoother trackpad pinch-to-zoom with `Math.exp` curve and deltaMode normalization.
- Fix font picker dropdown truncating long font names.
- Show explanation in font picker when Local Font Access API unavailable (Safari/Firefox).

- Auto-populate GitHub Release notes from CHANGELOG.md via `ffurrer2/extract-release-notes@v2`.
- Skip already-published npm versions on CI re-runs instead of failing.
- Exclude non-app directories from Vite file watcher.

- Extract shared color constants (`BLACK`, `TRANSPARENT`, `DEFAULT_SHADOW_COLOR`) — replaces 8 inline literals across core.
- Extract shared `NodeContextMenuContent` component to avoid menu duplication.
- Fix `@open-pencil/core` dep in MCP package: `workspace:*` for local dev (pnpm resolves at publish time).
- Replace store thunks with a late-binding proxy.

- Clipboard roundtrip tests: encode to Figma Kiwi binary → decode → verify.
- 9 visual regression snapshot tests for effects rendering.
- Zoom/pan E2E tests and pipeline benchmark.
- MCP server edge-case tests for `find_nodes` and Zod validation.
- 6 unit tests for absolute position cache.

### Fixed

- Fix drop shadow rendering on top of fills — shadow now draws behind opaque content.
- Fix effect property changes not recorded in undo/redo history.
- Fix active tab text invisible against same-color background.
- Fix clipboard "Outside int range" error — `pasteID` used unsigned int exceeding Kiwi's signed 32-bit field.
- Error toasts are now sticky (don't auto-dismiss), with selectable text, copy button, and close button.
- Truncate long node names in export button.

### Performance

- Per-node SkPicture cache for effect rendering — unchanged shadow/blur nodes replay from cache on scene redraws.
- Drop shadows use `MaskFilter` direct draw instead of `saveLayer` offscreen buffers.
- Cached `ImageFilter`, `MaskFilter`, reusable effect paint — zero per-frame WASM allocations for effects.
- Reuse GL context on panel resize — swap surface without recreating renderer, preserving all caches.
- Per-frame absolute position cache — avoids repeated parent-chain walks during rendering.
- Optimize zoom/pan smoothness with `shallowReactive`, `useRafFn`, and input coalescing.

## 0.4.2 — 2026-03-02

### Changed

- Import additional properties from Figma clipboard: `layoutAlignSelf`, `clipsContent`, `fontWeight`, `italic`, `letterSpacing`, `lineHeight`.
- Convert `letterSpacing` PERCENT units to pixels based on font size.

- 7 new clipboard import unit tests (14 total).

### Fixed

- Fix Figma clipboard paste: skip non-visual node types (variables, widgets, stickies, connectors).
- Fix text not rendering after paste — `letterSpacing` from Figma is a `{value, units}` object, was passed as-is → `NaN` broke CanvasKit paragraph layout.
- Fix undo/redo for Figma paste — no undo entry was recorded; redo duplicated `childIds`.
- Center pasted Figma content in viewport instead of using original coordinates.
- Compute auto-layouts after clipboard paste (same as .fig import and demo creation).

## 0.4.1 — 2026-03-02

### Changed

- Highlight copy & paste with Figma in README and feature docs.
- Replace "fig-kiwi" format name with "Kiwi binary" — the format is shared between .fig files and clipboard.

### Fixed

- Fix text disappearing after hover when SkPicture cache was recorded before fonts loaded.
- Invalidate scene picture cache on font load to prevent stale fallback text.

## 0.4.0 — 2026-03-02

### Added

- MCP server (`@open-pencil/mcp`) — 29 tools for headless .fig editing via stdio (Claude Code, Cursor, Windsurf) or HTTP (Hono + Streamable HTTP with sessions).
- `openpencil-mcp` and `openpencil-mcp-http` binaries — install globally via `bun add -g @open-pencil/mcp`.

### Changed

- All packages emit JS via tsgo + fix-esm-import-path — `@open-pencil/core` and `@open-pencil/mcp` work on Node.js without Bun.
- Core package exports: `bun` condition → src (dev), `import` condition → dist (npm consumers).
- `@open-pencil/mcp` added to CI publish workflow.

## 0.3.2 — 2026-03-02

### Changed

- Visual regression tests for SkPicture cache: hover on/off cycle, multiple cycles, mouse hover, scene change + hover.
- Type `window.__OPEN_PENCIL_STORE__` globally, remove ad-hoc casts from tests.

### Performance

- Re-apply SkPicture scene caching for ~7x faster pan/zoom (0.98ms vs 6.8ms per frame at 500 nodes).

## 0.3.1 — 2026-03-02

### Fixed

- Fix text disappearing after hovering a frame (revert SkPicture scene caching).
- Fix macOS startup hang: async font loading, show window on reopen.

## 0.3.0 — 2026-03-01

### Fixed

- Fix npm publish: use pnpm for workspace dependency resolution with provenance.
- CLI version now reads from package.json instead of hardcoded value.
- Update README: accurate app size (~7 MB), streamlined feature list, current project structure.

### Performance

- SkPicture scene caching — pan/zoom replays cached display list instead of re-rendering all nodes.
- Cache vector network paths — avoid rebuilding WASM paths every frame.
- Cache ruler and pen overlay paints — eliminate 10 WASM Paint allocations per frame.
- Only enable `preserveDrawingBuffer` in test mode.
- Hoist URL param parsing out of render loop.

## 0.2.1 — 2026-03-01

### Changed

- Panel header with app logo, editable document name, and sidebar toggle.
- ⌘\\ to toggle side panels for distraction-free canvas.
- Panels hidden by default on mobile (< 768px).
- Floating bar with logo, filename, and restore button when panels hidden.
- Always show local user avatar in collab header.
- Touch support for pan and pinch-zoom on iOS.

### Performance

- Stubbed shiki to remove 9MB of unused language grammars (20MB → 11MB bundle).

## 0.2.0 — 2026-03-01

### Added

- Real-time P2P collaboration via Trystero (WebRTC) + Yjs CRDT.
- Peer-to-peer sync — no server relay, zero hosting cost.
- WebRTC signaling via MQTT public brokers.
- STUN (Google, Cloudflare) + TURN (Open Relay) for NAT traversal.
- Awareness protocol: live cursors, selections, presence.
- Figma-style colored cursor arrows with name pills.
- Click peer avatar to follow their viewport, click again to stop.
- Stale cursor cleanup on peer disconnect.
- Local persistence via y-indexeddb — room survives page refresh.
- Share link at `/share/<room-id>` with vue-router.
- Secure room IDs via `crypto.getRandomValues()`.
- Removed Cloudflare Durable Object relay server (`packages/collab/`).

### Changed

- Toast notifications via Reka UI Toast — top-center blue pill for info, red for errors.
- Global error handler (window.error + unhandledrejection) shows errors as toasts.
- Link copied toast on share and copy link actions.
- HsvColorArea extracted as shared component (ColorPicker + FillPicker).
- Scrollable app menu without visible scrollbar.
- Selection broadcasting to remote peers.

## 0.1.0-alpha — 2026-03-01

First public alpha. The editor is functional but not production-ready.

### Added

- Canvas rendering via CanvasKit (Skia WASM) on WebGL surface.
- Rectangle, Ellipse, Line, Polygon, Star drawing tools.
- Pen tool with vector network model (bezier curves, open/closed paths).
- Inline text editing on canvas with phantom textarea for input/IME.
- Rich text formatting: bold, italic, underline per-character via style runs.
- Font picker with system font enumeration (font-kit on desktop, Local Font Access API in browser).
- Auto-layout via Yoga WASM (direction, gap, padding, justify, align, child sizing).
- Components, instances, component sets with live sync and override preservation.
- Variables with collections, modes, color bindings, alias chains.
- Undo/redo for all operations (inverse-command pattern).
- Snap guides with rotation-aware edge/center snapping.
- Canvas rulers with selection range badges.
- Marquee selection, multi-select, resize handles, rotation.
- Group/ungroup, z-order, visibility, lock.
- Sections with title pills and auto-adoption of overlapping nodes.
- Multi-page documents with independent viewport state.
- Hover highlight following node geometry (ellipses, rounded rects, vectors).
- Context menu with clipboard, z-order, grouping, component, and visibility actions.
- Color picker with HSV, gradients (linear, radial, angular, diamond), image fills.
- Properties panel: position, appearance, fill, stroke, effects, typography, layout, export.
- ScrubInput drag-to-change number controls.
- Resizable side panels via reka-ui Splitter.

- .fig file import via Kiwi binary codec (194 definitions, ~390 fields).
- .fig file export with Kiwi encoding, Zstd compression, thumbnail generation.
- Figma clipboard: copy/paste between OpenPencil and Figma.
- Round-trip fidelity for supported node types.

- Built-in AI chat in properties panel (⌘J).
- Direct browser → OpenRouter communication, no backend.
- Model selector: Claude, Gemini, GPT, DeepSeek, Qwen, Kimi, Llama.
- 10 AI tools: create_shape, set_fill, set_stroke, update_node, set_layout, delete_node, select_nodes, get_page_tree, get_selection, rename_node.
- Streaming markdown responses (vue-stream-markdown).
- Tool call timeline with collapsible details.

- JSX export of selected nodes with Tailwind-like shorthand props.
- Syntax highlighting via Prism.js.
- Copy to clipboard.

- `info` — document stats, node types, fonts.
- `tree` — visual node tree.
- `find` — search by name/type.
- `export` — render to PNG/JPG/WEBP at any scale.
- `node` — detailed properties by ID.
- `pages` — list pages with node counts.
- `variables` — list design variables and collections.
- `eval` — run scripts with Figma-compatible plugin API.
- `analyze colors` — color palette usage.
- `analyze typography` — font/size/weight distribution.
- `analyze spacing` — gap/padding values.
- `analyze clusters` — repeated patterns.
- All commands support `--json`.

- Scene graph with flat Map storage and parentIndex tree.
- FigmaAPI with ~65% Figma plugin API compatibility.
- JSX renderer (TreeNode builder functions with shorthand props).
- Kiwi binary codec (encode/decode).
- Vector network blob encoder/decoder.

- Tauri v2 (~5 MB).
- Native menu bar, save/open dialogs.
- System font enumeration via font-kit.
- Zstd compression in Rust.
- macOS and Windows builds via GitHub Actions.

- Runs at [app.openpencil.dev](https://app.openpencil.dev).
- No installation required.
- File System Access API for save/open (Chrome/Edge), download fallback elsewhere.

- [openpencil.dev](https://openpencil.dev) — VitePress site with user guide, reference, and development docs.
- Deployed via Cloudflare Pages.
