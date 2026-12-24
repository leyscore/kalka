# Harness

A small Node program that runs a coding agent for the chat. People install it apart; the desktop app starts it and never carries a Node of its own.

- What is particular to an agent is in its file under `src/backends`. The sessions, the protocol and the storage work with any of them.
- What is saved to resume a session is whatever the agent gave, kept as it is and without keys. Pi keeps its files in memory, so its sessions end with the process.
- Expose the bounded JSONL host protocol; changes to it must keep the desktop launcher and `electron/capabilities/shell.json` in sync (`electron/AGENTS.md`).
- stdout carries only protocol messages: write them through the writer `reserveProtocolOutput()` returns, and let other output, including npm runs Pi starts, go to stderr (`tests/node.test.ts`).
- The tests run with those of the tools: `bun run test:tools`.
