# AI chat replies

How the built-in AI chat turns a message into edits, how a reply ends, and how what happens to its edits afterwards reaches the transcript and the model. ACP and Pi chats share the transcript, the saved conversation, and the marks on a reply, but run their own tool loop and agent presence.

## A message goes out

`src/app/ai/chat/submission/use.ts` sends a message through the AI SDK's `Chat`. Before sending, it appends notes for the model to the text: the layers you referenced, and the edits you undid or redid since the model last heard (`context.ts`). The transcript shows only what you wrote; `stripModelNotes` removes the notes. Notes go on the newest message only. Earlier messages never change, so the provider can keep caching the conversation up to the new message. `caching.ts` asks for that cache where a provider wants to be asked, under the option name its AI SDK provider reads.

`history/continuation.ts` (`requestMessages`) leaves tool calls without a result out of the request. They stay in the saved transcript.

## A run

`tool-loop.ts` starts a run (`tools/run.ts`) when the message is sent, before the model is reached, so a Stop at any point ends a run that exists. A `Run` belongs to one reply and holds:

- the page it works on, which your navigation does not move and the agent's `switch_page` does;
- the step budget captured when the message started;
- each page as it was before the run first edited it, for `diff_changes`;
- every undo entry its calls pushed, with the tool and call that pushed it;
- the calls that changed the document, and the undone calls it already told the model about.

The chat's agent is one presence entry per document (`presence/registry.ts`). It shows as thinking when the run starts and points at the layers each call changed, on whichever page they are. With Follow agents on, following starts with the run and ends when the agent rests and none of your other agents is at work. An agent you chose to follow keeps you with it while it rests.

## While the model writes

For direct providers that stream tool arguments, `preview/controller.ts` coalesces partial JSON per call. A `render` preview stages JSX on a private graph and can be shared with a room. A `write_html` preview stays local. The DOM scene displays a filtered fragment in its sandboxed preview frame. It defers images, component resolution and final parent layout to the real import. Neither preview writes to the document or undo history.

ACP adapters pass a tool call's input only once it is complete, so a connected agent (Claude Code, Codex, Gemini) is told to write its HTML in a `kalka-html` block of its reply and call `write_html` with `@reply:<name>` (`acp/reply-html.md`). `acp/reply-html.ts` takes the block out of the transcript as it streams, feeds it to the same `write_html` preview, and keeps it until the automation bridge (`automation/bridge/tool-handlers.ts`) swaps it into the call; a block no call writes is dropped when the reply ends. The ACP transport also starts its agent as the chat opens (`ACPChatTransport.warm`), so the first message does not wait for it.

An agent that has had nothing to do for 15 minutes is stopped, since at rest it holds 200 MB or more. The transport keeps its session's id and starts it again as the person writes (`wake`) or sends. `acp/resume.ts` then goes back to that session with `session/resume`, or `session/load` for Gemini, so the agent remembers all of the conversation. An agent that no longer has the session gets a new one, told the end of the conversation as after a restart.

An HTML draft stays visible through import. A call with a visible draft skips the creation hold and second reveal. Stop, request failure, a tab change or a replaced graph disposes the draft. The ordinary tool execution owns validation and undo, including when a provider sends no deltas or the input exceeds the preview limits.

## Progress, time and tokens

Every transport stamps its reply's stream with `stampRunTimes` (`chat/progress/stats.ts`), so the message metadata's `run` records when the reply started and ended. A direct model adds its tokens after each step as a `message-metadata` chunk; an ACP agent adds the turn's usage on `finish` when it reports one; Pi reports none. The metadata is saved with the conversation, and a finished reply shows its duration and tokens beside its actions.

While a reply runs, `useRunProgress` (`chat/progress/live.ts`) reads the reply on screen: the clock from the moment the message was sent, its tokens, the sections it announced with `plan_sections` and which are built (`plannedSections`), and an estimate of what is left from the pace of the sections built so far (`estimate.ts`). `ChatRunProgress.vue` shows it over the composer.

The chat's time limit (Settings › Agent) is a preference, `chat.runTimeLimit`. `useRunTimeLimit` (`chat/progress/enforce.ts`) holds the main chat and each named agent to it every second, stops a reply that passes it as Stop would, and marks the reply with `run.timeLimit` once it ends, so the transcript says why and offers Continue.

On the desktop app, `useDesktopRunStatus` (`chat/progress/desktop.ts`) sends the same progress to the main process each second as ready-made words (`agentStatus.update`), and `null` once the reply ends. The main process (`electron/src/handlers/agent-status`) fills the Dock or taskbar icon's bar with the share of sections built, shows a star in the menu bar or notification area while a reply runs (with its clock on macOS, a tooltip elsewhere, and a menu to show Kalka, float the progress, or stop the reply), and opens the floating progress, `agent-progress.html`, a small window over the others. The floating window is opt-in, from the progress card's button or the icon's menu, and lasts until it is closed; Stop there reaches the editor as `agent-status:stop`, which stops the reply as the chat's Stop would.

