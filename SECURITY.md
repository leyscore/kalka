# Security

## Telling us about a problem

Write to us [in a private advisory](https://github.com/leyscore/kalka/security/advisories/new). An issue or a pull request is public from the first minute, so do not use one for this.

Tell us what someone could do with the problem, how you found it, and in which version. The steps, or a file that triggers it, help more than anything. Say so if other people already know.

We look into it with you, in private, then publish a fix and the advisory. Your name goes in it unless you would rather not. Please wait for the fix before you write about it.

## What Kalka opens to other programs

The desktop app runs a server for agents on your computer. It answers on a socket file that only your user can open and on `127.0.0.1`, asks for a token, and refuses pages from the web. The tool that runs scripts can be turned off, and so can any other.

`kalka-mcp`, the version that an agent starts itself, passes calls to the app. It has the same rights as the agent that started it.

[MCP Server](https://github.com/leyscore/kalka/blob/electron/packages/docs/programmable/mcp-server.md) describes the settings, and what each one gives away.
