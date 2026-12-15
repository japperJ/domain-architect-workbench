#!/usr/bin/env node
// Minimal fake OpenCode CLI for Playwright. It returns a fake OpenCode Go
// credential and model list so specs never require a real OpenCode login.
// The key is fake test data and is never printed by the app or the tests.

const args = process.argv.slice(2);
const key = process.env.FAKE_OPENCODE_KEY ?? "fake-opencode-e2e-key";

if (args[0] === "--version") {
  process.stdout.write("opencode fake-e2e\n");
  process.exit(0);
}

if (args[0] === "auth" && args[1] === "export") {
  const target = args[2] ?? "opencode-go";
  if (target !== "opencode-go") {
    process.stdout.write("[]\n");
    process.exit(0);
  }
  process.stdout.write(
    JSON.stringify([
      {
        id: "fake-opencode-go",
        integrationID: "opencode-go",
        label: "OpenCode Go",
        active: true,
        value: { type: "key", key },
      },
    ]),
  );
  process.exit(0);
}

if (args[0] === "models") {
  process.stdout.write("opencode-go/kimi-k3\nopencode-go/glm-5.3\n");
  process.exit(0);
}

process.stderr.write("fake opencode: unsupported command\n");
process.exit(2);
