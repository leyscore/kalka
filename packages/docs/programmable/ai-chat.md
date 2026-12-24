---
title: AI Chat
description: Ask for designs and changes in words, with your own model or coding agent.
---

# AI Chat

<kbd>⌘</kbd> <kbd>J</kbd> (<kbd>Ctrl</kbd> <kbd>J</kbd>) opens the chat beside your layers. Say what you want; the assistant draws it on the canvas with the same [tools](../reference/mcp-tools) other agents get, looks at a picture of the result and corrects itself.

> Make a pricing page with three plans, the middle one highlighted

> These buttons have four different radii. Pick one and use it everywhere

> Turn this into a component I can switch on in the preview

What you have selected goes with the message, so “this” works. You can also pin layers to a message or attach a picture.

## Choose what answers {#setup}

Guided setup asks on the first start, and is under **Settings → Models** afterwards. There are three ways:

- **A coding agent** you already pay for: Claude Code, Codex, Gemini CLI or Pi, in the desktop app. See [Coding agents](./coding-agents).
- **An API key** for OpenRouter, where you can also just sign in, Anthropic, OpenAI, Google, DeepSeek, Z.ai or MiniMax, or any service that speaks OpenAI's or Anthropic's protocol.
- **A model on your network**, such as one in Ollama, LM Studio or llama.cpp.

Several models can be set up, each given a job: designing, looking at pictures, reviewing, or small quick tasks. The one that designs has to be able to call tools.

### Keys {#supported-providers}

Your key goes from your device to the provider and nowhere else. The desktop app keeps it in the system's credential store. The browser keeps it encrypted, or only until you close the tab if you choose so in Settings. A key with a spending limit is a good idea in a browser.

A web page can only call a service that allows it. Some allow it for answers but not for errors, so a wrong key looks like a network problem. The desktop app has no such limit: when a service fails in the browser, try it there.

### Local models

Give the address, such as `http://localhost:1234`; Kalka adds `/v1` when there is no path. A key is only needed if you set one. The desktop app waits as long as text keeps coming, and gives up after five minutes of silence.

If a reply stops short with `length`, the server cut it off at its own output limit: raise the response length in LM Studio, or `--n-predict` in llama.cpp. A model that thinks at length can use up that limit before it draws anything.

## While it works

Your view follows the assistant, also to another page. Click, scroll or press Escape to look elsewhere, or turn **Keep working agents in view** off with the crosshair at the top of the panel. It keeps working on the page where you wrote, and **Go to page** brings you back.

**Stop** ends the reply at once. A change being made is finished; nothing after it is.

**Steps allowed per message**, under **Settings → Agent**, limits how long it can go on: 50 at first, up to 1,000. A step is one turn of the model, whatever number of tools it uses. At the limit, **Continue** gives it as many again. Coding agents have limits of their own.

## Taking changes back {#undoing-the-assistants-edits}

Each change is a step of **Edit → Undo**, like yours. **Revert changes** takes a whole reply back, as long as nothing was edited since, and **Restore changes** returns it. The chat marks what was undone, and your next message tells the assistant, so that it does not build on something that is gone.

Asking again, with **Regenerate** or by editing your last message, first takes the old reply's changes back when it can.

## What it may do {#tool-access}

Under **Settings → Agent → Drawing tools**, each tool can be turned on or off, one by one or by family. This applies from your next message. Fewer tools also means fewer tokens, since the model reads the description of each one. The setting for agents that come through the [MCP server](./mcp-server) is separate, under **Settings → MCP**.

Turning a tool off is not a lock: an agent allowed to run scripts can do the same thing with a script.

### Skills from your computer {#own-skills}

Claude Code and Codex bring the skills installed on your computer, and can start agents of their own. Kalka leaves both out, because their descriptions cost tokens at every step and drawing needs none. **Skills and helper agents from this computer**, in **Settings → Agent**, turns them on for new chats.

### Other servers {#external-mcp-connections}

A coding agent can use other MCP servers during a chat. Add their address under **Settings → MCP**, with a token if they need one. It must be `https`, or a server on your own computer. Such a server can read what the agent sends and act with the token you give it, so only add one you trust. Kalka's own is always connected.

## Earlier conversations {#saved-conversations}

Conversations are kept on this device, by document, under **Conversation history**. The list also has those of other documents, which you can read, and continue once their document is open. A coding agent may have forgotten a conversation that Kalka still shows; start a new one then.
