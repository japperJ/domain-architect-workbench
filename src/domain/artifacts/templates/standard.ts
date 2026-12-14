import { MAX_TOTAL_SCORE } from "../../scoring";
import { tierLabel } from "../../tier";
import type { ArtifactContext } from "../types";
import {
  affectedSystemsList,
  bullets,
  checklist,
  factorStatement,
  gfmTable,
  mermaid,
  optionalText,
  promptBullets,
  toConfirm,
} from "./helpers";
import { asIsFlowchart, toBeFlowchart } from "./mermaid";

export function domainContextSections(ctx: ArtifactContext) {
  return {
    "Domain Overview": [
      `Task: ${ctx.title}`,
      "",
      ctx.rawRequest,
      "",
      bullets([
        `Desired Outcome: ${optionalText(ctx.desiredOutcome, "What outcome should this Task achieve?")}`,
        `Requester: ${optionalText(ctx.requester, "Who is the requester for this Task?")}`,
        `Known Constraints: ${optionalText(ctx.constraints, "What known constraints apply?")}`,
      ]),
    ].join("\n"),
    "Bounded Context & Ownership": [
      "Affected Systems & Teams:",
      "",
      affectedSystemsList(ctx),
      "",
      toConfirm("Which bounded context owns this change, and which other contexts depend on it?"),
      toConfirm("Who is the accountable domain owner for each affected context?"),
    ].join("\n"),
    "Glossary Deltas": bullets([
      toConfirm("Which domain terms are introduced, renamed, or redefined by this Task?"),
      toConfirm("What definition should the glossary record for each new or changed term?"),
      toConfirm("Which existing domain terms might be interpreted differently across teams?"),
    ]),
    "Domain Rules & Invariants": bullets([
      toConfirm("Which business rules and invariants must continue to hold after this change?"),
      toConfirm("Which policies, regulations, or domain constraints bound the solution?"),
    ]),
    "Open Domain Questions": promptBullets([
      "Which domain experts must confirm the glossary deltas and rules?",
      "Are there conflicting definitions of this concept in other bounded contexts?",
      "What domain knowledge is missing before design can settle?",
    ]),
  };
}

export function asIsToBeSections(ctx: ArtifactContext) {
  const diagramBasis =
    ctx.affectedSystems.length > 0
      ? "The diagram labels use the Affected Systems & Teams recorded on the Intake."
      : toConfirm("Which systems and teams should replace the generic baseline nodes in these diagrams?");
  return {
    "As-Is Flow": [
      "The current flow is shown as an editable Mermaid diagram. Confirm the steps, hand-offs, and systems before relying on it.",
      "",
      mermaid(asIsFlowchart(ctx)),
    ].join("\n"),
    "To-Be Flow": [
      "The target flow is shown as an editable Mermaid diagram, with explicit placeholders where the future design is still open.",
      "",
      mermaid(toBeFlowchart(ctx)),
    ].join("\n"),
    "Key Differences": [
      ctx.affectedSystems.length > 0
        ? `Affected Systems & Teams in scope:\n\n${bullets(ctx.affectedSystems)}`
        : toConfirm("Which systems and teams are in scope for the As-Is and To-Be flows?"),
      "",
      bullets([
        toConfirm("Which steps, hand-offs, or systems are added, removed, or changed between As-Is and To-Be?"),
        toConfirm("Which behaviour must stay unchanged through the transition?"),
      ]),
    ].join("\n"),
    "Diagram Notes": [
      diagramBasis,
      toConfirm("Confirm both diagrams with the owner of each affected system or team, then edit the Mermaid source directly."),
      "Diagram source is part of this Markdown Artifact and remains editable.",
    ].join("\n\n"),
  };
}

