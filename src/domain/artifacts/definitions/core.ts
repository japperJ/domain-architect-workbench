import { defineArtifact } from "../definition";
import {
  acceptanceCriteriaSections,
  affectedComponentsOwnersSections,
  decisionNoteSections,
  impactChecklistSections,
  implementationChecklistSections,
  reviewChecklistSections,
  sizingRationaleSections,
  taskBriefSections,
} from "../templates/core";

export const CORE_ARTIFACT_DEFINITIONS = [
  defineArtifact({
    key: "task-brief",
    title: "Task Brief",
    group: "core",
    position: 1,
    purpose:
      "Capture the Raw Request, Desired Outcome, context, affected systems and teams, and open questions in one place.",
    requiredHeadings: [
      { level: 2, text: "Request Summary" },
      { level: 2, text: "Desired Outcome" },
      { level: 2, text: "Context & Constraints" },
      { level: 2, text: "Affected Systems & Teams" },
      { level: 2, text: "Open Questions" },
    ],
    includesMermaid: false,
    sections: taskBriefSections,
  }),
  defineArtifact({
    key: "sizing-rationale",
    title: "Sizing Rationale",
    group: "core",
    position: 2,
    purpose:
      "Record all seven Scoring Factor ratings, the total score and threshold band, the Tier Recommendation, and any Tier Override.",
    requiredHeadings: [
      { level: 2, text: "Scoring Factors" },
      { level: 2, text: "Total & Tier Recommendation" },
      { level: 2, text: "Tier Override" },
      { level: 2, text: "Why This Tier" },
    ],
    includesMermaid: false,
    sections: sizingRationaleSections,
  }),
  defineArtifact({
    key: "impact-checklist",
    title: "Impact Checklist",
    group: "core",
    position: 3,
    purpose:
      "Give the architect a short, factual checklist of the systems, data, contracts, and non-functional areas the Task touches.",
    requiredHeadings: [
      { level: 2, text: "Scope & Blast Radius" },
      { level: 2, text: "Data & Contracts" },
      { level: 2, text: "Non-Functional Impact" },
      { level: 2, text: "Checklist" },
    ],
    includesMermaid: false,
    sections: impactChecklistSections,
  }),
  defineArtifact({
    key: "affected-components-owners",
    title: "Affected Components & Owners",
    group: "core",
    position: 4,
    purpose:
      "List the affected systems and teams, surface ownership to confirm, and note coordination needs.",
    requiredHeadings: [
      { level: 2, text: "Affected Systems & Teams" },
      { level: 2, text: "Ownership" },
      { level: 2, text: "Coordination Notes" },
    ],
    includesMermaid: false,
    sections: affectedComponentsOwnersSections,
  }),
  defineArtifact({
    key: "acceptance-criteria",
    title: "Acceptance Criteria",
    group: "core",
    position: 5,
    purpose:
      "State the goal, the checks that prove the Task is complete, what is out of scope, and how it will be verified.",
    requiredHeadings: [
      { level: 2, text: "Goal" },
      { level: 2, text: "Acceptance Criteria" },
      { level: 2, text: "Out of Scope" },
      { level: 2, text: "Verification Notes" },
    ],
    includesMermaid: false,
    sections: acceptanceCriteriaSections,
  }),
  defineArtifact({
    key: "implementation-checklist",
    title: "Implementation Checklist",
    group: "core",
    position: 6,
    purpose:
      "Lay out the implementation approach, ordered steps to confirm, rollback and recovery, and dependencies.",
    requiredHeadings: [
      { level: 2, text: "Approach" },
      { level: 2, text: "Steps" },
      { level: 2, text: "Rollback & Recovery" },
      { level: 2, text: "Dependencies" },
    ],
    includesMermaid: false,
    sections: implementationChecklistSections,
  }),
  defineArtifact({
    key: "decision-note",
    title: "Lightweight Decision Note",
    group: "core",
    position: 7,
    purpose:
      "Record the decision to proceed, its context and rationale, and the alternatives and consequences to confirm.",
    requiredHeadings: [
      { level: 2, text: "Decision" },
      { level: 2, text: "Context" },
      { level: 2, text: "Rationale" },
      { level: 2, text: "Alternatives Considered" },
      { level: 2, text: "Consequences" },
    ],
    includesMermaid: false,
    sections: decisionNoteSections,
  }),
  defineArtifact({
    key: "review-checklist",
    title: "PR & Review Checklist",
    group: "core",
    position: 8,
    purpose:
      "Give reviewers a focused checklist for scope, quality and safety, and sign-off.",
    requiredHeadings: [
      { level: 2, text: "Scope Review" },
      { level: 2, text: "Quality & Safety Checks" },
      { level: 2, text: "Review Sign-off" },
    ],
    includesMermaid: false,
    sections: reviewChecklistSections,
  }),
] as const;
