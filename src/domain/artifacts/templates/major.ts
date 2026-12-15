import { MAX_TOTAL_SCORE, thresholdBandLabel } from "../../scoring";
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
import { contextMapFlowchart, targetArchitectureFlowchart } from "./mermaid";

export function stakeholderCapabilityMapSections(ctx: ArtifactContext) {
  const systems = ctx.affectedSystems;
  return {
    Stakeholders: [
      bullets([
        `Requester: ${optionalText(ctx.requester, "Who is the requester for this Task?")}`,
      ]),
      "",
      systems.length > 0
        ? gfmTable(
            ["System or Team", "Stakeholder or Role", "Interest or Contribution"],
            systems.map((system) => [system, "To confirm", "To confirm"]),
          )
        : toConfirm("Who are the stakeholders, and which teams or systems do they represent?"),
      "",
      toConfirm(
        "Add decision-makers, approvers, operators, and external partners who must be engaged.",
      ),
    ].join("\n"),
    "Capability Impact": [
      `Affected Systems & Teams:\n\n${affectedSystemsList(ctx)}`,
      "",
      bullets([
        toConfirm("Which business or technical capabilities change, and how?"),
        toConfirm("Which capabilities must keep operating unchanged during the transition?"),
        toConfirm("Where is capability ownership unclear or contested?"),
      ]),
    ].join("\n"),
    "Engagement & Decisions": bullets([
      toConfirm("Which decisions need stakeholder involvement, and who decides each one?"),
      toConfirm("What engagement cadence, forums, or approvals are required?"),
      toConfirm("What information does each stakeholder group need, and when?"),
    ]),
    "Open Questions": promptBullets([
      "Who is accountable for each affected capability?",
      "Which stakeholders have not yet been identified?",
      "What stakeholder concern could block approval?",
    ]),
  };
}

export function contextMapSections(ctx: ArtifactContext) {
  const systems = ctx.affectedSystems;
  return {
    "Bounded Contexts": [
      systems.length > 0
        ? bullets(systems.map((system) => `${system}: To confirm bounded context and owner.`))
        : toConfirm("Which bounded contexts are involved in this Task?"),
      "",
      toConfirm("Name each bounded context, its owner, and the domain language it uses."),
    ].join("\n"),
    "Context Relationships": [
      "Relationships between contexts are shown as an editable Mermaid diagram. Edges are marked To confirm until the pattern (for example partnership, shared kernel, or customer-supplier) is agreed.",
      "",
      mermaid(contextMapFlowchart(ctx)),
    ].join("\n"),
    "Ownership & Language Boundaries": bullets([
      toConfirm("Which context owns each entity, aggregate, or source of truth?"),
      toConfirm("Where do the same words mean different things across contexts?"),
      toConfirm("Which integration patterns and anti-corruption boundaries apply?"),
    ]),
    "Open Questions": [
      systems.length > 0
        ? `Contexts to align: ${systems.join(", ")}.`
        : toConfirm("Which contexts must align on boundaries and language?"),
      "",
      promptBullets([
        "Which relationship is assumed but not yet agreed?",
        "Which context boundary is most likely to change during delivery?",
      ]),
    ].join("\n"),
  };
}

export function targetArchitectureSections(ctx: ArtifactContext) {
  const systems = ctx.affectedSystems;
  return {
    "Architecture Overview": [
      ctx.rawRequest,
      "",
      bullets([
        `Task: ${ctx.title}`,
        `Desired Outcome: ${optionalText(ctx.desiredOutcome, "What outcome should the target architecture deliver?")}`,
        `Known Constraints: ${optionalText(ctx.constraints, "What known constraints shape the target architecture?")}`,
        `Tier context: ${tierLabel(ctx.effectiveTier)} (total ${ctx.totalScore} / ${MAX_TOTAL_SCORE})`,
      ]),
    ].join("\n"),
    "Target Architecture Diagram": [
      "The target architecture is shown as an editable Mermaid diagram. Node and edge labels derive from the Intake where available; placeholders marked To confirm must be replaced by the architect.",
      "",
      mermaid(targetArchitectureFlowchart(ctx)),
    ].join("\n"),
    "Components & Responsibilities": [
      systems.length > 0
        ? gfmTable(
            ["Component or Team", "Responsibility in Target State", "Owner"],
            systems.map((system) => [system, "To confirm", "To confirm"]),
          )
        : toConfirm("Which components exist in the target architecture, and what does each own?"),
      "",
      toConfirm("List new, changed, and retired components with their responsibilities."),
    ].join("\n"),
    "Integration & Data Flow": bullets([
      toConfirm("Which synchronous or asynchronous integrations connect the components?"),
      toConfirm("Which component owns each data store, and how does data flow between them?"),
      toConfirm("What resilience, failure, and consistency behaviour is required?"),
    ]),
    "Architecture Decisions to Confirm": promptBullets([
      "Which architectural decisions carry the most risk or cost to change?",
      "Which decisions should be recorded as Architecture Decision Records?",
      "Which constraints or compliance rules shape the target architecture?",
    ]),
  };
}

