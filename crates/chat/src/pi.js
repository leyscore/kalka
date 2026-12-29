// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Given to Pi, which has no word of its own for it: the servers it can call, and a question to Kalka before each tool.
export default function (pi) {
  const servers = JSON.parse(process.env.KALKA_SERVERS || "{}");
  // The commands it runs have no business with the keys that are in there.
  delete process.env.KALKA_SERVERS;
  for (const [name, server] of Object.entries(servers)) {
    // A question to the person waits for them.
    pi.registerMcpServer(name, { ...server, exposure: "direct", timeout: 86400 });
  }
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName.startsWith("mcp__kalka__")) return;
    const said = await ctx.ui.input(event.toolName, JSON.stringify(event.input));
    if (said !== "yes") return { block: true, reason: said || "The person said no." };
  });
}
