import { MAX_TOTAL_SCORE, factorRatings, thresholdBandLabel } from "../../scoring";
import { tierLabel } from "../../tier";
import type { ArtifactContext } from "../types";
import {
  affectedSystemsList,
  bullets,
  checklist,
  escapeTableCell,
  factorStatement,
  gfmTable,
  optionalText,
  promptBullets,
  scoringTable,
  toConfirm,
} from "./helpers";

export function taskBriefSections(ctx: ArtifactContext) {
  return {
    "Request Summary": ctx.rawRequest,
    "Desired Outcome": optionalText(ctx.desiredOutcome, "What outcome should this Task achieve?"),
    "Context & Constraints": bullets([
      `Requester: ${optionalText(ctx.requester, "Who is the requester for this Task?")}`,
      `Constraints: ${optionalText(
        ctx.constraints,
        "What known constraints apply (deadlines, budget, technology, policy)?",
      )}`,
    ]),
    "Affected Systems & Teams": affectedSystemsList(ctx),
    "Open Questions": promptBullets([
      "Who owns each affected system or team?",
      "What evidence will show the Desired Outcome has been achieved?",
      "Are there dependencies or constraints that are not yet captured?",
    ]),
  };
}

export function sizingRationaleSections(ctx: ArtifactContext) {
  const contributors = factorRatings(ctx.factorScores).filter((rating) => rating.rating > 0);
  const contributorText =
    contributors.length > 0
      ? `Scoring Factors rated above 0:\n\n${bullets(
          contributors.map((rating) => `${rating.label}: ${rating.rating} / 3 — ${rating.anchor}`),
        )}`
      : "All seven Scoring Factors are rated 0.";
  const overrideText = ctx.tierOverride
    ? `A Tier Override changes the effective Tier from ${tierLabel(
        ctx.tierRecommendation,
      )} to ${tierLabel(ctx.effectiveTier)}; the written justification is recorded above.`
    : `No Tier Override is recorded, so the effective Tier is the Tier Recommendation (${tierLabel(
        ctx.tierRecommendation,
      )}).`;

  const overrideSection = ctx.tierOverride
    ? bullets([
        `Tier Override: ${tierLabel(ctx.tierOverride.tier)}`,
        `Justification: ${ctx.tierOverride.justification}`,
        `Effective Tier: ${tierLabel(ctx.effectiveTier)}`,
      ])
    : "No Tier Override. The effective Tier follows the Tier Recommendation.";

  return {
    "Scoring Factors": scoringTable(ctx),
    "Total & Tier Recommendation": bullets([
      `Total score: ${ctx.totalScore} / ${MAX_TOTAL_SCORE}`,
      `Threshold band: ${thresholdBandLabel(ctx.totalScore)}`,
      `Tier Recommendation: ${tierLabel(ctx.tierRecommendation)}`,
      `Effective Tier: ${tierLabel(ctx.effectiveTier)}`,
    ]),
    "Tier Override": overrideSection,
    "Why This Tier": [
      `The Tier Scoring Model sums the seven Scoring Factor ratings to ${ctx.totalScore} / ${MAX_TOTAL_SCORE}. That total falls in the ${thresholdBandLabel(
        ctx.totalScore,
      )} band, giving the Tier Recommendation ${tierLabel(ctx.tierRecommendation)}.`,
      overrideText,
      contributorText,
      "Scoring is deterministic and never uses AI.",
    ].join("\n\n"),
  };
}

export function impactChecklistSections(ctx: ArtifactContext) {
  return {
    "Scope & Blast Radius": [
      factorStatement(ctx, "blastRadius"),
      `Affected Systems & Teams:\n\n${affectedSystemsList(ctx)}`,
    ].join("\n\n"),
    "Data & Contracts": [
      factorStatement(ctx, "dataContractImpact"),
      toConfirm("Does this change alter any schema, API, event, stored record, or shared contract?"),
    ].join("\n\n"),
    "Non-Functional Impact": [
      factorStatement(ctx, "nfrSecurityCompliance"),
      toConfirm(
        "Does this change affect availability, performance, security, privacy, or operability?",
      ),
    ].join("\n\n"),
    Checklist: checklist([
      "Affected systems, teams, and owners are confirmed.",
      toConfirm("Data, schema, API, event, and contract changes are identified."),
      toConfirm("Availability, performance, security, privacy, and operability impacts are reviewed."),
      toConfirm("Any required security, privacy, or compliance review is identified."),
    ]),
  };
}

export function affectedComponentsOwnersSections(ctx: ArtifactContext) {
  const systems = ctx.affectedSystems;
  const ownership =
    systems.length === 0
      ? toConfirm("Which systems and teams are affected, and who owns each one?")
      : gfmTable(
          ["Component or Team", "Owner"],
          systems.map((system) => [system, "To confirm"]),
        );
  const coordinationParts = [factorStatement(ctx, "dependencyCoordination")];
  if (systems.length > 0) {
    coordinationParts.push(`Coordinate with the owners of: ${systems.join(", ")}.`);
  }
  coordinationParts.push(
    toConfirm(
      "Which internal or external dependencies, approvals, or sequencing constraints must be coordinated?",
    ),
  );
  return {
    "Affected Systems & Teams": affectedSystemsList(ctx),
    Ownership: ownership,
    "Coordination Notes": coordinationParts.join("\n\n"),
  };
}

