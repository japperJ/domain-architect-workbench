# Domain Architect Workbench

A local-first workbench where a domain architect takes an incoming Task, right-sizes it into a Tier, and produces a proportionate Output Pack of architecture Artifacts that can be edited, revisioned, and exported.

## Language

### Work intake and right-sizing

**Task**:
An incoming piece of work described by a requester and assessed by the domain architect, from Intake through Output Pack Revisions.
_Avoid_: Job, ticket, request, issue

**Intake**:
The structured record of a Task's request details and seven Scoring Factor ratings, captured once when the Task is created.
_Avoid_: Questionnaire, form, assessment

**Raw Request**:
The original free-text ticket, email, or brief that prompted a Task.
_Avoid_: Description, prompt

**Right-sizing**:
Classifying a Task into a Tier using the Tier Scoring Model, with an optional documented Tier Override.
_Avoid_: Triage, sizing, estimation

**Scoring Factor**:
One of seven dimensions rated 0–3 in the Intake: Blast Radius, Reversibility, Data & Contract Impact, NFR, Security & Compliance Impact, Uncertainty & Novelty, Dependency & Coordination, and Investment & Strategic Impact.
_Avoid_: Question, criterion, dimension

**Tier Scoring Model**:
The rule set that converts seven Scoring Factor ratings into a total score from 0 to 21 and a Tier Recommendation.
_Avoid_: Algorithm, matrix, scorecard

**Tier Recommendation**:
The Tier derived from the Intake total score: Quick Change (0–5), Standard Change (6–12), or Major Implementation (13–21).
_Avoid_: Suggested size, auto-tier

**Tier Override**:
A domain architect's decision to use a Tier other than the Tier Recommendation, recorded with a written justification.
_Avoid_: Exception, manual tier

**Tier**:
One of the three right-sizing classifications — Quick Change, Standard Change, or Major Implementation — that determines the required Artifact Catalog. The effective Tier is the Tier Override when present, otherwise the Tier Recommendation.
_Avoid_: Size, level, category

### Output pack

**Artifact Definition**:
The config-as-code specification of one Artifact: stable key, title, catalog group, position, purpose, ordered required headings, and deterministic template.
_Avoid_: Document type, template

**Artifact Catalog**:
The ordered set of Artifact Definitions a Tier requires. Quick Change includes the eight Core Artifacts; Standard Change includes Core and Standard (17 total); Major Implementation includes Core, Standard, and Major (25 total).
_Avoid_: Output list, template set

**Output Pack**:
The complete ordered set of Artifacts produced for a Task in one Generation, stored as a Revision.
_Avoid_: Pack, report, deliverable

**Artifact**:
One Markdown document in an Output Pack, identified by its Artifact Definition key and containing required sections and optionally Mermaid diagrams.
_Avoid_: Document, file, section

**Deterministic Pack**:
An Output Pack generated solely from Artifact Definitions and the Intake, without AI Tailoring; its Artifact content depends only on its inputs.
_Avoid_: Default pack, base template

**Seed Example**:
A built-in sample request, one per Tier, that can be loaded to create a ready-made Task with an initial Output Pack.
_Avoid_: Demo data, sample task

### Export

**Export**:
A read-only rendering of a Task's latest Revision as a ZIP archive, combined Markdown document, or PDF Task Report; it creates no Revision and no Audit Trail event.
_Avoid_: Backup, download job

**Task Report**:
A self-contained, print-ready presentation of a Task and the latest Revision's Output Pack for PDF export, containing the Task's Intake, Tier and Revision metadata, Sizing, Table of Contents, and every rendered Artifact.
_Avoid_: Report, PDF document, pack printout

### Generation and history

**Generation**:
Creating a new Revision of a Task's Output Pack from its Intake and effective Tier, deterministically and optionally with AI Tailoring.
_Avoid_: Run, build, generation job

**AI Tailoring**:
Optional enrichment or rewriting of an Artifact's narrative content by an AI Provider after deterministic generation, permitted only if the Artifact's title and required headings survive Structure Validation.
_Avoid_: AI generation, AI mode

**AI Provider**:
An OpenAI-compatible Chat Completions endpoint, configured locally in Settings or through server-side environment fallback, and identified by its model name. It is either a saved OpenAI-compatible endpoint or OpenCode using the local CLI login.
_Avoid_: LLM, model, AI service

**AI Settings**:
The local, server-only provider configuration saved in the workbench: a manual OpenAI-compatible endpoint with its key, or an OpenCode model that reuses the local CLI credential. Saved AI Settings take precedence over environment variables.
_Avoid_: Preferences, account settings, credentials file

**OpenCode**:
The local OpenCode CLI whose existing OpenCode Go login can supply AI Provider requests without copying its credential into the workbench.
_Avoid_: OAuth provider, AI account

**Structure Validation**:
The check that AI-tailored Markdown keeps the Artifact's title heading and every required heading at the expected level and order.
_Avoid_: Lint, guardrail

**Fallback**:
Using the Deterministic Pack's Artifact content when AI Tailoring was requested but the AI Provider fails, times out, or returns content that fails Structure Validation.
_Avoid_: Retry, failure mode

**Revision**:
An immutable, numbered snapshot of a Task's Output Pack, created by an initial Generation, Regeneration, Artifact edit, or Restore. Revisions are never overwritten or deleted.
_Avoid_: Version, snapshot, iteration

**Revision Comparison**:
A read-only view of the cumulative net differences between a base Revision and a later target Revision of the same Task's Output Pack.
_Avoid_: Version comparison, diff view, changelog

**Regeneration**:
Creating a new Revision from the Task's current Intake and effective Tier, optionally with AI Tailoring.
_Avoid_: Re-run, refresh, regenerate

**Restore**:
Creating a new Revision by copying the Artifacts of an earlier Revision, without changing earlier Revisions, the Intake, or the effective Tier.
_Avoid_: Rollback, revert

**Audit Trail**:
The chronological record of significant Task events: creation, Tier Override, override cleared, Generation, Artifact edit, and Restore.
_Avoid_: Activity log, changelog