export function transitionPlanSections(ctx: ArtifactContext) {
  return {
    "Transition Scope": [
      `Transition from the current state to the target state for: ${ctx.title}.`,
      "",
      bullets([
        `Desired Outcome: ${optionalText(ctx.desiredOutcome, "What outcome should the transition deliver?")}`,
        `Known Constraints: ${optionalText(ctx.constraints, "What known constraints bound the transition?")}`,
        factorStatement(ctx, "reversibility"),
        factorStatement(ctx, "dataContractImpact"),
        `Affected Systems & Teams: ${
          ctx.affectedSystems.length > 0
            ? ctx.affectedSystems.join(", ")
            : toConfirm("Which systems and teams are part of the transition?")
        }`,
      ]),
    ].join("\n"),
    "Migration Steps": checklist([
      toConfirm("Prepare data, schema, and interface migration steps."),
      toConfirm("Sequence changes across affected systems and teams."),
      toConfirm("Define verification and reconciliation checks for each step."),
      toConfirm("Identify who executes and approves each migration step."),
    ]),
    "Coexistence & Cutover": bullets([
      toConfirm("How will old and new behaviour coexist during the transition?"),
      toConfirm("What is the cutover approach, decision point, and communication plan?"),
      toConfirm("Which consumers need a compatibility window or dual-running period?"),
    ]),
    "Rollback & Recovery": [
      factorStatement(ctx, "reversibility"),
      "",
      bullets([
        toConfirm("What is the rollback or forward-fix procedure at each stage?"),
        toConfirm("What data recovery, backup, or reconciliation is required?"),
        toConfirm("What triggers rollback, and who decides?"),
      ]),
    ].join("\n"),
  };
}

export function businessCaseSections(ctx: ArtifactContext) {
  return {
    "Problem & Desired Outcome": [
      ctx.rawRequest,
      "",
      bullets([
        `Requester: ${optionalText(ctx.requester, "Who is the requester for this Task?")}`,
        `Desired Outcome: ${optionalText(ctx.desiredOutcome, "What outcome should this Task achieve?")}`,
        `Known Constraints: ${optionalText(ctx.constraints, "What known constraints bound the investment?")}`,
      ]),
    ].join("\n"),
    "Options & Appraisal": [
      gfmTable(
        ["Option", "Summary", "Appraisal"],
        [
          [
            "Option A — baseline",
            "To confirm: describe the baseline or minimum-change option.",
            "To confirm",
          ],
          ["Option B", "To confirm: describe the preferred option.", "To confirm"],
          ["Option C", "To confirm: describe any further option considered.", "To confirm"],
        ],
      ),
      "",
      toConfirm("State the appraisal criteria and how each option performs against them."),
    ].join("\n"),
    "Costs, Benefits & Risks": [
      factorStatement(ctx, "investmentStrategicImpact"),
      "",
      bullets([
        toConfirm(
          "What are the estimated costs, effort, and ongoing run costs? Confirm with finance and delivery leads rather than guessing.",
        ),
        toConfirm(
          "What benefits are expected, how will they be measured, and over what period?",
        ),
        toConfirm("What are the key risks, dependencies, and sensitivities of the investment?"),
      ]),
    ].join("\n"),
    Recommendation: [
      `Tier context: ${tierLabel(ctx.effectiveTier)}; total score ${ctx.totalScore} / ${MAX_TOTAL_SCORE} (${thresholdBandLabel(ctx.totalScore)}).`,
      "",
      toConfirm(
        "Which option is recommended, and what conditions or decision points accompany it?",
      ),
    ].join("\n"),
  };
}

