# Kalka Harness

Runs a coding agent for the chat of [Kalka](https://kalka.design)'s desktop app. The app starts `kalka-harness` and talks to it over stdin and stdout, one JSON message a line.

The agent is Pi, driven by the AI SDK's harness. It works in a small shell and a folder that exist only in memory (`just-bash`), so it touches no file of yours.

## What it does

- Opens sessions, sends what the agent says as it comes, and stops when told to. This part does not know which agent it runs.
- Keeps what an agent needs to resume, up to a limit, without reading it. A file is replaced whole or not at all.

Install it with `npm install -g @kalka-design/harness`; it does not come with the app. It needs Node 22.15 or later, or Bun, because part of Pi is published as TypeScript, which it has Node strip as it loads. The app gives it the keys when it starts, and they are never written to disk.

## Local sandbox limitation

The agent's files live in the memory of this process. A conversation goes on while it runs. Once it has stopped, the files are gone, so Pi starts afresh and what was saved to resume is dropped (`sessionResume: 'live-process'`).
