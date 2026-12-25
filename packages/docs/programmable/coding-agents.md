# Coding agents

If you already pay for a coding agent, Kalka can design with it. Claude Code, Codex, Gemini CLI and [Pi](#pi) work this way in the desktop app. Your message starts the agent on your computer, under your own subscription and with the model it picks. Kalka talks to it over the [Agent Client Protocol](https://agentclientprotocol.com/), or through a companion program called Harness for Pi, and the agent draws with the tools of Kalka's local [MCP server](./mcp-server).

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

Pi does not speak ACP, so Kalka reaches it through its Harness companion, which runs on Node.js 22.15 or later, or on Bun. One click in guided setup installs it. By hand, install the version that your app has:

```sh
npm install -g @kalka-design/harness
```

There is no key to give: Kalka works with the providers you are signed in to in Pi, and with Pi's default model. In `pi`, `/login` signs you in and `/model` sets that default. For a different model in Kalka only, write `provider/model` in the settings of the Pi model. You may also save an [AI Gateway](https://vercel.com/ai-gateway) key; Pi then goes through the gateway and leaves your sign-ins aside.

Of Pi's files, Kalka opens only `settings.json`, to learn the default model. It never sees your credentials, and it does not load your extensions, themes or prompt templates. Pi's workspace is kept in memory: as long as Pi runs it remembers the conversation, and once Pi or Kalka restarts, the conversation goes on in a new Pi session.

## Troubleshooting

- **Shown as not found after installing.** Apps started from the Dock or a launcher do not inherit your terminal's `PATH`. On macOS and Linux Kalka reads it once from your login shell (`zsh`, `bash` and other POSIX shells or `fish`, as an interactive login shell, for at most five seconds) and also looks in common global folders for npm, Bun, Volta, mise, and Homebrew. If your package manager installs elsewhere, add that folder to your login shell's `PATH` and restart Kalka; a profile that waits for input or takes longer than that is skipped.
- **Shown as update needed.** Something on the computer, the MCP server or Pi's companion, is not of the app's version. Press the update button, or run the command shown beside it, then **Check again**.
- **The agent starts but cannot edit the canvas.** The MCP server is missing or not running. Install the matching `@kalka-design/mcp` version and restart Kalka.
- **The agent asks you to sign in.** Do it in the agent's own program, as above, then send the message again.
