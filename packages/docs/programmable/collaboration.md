---
title: Collaboration
description: Work on one design together, from browser to browser, without an account.
---

# Collaboration

Several people, and their agents, can edit the same document at once. Their computers connect to each other directly, so there is no account to make and no server that holds the design.

## Start a room {#sharing-a-room}

Open the share panel at the top right and click **Share this file**. That copies a link to send. Whoever has it can join and edit, so treat it like the file. The tab becomes the room and stays tied to its file; your other tabs are not shared.

## Join one {#joining-a-room}

Open the link, or paste it in the share panel or in **Join room…** on Home. The room gets its own tab. From a browser, **Continue in the desktop app** moves it there. You appear under a made-up name, such as _Teal Fox_, until you choose one in the share panel or in Settings.

The design lives with the people in the room. The first time you join, someone who has it must be online; until then the tab waits and says so. After that this device has a copy, which opens right away and catches up when others return.

**Leave room** disconnects you. The tab you shared goes back to being your file, and one you joined stays as an unsaved copy. You can be in several rooms, each in its tab.

## See the others {#what-syncs}

Edits arrive as they are made. You also see each person's pointer and selection in their color, and their agents, each with a name such as _Fern_, on the layers it works on. Others see an agent's name, model, what it is doing and where, never what you ask it or what it answers.

## Follow someone {#follow-mode}

Click an avatar to see what that person sees. A frame in their color shows that you follow them. Click it again, press <kbd>Esc</kbd>, or just scroll or click to stop.

A number on an avatar counts that person's agents. Hover it to see them and follow one from layer to layer. The list next to the avatars does the same from the keyboard.

Your own agents are followed while they work. The crosshair at the top of the AI panel turns that off. If you look away during a reply, the view leaves that agent alone until its next one.

## When two people change the same thing

Edits are merged by a [CRDT](https://crdt.tech), a kind of data that gives everyone the same result in whatever order changes arrive. Two people changing different properties of a layer both get their way. For the same property, or a layer moved to two places, one change wins, the same one for everyone. A layer can never end up inside itself, and one whose new parent was deleted goes back where it was.

People in a room need versions of Kalka that store the layer tree the same way. Others do not see each other, so if someone seems missing, update both.
