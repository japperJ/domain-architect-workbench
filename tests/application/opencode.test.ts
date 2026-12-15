import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  OPENCODE_FALLBACK_MODELS,
  OPENCODE_GO_BASE_URL,
  OPENCODE_SESSION_HEADER,
  clearOpenCodeCache,
  createOpenCodeSessionId,
  getOpenCodeEndpointInfo,
  inspectOpenCodeConnection,
  listOpenCodeModels,
  opencodeBaseUrl,
  resolveOpenCodeCredential,
} from "@/ai/opencode";

const directories: string[] = [];

afterEach(() => {
  clearOpenCodeCache();
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function tempDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "daw-opencode-test-"));
  directories.push(directory);
  return directory;
}

function executable(directory: string, name: string, script: string): string {
  const path = join(directory, name);
  writeFileSync(path, script, { mode: 0o755 });
  chmodSync(path, 0o755);
  return path;
}

function scriptForExport(exportBody: string, models = ""): string {
  return `#!/bin/sh
set -eu
if [ "$1" = "auth" ] && [ "$2" = "export" ] && [ "$3" = "opencode-go" ]; then
  cat <<'JSON'
${exportBody}
JSON
  exit 0
fi
if [ "$1" = "models" ]; then
  printf '%b' '${models}'
  exit 0
fi
if [ "$1" = "--version" ]; then
  echo "opencode fake"
  exit 0
fi
echo "unexpected command" >&2
exit 2
`;
}

function envFor(path: string): Record<string, string> {
  return { DAW_OPENCODE_BIN: path };
}

