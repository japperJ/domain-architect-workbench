import { e2eRuntime } from "./runtime";

export interface FakeAiControlPatch {
  reset?: boolean;
  mode?: "success" | "http_error" | "invalid_structure" | "missing_title" | "empty_content";
  failKeys?: string[];
  failureKind?:
    | "http_error"
    | "invalid_structure"
    | "missing_title"
    | "empty_content"
    | "malformed_json";
  delayMs?: number;
}

export interface FakeAiRecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: {
    model?: string;
    messages?: Array<{ role: string; content: string }>;
  };
  receivedAt: string;
}

async function controlFetch(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`${e2eRuntime().fakeAiBaseUrl}${path}`, init);
  if (!response.ok) {
    throw new Error(`Fake AI control request failed with status ${response.status}.`);
  }
  return response;
}

export async function resetFakeAi(): Promise<void> {
  await controlFetch("/__control/reset", { method: "POST" });
}

export async function configureFakeAi(patch: FakeAiControlPatch): Promise<void> {
  await controlFetch("/__control", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export async function getFakeAiRequests(): Promise<FakeAiRecordedRequest[]> {
  const response = await controlFetch("/__control/requests");
  const body = (await response.json()) as { requests: FakeAiRecordedRequest[] };
  return body.requests;
}
