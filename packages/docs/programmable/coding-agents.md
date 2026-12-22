# Coding agents

The Kalka desktop app can use a coding agent you already have — Claude Code, Codex, Gemini CLI, or [Pi](#pi) — as its design agent. The agent runs on your computer with your own subscription and chooses its own model; Kalka starts it when you send a message, through the [Agent Client Protocol](https://agentclientprotocol.com/) or, for Pi, its Harness companion, and gives it the canvas tools through Kalka's local [MCP server](./mcp-server).

This works in the desktop app only, since a web page cannot start a program. An agent can design; the jobs of looking at pictures, reviewing plans and small background tasks go to a model with an API key, which guided setup can add.

## What you need

1. The Kalka desktop app.
2. The program that lets Kalka talk to your agent, from the section on it below.
3. The agent signed in to your account with its own command-line tool.

The agent reaches the canvas through the MCP server built into the desktop app, so there is no MCP package to install.

Then open **Settings → Models → Run guided setup**, choose the agent under **Coding agents installed here**, and check that the agent shows as installed. **Check again** looks again after you install something.

### Ask the agent to do it

If you already use one of these agents in a terminal, guided setup can do the typing for you: press **Copy setup prompt** on the agent's card and paste the prompt into the agent. It asks the agent to install its ACP program, confirm it is on your `PATH`, and make sure you are signed in.

## Claude Code

```sh
npm install -g @agentclientprotocol/claude-agent-acp
```

Then sign in to Claude Code itself: run `claude` and type `/login`. Kalka uses that account.

## Codex

```sh
npm install -g @agentclientprotocol/codex-acp
```

Sign in with `codex login`.

## Gemini CLI

```sh
npm install -g @google/gemini-cli
```

It needs nothing more. Run `gemini` once to sign in.

## Pi

Pi runs through Kalka's Harness companion instead of ACP. It needs Node.js 22.15 or later, or Bun. Guided setup installs the companion with one click; to install it yourself, use the version that matches your app:

```sh
npm install -g @kalka/harness
```

Kalka uses the providers you signed in to in Pi and Pi's default model, so there is no key to paste. Sign in by running `pi` and using `/login`, and pick a default model with `/model`. To use another model in Kalka, enter it as `provider/model` in the Pi model's settings. An [AI Gateway](https://vercel.com/ai-gateway) key is optional; when you save one, Pi uses the gateway instead of your Pi sign-ins.

Kalka reads only Pi's `settings.json` for the default model; your credentials stay with Pi. Your Pi extensions, themes, and prompt templates are not loaded into Kalka's sessions. Pi keeps a conversation's context while it runs; after Pi or Kalka restarts, the conversation continues in a fresh Pi session, because Pi's workspace lives in memory.

## Troubleshooting

- **Shown as not found after installing.** Apps started from the Dock or a launcher do not inherit your terminal's `PATH`. On macOS and Linux Kalka reads it once from your login shell (`zsh`, `bash` and other POSIX shells or `fish`, as an interactive login shell, for at most five seconds) and also looks in common global folders for npm, Bun, Volta, mise, and Homebrew. If your package manager installs elsewhere, add that folder to your login shell's `PATH` and restart Kalka; a profile that waits for input or takes longer than that is skipped.
- **Shown as update needed.** Something on the computer, the MCP server or Pi's companion, is not of the app's version. Press the update button, or run the command shown beside it, then **Check again**.
- **The agent starts but cannot edit the canvas.** The MCP server is missing or not running. Install the matching `kalka-mcp` version and restart Kalka.
- **The agent asks you to sign in.** Do it in the agent's own program, as above, then send the message again.
