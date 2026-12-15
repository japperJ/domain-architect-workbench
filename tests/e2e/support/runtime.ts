/**
 * Shared E2E runtime configuration written into the environment by
 * playwright.config.ts before global setup and workers start.
 */
export interface E2eRuntime {
  runDirectory: string;
  noAiBaseUrl: string;
  aiBaseUrl: string;
  fakeAiBaseUrl: string;
  noAiDatabasePath: string;
  aiDatabasePath: string;
  aiModel: string;
  aiApiKey: string;
  opencodeModel: string;
  opencodeKey: string;
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set for the Playwright run.`);
  }
  return value;
}

export function e2eRuntime(): E2eRuntime {
  return {
    runDirectory: requiredEnv("DAW_E2E_RUN_DIR"),
    noAiBaseUrl: requiredEnv("DAW_E2E_NO_AI_BASE_URL"),
    aiBaseUrl: requiredEnv("DAW_E2E_AI_BASE_URL"),
    fakeAiBaseUrl: requiredEnv("DAW_E2E_FAKE_AI_BASE_URL"),
    noAiDatabasePath: requiredEnv("DAW_E2E_DATABASE_PATH"),
    aiDatabasePath: requiredEnv("DAW_E2E_AI_DATABASE_PATH"),
    aiModel: requiredEnv("DAW_E2E_AI_MODEL"),
    aiApiKey: requiredEnv("DAW_E2E_AI_API_KEY"),
    opencodeModel: requiredEnv("DAW_E2E_OPENCODE_MODEL"),
    opencodeKey: requiredEnv("DAW_E2E_OPENCODE_KEY"),
  };
}
