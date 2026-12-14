# Domain Architect Workbench

A local-first, single-user workbench where a domain architect captures an incoming Task, right-sizes it into a Tier, and produces a proportionate Output Pack of architecture Artifacts.

The current slice ships the drafting-desk app shell with light and dark themes, SQLite persistence, the Tier Scoring Model, the full cumulative 25-Artifact Catalog across Quick Change, Standard Change, and Major Implementation, all three Seed Examples, and a Task Workspace that renders the Output Pack with GFM Markdown preview and theme-aware Mermaid diagrams. Later slices add the New Task wizard, editing and Revisions, Tier changes, AI Tailoring, and exports.

## Quick start

Requires Node.js 24 or newer (built-in `node:sqlite` is the only database driver) and npm.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. No environment variables are required: the SQLite database defaults to `data/workbench.sqlite` relative to the working directory, and the parent directory is created automatically. The SQLite schema is applied idempotently on startup.

To run the production build locally:

```bash
npm run build
npm run start
```

## Environment variables

Copy `.env.example` to `.env.local` only if you want to override defaults. Real environment files and local database files are ignored by git.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_PATH` | No | SQLite file location. Relative paths resolve from the working directory. Defaults to `data/workbench.sqlite`. |
| `AI_BASE_URL` | No | Base URL of an OpenAI-compatible Chat Completions endpoint (for example `https://api.openai.com/v1`). |
| `AI_API_KEY` | No | API key for the AI Provider. Server-side only; never sent to the browser. |
| `AI_MODEL` | No | Model name used for AI Tailoring. |

AI Tailoring becomes available only when all three `AI_*` variables are non-empty. Their configuration is read on the server at request time and never stored in SQLite. `GET /api/ai/status` exposes only availability and the configured model name.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Next.js development server. |
| `npm run build` | Create the production build. |
| `npm run start` | Serve the production build behind `next start`. |
| `npm run lint` | Run ESLint over the repository. |
| `npm run typecheck` | Run strict TypeScript checking with `tsc --noEmit`. |
| `npm test` | Run Vitest domain and application tests against temporary SQLite databases. |
| `npm run test:e2e` | Run Playwright browser tests against the production build behind `next start` in Chromium. Requires a prior `npm run build`. |
| `npm run verify` | Run lint, typecheck, Vitest, and the production build in sequence. |

The Playwright configuration starts its own server on a temporary SQLite database and needs no environment variables set externally.

## Tier Scoring Model

Every Intake rates seven Scoring Factors from 0 to 3. All seven ratings are required integers; the total score is their sum (0–21). Scoring is deterministic, rule-based, and never calls AI.

| Factor key | Scoring Factor | 0 | 1 | 2 | 3 |
| --- | --- | --- | --- | --- | --- |
| `blastRadius` | Blast Radius | One component, one team | Multiple components, one team | Multiple teams or a shared interface | Organization-wide, external partners, or customers at scale |
| `reversibility` | Reversibility | Trivial rollback (config/feature flag, no data change) | Straightforward rollback or forward-fix | Coordinated rollback across systems or teams | Irreversible or very costly to undo (data migration, public contract, legal commitment) |
| `dataContractImpact` | Data & Contract Impact | None | Additive or internal schema/API change | Breaking shared contract, event, or schema with migration | Cross-domain data ownership change or regulated/financial record |
| `nfrSecurityCompliance` | NFR, Security & Compliance Impact | No material impact | Minor performance or operability consideration | Significant availability, performance, security, or privacy requirement | Regulated or high-risk activity needing formal compliance or security sign-off |
| `uncertaintyNovelty` | Uncertainty & Novelty | Repeat of a well-understood change | Familiar work with minor unknowns | Significant unknowns or unfamiliar technology/domain | Requires discovery, research, or a prototype before design can settle |
| `dependencyCoordination` | Dependency & Coordination | None beyond the team | One internal dependency | Several teams or coordinated sequencing | Critical external/vendor dependencies or long lead times |
| `investmentStrategicImpact` | Investment & Strategic Impact | Days of effort, no strategic shift | One sprint or small initiative | Multiple sprints or a roadmap-level investment | Multi-quarter investment or strategic capability change |

