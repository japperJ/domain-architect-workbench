import {
  FACTOR_KEYS,
  SCORING_FACTORS,
  scoreIntake,
  validateFactorScores,
  type FactorKey,
  type FactorScores,
} from "@/domain/scoring";
import { validateTierOverride, type Tier } from "@/domain/tier";
import type { AiStatusState } from "../aiStatus";

export type WizardStep = 1 | 2 | 3;

export type FieldErrors = Record<string, string>;

export type RatingMap = Partial<Record<FactorKey, number>>;

/** AI availability and model shown on Review & generate. */
export type WizardAiStatus = AiStatusState;

export interface WizardDraft {
  title: string;
  rawRequest: string;
  desiredOutcome: string;
  requester: string;
  affectedSystems: string[];
  constraints: string;
  ratings: RatingMap;
  overrideEnabled: boolean;
  overrideTier: Tier | "";
  overrideJustification: string;
}

export interface SizingSnapshot {
  ratedCount: number;
  complete: boolean;
  totalScore: number;
  tierRecommendation: Tier;
  overrideRequested: boolean;
  /** The validated Tier Override input, or null when not requested or incomplete. */
  override: { tier: Tier; justification: string } | null;
  effectiveTier: Tier;
}

export interface CreateTaskPayload {
  title: string;
  rawRequest: string;
  desiredOutcome: string | null;
  requester: string | null;
  affectedSystems: string[];
  constraints: string | null;
  factorScores: FactorScores;
  override?: { tier: Tier; justification: string };
  aiTailoring?: true;
}

export const REQUEST_INLINE_FIELDS = new Set([
  "title",
  "rawRequest",
  "desiredOutcome",
  "requester",
  "affectedSystems",
  "constraints",
]);

export const FACTOR_COUNT = SCORING_FACTORS.length;

export function createEmptyDraft(): WizardDraft {
  return {
    title: "",
    rawRequest: "",
    desiredOutcome: "",
    requester: "",
    affectedSystems: [],
    constraints: "",
    ratings: {},
    overrideEnabled: false,
    overrideTier: "",
    overrideJustification: "",
  };
}

export function factorErrorKey(key: FactorKey): string {
  return `factorScores.${key}`;
}

export function computeSizing(draft: WizardDraft): SizingSnapshot {
  const ratedCount = FACTOR_KEYS.filter((key) => draft.ratings[key] !== undefined).length;
  const ratedScores = {} as FactorScores;
  for (const key of FACTOR_KEYS) {
    ratedScores[key] = draft.ratings[key] ?? 0;
  }
  const { totalScore, tierRecommendation } = scoreIntake(ratedScores);
  const overrideValidation = draft.overrideEnabled
    ? validateTierOverride(
        { tier: draft.overrideTier, justification: draft.overrideJustification },
        tierRecommendation,
      )
    : null;
  const override = overrideValidation?.ok ? overrideValidation.override : null;
  const effectiveTier = override ? override.tier : tierRecommendation;

  return {
    ratedCount,
    complete: ratedCount === FACTOR_COUNT,
    totalScore,
    tierRecommendation,
    overrideRequested: draft.overrideEnabled,
    override,
    effectiveTier,
  };
}

export function validateRequestStep(draft: WizardDraft): FieldErrors {
  const errors: FieldErrors = {};
  if (draft.title.trim().length === 0) {
    errors.title = "Title is required.";
  }
  if (draft.rawRequest.trim().length === 0) {
    errors.rawRequest = "Raw Request is required.";
  }
  return errors;
}

export function validateRightSizeStep(draft: WizardDraft): FieldErrors {
  const errors: FieldErrors = {};
  const scoreValidation = validateFactorScores(draft.ratings);
  if (!scoreValidation.ok) {
    for (const [key, message] of Object.entries(scoreValidation.fields)) {
      errors[key] = message;
    }
  }

  if (draft.overrideEnabled) {
    const recommendation = computeSizing(draft).tierRecommendation;
    const overrideValidation = validateTierOverride(
      { tier: draft.overrideTier, justification: draft.overrideJustification },
      recommendation,
    );
    if (!overrideValidation.ok) {
      for (const [key, message] of Object.entries(overrideValidation.fields)) {
        errors[`override.${key}`] = message;
      }
    }
  }

  return errors;
}

export function validateAllSteps(draft: WizardDraft): FieldErrors {
  return {
    ...validateRequestStep(draft),
    ...validateRightSizeStep(draft),
  };
}

export interface BuildCreateTaskPayloadOptions {
  aiTailoring?: boolean;
}

export function buildCreateTaskPayload(
  draft: WizardDraft,
  options: BuildCreateTaskPayloadOptions = {},
): CreateTaskPayload {
  const factorScores = {} as FactorScores;
  for (const key of FACTOR_KEYS) {
    const rating = draft.ratings[key];
    if (rating === undefined) {
      throw new Error(`Cannot build a create-Task payload without a rating for ${key}.`);
    }
    factorScores[key] = rating;
  }

  const optionalText = (value: string): string | null => {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  };

  const payload: CreateTaskPayload = {
    title: draft.title.trim(),
    rawRequest: draft.rawRequest.trim(),
    desiredOutcome: optionalText(draft.desiredOutcome),
    requester: optionalText(draft.requester),
    affectedSystems: draft.affectedSystems
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0),
    constraints: optionalText(draft.constraints),
    factorScores,
  };

  const sizing = computeSizing(draft);
  if (sizing.override) {
    payload.override = sizing.override;
  }
  if (options.aiTailoring === true) {
    payload.aiTailoring = true;
  }
  return payload;
}

const STEP_TWO_INLINE_FIELDS = new Set<string>([
  ...FACTOR_KEYS.map(factorErrorKey),
  "override.tier",
  "override.justification",
]);

export function stepForField(key: string): WizardStep {
  if (REQUEST_INLINE_FIELDS.has(key)) {
    return 1;
  }
  if (
    key === "factorScores" ||
    key.startsWith("factorScores.") ||
    key === "override" ||
    key.startsWith("override.")
  ) {
    return 2;
  }
  return 3;
}

export function firstErrorStep(errors: FieldErrors): WizardStep {
  let step: WizardStep = 3;
  for (const key of Object.keys(errors)) {
    const mapped = stepForField(key);
    if (mapped < step) {
      step = mapped;
    }
  }
  return step;
}

/**
 * Returns the validation errors mapped to the given step that do not have a
 * dedicated inline slot there, so the step can surface them in a callout.
 */
export function unrenderedErrorsForStep(
  errors: FieldErrors,
  step: WizardStep,
): Array<{ key: string; message: string }> {
  return Object.entries(errors)
    .filter(([key]) => stepForField(key) === step)
    .filter(([key]) => {
      if (step === 1) return !REQUEST_INLINE_FIELDS.has(key);
      if (step === 2) return !STEP_TWO_INLINE_FIELDS.has(key);
      return true;
    })
    .map(([key, message]) => ({ key, message }));
}

const ERROR_FIELD_LABELS: Record<string, string> = {
  title: "Title",
  rawRequest: "Raw Request",
  desiredOutcome: "Desired Outcome",
  requester: "Requester",
  affectedSystems: "Affected Systems & Teams",
  constraints: "Known Constraints",
  factorScores: "Scoring Factors",
  override: "Tier Override",
  aiTailoring: "AI Tailoring",
  body: "Request body",
};

export function errorFieldLabel(key: string): string {
  return ERROR_FIELD_LABELS[key] ?? key;
}