export function optionsTradeoffsSections(ctx: ArtifactContext) {
  return {
    "Decision Context": [
      ctx.rawRequest,
      "",
      bullets([
        `Desired Outcome: ${optionalText(ctx.desiredOutcome, "What outcome should this Task achieve?")}`,
        `Known Constraints: ${optionalText(ctx.constraints, "What known constraints bound the options?")}`,
        factorStatement(ctx, "reversibility"),
      ]),
    ].join("\n"),
    "Options Considered": [
      gfmTable(
        ["Option", "Description", "Status"],
        [
          [
            "Option A — baseline",
            "To confirm: describe the baseline, minimum-change, or do-nothing option.",
            "To confirm",
          ],
          ["Option B", "To confirm: describe a viable alternative approach.", "To confirm"],
          [
            "Option C",
            "To confirm: describe any further alternative worth comparing.",
            "To confirm",
          ],
        ],
      ),
      "",
      toConfirm("Which options are realistic given the constraints, and which should be ruled out early?"),
    ].join("\n"),
    "Evaluation Criteria": bullets([
      optionalText(ctx.constraints, "Which constraints must every option satisfy?"),
      factorStatement(ctx, "uncertaintyNovelty"),
      factorStatement(ctx, "dependencyCoordination"),
      toConfirm("Which criteria (for example risk, effort, operability, and compliance) will compare the options?"),
    ]),
    "Trade-offs & Recommendation": [
      bullets([
        toConfirm("Which option is recommended, and what trade-offs are accepted?"),
        toConfirm("What does each rejected option do better, and why is it not chosen?"),
        `Affected Systems & Teams: ${
          ctx.affectedSystems.length > 0
            ? ctx.affectedSystems.join(", ")
            : toConfirm("Which systems and teams does the decision affect?")
        }`,
      ]),
      "",
      "Scoring is deterministic and never uses AI; the recommendation here must be confirmed by the architect.",
    ].join("\n"),
  };
}

export function adrSections(ctx: ArtifactContext) {
  return {
    Status: [
      "Proposed.",
      "",
      toConfirm("Confirm the ADR status and who accepts or records this decision."),
    ].join("\n"),
    Context: [
      ctx.rawRequest,
      "",
      bullets([
        `Task: ${ctx.title}`,
        `Requester: ${optionalText(ctx.requester, "Who is the requester for this Task?")}`,
        `Desired Outcome: ${optionalText(ctx.desiredOutcome, "What outcome should this Task achieve?")}`,
        `Known Constraints: ${optionalText(ctx.constraints, "What known constraints apply?")}`,
        `Affected Systems & Teams: ${
          ctx.affectedSystems.length > 0
            ? ctx.affectedSystems.join(", ")
            : toConfirm("Which systems and teams are affected?")
        }`,
        `Tier context: ${tierLabel(ctx.effectiveTier)} (total ${ctx.totalScore} / ${MAX_TOTAL_SCORE})`,
      ]),
    ].join("\n"),
    Decision: [
      `Adopt the approach for this ${tierLabel(ctx.effectiveTier)} Task: ${ctx.title}.`,
      "",
      toConfirm("State the concrete architectural decision to adopt, including the chosen option and its scope."),
    ].join("\n"),
    Consequences: [
      bullets([
        toConfirm("What becomes easier or harder once this decision is adopted?"),
        toConfirm("What follow-up work, migration, or operational change does the decision create?"),
        factorStatement(ctx, "reversibility"),
        factorStatement(ctx, "dataContractImpact"),
      ]),
    ].join("\n"),
    "Alternatives Considered": bullets([
      toConfirm("Which alternatives were considered, and why were they rejected?"),
      "See Options & Trade-offs for the comparison of alternatives.",
    ]),
  };
}