Thresholds:

- **0–5 → Quick Change**
- **6–12 → Standard Change**
- **13–21 → Major Implementation**

The Tier Recommendation comes from the total score. A Tier Override must name a different Tier and include a non-empty justification; the effective Tier is the Tier Override when present, otherwise the Tier Recommendation. Selecting the Tier Recommendation clears the Tier Override.

## Artifact Catalog

The Artifact Catalog is ordered and cumulative: Quick Change produces the 8 Core Artifacts, Standard Change adds 9 Standard Artifacts (17 total), and Major Implementation adds 8 Major Artifacts (25 total). Every Output Pack lists Artifacts in catalog order, and each Artifact is Markdown with a title heading and ordered required headings.

The 25 Artifact Definitions are:

| # | Key | Title | Group |
| --- | --- | --- | --- |
| 1 | `task-brief` | Task Brief | Core |
| 2 | `sizing-rationale` | Sizing Rationale | Core |
| 3 | `impact-checklist` | Impact Checklist | Core |
| 4 | `affected-components-owners` | Affected Components & Owners | Core |
| 5 | `acceptance-criteria` | Acceptance Criteria | Core |
| 6 | `implementation-checklist` | Implementation Checklist | Core |
| 7 | `decision-note` | Lightweight Decision Note | Core |
| 8 | `review-checklist` | PR & Review Checklist | Core |
| 9 | `domain-context` | Domain Context & Glossary Deltas | Standard |
| 10 | `as-is-to-be` | As-Is / To-Be View | Standard |
| 11 | `options-tradeoffs` | Options & Trade-offs | Standard |
| 12 | `adr` | Architecture Decision Record | Standard |
| 13 | `interface-data-contracts` | Interface & Data Contract Notes | Standard |
| 14 | `nfr-checklist` | NFR Checklist | Standard |
| 15 | `risks-dependencies` | Risks & Dependencies | Standard |
| 16 | `delivery-slices` | Delivery Slices | Standard |
| 17 | `validation-plan` | Validation & Review Plan | Standard |
| 18 | `stakeholder-capability-map` | Stakeholder & Capability Map | Major |
| 19 | `context-map` | Bounded Context & Context Map | Major |
| 20 | `target-architecture` | Target Architecture | Major |
| 21 | `transition-plan` | Transition & Migration Plan | Major |
| 22 | `business-case` | Business Case & Option Appraisal | Major |
| 23 | `phased-roadmap` | Phased Roadmap | Major |
| 24 | `governance-operability-security` | Governance, Operability & Security Plan | Major |
| 25 | `outcome-review-plan` | Outcome Review Plan | Major |

`as-is-to-be`, `context-map`, and `target-architecture` include editable Mermaid diagrams. Diagram labels derive from Affected Systems & Teams when provided, with clearly generic baseline nodes otherwise; the Task Workspace preview renders Mermaid fenced blocks as theme-aware SVG diagrams and shows an inline error alongside the visible source if a diagram cannot be rendered.

Deterministic Artifacts derive only from the Intake, scores, and Tier decision. They never invent facts: missing optional Intake fields and unconfirmed details appear as explicit `To confirm:` prompts. Deterministic bodies contain no timestamps, random IDs, or other run-specific values, so the same Intake and effective Tier always produce identical Markdown.

## Seed Examples

Seed Examples are config-as-code built-in requests, one per Tier, that create a normal persisted Task with deterministic Revision 1 and `task_created` / `pack_generated` Audit Trail events. Loading a Seed Example never uses AI Tailoring, and loading the same Seed Example repeatedly creates separate Tasks.

| Key | Title | Total | Tier |
| --- | --- | --- | --- |
| `quick-change` | Add delivery-window to click-and-collect confirmation email | 2 / 21 | Quick Change |
| `standard-change` | Expose real-time stock availability to partner marketplace API | 11 / 21 | Standard Change |
| `major-implementation` | Launch usage-based subscription billing in a new region | 20 / 21 | Major Implementation |

## Data model and persistence

