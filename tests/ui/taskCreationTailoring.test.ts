import { describe, expect, it } from "vitest";

import { buildCreateTaskPayload, createEmptyDraft, type WizardDraft } from "@/ui/wizard/model";

function completeDraft(overrides: Partial<WizardDraft> = {}): WizardDraft {
  return {
    ...createEmptyDraft(),
    title: "  Tailored Task  ",
    rawRequest: "  A Raw Request.  ",
    ratings: {
      blastRadius: 1,
      reversibility: 0,
      dataContractImpact: 1,
      nfrSecurityCompliance: 0,
      uncertaintyNovelty: 0,
      dependencyCoordination: 0,
      investmentStrategicImpact: 0,
    },
    ...overrides,
  };
}

describe("create-Task payload AI Tailoring choice", () => {
  it("requests AI Tailoring only when the Review step checkbox is checked", () => {
    const requested = buildCreateTaskPayload(completeDraft(), { aiTailoring: true });
    expect(requested.aiTailoring).toBe(true);
    expect(requested.title).toBe("Tailored Task");
    expect(requested.factorScores).toEqual(completeDraft().ratings);

    const notRequested = buildCreateTaskPayload(completeDraft());
    expect(notRequested).not.toHaveProperty("aiTailoring");

    const explicitlyOff = buildCreateTaskPayload(completeDraft(), { aiTailoring: false });
    expect(explicitlyOff).not.toHaveProperty("aiTailoring");
  });
});