export function interfaceDataContractsSections(ctx: ArtifactContext) {
  const systems = ctx.affectedSystems;
  return {
    "Interfaces Affected": [
      systems.length > 0
        ? gfmTable(
            ["System or Team", "Interface or Contract", "Change"],
            systems.map((system) => [system, "To confirm", "To confirm"]),
          )
        : toConfirm("Which interfaces, APIs, events, or user touchpoints are affected?"),
      "",
      toConfirm("For each interface, confirm the producer, consumer, protocol, and contract owner."),
    ].join("\n"),
    "Data & Schema Changes": [
      factorStatement(ctx, "dataContractImpact"),
      "",
      bullets([
        toConfirm("Which schemas, records, events, or data ownership boundaries change?"),
        toConfirm("Is the change additive, internal, or breaking, and what migration is required?"),
        toConfirm("What data classification, retention, or privacy rules apply?"),
      ]),
    ].join("\n"),
    "Contract Compatibility & Versioning": [
      factorStatement(ctx, "dependencyCoordination"),
      "",
      bullets([
        toConfirm("How will compatibility be maintained for existing consumers?"),
        toConfirm("Which versioning, deprecation, or feature-flag approach applies?"),
        toConfirm("What contract tests or consumer-driven checks are required?"),
      ]),
    ].join("\n"),
    "Ownership & Sign-off": [
      systems.length > 0
        ? bullets(systems.map((system) => `${system}: To confirm owner and contract sign-off.`))
        : toConfirm("Who owns each affected contract, and who must sign off the change?"),
      "",
      toConfirm("Which approvers must confirm the contract before release?"),
    ].join("\n"),
  };
}

export function nfrChecklistSections(ctx: ArtifactContext) {
  return {
    "NFR Context": [
      `Task: ${ctx.title}`,
      "",
      ctx.rawRequest,
      "",
      bullets([
        factorStatement(ctx, "nfrSecurityCompliance"),
        `Affected Systems & Teams: ${
          ctx.affectedSystems.length > 0
            ? ctx.affectedSystems.join(", ")
            : toConfirm("Which systems and teams are affected?")
        }`,
      ]),
    ].join("\n"),
    "Availability & Performance": bullets([
      toConfirm("What availability, latency, throughput, or capacity targets apply?"),
      toConfirm("What degradation or failure behaviour is acceptable?"),
      toConfirm("What load or performance evidence is required before release?"),
    ]),
    "Security, Privacy & Compliance": [
      factorStatement(ctx, "nfrSecurityCompliance"),
      "",
      bullets([
        toConfirm("What authentication, authorization, and data-protection requirements apply?"),
        toConfirm("Which privacy, regulatory, or compliance reviews and sign-offs are required?"),
        toConfirm("What threat model or security testing is needed?"),
      ]),
    ].join("\n"),
    "Operability & Observability": bullets([
      toConfirm("What logging, metrics, tracing, and alerting are needed?"),
      toConfirm("What runbooks, dashboards, or support procedures must be updated?"),
      toConfirm("What feature-flag, configuration, or rollback controls are required?"),
    ]),
    "NFR Checklist": checklist([
      toConfirm("Non-functional targets are agreed and measurable."),
      toConfirm("Security, privacy, and compliance sign-offs are identified."),
      toConfirm("Observability and operability needs are covered."),
      toConfirm("Evidence for each NFR has an owner and verification method."),
    ]),
  };
}

export function risksDependenciesSections(ctx: ArtifactContext) {
  const systems = ctx.affectedSystems;
  return {
    "Risk Context": bullets([
      factorStatement(ctx, "uncertaintyNovelty"),
      factorStatement(ctx, "dependencyCoordination"),
      factorStatement(ctx, "reversibility"),
      `Affected Systems & Teams: ${
        systems.length > 0 ? systems.join(", ") : toConfirm("Which systems and teams are affected?")
      }`,
    ]),
    Risks: [
      gfmTable(
        ["Risk", "Likelihood", "Impact", "Mitigation", "Owner"],
        [
          [
            "To confirm: delivery or quality risk",
            "To confirm",
            "To confirm",
            "To confirm",
            "To confirm",
          ],
          [
            "To confirm: operational or rollback risk",
            "To confirm",
            "To confirm",
            "To confirm",
            "To confirm",
          ],
        ],
      ),
      "",
      toConfirm(
        "Add any further risks, assumptions, or unknowns that could affect delivery or operation.",
      ),
    ].join("\n"),
    Dependencies: [
      systems.length > 0
        ? `Affected Systems & Teams to coordinate with:\n\n${bullets(
            systems.map((system) => `${system} — To confirm dependency and contact.`),
          )}`
        : toConfirm("Which teams, systems, vendors, or approvals are dependencies?"),
      "",
      bullets([
        toConfirm("Which external vendors, approvals, or lead times constrain the plan?"),
        toConfirm("What sequencing or hand-off dependency exists between teams?"),
      ]),
    ].join("\n"),
    "Assumptions & Open Questions": promptBullets([
      "What assumptions is the plan relying on, and who can confirm each one?",
      "Which open question would change the approach if answered differently?",
      "What risk or dependency needs escalation before delivery starts?",
    ]),
  };
}