- **Task** — Intake fields, seven Scoring Factor ratings, total score, Tier Recommendation, optional Tier Override, effective Tier, timestamps.
- **Revision** — immutable numbered snapshot of an Output Pack with source (`generated`, `regenerated`, `edited`, `restored`), base Revision where relevant, pack Tier, AI Tailoring metadata, and ordered Artifact snapshots. Revision numbers are sequential per Task starting at 1.
- **Revision Artifact snapshot** — key, title, group, catalog position, and Markdown body stored with the Revision.
- **Audit Trail** — append-only chronological events: `task_created`, `pack_generated`, `tier_overridden`, `tier_override_cleared`, `artifact_edited`, `revision_restored`.
- **Pack/Tier mismatch** — when the latest Revision's pack Tier differs from the Task's effective Tier.

SQLite tables enforce insert-only Revisions, Revision Artifacts, and Audit Trail events. IDs are UUID strings and timestamps are ISO 8601 UTC strings.

## HTTP API

All JSON payloads are camelCase. Errors have a stable shape: `{ "code": string, "message": string, "fields"?: Record<string, string> }`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/ai/status` | AI availability and configured model name (`null` when unavailable). |
| `GET /api/examples` | List Seed Examples with key, title, Tier, and total score. |
| `POST /api/examples/:key/load` | Create a persisted Task from a Seed Example; returns 201 with Task detail. Unknown key returns 404. |
| `GET /api/tasks` | List Task summaries ordered by `updatedAt` descending. |
| `GET /api/tasks/:id` | Return Task detail with Intake, scores, effective Tier, latest Revision with Artifacts, Revision summaries, Audit Trail, and mismatch flag. |

## Architecture

Code is split into five boundaries:

```
src/
  domain/          Pure, framework-free rules and builders: Scoring Factors,
                   Tier Scoring Model, Tier Override validation, Artifact
                   Definitions and Catalog, deterministic templates, Structure
                   Validation, Deterministic Pack, Seed Examples.
  application/     Transactional use cases and ports: services, repository
                   interface, clock/ID sources, structured API errors.
  persistence/     SQLite schema, database opening/transactions, and repository
                   implementation using node:sqlite.
  app/             Next.js App Router pages, API route handlers, composition
                   root, global tokens and fonts.
  ui/              Client components and primitives: theme, header, dashboard,
                   Task Workspace, Artifact navigator, Markdown preview, and
                   the client-only Mermaid renderer.
```

Route handlers only parse/validate transport, call one application service, and map results or errors. Business rules live in the domain core or application services. Persistence sits behind the `TaskRepository` port so tests run against fresh temporary SQLite databases. No `await` happens inside a SQLite transaction, and the shared connection is cached per resolved `DATABASE_PATH`.

## Design and accessibility

The interface follows an "architect's drafting desk" direction: warm paper and deep ink in light mode, deep charcoal and warm off-white in dark mode, cobalt primary actions, and amber reserved for Tier Overrides, risks, caution, and fallback notices. Newsreader (serif display), Inter (sans), and JetBrains Mono (mono) are self-hosted through `@fontsource-variable/*`, so the app works offline without build-time font downloads. The inline head script applies the stored or system theme before first paint, avoiding a flash of the wrong theme.

## Testing

- **Vitest (`tests/domain`, `tests/application`)** covers the Tier Scoring Model boundaries and validation, Tier Override rules, the full 25-Artifact Catalog and deterministic templates, Mermaid diagram content, Structure Validation, all three Seed Examples and their loading, Task detail/list contracts, and SQLite persistence/reopen behavior against temporary database files. No internal modules are mocked.
- **Playwright (`tests/e2e`)** runs the production build behind `next start` in Chromium against a temporary SQLite database reset between tests. It covers the empty dashboard, loading each Seed Example and checking its cumulative Artifact Catalog grouping and order, Mermaid SVG rendering in light and dark themes, the inline error and visible source for broken Mermaid, reopening Tasks, theme persistence, mobile navigation, and the HTTP API.

GitHub Actions runs install, lint, typecheck, Vitest, production build, Playwright Chromium install, and Playwright tests on every push and pull request.

## License

[MIT](LICENSE)