describe("OpenCode CLI credential and model resolution", () => {
  it("selects the active key-type OpenCode Go credential without copying other entries", () => {
    const directory = tempDirectory();
    const path = executable(
      directory,
      "opencode",
      scriptForExport(
        JSON.stringify([
          {
            id: "inactive",
            integrationID: "opencode-go",
            label: "OpenCode Go",
            active: false,
            value: { type: "key", key: "inactive-secret" },
          },
          {
            id: "oauth",
            integrationID: "opencode-go",
            label: "OAuth entry",
            active: true,
            value: { type: "oauth", access: "unused" },
          },
          {
            id: "active",
            integrationID: "opencode-go",
            label: "OpenCode Go",
            active: true,
            value: { type: "key", key: "  active-secret  " },
          },
        ]),
        "opencode-go/kimi-k3\\nopencode-go/glm-5.3\\n",
      ),
    );

    const credential = resolveOpenCodeCredential(envFor(path));
    expect(credential).toEqual({ ok: true, apiKey: "active-secret", label: "OpenCode Go" });
    expect(inspectOpenCodeConnection(envFor(path))).toEqual({
      cliAvailable: true,
      connected: true,
      label: "OpenCode Go",
    });
    expect(getOpenCodeEndpointInfo(envFor(path))).toEqual({
      cliAvailable: true,
      connected: true,
      label: "OpenCode Go",
      models: ["kimi-k3", "glm-5.3"],
    });
    const safe = JSON.stringify(inspectOpenCodeConnection(envFor(path)));
    expect(safe).not.toContain("active-secret");
    expect(safe).not.toContain("inactive-secret");
  });

  it("reports a missing CLI safely and falls back to safe model suggestions", () => {
    const directory = tempDirectory();
    const path = join(directory, "missing-opencode");
    expect(resolveOpenCodeCredential(envFor(path))).toEqual({
      ok: false,
      reason: "cli_missing",
    });
    expect(inspectOpenCodeConnection(envFor(path))).toEqual({
      cliAvailable: false,
      connected: false,
      label: null,
    });
    expect(listOpenCodeModels(envFor(path))).toEqual([...OPENCODE_FALLBACK_MODELS]);
    expect(getOpenCodeEndpointInfo(envFor(path))).toEqual({
      cliAvailable: false,
      connected: false,
      label: null,
      models: [...OPENCODE_FALLBACK_MODELS],
    });
  });

  it("reports no connection for empty, inactive, and non-key OpenCode entries", () => {
    const directory = tempDirectory();
    const bodies = [
      "[]",
      JSON.stringify([
        {
          integrationID: "opencode-go",
          label: "OpenCode Go",
          active: false,
          value: { type: "key", key: "inactive-secret" },
        },
      ]),
      JSON.stringify([
        {
          integrationID: "opencode-go",
          label: "OpenCode Go",
          active: true,
          value: { type: "oauth", access: "not-a-key" },
        },
      ]),
    ];
    for (const [index, body] of bodies.entries()) {
      const path = executable(
        directory,
        `opencode-${index}`,
        scriptForExport(body),
      );
      expect(resolveOpenCodeCredential(envFor(path)), String(index)).toEqual({
        ok: false,
        reason: "not_connected",
      });
      expect(inspectOpenCodeConnection(envFor(path)), String(index)).toEqual({
        cliAvailable: true,
        connected: false,
        label: null,
      });
      expect(JSON.stringify(resolveOpenCodeCredential(envFor(path)))).not.toContain(
        "inactive-secret",
      );
    }
  });

  it("treats malformed export output and non-zero exits as safe failures without raw output", () => {
    const directory = tempDirectory();
    const malformed = executable(
      directory,
      "malformed",
      `#!/bin/sh
echo 'not json; secret-marker'
exit 0
`,
    );
    expect(resolveOpenCodeCredential(envFor(malformed))).toEqual({
      ok: false,
      reason: "not_connected",
    });
    expect(JSON.stringify(resolveOpenCodeCredential(envFor(malformed)))).not.toContain(
      "secret-marker",
    );

    const failed = executable(
      directory,
      "failed",
      `#!/bin/sh
echo 'secret-marker stdout'
echo 'secret-marker stderr' >&2
exit 3
`,
    );
    const result = resolveOpenCodeCredential(envFor(failed));
    expect(result).toEqual({ ok: false, reason: "export_failed" });
    expect(JSON.stringify(result)).not.toContain("secret-marker");
    expect(inspectOpenCodeConnection(envFor(failed))).toEqual({
      cliAvailable: true,
      connected: false,
      label: null,
    });
  });

  it("filters, deduplicates, and bounds model listing output, falling back when none are valid", () => {
    const directory = tempDirectory();
    const prefixed = executable(
      directory,
      "models",
      scriptForExport(
        "[]",
        "opencode-go/kimi-k3\\nopencode-go/kimi-k3\\nother/model\\nopencode-go/glm-5.3\\nopencode-go/ bad\\n",
      ),
    );
    expect(listOpenCodeModels(envFor(prefixed))).toEqual(["kimi-k3", "glm-5.3"]);

    const none = executable(
      directory,
      "no-models",
      scriptForExport("[]", "other/model\\n"),
    );
    expect(listOpenCodeModels(envFor(none))).toEqual([...OPENCODE_FALLBACK_MODELS]);
  });

  it("caches resolution briefly and can be cleared for isolation", () => {
    const directory = tempDirectory();
    const keyFile = join(directory, "key.txt");
    writeFileSync(keyFile, "first-key");
    const path = executable(
      directory,
      "cached",
      `#!/bin/sh
if [ "$1" = "auth" ]; then
  key=$(cat '${keyFile}')
  printf '[{"integrationID":"opencode-go","label":"OpenCode Go","active":true,"value":{"type":"key","key":"%s"}}]' "$key"
  exit 0
fi
exit 2
`,
    );

    expect(resolveOpenCodeCredential(envFor(path))).toEqual({
      ok: true,
      apiKey: "first-key",
      label: "OpenCode Go",
    });
    writeFileSync(keyFile, "second-key");
    expect(resolveOpenCodeCredential(envFor(path))).toEqual({
      ok: true,
      apiKey: "first-key",
      label: "OpenCode Go",
    });

    clearOpenCodeCache();
    expect(resolveOpenCodeCredential(envFor(path))).toEqual({
      ok: true,
      apiKey: "second-key",
      label: "OpenCode Go",
    });
  });

  it("uses the fixed OpenCode Go endpoint, strips override slashes, and creates stable session headers", () => {
    expect(opencodeBaseUrl({})).toBe(OPENCODE_GO_BASE_URL);
    expect(opencodeBaseUrl({ DAW_OPENCODE_BASE_URL: "http://127.0.0.1:3212/v1///" })).toBe(
      "http://127.0.0.1:3212/v1",
    );
    expect(opencodeBaseUrl({ DAW_OPENCODE_BASE_URL: "///" })).toBe(OPENCODE_GO_BASE_URL);
    const sessionId = createOpenCodeSessionId();
    expect(sessionId).toMatch(/^ses_[0-9a-f-]{36}$/);
    expect(OPENCODE_SESSION_HEADER).toBe("x-opencode-session");
  });
});