## Dictation

`useDictation` (`src/app/ai/dictation/use.ts`) picks an engine in `chooseDictationEngine`: the browser's on-device recognizer when it has the language, then a model already on the computer (`system.ts`), then Kalka's own Whisper (`local/`), then an OpenAI connection, then the browser's speech service. The local model, `onnx-community/whisper-base`, runs with Transformers.js in a worker (`local/worker.ts`), on WebGPU when there is one and WebAssembly otherwise. It downloads from the Hugging Face Hub on first use and stays in the browser cache; the composer shows the download's progress. The ONNX runtime's WebAssembly comes from the app's own assets (the `#onnx-wasm` alias in `vite/aliases.ts`), never a CDN, since the desktop app's content policy refuses outside scripts. A download that brings nothing for 20 seconds gives up, and the composer offers to try again.

The desktop app asks its main process what the computer already has (`electron/src/handlers/speech/`): the speech model macOS 26 ships, through the `kalka-speech` helper (`electron/native/speech/main.swift`), and the best Whisper model another dictation app downloaded in whisper.cpp's format (MacWhisper, VoiceInk, Buzz, Handy, OpenWhispr; `installed.ts`), run with a bundled `whisper-cli`. `electron/scripts/build-speech.ts` builds both helpers before packaging (Xcode 26 for the first, git and CMake for the second) and leaves out one that cannot build. Parakeet models found or downloaded run with a bundled `parakeet-cli` instead. When nothing fits, the welcome's voice step (`src/app/onboarding/voice.ts`) offers three models from `catalog.ts`, chosen by language; `download.ts` fetches one into the app's `speech-models` folder through a `.part` file, and the renderer follows its progress (`src/app/ai/dictation/download.ts`). The recording reaches them as a 16 kHz WAV file in a temporary folder, removed right after.

## A tool call

`tools/index.ts` runs every call through `executeCall`:

- Calls that change the document take a lock in turn, since whole-page snapshots must not interleave. A call that gets the lock after the reply ended changes nothing and returns an error.
- The document change is captured, pushed as one undo step labelled `aiUndoLabel(tool)`, and recorded on the call's own run, the one it started in, even if a later reply has begun.
- The change is recorded for the chat's change review, and the agent points at it.
- A call's result reaches the model as JSON. `eval` converts what a script returns, as MCP and the CLI print it.
- If you undid or redid the run's own edits since the model last heard, the result carries an `undoNote` saying so.

## A reply ends

