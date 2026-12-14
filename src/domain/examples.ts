import { scoreIntake, type FactorScores } from "./scoring";
import type { Tier } from "./tier";
import type { Intake } from "./types";

export interface SeedExample {
  key: string;
  intake: Intake;
}

export interface SeedExampleSummary {
  key: string;
  title: string;
  tier: Tier;
  totalScore: number;
}

const QUICK_CHANGE_INTAKE: Intake = {
  title: "Add delivery-window to click-and-collect confirmation email",
  rawRequest:
    "Customers who choose click-and-collect receive an order confirmation email with no indication of when their order will be ready. Add the delivery window already calculated by the fulfilment service to the click-and-collect confirmation email, matching the window shown on the order status page. Reuse the existing value rather than introducing a new estimate.",
  desiredOutcome:
    "Click-and-collect customers see the same delivery window in their confirmation email that the order status page shows.",
  requester: "Customer Experience team",
  affectedSystems: ["Order Notifications", "Click & Collect Fulfilment", "Customer Experience team"],
  constraints:
    "Reuse the existing delivery-window value from the fulfilment service; no new customer data; stay within the current notification provider.",
  factorScores: {
    blastRadius: 0,
    reversibility: 0,
    dataContractImpact: 1,
    nfrSecurityCompliance: 0,
    uncertaintyNovelty: 0,
    dependencyCoordination: 1,
    investmentStrategicImpact: 0,
  },
};

export const SEED_EXAMPLES: readonly SeedExample[] = [
  {
    key: "quick-change",
    intake: QUICK_CHANGE_INTAKE,
  },
];

export function getSeedExample(key: string): SeedExample | undefined {
  return SEED_EXAMPLES.find((example) => example.key === key);
}

export function seedExampleSummary(example: SeedExample): SeedExampleSummary {
  const { totalScore, tierRecommendation } = scoreIntake(example.intake.factorScores);
  return {
    key: example.key,
    title: example.intake.title,
    tier: tierRecommendation,
    totalScore,
  };
}

export function listSeedExampleSummaries(): SeedExampleSummary[] {
  return SEED_EXAMPLES.map(seedExampleSummary);
}

export type { FactorScores };