export function deliverySlicesSections(ctx: ArtifactContext) {
  const systems = ctx.affectedSystems;
  return {
    "Slicing Approach": [
      `This Task is being delivered as a ${tierLabel(ctx.effectiveTier)}. Slice the work so each slice is independently reviewable and releasable.`,
      "",
      bullets([
        factorStatement(ctx, "reversibility"),
        factorStatement(ctx, "dependencyCoordination"),
        `Affected Systems & Teams: ${
          systems.length > 0
            ? systems.join(", ")
            : toConfirm("Which systems and teams are affected?")
        }`,
      ]),
    ].join("\n"),
    "Slice Plan": [
      gfmTable(
        ["Slice", "Scope", "Outcome", "Exit Criteria"],
        [
          ["Slice 1", "To confirm: smallest useful first slice", "To confirm", "To confirm"],
          ["Slice 2", "To confirm: next reviewable slice", "To confirm", "To confirm"],
          ["Slice 3", "To confirm: remaining scope", "To confirm", "To confirm"],
        ],
      ),
      "",
      toConfirm("Adjust the number and content of slices to match the actual delivery plan."),
    ].join("\n"),
    "Sequencing & Dependencies": bullets([
      toConfirm("What must be true before each slice can start?"),
      toConfirm("Which slices depend on another team, system, or approval?"),
      systems.length > 0
        ? `Coordinate slices across: ${systems.join(", ")}.`
        : toConfirm("Which systems and teams must coordinate across slices?"),
    ]),
    "Exit Criteria": checklist([
      optionalText(ctx.desiredOutcome, "What outcome signals that all slices are complete?"),
      toConfirm("Each slice is reviewed, tested, and accepted before the next begins."),
      toConfirm("Rollback or forward-fix options exist for every released slice."),
    ]),
  };
}

export function validationPlanSections(ctx: ArtifactContext) {
  return {
    "Validation Scope": [
      `Task: ${ctx.title}`,
      "",
      ctx.rawRequest,
      "",
      bullets([
        `Desired Outcome: ${optionalText(ctx.desiredOutcome, "What outcome should validation prove?")}`,
        factorStatement(ctx, "reversibility"),
        factorStatement(ctx, "nfrSecurityCompliance"),
        `Affected Systems & Teams: ${
          ctx.affectedSystems.length > 0
            ? ctx.affectedSystems.join(", ")
            : toConfirm("Which systems and teams are affected?")
        }`,
      ]),
    ].join("\n"),
    "Test & Evidence Plan": checklist([
      toConfirm("Unit, integration, contract, and end-to-end checks are identified."),
      toConfirm("Evidence that each acceptance criterion is met is defined."),
      toConfirm("Non-functional, security, or performance testing needs are identified."),
      toConfirm("Test data, environments, and tooling are identified."),
    ]),
    "Review & Approval Gates": bullets([
      toConfirm("Which reviews (architecture, security, privacy, operations) are required?"),
      toConfirm("Who must approve release, and what evidence do they need?"),
      toConfirm("Which gate blocks progression if evidence is missing?"),
    ]),
    "Post-Release Checks": checklist([
      toConfirm("Smoke checks and monitoring to watch after release are defined."),
      toConfirm("The success signal that confirms the Desired Outcome is defined."),
      toConfirm("The trigger and owner for rollback or forward-fix if checks fail are defined."),
    ]),
  };
}