A run ends once, in one of three ways: finished (`onFinish`), failed (`handleError`), or stopped (the request's abort signal). The agent goes idle and its cursor leaves the canvas. A tool already running keeps going: its edit lands in its run, but cannot move the agent again.

When the chat's own `onFinish` reports a reply that was stopped, failed, or cut off, `settleEndedReply` waits for the run's last edit, then settles the message (`settle.ts`):

- reasoning and text are marked done;
- each call that never reported back fails with whether it changed the document, which the model reads next time;
- a stopped reply is marked stopped.

Diagnostics record `chat.completed`, `chat.stopped`, or `chat.failed`.

## A reply fails

`chat/failure.ts` classifies the error the provider or agent reported, which the transport hands to the session before the AI SDK reduces it to text: a direct model's through `DirectChatTransport`'s `onError`, an ACP agent's through `ACPChatTransport`'s `onError`. ACP agents reject with plain JSON-RPC objects (`{ code, message, data }`), so every message, code, and cause is read with `errorFacts` (`src/app/runtime/error.ts`), never `String()`; diagnostics use the same reading for `chat.failed` and `acp.transport.failed`.

A 401, the ACP code -32000 (`RequestError.authRequired`), or a message that says a key, token, or sign-in no longer works (`Failed to authenticate`, `OAuth session expired`, `invalid x-api-key`, `Please run /login`) is an authentication failure. Asking again cannot fix it or a 403, so the reply and the failure notice offer **Reconnect** instead of Retry (`chat/reconnect.ts`):

- an ACP agent starts on its own and signs in with ACP `authenticate`, using the method it advertises in `initialize` (`acp/auth.ts`). Claude Code's adapter signs in only from a terminal, so the chat shows the command from the agent's `terminalSignIn`;
- OpenRouter runs its OAuth sign-in again and saves the new key;
- a provider with a pasted key opens Settings › Models on the Design model, explaining that the key was rejected.

Afterwards the chat offers to resend the last message. The transport is rebuilt for it, so an agent restarts with its new sign-in.

`submission/undone.ts` records the reply's turn (`turns.ts`) once the run settles, so an edit landing after Stop belongs to the reply.

## Undo and the model

A turn keeps the reply's calls and their undo entries. On every undo history change, each turn works out which of its calls are undone with `UndoManager.stateOf`: an entry on the redo stack is undone, one on the undo stack applied. An entry that left the history keeps its last state; undone and then cleared from Redo by a new edit, it stays undone. Changes are written to the reply's metadata, and the transcript reads only the metadata.

Edit → Undo and the chat's **Revert changes** therefore end in the same state: Revert undoes the reply's edits still applied, when they are the newest on the undo stack, and **Restore changes** redoes its undone edits, when Redo would bring exactly those back next.

`undoToReport` compares each reply's undone calls with what the model was last told, and the next message carries the difference as a note. The report records the message that carried it. If that message is sent again, for example when you edit it, the report is made again.

## Versions and states

A message sent while the composer's options ask for 2 or 3 versions (`src/app/ai/versions/requests.ts`) does not reach the chat as is. `useVersionRequests` (`versions/use.ts`) hands it to `startVersions` (`versions/start.ts`):

- `createVersionFrames` (`versions/frames.ts`) puts one artboard per version to the right of the page's content, as one undo step: empty ones that hug their content, or copies of the screen when the message is about layers, each pointing at the copy of the layer the person selected.
- `freeHelpers` (`versions/helpers.ts`) finds the named agents free to help, within the number of agents set in Settings; none when the model of added agents (the `team` role, Design unless changed) is an ACP or Pi agent, which cannot be a named agent.
- `runVersionSet` (`versions/run.ts`) shares the artboards out with `assignLanes`, and sends each agent its own `versionPrompt` (`versions/prompt.ts`): the request, the versions it writes and their direction (`THEME_BRIEFS`), and the frames others write at the same time. The main chat's message goes through `submit` like any other. Versions a named agent could not take go back to the main chat once its reply ends.

The set (`versions/set.ts`) is app state, not document data: when every reply has ended it is `ready`, and `VersionBar.vue` offers its choice on the canvas. `keepVersion` (`versions/keep.ts`) moves the other versions, and the screen they were copies of, to a page of set-aside versions, gives the kept one the screen's place and name, records the decision with `recordDecision`, and pushes one undo step that also takes the decision out of the journal. `keepAllVersions` records every version as kept, in one undo step too. Once chosen, a notification says what happened, with Undo. States (`startStates`) and mixes (`startMix`) are sets made the same way, started from the canvas menu or the bar through `queueVersionJob`; a job waits until the main chat is free.

## Saved conversations

A reply's metadata (`chat/metadata.ts`) keeps whether you stopped it, and its edits with those undone and what the model was last told. Conversations save messages with `structuredClone`, so metadata is written from the plain message, never from the chat's reactive copy. Reopening a conversation settles any reply saved mid-way. The undo history does not survive closing a document, so a reopened reply keeps its marks but offers no Revert or Restore.

Conversations live in one database (`chat/history/database.ts`), which `chat/history/idb.ts` reads and writes for the conversations and `chat/trace/store.ts` for their runs. While a reply streams, `chat/history/persistence.ts` saves one snapshot at a time; a newer snapshot of the same conversation replaces one still waiting for its turn. `chat/history/messages.ts` copies a message once it is over and reuses that copy, so change a message by replacing it, never in place.

## Traces

Save trace… in the conversation menu writes a file to reproduce what the agent did (`chat/trace/export.ts`). It holds the conversation's messages, its runs, and its diagnostic events.

A run is one message sent and every step the model took to answer it (`chat/trace/recorder.ts`). It records the model and settings, the last message sent, and per step the response's finish reason, usage, warnings, and duration; a failed run keeps the error, and the step that failed is the one after the last recorded. Instructions and the tools offered are stored once under their fingerprints and shared by every run that used them.

A step's request is not stored. It is the conversation through the run's last message, as `requestMessages` prepared it, plus the reply's earlier steps; `chat/trace/rebuild.ts` rebuilds it and compares its fingerprint with the one recorded when the step ran, so a rebuild that no longer matches what was sent is reported instead of replayed. Runs live in the chat database beside their conversation and are deleted with it.

## A review

**Get a review** under the last reply that made something starts a second agent, named after the reviewer, in a place of the team (`src/app/review/run.ts`). It talks to the Review model when the person assigned one that takes tools, the Design model otherwise, and its toolset (`AgentToolset` in `chat/tool-loop.ts`) offers only tools that leave the document alone, without those that move the person's view or take comment requests, plus `add_review_note` and `finish_review`, which are off for every other chat.

The review lives in the document as comment threads (`packages/scene-graph/src/review/`): a verdict thread, working until `finish_review` gives it a score, and one numbered finding per note. A reviewer that ends without a score leaves its review marked stopped. Fix hands findings to the main chat through `queueChatPrompt`, marked as working for `agent`, so `settleAgentComments` answers them when the reply ends; Ignore resolves a finding. Both write to the project's decision journal and give an Undo.
