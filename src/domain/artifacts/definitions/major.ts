import { defineArtifact } from "../definition";
import {
  businessCaseSections,
  contextMapSections,
  governanceOperabilitySecuritySections,
  outcomeReviewPlanSections,
  phasedRoadmapSections,
  stakeholderCapabilityMapSections,
  targetArchitectureSections,
  transitionPlanSections,
} from "../templates/major";

export const MAJOR_ARTIFACT_DEFINITIONS = [
  defineArtifact({
    key: "stakeholder-capability-map",
    title: "Stakeholder & Capability Map",
    group: "major",
    position: 18,
    purpose:
      "Identify the stakeholders, teams, and capabilities affected by the Task, and what each needs to contribute or approve.",
    requiredHeadings: [
      { level: 2, text: "Stakeholders" },
      { level: 2, text: "Capability Impact" },
      { level: 2, text: "Engagement & Decisions" },
      { level: 2, text: "Open Questions" },
    ],
    includesMermaid: false,
    sections: stakeholderCapabilityMapSections,
  }),
  defineArtifact({
    key: "context-map",
    title: "Bounded Context & Context Map",
    group: "major",
    position: 19,
    purpose:
      "Map the bounded contexts involved in the Task, their relationships, ownership, and language boundaries in an editable Mermaid diagram.",
    requiredHeadings: [
      { level: 2, text: "Bounded Contexts" },
      { level: 2, text: "Context Relationships" },
      { level: 2, text: "Ownership & Language Boundaries" },
      { level: 2, text: "Open Questions" },
    ],
    includesMermaid: true,
    sections: contextMapSections,
  }),
  defineArtifact({
    key: "target-architecture",
    title: "Target Architecture",
    group: "major",
    position: 20,
    purpose:
      "Describe the target architecture for a Major Implementation with an editable Mermaid diagram, component responsibilities, and integration decisions to confirm.",
    requiredHeadings: [
      { level: 2, text: "Architecture Overview" },
      { level: 2, text: "Target Architecture Diagram" },
      { level: 2, text: "Components & Responsibilities" },
      { level: 2, text: "Integration & Data Flow" },
      { level: 2, text: "Architecture Decisions to Confirm" },
    ],
    includesMermaid: true,
    sections: targetArchitectureSections,
  }),
  defineArtifact({
    key: "transition-plan",
    title: "Transition & Migration Plan",
    group: "major",
    position: 21,
    purpose:
      "Plan the transition from the current state to the target architecture, including data migration, coexistence, cutover, and rollback.",
    requiredHeadings: [
      { level: 2, text: "Transition Scope" },
      { level: 2, text: "Migration Steps" },
      { level: 2, text: "Coexistence & Cutover" },
      { level: 2, text: "Rollback & Recovery" },
    ],
    includesMermaid: false,
    sections: transitionPlanSections,
  }),
  defineArtifact({
    key: "business-case",
    title: "Business Case & Option Appraisal",
    group: "major",
    position: 22,
    purpose:
      "Set out the problem, desired outcome, options, costs, benefits, and recommendation so decision-makers can appraise the investment.",
    requiredHeadings: [
      { level: 2, text: "Problem & Desired Outcome" },
      { level: 2, text: "Options & Appraisal" },
      { level: 2, text: "Costs, Benefits & Risks" },
      { level: 2, text: "Recommendation" },
    ],
    includesMermaid: false,
    sections: businessCaseSections,
  }),
  defineArtifact({
    key: "phased-roadmap",
    title: "Phased Roadmap",
    group: "major",
    position: 23,
    purpose:
      "Organise the work into phases with outcomes, dependencies, and decision points without inventing dates.",
    requiredHeadings: [
      { level: 2, text: "Roadmap Principles" },
      { level: 2, text: "Phases" },
      { level: 2, text: "Milestones & Decision Points" },
      { level: 2, text: "Dependencies & Resourcing" },
    ],
    includesMermaid: false,
    sections: phasedRoadmapSections,
  }),
  defineArtifact({
    key: "governance-operability-security",
    title: "Governance, Operability & Security Plan",
    group: "major",
    position: 24,
    purpose:
      "Define the governance, operability, security, privacy, and compliance controls the change must satisfy, and the evidence needed for sign-off.",
    requiredHeadings: [
      { level: 2, text: "Governance Context" },
      { level: 2, text: "Operability Plan" },
      { level: 2, text: "Security, Privacy & Compliance" },
      { level: 2, text: "Sign-off & Evidence" },
    ],
    includesMermaid: false,
    sections: governanceOperabilitySecuritySections,
  }),
  defineArtifact({
    key: "outcome-review-plan",
    title: "Outcome Review Plan",
    group: "major",
    position: 25,
    purpose:
      "Plan how the Desired Outcome will be measured and reviewed after delivery, and what happens if it is not met.",
    requiredHeadings: [
      { level: 2, text: "Desired Outcome & Success Measures" },
      { level: 2, text: "Review Cadence" },
      { level: 2, text: "Data & Evidence" },
      { level: 2, text: "Follow-up Actions" },
    ],
    includesMermaid: false,
    sections: outcomeReviewPlanSections,
  }),
] as const;
