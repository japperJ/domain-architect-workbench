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

const STANDARD_CHANGE_INTAKE: Intake = {
  title: "Expose real-time stock availability to partner marketplace API",
  rawRequest:
    "A partner marketplace wants to show live stock availability for our products on their listings. Expose a read-only endpoint on the partner API that returns current available-to-sell quantities per product and location, using the inventory service as the source of truth. The endpoint must be versioned and documented for partner onboarding.",
  desiredOutcome:
    "Partner marketplace listings show near-real-time stock availability for our products so customers do not order items that are out of stock.",
  requester: "Partnerships & Integrations team",
  affectedSystems: [
    "Partner API Gateway",
    "Inventory Service",
    "Partner Marketplace Integration",
    "Partnerships & Integrations team",
  ],
  constraints:
    "Read-only exposure of existing inventory data; no changes to stock reservation logic; partner traffic must not degrade storefront checkout performance; partner authentication and rate limits must follow current API policy.",
  factorScores: {
    blastRadius: 2,
    reversibility: 1,
    dataContractImpact: 2,
    nfrSecurityCompliance: 2,
    uncertaintyNovelty: 1,
    dependencyCoordination: 2,
    investmentStrategicImpact: 1,
  },
};

const MAJOR_IMPLEMENTATION_INTAKE: Intake = {
  title: "Launch usage-based subscription billing in a new region",
  rawRequest:
    "Launch usage-based subscription billing for customers in the EU region. Billing must meter product usage, apply regional tax rules, issue invoices in EUR, support payment methods used in the region, and integrate with revenue recognition and customer support tooling. The launch requires a phased migration of existing subscription contracts and formal finance and compliance sign-off.",
  desiredOutcome:
    "Customers in the EU region can subscribe to usage-based plans, receive accurate EUR invoices, and existing subscriptions migrate without billing interruptions.",
  requester: "Finance & Revenue Operations",
  affectedSystems: [
    "Billing Engine",
    "Usage Metering Pipeline",
    "EU Tax & Compliance",
    "Payments Provider",
    "Customer Support Tooling",
  ],
  constraints:
    "Finance and compliance sign-off is required before go-live; existing subscription contracts must migrate without service interruption; invoices must be issued in EUR with regional tax rules; usage data retention and audit requirements must be met.",
  factorScores: {
    blastRadius: 3,
    reversibility: 3,
    dataContractImpact: 3,
    nfrSecurityCompliance: 3,
    uncertaintyNovelty: 2,
    dependencyCoordination: 3,
    investmentStrategicImpact: 3,
  },
};

export const SEED_EXAMPLES: readonly SeedExample[] = [
  {
    key: "quick-change",
    intake: QUICK_CHANGE_INTAKE,
  },
  {
    key: "standard-change",
    intake: STANDARD_CHANGE_INTAKE,
  },
  {
    key: "major-implementation",
    intake: MAJOR_IMPLEMENTATION_INTAKE,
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
