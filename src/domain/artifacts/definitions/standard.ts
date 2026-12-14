import { defineArtifact } from "../definition";
import {
  adrSections,
  asIsToBeSections,
  deliverySlicesSections,
  domainContextSections,
  interfaceDataContractsSections,
  nfrChecklistSections,
  optionsTradeoffsSections,
  risksDependenciesSections,
  validationPlanSections,
} from "../templates/standard";

export const STANDARD_ARTIFACT_DEFINITIONS = [
  defineArtifact({
    key: "domain-context",
    title: "Domain Context & Glossary Deltas",
    group: "standard",
    position: 9,
    purpose:
      "Frame the business domain, the bounded context this change touches, and the domain language or glossary terms that are new or changing.",
    requiredHeadings: [
      { level: 2, text: "Domain Overview" },
      { level: 2, text: "Bounded Context & Ownership" },
      { level: 2, text: "Glossary Deltas" },
      { level: 2, text: "Domain Rules & Invariants" },
      { level: 2, text: "Open Domain Questions" },
    ],
    includesMermaid: false,
    sections: domainContextSections,
  }),
  defineArtifact({
    key: "as-is-to-be",
    title: "As-Is / To-Be View",
    group: "standard",
    position: 10,
    purpose:
      "Compare the current and target flows in editable Mermaid diagrams and capture the meaningful differences to confirm.",
    requiredHeadings: [
      { level: 2, text: "As-Is Flow" },
      { level: 2, text: "To-Be Flow" },
      { level: 2, text: "Key Differences" },
      { level: 2, text: "Diagram Notes" },
    ],
    includesMermaid: true,
    sections: asIsToBeSections,
  }),
  defineArtifact({
    key: "options-tradeoffs",
    title: "Options & Trade-offs",
    group: "standard",
    position: 11,
    purpose:
      "Compare the realistic options for the change, including a baseline and alternatives, against constraints and decision criteria.",
    requiredHeadings: [
      { level: 2, text: "Decision Context" },
      { level: 2, text: "Options Considered" },
      { level: 2, text: "Evaluation Criteria" },
      { level: 2, text: "Trade-offs & Recommendation" },
    ],
    includesMermaid: false,
    sections: optionsTradeoffsSections,
  }),
  defineArtifact({
    key: "adr",
    title: "Architecture Decision Record",
    group: "standard",
    position: 12,
    purpose:
      "Record the architectural decision for this Task in a durable ADR format covering status, context, decision, consequences, and alternatives.",
    requiredHeadings: [
      { level: 2, text: "Status" },
      { level: 2, text: "Context" },
      { level: 2, text: "Decision" },
      { level: 2, text: "Consequences" },
      { level: 2, text: "Alternatives Considered" },
    ],
    includesMermaid: false,
    sections: adrSections,
  }),
  defineArtifact({
    key: "interface-data-contracts",
    title: "Interface & Data Contract Notes",
    group: "standard",
    position: 13,
    purpose:
      "Describe the interfaces, events, schemas, and data ownership affected by the change, and the contract changes that need agreement.",
    requiredHeadings: [
      { level: 2, text: "Interfaces Affected" },
      { level: 2, text: "Data & Schema Changes" },
      { level: 2, text: "Contract Compatibility & Versioning" },
      { level: 2, text: "Ownership & Sign-off" },
    ],
    includesMermaid: false,
    sections: interfaceDataContractsSections,
  }),
  defineArtifact({
    key: "nfr-checklist",
    title: "NFR Checklist",
    group: "standard",
    position: 14,
    purpose:
      "Check non-functional requirements—availability, performance, security, privacy, operability, accessibility, and compliance—and identify the evidence needed.",
    requiredHeadings: [
      { level: 2, text: "NFR Context" },
      { level: 2, text: "Availability & Performance" },
      { level: 2, text: "Security, Privacy & Compliance" },
      { level: 2, text: "Operability & Observability" },
      { level: 2, text: "NFR Checklist" },
    ],
    includesMermaid: false,
    sections: nfrChecklistSections,
  }),
  defineArtifact({
    key: "risks-dependencies",
    title: "Risks & Dependencies",
    group: "standard",
    position: 15,
    purpose:
      "Surface the risks, assumptions, and dependencies that could affect delivery or operation, with owners and mitigations to confirm.",
    requiredHeadings: [
      { level: 2, text: "Risk Context" },
      { level: 2, text: "Risks" },
      { level: 2, text: "Dependencies" },
      { level: 2, text: "Assumptions & Open Questions" },
    ],
    includesMermaid: false,
    sections: risksDependenciesSections,
  }),
  defineArtifact({
    key: "delivery-slices",
    title: "Delivery Slices",
    group: "standard",
    position: 16,
    purpose:
      "Break the change into small, independently reviewable and releasable slices with clear outcomes, sequencing, and exit criteria.",
    requiredHeadings: [
      { level: 2, text: "Slicing Approach" },
      { level: 2, text: "Slice Plan" },
      { level: 2, text: "Sequencing & Dependencies" },
      { level: 2, text: "Exit Criteria" },
    ],
    includesMermaid: false,
    sections: deliverySlicesSections,
  }),
  defineArtifact({
    key: "validation-plan",
    title: "Validation & Review Plan",
    group: "standard",
    position: 17,
    purpose:
      "Define how the change will be validated—tests, reviews, approvals, and post-release checks—and who must sign off.",
    requiredHeadings: [
      { level: 2, text: "Validation Scope" },
      { level: 2, text: "Test & Evidence Plan" },
      { level: 2, text: "Review & Approval Gates" },
      { level: 2, text: "Post-Release Checks" },
    ],
    includesMermaid: false,
    sections: validationPlanSections,
  }),
] as const;