export function phasedRoadmapSections(ctx: ArtifactContext) {
  return {
    "Roadmap Principles": [
      `Roadmap for a ${tierLabel(ctx.effectiveTier)} Task. Deterministic generation does not invent dates or durations; confirm them with delivery leads.`,
      "",
      bullets([
        factorStatement(ctx, "investmentStrategicImpact"),
        factorStatement(ctx, "dependencyCoordination"),
        `Affected Systems & Teams: ${
          ctx.affectedSystems.length > 0
            ? ctx.affectedSystems.join(", ")
            : toConfirm("Which systems and teams deliver the phases?")
        }`,
      ]),
    ].join("\n"),
    Phases: [
      gfmTable(
        ["Phase", "Outcome", "Exit Criteria", "Owner"],
        [
          ["Phase 1", "To confirm: discovery or foundation outcome", "To confirm", "To confirm"],
          ["Phase 2", "To confirm: build or migrate outcome", "To confirm", "To confirm"],
          ["Phase 3", "To confirm: launch or scale outcome", "To confirm", "To confirm"],
        ],
      ),
      "",
      toConfirm("Adjust the phases and their outcomes to match the actual plan."),
    ].join("\n"),
    "Milestones & Decision Points": bullets([
      toConfirm("Which milestones mark phase completion?"),
      toConfirm("Which decision points or go/no-go reviews are required?"),
      toConfirm("What dates or durations apply to each phase and milestone?"),
    ]),
    "Dependencies & Resourcing": bullets([
      toConfirm("Which teams, skills, vendors, or approvals are needed for each phase?"),
      toConfirm("Which dependencies cross phases or sit outside the team's control?"),
    ]),
  };
}

export function governanceOperabilitySecuritySections(ctx: ArtifactContext) {
  return {
    "Governance Context": [
      `Governance for: ${ctx.title}`,
      "",
      bullets([
        `Requester: ${optionalText(ctx.requester, "Who is the requester for this Task?")}`,
        `Desired Outcome: ${optionalText(ctx.desiredOutcome, "What outcome should governance protect?")}`,
        `Known Constraints: ${optionalText(ctx.constraints, "What constraints, policies, or obligations apply?")}`,
        factorStatement(ctx, "nfrSecurityCompliance"),
        `Affected Systems & Teams: ${
          ctx.affectedSystems.length > 0
            ? ctx.affectedSystems.join(", ")
            : toConfirm("Which systems and teams fall under this plan?")
        }`,
      ]),
    ].join("\n"),
    "Operability Plan": bullets([
      toConfirm("What service levels, support model, and on-call ownership apply?"),
      toConfirm("What monitoring, alerting, and runbooks are required?"),
      toConfirm("What release, change-management, and incident processes apply?"),
    ]),
    "Security, Privacy & Compliance": [
      factorStatement(ctx, "nfrSecurityCompliance"),
      "",
      checklist([
        toConfirm("Security threat assessment and controls are identified."),
        toConfirm("Privacy and data-handling obligations are reviewed."),
        toConfirm("Regulatory or compliance sign-off is obtained where required."),
        toConfirm("Access control, secrets, and audit logging are covered."),
      ]),
    ].join("\n"),
    "Sign-off & Evidence": bullets([
      toConfirm("Which approvers must sign off governance, security, and operability?"),
      toConfirm("What evidence must be attached for each sign-off?"),
      toConfirm("Which controls are checked again after release?"),
    ]),
  };
}

export function outcomeReviewPlanSections(ctx: ArtifactContext) {
  return {
    "Desired Outcome & Success Measures": [
      optionalText(ctx.desiredOutcome, "What outcome should this Task achieve?"),
      "",
      bullets([
        toConfirm("Which measures will show whether the Desired Outcome has been achieved?"),
        toConfirm(
          "What baseline and target values should each measure use? Confirm with the requester rather than guessing.",
        ),
        `Requester: ${optionalText(ctx.requester, "Who will review the outcome with the architect?")}`,
      ]),
    ].join("\n"),
    "Review Cadence": [
      "Confirm the review cadence and dates explicitly; deterministic generation does not invent schedules.",
      "",
      bullets([
        toConfirm("When will the first outcome review take place?"),
        toConfirm("How often will outcome measures be reviewed, and who attends?"),
        toConfirm("What decision follows an outcome review (continue, adjust, or stop)?"),
      ]),
    ].join("\n"),
    "Data & Evidence": bullets([
      toConfirm("Which data sources or reports will provide outcome evidence?"),
      toConfirm("Who is responsible for collecting and validating that evidence?"),
      toConfirm("How will caveats or missing data be recorded?"),
    ]),
    "Follow-up Actions": [
      factorStatement(ctx, "investmentStrategicImpact"),
      "",
      checklist([
        toConfirm("Assign an owner for each follow-up action."),
        toConfirm("Record lessons learned and update architecture documentation."),
        toConfirm("Confirm whether further follow-up work is needed."),
      ]),
    ].join("\n"),
  };
}