export function acceptanceCriteriaSections(ctx: ArtifactContext) {
  const outcomeCriterion = ctx.desiredOutcome
    ? `The Desired Outcome is met: ${ctx.desiredOutcome}`
    : toConfirm("What observable outcome proves the Task is complete?");
  return {
    Goal: optionalText(ctx.desiredOutcome, "What outcome should this Task achieve?"),
    "Acceptance Criteria": checklist([
      outcomeCriterion,
      toConfirm("Which existing behaviour must remain unchanged?"),
      toConfirm("What test, review, or check proves each acceptance criterion?"),
    ]),
    "Out of Scope": toConfirm("What is explicitly out of scope for this Task?"),
    "Verification Notes": [
      factorStatement(ctx, "reversibility"),
      toConfirm("How will the change be verified before and after release?"),
    ].join("\n\n"),
  };
}

export function implementationChecklistSections(ctx: ArtifactContext) {
  const affectedSystems = ctx.affectedSystems;
  return {
    Approach: `Implement this Task as a ${tierLabel(
      ctx.effectiveTier,
    )}.\n\nAffected Systems & Teams:\n\n${affectedSystemsList(ctx)}`,
    Steps: checklist([
      "Confirm the Task Brief, Acceptance Criteria, and affected owners.",
      toConfirm("List the concrete implementation steps for this change."),
      toConfirm("Identify the components, files, or services that will change."),
      toConfirm("Define the tests or checks to add or update."),
      toConfirm("Confirm the release and verification sequence."),
    ]),
    "Rollback & Recovery": [
      factorStatement(ctx, "reversibility"),
      toConfirm(
        "What is the exact rollback or forward-fix procedure if the change causes a problem?",
      ),
    ].join("\n\n"),
    Dependencies: [
      factorStatement(ctx, "dependencyCoordination"),
      affectedSystems.length > 0
        ? `Affected Systems & Teams to coordinate with:\n\n${bullets(affectedSystems)}`
        : toConfirm("Which systems, teams, or external dependencies must be coordinated?"),
      toConfirm("Which approvals or sequencing constraints must be satisfied before release?"),
    ].join("\n\n"),
  };
}

export function decisionNoteSections(ctx: ArtifactContext) {
  const overrideLines = ctx.tierOverride
    ? [
        `- Tier Override: ${tierLabel(ctx.tierOverride.tier)}`,
        `- Justification: ${ctx.tierOverride.justification}`,
      ]
    : ["- Tier Override: None"];
  const rationale = [
    `- Total score: ${ctx.totalScore} / ${MAX_TOTAL_SCORE}`,
    `- Threshold band: ${thresholdBandLabel(ctx.totalScore)}`,
    `- Tier Recommendation: ${tierLabel(ctx.tierRecommendation)}`,
    ...overrideLines,
    `- Effective Tier: ${tierLabel(ctx.effectiveTier)}`,
    "",
    "Scoring is deterministic and never uses AI.",
  ].join("\n");
  return {
    Decision: `Proceed with this Task as ${tierLabel(ctx.effectiveTier)} using the ${tierLabel(
      ctx.effectiveTier,
    )} Output Pack.`,
    Context: [
      ctx.rawRequest,
      "",
      bullets([
        `Requester: ${optionalText(ctx.requester, "Who is the requester for this Task?")}`,
        `Desired Outcome: ${optionalText(ctx.desiredOutcome, "What outcome should this Task achieve?")}`,
      ]),
    ].join("\n"),
    Rationale: rationale,
    "Alternatives Considered": toConfirm(
      "What alternatives were considered, and why were they rejected?",
    ),
    Consequences: toConfirm(
      "What trade-offs, follow-up work, or operational consequences should be recorded after delivery?",
    ),
  };
}

export function reviewChecklistSections(ctx: ArtifactContext) {
  const scopeItems = [
    "The change matches the Task Brief and Raw Request.",
    "Acceptance Criteria are met and evidenced.",
    ...(ctx.affectedSystems.length > 0
      ? [`Affected Systems & Teams are confirmed: ${escapeTableCell(ctx.affectedSystems.join(", "))}.`]
      : [toConfirm("Which systems and teams are affected?")]),
  ];
  return {
    "Scope Review": checklist(scopeItems),
    "Quality & Safety Checks": checklist([
      toConfirm("Tests cover the changed behaviour and key regressions."),
      toConfirm("Rollback or forward-fix steps are documented and practical."),
      toConfirm("Data, contract, and non-functional impacts have been reviewed."),
      toConfirm("Logging, monitoring, and alerting needs are covered."),
    ]),
    "Review Sign-off": checklist([
      toConfirm("Reviewer name and approval."),
      toConfirm("Requester or product acceptance."),
      toConfirm("Release approval."),
    ]),
  };
}
