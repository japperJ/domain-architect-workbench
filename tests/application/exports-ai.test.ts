import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createOpenAiClient } from "@/ai/openai-client";
import {
  DETERMINISTIC_MARKDOWN_CLOSE,
  DETERMINISTIC_MARKDOWN_OPEN,
} from "@/application/ai-tailoring";
import type { AiConfig } from "@/application/ports";
import { ARTIFACT_CATALOG } from "@/domain/artifacts/catalog";
import {
  chatCompletionBody,
  startFakeAiServer,
  type FakeAiHandler,
  type FakeAiRequest,
  type FakeAiServer,
} from "../support/fake-ai-server";
import {
  createTempDatabasePath,
  openTestWorkbench,
  sequenceClock,
  sequenceIds,
  type TempDatabase,
  type TestWorkbench,
} from "../support/temp-db";

const TEST_MODEL = "architect-export-model";
const TEST_API_KEY = "export-test-secret";

function promptUserContent(request: FakeAiRequest): string {
  const body = request.body as {
    messages?: Array<{ role: string; content: string }>;
  };
  return body.messages?.find((message) => message.role === "user")?.content ?? "";
}

/** Enriches the deterministic Markdown inside the first section; structure stays valid. */
function tailoredHandler(): FakeAiHandler {
  return (request) => {
    const user = promptUserContent(request);
    const start = user.indexOf(DETERMINISTIC_MARKDOWN_OPEN);
    const end = user.indexOf(DETERMINISTIC_MARKDOWN_CLOSE);
    if (start === -1 || end === -1) {
      return { status: 500, body: { error: { message: "Missing Markdown markers." } } };
    }
    const deterministic = user
      .slice(start + DETERMINISTIC_MARKDOWN_OPEN.length, end)
      .trim();
    const firstBreak = deterministic.indexOf("\n");
    const content = `${deterministic.slice(0, firstBreak + 1)}\nAI-tailored narrative for ${request.url}.\n${deterministic.slice(firstBreak + 1)}`;
    return { body: chatCompletionBody(content) };
  };
}

let temp: TempDatabase;
let workbench: TestWorkbench;
let aiServer: FakeAiServer;

beforeEach(async () => {
  temp = createTempDatabasePath();
  aiServer = await startFakeAiServer(tailoredHandler());
  const aiConfig: AiConfig = {
    baseUrl: `${aiServer.baseUrl}/v1`,
    apiKey: TEST_API_KEY,
    model: TEST_MODEL,
  };
  workbench = openTestWorkbench(temp.dbPath, {
    clock: sequenceClock(),
    idSource: sequenceIds("export-ai"),
    ai: aiConfig,
    aiClient: createOpenAiClient(aiConfig, { timeoutMs: 1000 }),
  });
});

afterEach(async () => {
  try {
    workbench.close();
  } catch {
    // already closed by a test
  }
  await aiServer.close();
  temp.cleanup();
});

describe("exports with AI Tailoring metadata", () => {
  it("records the applied AI Tailoring metadata in the manifest and combined Markdown and exports the tailored bodies verbatim", async () => {
    const created = await workbench.services.loadSeedExample("quick-change");
    const regenerated = await workbench.services.regenerate(created.id, { aiTailoring: true });
    expect(regenerated.latestRevisionNumber).toBe(2);
    expect(regenerated.latestRevision.aiTailoring).toMatchObject({
      requested: true,
      outcome: "applied",
      model: TEST_MODEL,
      fallenBackKeys: [],
      message: "All 8 Artifacts tailored.",
    });
    const quickKeys = ARTIFACT_CATALOG.slice(0, 8).map((artifact) => artifact.key);
    expect(regenerated.latestRevision.aiTailoring.tailoredKeys).toEqual(quickKeys);

    const zip = unzipSync((await workbench.services.exportTask(created.id, "zip")).body);
    const manifest = JSON.parse(strFromU8(zip["manifest.json"]!)) as {
      revision: {
        number: number;
        source: string;
        aiTailoring: {
          requested: boolean;
          outcome: string;
          model: string | null;
          tailoredKeys: string[];
          fallenBackKeys: string[];
          message: string | null;
        };
      };
    };
    expect(manifest.revision.number).toBe(2);
    expect(manifest.revision.source).toBe("regenerated");
    expect(manifest.revision.aiTailoring).toEqual({
      requested: true,
      outcome: "applied",
      model: TEST_MODEL,
      tailoredKeys: quickKeys,
      fallenBackKeys: [],
      message: "All 8 Artifacts tailored.",
    });
    for (const artifact of regenerated.latestRevision.artifacts) {
      const filename = `${String(artifact.position).padStart(2, "0")}-${artifact.key}.md`;
      expect(zip[filename]).toBeDefined();
      expect(strFromU8(zip[filename]!)).toBe(artifact.markdown);
    }
    expect(strFromU8(zip["01-task-brief.md"]!)).toContain("AI-tailored narrative");

    const combined = strFromU8(
      (await workbench.services.exportTask(created.id, "markdown")).body,
    );
    expect(combined).toContain("- **AI Tailoring:** Applied (`applied`)\n");
    expect(combined).toContain(`- **AI Tailoring model:** \`${TEST_MODEL}\`\n`);
    expect(combined).toContain("- **AI tailored Artifacts (8):** `task-brief`");
    expect(combined).toContain("- **AI fallen-back Artifacts:** None\n");
    expect(combined).toContain("- **AI Tailoring note:** All 8 Artifacts tailored.\n");
    for (const artifact of regenerated.latestRevision.artifacts) {
      expect(combined).toContain(artifact.markdown);
    }
  });
});
