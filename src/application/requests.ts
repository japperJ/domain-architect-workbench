import type { SavedAiSettings } from "./ports";
import type { ExportFormat } from "@/domain/export";
import { scoreIntake, validateFactorScores, type FactorScores } from "@/domain/scoring";
import {
  isTier,
  validateTierOverride,
  type Tier,
  type TierOverrideInput,
} from "@/domain/tier";
import type { Intake } from "@/domain/types";
import { validationError } from "./errors";

const ALLOWED_CREATE_KEYS = new Set([
  "title",
  "rawRequest",
  "desiredOutcome",
  "requester",
  "affectedSystems",
  "constraints",
  "factorScores",
  "override",
  "aiTailoring",
]);

const OPTIONAL_TEXT_FIELDS = [
  { key: "desiredOutcome", label: "Desired Outcome" },
  { key: "requester", label: "Requester" },
  { key: "constraints", label: "Known Constraints" },
] as const;

const OVERRIDE_KEYS = new Set(["tier", "justification"]);

type OptionalTextKey = (typeof OPTIONAL_TEXT_FIELDS)[number]["key"];

export interface CreateTaskInput {
  intake: Intake;
  override: TierOverrideInput | null;
  aiTailoring: boolean;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Strictly validates and normalizes a create-Task request body. All field
 * failures are aggregated into one 400 VALIDATION_ERROR with per-field details.
 */
export function parseCreateTaskInput(input: unknown): CreateTaskInput {
  if (!isPlainObject(input)) {
    throw validationError("The request body must be a JSON object.", {
      body: "Provide a JSON object describing the Task Intake.",
    });
  }

  // Null-prototype map so an unknown field literally named "__proto__" is
  // recorded like any other unknown key instead of touching Object.prototype.
  const fields = Object.create(null) as Record<string, string>;

  for (const key of Object.keys(input)) {
    if (!ALLOWED_CREATE_KEYS.has(key)) {
      fields[key] = "Unknown field.";
    }
  }

  const title = readRequiredText(input.title, "title", "Title", fields);
  const rawRequest = readRequiredText(input.rawRequest, "rawRequest", "Raw Request", fields);

  const optionalTexts: Record<OptionalTextKey, string | null> = {
    desiredOutcome: null,
    requester: null,
    constraints: null,
  };
  for (const field of OPTIONAL_TEXT_FIELDS) {
    const value = input[field.key];
    if (value === undefined || value === null) {
      continue;
    }
    if (typeof value !== "string") {
      fields[field.key] = `${field.label} must be a string.`;
      continue;
    }
    const trimmed = value.trim();
    optionalTexts[field.key] = trimmed.length > 0 ? trimmed : null;
  }

  let affectedSystems: string[] = [];
  const rawAffectedSystems = input.affectedSystems;
  if (rawAffectedSystems !== undefined && rawAffectedSystems !== null) {
    if (!Array.isArray(rawAffectedSystems)) {
      fields.affectedSystems = "Affected Systems & Teams must be a list of strings.";
    } else if (rawAffectedSystems.some((item) => typeof item !== "string")) {
      fields.affectedSystems = "Each entry in Affected Systems & Teams must be a string.";
    } else {
      affectedSystems = rawAffectedSystems
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
    }
  }

  const scoreValidation = validateFactorScores(input.factorScores);
  let scores: FactorScores | null = null;
  if (scoreValidation.ok) {
    scores = scoreValidation.scores;
  } else {
    Object.assign(fields, scoreValidation.fields);
  }

  let override: TierOverrideInput | null = null;
  const rawOverride = input.override;
  if (rawOverride !== undefined && rawOverride !== null) {
    if (!isPlainObject(rawOverride)) {
      fields.override = "Provide a Tier Override with a Tier and a justification.";
    } else {
      for (const key of Object.keys(rawOverride)) {
        if (!OVERRIDE_KEYS.has(key)) {
          fields[`override.${key}`] = "Unknown field.";
        }
      }
      if (scores !== null) {
        const overrideValidation = validateTierOverride(
          rawOverride,
          scoreIntake(scores).tierRecommendation,
        );
        if (overrideValidation.ok) {
          override = overrideValidation.override;
        } else {
          for (const [key, message] of Object.entries(overrideValidation.fields)) {
            fields[`override.${key}`] = message;
          }
        }
      }
    }
  }

  let aiTailoring = false;
  const rawAiTailoring = input.aiTailoring;
  if (rawAiTailoring !== undefined && rawAiTailoring !== null) {
    if (typeof rawAiTailoring !== "boolean") {
      fields.aiTailoring = "AI Tailoring must be a boolean.";
    } else {
      aiTailoring = rawAiTailoring;
    }
  }

  if (Object.keys(fields).length > 0 || scores === null) {
    throw validationError("The Task Intake contains invalid or missing fields.", fields);
  }

  return {
    intake: {
      title,
      rawRequest,
      desiredOutcome: optionalTexts.desiredOutcome,
      requester: optionalTexts.requester,
      affectedSystems,
      constraints: optionalTexts.constraints,
      factorScores: scores,
    },
    override,
    aiTailoring,
  };
}

export interface TierChangeInput {
  tier: Tier;
  justification?: string;
}

const TIER_CHANGE_KEYS = new Set(["tier", "justification"]);

/**
 * Strictly validates the transport shape of a post-creation Tier change. Rules
 * that depend on the Task (Tier Recommendation, non-whitespace justification
 * for a Tier Override, no-op detection) are decided by the domain plan against
 * the current Task inside the write transaction.
 */
export function parseTierChangeInput(input: unknown): TierChangeInput {
  if (!isPlainObject(input)) {
    throw validationError("The request body must be a JSON object.", {
      body: "Provide a JSON object with a tier and optional justification.",
    });
  }

  const fields = Object.create(null) as Record<string, string>;

  for (const key of Object.keys(input)) {
    if (!TIER_CHANGE_KEYS.has(key)) {
      fields[key] = "Unknown field.";
    }
  }

  let tier: Tier | null = null;
  if (!isTier(input.tier)) {
    fields.tier = "Select a valid Tier.";
  } else {
    tier = input.tier;
  }

  let justification: string | undefined;
  if (input.justification !== undefined && input.justification !== null) {
    if (typeof input.justification !== "string") {
      fields.justification = "Justification must be a string.";
    } else {
      justification = input.justification;
    }
  }

  if (Object.keys(fields).length > 0 || tier === null) {
    throw validationError("The Tier change contains invalid or missing fields.", fields);
  }

  return justification === undefined ? { tier } : { tier, justification };
}

export interface ArtifactEditInput {
  markdown: string;
}

const ARTIFACT_EDIT_KEYS = new Set(["markdown"]);

/**
 * Strictly validates the transport shape of an Artifact edit. The Task, the
 * Artifact key in the latest Revision, and non-empty trimmed Markdown are
 * checked by the edit use case.
 */
export function parseArtifactEditInput(input: unknown): ArtifactEditInput {
  if (!isPlainObject(input)) {
    throw validationError("The request body must be a JSON object.", {
      body: "Provide a JSON object with a markdown field.",
    });
  }

  const fields = Object.create(null) as Record<string, string>;

  for (const key of Object.keys(input)) {
    if (!ARTIFACT_EDIT_KEYS.has(key)) {
      fields[key] = "Unknown field.";
    }
  }

  const rawMarkdown = input.markdown;
  if (rawMarkdown === undefined || rawMarkdown === null) {
    fields.markdown = "Markdown is required.";
  } else if (typeof rawMarkdown !== "string") {
    fields.markdown = "Markdown must be a string.";
  }

  if (Object.keys(fields).length > 0 || typeof rawMarkdown !== "string") {
    throw validationError("The Artifact edit contains invalid or missing fields.", fields);
  }

  return { markdown: rawMarkdown };
}

export interface RegenerateInput {
  aiTailoring: boolean;
}

const REGENERATE_KEYS = new Set(["aiTailoring"]);

/**
 * Strictly validates the transport shape of a Regeneration request. The body
 * is optional and `aiTailoring` defaults to false; only `aiTailoring` is
 * accepted, and null is treated as absent like other optional request fields.
 */
export function parseRegenerateInput(input: unknown): RegenerateInput {
  if (!isPlainObject(input)) {
    throw validationError("The request body must be a JSON object.", {
      body: "Provide a JSON object with an optional aiTailoring boolean.",
    });
  }

  const fields = Object.create(null) as Record<string, string>;

  for (const key of Object.keys(input)) {
    if (!REGENERATE_KEYS.has(key)) {
      fields[key] = "Unknown field.";
    }
  }

  let aiTailoring = false;
  const rawAiTailoring = input.aiTailoring;
  if (rawAiTailoring !== undefined && rawAiTailoring !== null) {
    if (typeof rawAiTailoring !== "boolean") {
      fields.aiTailoring = "AI Tailoring must be a boolean.";
    } else {
      aiTailoring = rawAiTailoring;
    }
  }

  if (Object.keys(fields).length > 0) {
    throw validationError(
      "The Regeneration request contains invalid or missing fields.",
      fields,
    );
  }

  return { aiTailoring };
}

/**
 * Parses the export format query value. Only the exact `zip` and `markdown`
 * values are accepted; missing or unknown values are a 400 field error.
 */
export function parseExportFormat(input: unknown): ExportFormat {
  if (input === "zip" || input === "markdown") {
    return input;
  }
  throw validationError("The export format is invalid or missing.", {
    format: "Choose the zip or markdown export format.",
  });
}

const CANONICAL_REVISION_NUMBER = /^[1-9]\d*$/;

/**
 * Parses a Revision number supplied as a route parameter or a service call.
 * Only positive safe integers (or canonical decimal strings such as "2") are
 * valid; anything else returns null so callers can respond with 404 NOT_FOUND.
 */
export function parseRevisionNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === "string" && CANONICAL_REVISION_NUMBER.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

export interface AiSettingsInput {
  settings: SavedAiSettings;
}

const AI_SETTINGS_UNION_KEYS = new Set(["provider", "baseUrl", "model", "apiKey"]);
const OPENAI_COMPATIBLE_KEYS = new Set(["provider", "baseUrl", "model", "apiKey"]);
const OPENCODE_KEYS = new Set(["provider", "model"]);
const HTTP_URL = /^https?:\/\//i;

/**
 * Strictly validates and normalizes a saved AI settings request. A manual
 * endpoint requires baseUrl, a trimmed model, and an API key on first save or
 * when switching from OpenCode; a blank or omitted API key keeps an existing
 * saved manual key. OpenCode stores only its model and rejects manual
 * credentials so no API key is copied or retained for it.
 */
export function parseAiSettingsInput(
  input: unknown,
  existing: SavedAiSettings | null = null,
): AiSettingsInput {
  if (!isPlainObject(input)) {
    throw validationError("The AI settings request must be a JSON object.", {
      body: "Provide a JSON object describing the AI provider settings.",
    });
  }

  const fields = Object.create(null) as Record<string, string>;
  const provider = input.provider;
  if (provider !== "openai-compatible" && provider !== "opencode") {
    fields.provider = "Choose OpenCode (local login) or an OpenAI-compatible endpoint.";
  }

  const allowedKeys =
    provider === "opencode"
      ? OPENCODE_KEYS
      : provider === "openai-compatible"
        ? OPENAI_COMPATIBLE_KEYS
        : AI_SETTINGS_UNION_KEYS;
  for (const key of Object.keys(input)) {
    if (!AI_SETTINGS_UNION_KEYS.has(key)) {
      fields[key] = "Unknown field.";
    } else if (!allowedKeys.has(key)) {
      if (provider === "opencode" && key === "apiKey") {
        fields.apiKey = "OpenCode uses the local CLI login; do not send an API key.";
      } else if (provider === "opencode" && key === "baseUrl") {
        fields.baseUrl = "OpenCode uses a fixed endpoint; do not send a base URL.";
      } else {
        fields[key] = "Unknown field.";
      }
    }
  }

  if (provider === "opencode") {
    let model = "";
    if (input.model === undefined || input.model === null) {
      fields.model = "Model is required.";
    } else if (typeof input.model !== "string") {
      fields.model = "Model must be a string.";
    } else {
      model = input.model.trim();
      if (model.length === 0) {
        fields.model = "Model is required.";
      }
    }
    if (Object.keys(fields).length > 0) {
      throw validationError("The AI settings contain invalid or missing fields.", fields);
    }
    return { settings: { provider: "opencode", model } };
  }

  if (provider !== "openai-compatible") {
    throw validationError("The AI settings contain invalid or missing fields.", fields);
  }

  let baseUrl = "";
  if (input.baseUrl === undefined || input.baseUrl === null) {
    fields.baseUrl = "Base URL is required.";
  } else if (typeof input.baseUrl !== "string") {
    fields.baseUrl = "Base URL must be a string.";
  } else {
    const trimmed = input.baseUrl.trim();
    if (trimmed.length === 0) {
      fields.baseUrl = "Base URL is required.";
    } else if (!HTTP_URL.test(trimmed)) {
      fields.baseUrl = "Base URL must start with http:// or https://.";
    } else {
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          fields.baseUrl = "Base URL must start with http:// or https://.";
        } else if (parsed.hostname.length === 0) {
          fields.baseUrl = "Enter a valid Base URL.";
        } else if (parsed.username.length > 0 || parsed.password.length > 0) {
          fields.baseUrl = "Base URL must not include credentials.";
        } else {
          const normalized = trimmed.replace(/\/+$/, "");
          if (normalized.length === 0) {
            fields.baseUrl = "Enter a valid Base URL.";
          } else {
            baseUrl = normalized;
          }
        }
      } catch {
        fields.baseUrl = "Enter a valid Base URL.";
      }
    }
  }

  let model = "";
  if (input.model === undefined || input.model === null) {
    fields.model = "Model is required.";
  } else if (typeof input.model !== "string") {
    fields.model = "Model must be a string.";
  } else {
    model = input.model.trim();
    if (model.length === 0) {
      fields.model = "Model is required.";
    }
  }

  let apiKey = "";
  if (input.apiKey !== undefined && input.apiKey !== null) {
    if (typeof input.apiKey !== "string") {
      fields.apiKey = "API key must be a string.";
    } else {
      apiKey = input.apiKey.trim();
    }
  }
  if (fields.apiKey === undefined && apiKey.length === 0) {
    if (existing?.provider === "openai-compatible" && existing.apiKey.length > 0) {
      apiKey = existing.apiKey;
    } else {
      fields.apiKey = "API key is required.";
    }
  }

  if (Object.keys(fields).length > 0) {
    throw validationError("The AI settings contain invalid or missing fields.", fields);
  }

  return {
    settings: {
      provider: "openai-compatible",
      baseUrl,
      apiKey,
      model,
    },
  };
}

function readRequiredText(
  value: unknown,
  key: string,
  label: string,
  fields: Record<string, string>,
): string {
  if (value === undefined || value === null) {
    fields[key] = `${label} is required.`;
    return "";
  }
  if (typeof value !== "string") {
    fields[key] = `${label} must be a string.`;
    return "";
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    fields[key] = `${label} is required.`;
  }
  return trimmed;
}
