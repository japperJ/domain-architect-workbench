# Domain Architect Workbench

A local-first, single-user **software architecture workbench** and **technical design document generator** for domain architects, solution architects, and enterprise architects. It captures an incoming Task, right-sizes it into a Tier with the Tier Scoring Model, and produces a proportionate Output Pack of architecture Artifacts — Markdown design documents, checklists, decision records, and Mermaid diagrams.

In practice, that is a repeatable path from a change request or project intake to the architecture documentation a change actually needs: Task Brief, Sizing Rationale, Impact Checklist, Acceptance Criteria, Architecture Decision Record (ADR), Target Architecture, Bounded Context & Context Map, migration and roadmap plans, review checklists, and more — exported as Markdown, ZIP, or a print-ready PDF Task Report.

It is a lightweight, open-source alternative to heavyweight enterprise architecture (EA) tools for architects and tech leads who want right-sized design docs locally, with no required account, external database, cloud service, or AI provider.

Domain Architect Workbench turns a structured Intake into a complete Markdown Output Pack:

- Seven Scoring Factors produce a deterministic total score and Tier Recommendation; an optional Tier Override with a written justification can change the effective Tier.
- **Quick Change** produces 8 Core Artifacts, **Standard Change** produces 17 Artifacts (Core + Standard), and **Major Implementation** produces 25 Artifacts (Core + Standard + Major).
- Every Artifact is editable Markdown with live preview and rendered Mermaid diagrams. Every Generation, edit, Regeneration, and Restore creates a new immutable Revision.
- Optional AI Tailoring enriches narrative content when an AI Provider is configured in **Settings** — either the local **OpenCode** CLI login or an OpenAI-compatible endpoint — with `AI_*` environment variables as a fallback. Deterministic structure, scoring, and Tier decisions remain untouched. Failed or structurally invalid AI responses fall back to deterministic content with visible notices.
- Tasks and Revisions persist in local SQLite. The latest Revision exports as a ZIP archive (Markdown Artifacts plus a manifest), as one combined Markdown document, or as a read-only print-ready **Task Report** saved to PDF with the browser's print dialog.
- The interface follows an "architect's drafting desk" visual direction with light and dark themes, keyboard-accessible workflows, and responsive layouts.

The project is stack-light by design: one Next.js (App Router) application in strict TypeScript, Node's built-in `node:sqlite` for storage, no account, no external database, and no required environment variables.

## Quick start

### Requirements

- **Node.js 24 or newer** (developed locally on Node 26, CI runs Node 24). Built-in `node:sqlite` is the only database driver; no native database dependencies, ORM, or external database server is needed.
- **npm** (the repository includes `package-lock.json`).

### Run locally

```bash
npm ci
npm run dev
```

Open <http://localhost:3000>.

That is the whole setup. No account, external database, or environment variable is required. On first use the app lazily opens `data/workbench.sqlite` relative to the working directory, creates the directory and SQLite file automatically, and applies the idempotent schema. `npm ci` performs a clean install from `package-lock.json`, matching CI; use `npm install` if you are intentionally changing dependencies.

### Production build locally

```bash
npm run build
npm run start
```

`npm run build` needs no environment variables and does not open the database; the database and AI configuration are resolved lazily per request. `npm run start` serves the production build at <http://localhost:3000>.

## Environment variables

All environment variables are optional. Copy `.env.example` to `.env.local` (loaded by Next.js and ignored by git) or export variables in your shell.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_PATH` | No | `data/workbench.sqlite` (relative to the working directory) | SQLite database file location. Relative paths resolve from the working directory; the parent directory is created automatically. Changing it requires an app restart. |
| `AI_BASE_URL` | No | unset | Fallback base URL of an OpenAI-compatible Chat Completions endpoint, for example `https://api.openai.com/v1`. Used only when no saved AI settings exist. Trailing slashes are stripped. |
| `AI_API_KEY` | No | unset | Fallback API key sent to the AI Provider as a Bearer token. Used only when no saved AI settings exist. |
| `AI_MODEL` | No | unset | Fallback model name sent to the AI Provider and shown in the UI and Revision metadata. Used only when no saved AI settings exist. |

### AI Tailoring configuration

AI is configured in the in-app **Settings** page at `/settings`. Saved settings are local to this machine and take precedence over environment variables; the `AI_*` variables are a fallback used only when no saved settings record exists. If neither a saved provider nor a complete fallback is available, AI Tailoring is unavailable. Settings changes take effect on the next request — no restart is needed. `DATABASE_PATH` remains environment-only.

#### Provider choices

| Provider | Stored locally | Credential source | Endpoint |
| --- | --- | --- | --- |
| **OpenCode (local login)** | Provider and model only | The existing local OpenCode CLI login, resolved at request time | Fixed `https://opencode.ai/inference/go/openai/v1` |
| **OpenAI-compatible endpoint** | Provider, base URL, model, and API key | The API key saved in this app | The saved base URL |

For OpenCode, sign in once with the local CLI:

```bash
opencode auth login          # choose OpenCode Go
opencode auth list           # confirm the OpenCode Go credential exists
opencode models              # optional: see OpenCode Go model ids
```

The app runs `opencode auth export opencode-go` on the server, selects the active key-type credential, and discards the raw output. The credential is **never** copied into SQLite, logs, errors, API responses, or the browser. OpenCode requests include a stable per-generation `x-opencode-session` header and use the model id saved in Settings (for example `kimi-k3`). If the CLI is missing, logged out, or cannot be read, AI is unavailable with safe log-in guidance; AI never falls through to an unrelated environment key while OpenCode settings are saved. You may save an OpenCode model before logging in.

For an OpenAI-compatible endpoint, enter the base URL, model, and API key in Settings. The key is:

- stored server-side in the local SQLite `app_settings` table,
- never prefilled or returned to the browser after saving (`GET /api/ai/settings` exposes only `hasApiKey`),
- kept when you edit the endpoint/model and leave the API key field blank, and
- discarded when you switch to OpenCode or clear saved settings.

Clear saved settings from `/settings` to return to the environment fallback; if the fallback is incomplete, AI becomes unavailable.

#### Server-only behavior and status

- Saved AI settings and the `AI_*` variables are **server-only**. Do not prefix variables with `NEXT_PUBLIC_`.
- `GET /api/ai/status` still exposes only `{ "available": boolean, "model": string | null }`; the API key and base URL are never returned. The browser uses this endpoint to update the AI availability pill and the AI Tailoring checkboxes after settings change.
- `GET /api/ai/settings` returns safe state only: provider, source (`settings`, `environment`, or `none`), availability, model, the editable manual base URL, `hasApiKey`, whether saved settings override env, OpenCode CLI connection state, and whether each `AI_*` variable is set. It never returns a key.
- `GET /api/ai/opencode` returns `{ cliAvailable, connected, label, models }` for the Settings form, with safe fallback model suggestions when the CLI is unavailable. It never returns the credential.
- In application code, AI environment variables are read only in `src/ai/config.ts`; OpenCode CLI resolution is confined to `src/ai/opencode.ts`; and the API key is sent to the AI Provider only by `src/ai/openai-client.ts`.
- `.env.example` contains documented, non-secret placeholder values. Real environment files (`.env`, `.env.*`, except `.env.example`), SQLite files (`*.sqlite`, `*.sqlite-*`, `*.db`, `*.db-*`), and the local `data/` directory are ignored by git.

`DATABASE_PATH` is also read lazily on the server. Multiple database paths can be used in the same process; the app caches one SQLite connection per resolved path. Chat Completions calls, including OpenCode requests, go to the configured provider only; the app does not contact other services.

## npm scripts

| Script | Command | What it does |
| --- | --- | --- |
| `npm run dev` | `next dev` | Start the Next.js development server at <http://localhost:3000>. |
| `npm run build` | `next build` | Create the production build in `.next/`. No environment variables or database are needed. |
| `npm run start` | `next start` | Serve the production build. Run `npm run build` first. |
| `npm run lint` | `eslint .` | Run ESLint with the Next.js core-web-vitals and TypeScript rules. |
| `npm run typecheck` | `tsc --noEmit` | Run strict TypeScript checking. |
| `npm test` | `vitest run` | Run the Vitest domain, application, and UI-helper suites. Uses fresh temporary SQLite files and a local fake OpenAI-compatible HTTP server; no internal mocks, no external network. |
| `npm run test:e2e` | `playwright test` | Run the Playwright browser acceptance suite in Chromium against the production build behind `next start`. Requires a prior `npm run build` and an installed Playwright Chromium browser. |
| `npm run verify` | `npm run lint && npm run typecheck && npm run test && npm run build` | Run every CI gate except the Playwright browser tests. |

### Reproducing CI locally

The GitHub Actions workflow runs the commands below in order. The equivalent local sequence is:

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install --with-deps chromium   # first-time browser install
npm run test:e2e
```

`npm run verify` is shorthand for the lint, typecheck, Vitest, and build steps:

```bash
npm ci
npm run verify
npx playwright install chromium               # or --with-deps on Debian/Ubuntu
npm run test:e2e
```

`npx playwright install --with-deps chromium` also installs operating-system libraries and may require administrator privileges on a workstation; `npx playwright install chromium` installs only the browser when the system libraries are already present. `npm run test:e2e` expects the production build to exist already — it does not rebuild the app. No external environment variables or AI credentials are needed for the browser suite.

## Using the app

- **Header** — every page shows the wordmark link, an AI availability pill (configured model name, or "AI unavailable"), a light/dark theme toggle, and a keyboard-accessible **Settings** link. The first visit follows `prefers-color-scheme`; the toggle persists the choice in `localStorage` under `daw-theme` and applies it before first paint. Leaving a Task Workspace with unsaved Artifact edits through the header still shows the discard confirmation.
- **Settings** (`/settings`) — choose **OpenCode (local login)** or an **OpenAI-compatible endpoint**, inspect current AI source/status and OpenCode CLI connection state, save or clear settings, and review the read-only environment fallback (`AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` set/not set, and the `DATABASE_PATH` value). API keys are masked and never prefilled; success/error notices use the live region. Saving updates the header AI pill and AI availability in the wizard and Regenerate dialog without a reload.
- **Dashboard** (`/`) — lists Tasks newest-updated first with title, effective Tier, Tier Override indicator, latest Revision number, and last-updated time. It offers **New Task**, a **Load example** menu with the three Seed Examples, and an empty state when no Tasks exist.
- **New Task** (`/tasks/new`) — a three-step wizard: **Intake** (required Title and Raw Request; optional Desired Outcome, Requester, Affected Systems & Teams list, and Known Constraints), **Right-size** (all seven Scoring Factors, each with its 0–3 anchors, a live total out of 21, Tier Recommendation, and optional Tier Override), and **Review & generate** (Task summary, effective Tier, Artifact Catalog preview, optional AI Tailoring checkbox shown only when AI is available and unchecked by default, and Create Task). Server validation errors appear inline; a failed creation leaves no partial Task.
- **Task Workspace** (`/tasks/:id`) — header with the Task title, effective Tier badge, override indicator, AI status, **Regenerate**, and **Export** menu (ZIP, combined Markdown, Print / Save as PDF Task Report). Persistent banners surface a pack/Tier mismatch and AI Tailoring Fallback on the current Revision.
  - **Overview** — Task details, a scoring breakdown for all seven Scoring Factors, a **Change tier** dialog, and the chronological Audit Trail.
  - **Output Pack** — an Artifact navigator grouped by Core, Standard, and Major in catalog order, plus the selected Artifact's preview (GFM headings, lists, task lists, tables, and Mermaid diagrams) or Markdown editor with live preview. Saving appends a new Revision; Discard returns the editor to the displayed Revision's content; Copy Markdown copies the displayed Artifact. Unsaved edits trigger a warning before switching Artifacts or views, regenerating, restoring, or leaving the page. Viewing an earlier Revision is read-only and offers Restore and Back to current.
  - **Revisions** — every Revision newest-first with number, source, timestamp, pack Tier, base Revision where relevant, AI Tailoring metadata, and Compare, View, and Restore actions. Compare is disabled when the Task has only one Revision. Restore asks for confirmation and explains that a new Revision will be created. **Revision Comparison** opens inside the Revisions tab between any older base Revision and later target Revision: Revision 1 opens Revision 1 → latest, later Revisions open previous → selected, and **All changes** returns to Revision 1 → latest. It shows the cumulative net difference with Revision context, pack Tier before → after, changed/added/removed Artifact counts, expanded Artifacts with metadata changes and a unified line-level diff of raw Markdown, and collapsed unchanged Artifacts; Revisions with identical Output Packs show "No changes to the Output Pack." It is review-only, creates no Revision or Audit Trail event, and discards its transient selection when leaving the tab or creating a new Revision.
- **Dialogs** (Change tier, Regenerate, Restore, discard confirmation) trap focus, close on Escape, and return focus to their trigger. Notices use an `aria-live` region.

## Tier Scoring Model

Every Intake rates seven Scoring Factors. Each rating must be an integer from 0 to 3; all seven are required, and missing, non-integer, or out-of-range values are rejected. The total score is their sum (0–21). Scoring is deterministic, rule-based, and never calls AI.

### Scoring Factors and anchors

| Factor key | Scoring Factor | 0 | 1 | 2 | 3 |
| --- | --- | --- | --- | --- | --- |
| `blastRadius` | Blast Radius | One component, one team | Multiple components, one team | Multiple teams or a shared interface | Organization-wide, external partners, or customers at scale |
| `reversibility` | Reversibility | Trivial rollback (config/feature flag, no data change) | Straightforward rollback or forward-fix | Coordinated rollback across systems or teams | Irreversible or very costly to undo (data migration, public contract, legal commitment) |
| `dataContractImpact` | Data & Contract Impact | None | Additive or internal schema/API change | Breaking shared contract, event, or schema with migration | Cross-domain data ownership change or regulated/financial record |
| `nfrSecurityCompliance` | NFR, Security & Compliance Impact | No material impact | Minor performance or operability consideration | Significant availability, performance, security, or privacy requirement | Regulated or high-risk activity needing formal compliance or security sign-off |
| `uncertaintyNovelty` | Uncertainty & Novelty | Repeat of a well-understood change | Familiar work with minor unknowns | Significant unknowns or unfamiliar technology/domain | Requires discovery, research, or a prototype before design can settle |
| `dependencyCoordination` | Dependency & Coordination | None beyond the team | One internal dependency | Several teams or coordinated sequencing | Critical external/vendor dependencies or long lead times |
| `investmentStrategicImpact` | Investment & Strategic Impact | Days of effort, no strategic shift | One sprint or small initiative | Multiple sprints or a roadmap-level investment | Multi-quarter investment or strategic capability change |

### Tier thresholds

| Total score | Tier Recommendation | Tier slug |
| --- | --- | --- |
| 0–5 | Quick Change | `quick-change` |
| 6–12 | Standard Change | `standard-change` |
| 13–21 | Major Implementation | `major-implementation` |

Boundary scores map as follows: 5 → Quick Change, 6 → Standard Change, 12 → Standard Change, 13 → Major Implementation, and 21 → Major Implementation. Scoring logic lives in `src/domain/scoring.ts` and never reads AI output.

### Tier Override and effective Tier

- The **Tier Recommendation** comes only from the total score.
- A **Tier Override** must select a Tier **different** from the Tier Recommendation and include a justification that is non-empty after trimming whitespace. Missing or whitespace-only justification is rejected with a field error (`override.justification` on creation, `justification` on later Tier changes).
- The **effective Tier** is the Tier Override when present; otherwise it is the Tier Recommendation. The justification is stored trimmed, together with the Tier and a `decidedAt` timestamp.
- Selecting the Tier Recommendation as the effective Tier **clears** any Tier Override, returning the Task to rule-based right-sizing. Re-sending the current override state, or selecting the recommendation when no override exists, is a no-op.
- Changing the effective Tier after creation updates `updatedAt` and appends `tier_overridden` or `tier_override_cleared` to the Audit Trail, but creates **no** Revision and leaves the current Output Pack untouched. The Task Workspace shows a pack/Tier mismatch until the Architect regenerates.
- A creation-time Tier Override is captured in the `task_created` Audit Trail event; post-creation overrides use `tier_overridden`.

## Artifact Catalog

The Artifact Catalog is ordered and cumulative. **Quick Change** produces the 8 Core Artifacts; **Standard Change** produces Core + Standard (17 Artifacts); **Major Implementation** produces Core + Standard + Major (25 Artifacts). Every Output Pack lists Artifacts in exactly this order.

| # | Key | Title | Group | Included from |
| --- | --- | --- | --- | --- |
| 1 | `task-brief` | Task Brief | Core | Quick Change |
| 2 | `sizing-rationale` | Sizing Rationale | Core | Quick Change |
| 3 | `impact-checklist` | Impact Checklist | Core | Quick Change |
| 4 | `affected-components-owners` | Affected Components & Owners | Core | Quick Change |
| 5 | `acceptance-criteria` | Acceptance Criteria | Core | Quick Change |
| 6 | `implementation-checklist` | Implementation Checklist | Core | Quick Change |
| 7 | `decision-note` | Lightweight Decision Note | Core | Quick Change |
| 8 | `review-checklist` | PR & Review Checklist | Core | Quick Change |
| 9 | `domain-context` | Domain Context & Glossary Deltas | Standard | Standard Change |
| 10 | `as-is-to-be` | As-Is / To-Be View | Standard | Standard Change |
| 11 | `options-tradeoffs` | Options & Trade-offs | Standard | Standard Change |
| 12 | `adr` | Architecture Decision Record | Standard | Standard Change |
| 13 | `interface-data-contracts` | Interface & Data Contract Notes | Standard | Standard Change |
| 14 | `nfr-checklist` | NFR Checklist | Standard | Standard Change |
| 15 | `risks-dependencies` | Risks & Dependencies | Standard | Standard Change |
| 16 | `delivery-slices` | Delivery Slices | Standard | Standard Change |
| 17 | `validation-plan` | Validation & Review Plan | Standard | Standard Change |
| 18 | `stakeholder-capability-map` | Stakeholder & Capability Map | Major | Major Implementation |
| 19 | `context-map` | Bounded Context & Context Map | Major | Major Implementation |
| 20 | `target-architecture` | Target Architecture | Major | Major Implementation |
| 21 | `transition-plan` | Transition & Migration Plan | Major | Major Implementation |
| 22 | `business-case` | Business Case & Option Appraisal | Major | Major Implementation |
| 23 | `phased-roadmap` | Phased Roadmap | Major | Major Implementation |
| 24 | `governance-operability-security` | Governance, Operability & Security Plan | Major | Major Implementation |
| 25 | `outcome-review-plan` | Outcome Review Plan | Major | Major Implementation |

- Group slugs used in APIs and exports are `core`, `standard`, and `major` (display labels Core, Standard, Major).
- The 25 Artifact Definitions are config-as-code in `src/domain/artifacts/definitions/{core,standard,major}.ts`. Each defines its key, title, group, catalog position, purpose, ordered required headings, deterministic template, and whether it includes a Mermaid diagram. There is no in-app catalog editor in v1.
- Every Revision stores its own copy of each Artifact's key, title, group, catalog position, and Markdown body, so earlier Revisions render consistently even if Artifact Definitions change later.

### Deterministic generation

A **Deterministic Pack** is built solely from the Artifact Definitions and the Intake:

- `buildDeterministicPack` assembles every Artifact for the effective Tier in catalog order. Each Artifact starts with its `# <Title>` heading followed by its required headings at the defined level and in order.
- Artifacts derive only from Intake fields, Scoring Factor ratings, the total score, the Tier Recommendation, any Tier Override, and the effective Tier. They never invent facts: missing optional Intake fields and unconfirmed specifics appear as explicit `To confirm:` prompts and questions.
- Deterministic Artifact bodies contain no generation timestamps, random IDs, Revision numbers, or other run-specific values. The same Intake and effective Tier always produce byte-identical Deterministic Pack Markdown.
- The **Sizing Rationale** Artifact lists all seven Scoring Factor ratings with their anchor labels, the total out of 21, the threshold band, the Tier Recommendation, the effective Tier, any Tier Override with its justification (or "No Tier Override"), and a note that scoring is deterministic and never uses AI.
- Deterministic generation works offline and never requires an AI Provider.

### Mermaid diagrams

Three Artifacts include editable Mermaid diagrams:

- `as-is-to-be` (**As-Is / To-Be View**) includes flowcharts comparing current and target flows.
- `context-map` (**Bounded Context & Context Map**) includes a bounded-context/relationship diagram.
- `target-architecture` (**Target Architecture**) includes an architecture flowchart.

Diagram labels derive from Affected Systems & Teams when provided (sanitized for Mermaid syntax and truncated to keep diagrams readable), with clearly generic baseline nodes and `To confirm` notes otherwise. The diagrams are illustrative starting points meant to be edited by the architect. The Task Workspace preview renders Mermaid fenced blocks as theme-aware SVG diagrams; if a diagram cannot be rendered, an inline error appears alongside the diagram source so the Markdown remains editable and readable.

## Seed Examples

Three Seed Examples ship as config-as-code, one per Tier. Loading one creates a normal, persisted Task with its deterministic Revision 1 (`generated`) plus `task_created` and `pack_generated` Audit Trail events. Seed Examples never use AI Tailoring on load, and loading the same Seed Example repeatedly creates separate Tasks.

| Key | Title | Factor ratings (`blastRadius`, `reversibility`, `dataContractImpact`, `nfrSecurityCompliance`, `uncertaintyNovelty`, `dependencyCoordination`, `investmentStrategicImpact`) | Total | Tier |
| --- | --- | --- | --- | --- |
| `quick-change` | Add delivery-window to click-and-collect confirmation email | 0, 0, 1, 0, 0, 1, 0 | 2 / 21 | Quick Change |
| `standard-change` | Expose real-time stock availability to partner marketplace API | 2, 1, 2, 2, 1, 2, 1 | 11 / 21 | Standard Change |
| `major-implementation` | Launch usage-based subscription billing in a new region | 3, 3, 3, 3, 2, 3, 3 | 20 / 21 | Major Implementation |

Load them from the dashboard's **Load example** menu or `POST /api/examples/:key/load`.

## AI Tailoring

AI Tailoring is optional enrichment of narrative Artifact content. It never replaces deterministic structure or affects scoring, Tier decisions, or Artifact Catalog membership.

### Availability and configuration

- AI Tailoring is available when the saved provider in [Settings](#ai-tailoring-configuration) resolves successfully, or — when no settings are saved — when `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL` are all non-empty on the server (see [Environment variables](#environment-variables)). Configuration is read at request time and is never exposed to the browser; a saved manual API key is stored only in the local SQLite `app_settings` table, and an OpenCode credential stays in the local CLI login.
- `GET /api/ai/status` returns `{ available, model }`; the model is `null` when unavailable. It never returns a key or base URL.
- Requesting AI Tailoring through the API (`aiTailoring: true` on Task creation or Regeneration) while AI is unavailable fails with **409 `AI_UNAVAILABLE`** before any Task, Revision, Artifact, or Audit Trail row is written. Request-body validation runs first, so malformed input returns 400 even when AI is unavailable.
- The UI hides the AI Tailoring checkbox when AI is unavailable, so the 409 guard protects direct API callers. With no configured provider the header shows "AI unavailable", Task creation and Regeneration use deterministic packs, and no model is displayed.

### AI Provider request

When AI Tailoring is requested and available:

- The complete Deterministic Pack is built first. Each Artifact is then tailored sequentially in catalog order with one provider call per Artifact.
- The client sends `POST <configured base URL without trailing slash>/chat/completions` with `Authorization: Bearer <API key>`, `Content-Type: application/json`, and the configured model in the request body as `{ "model": MODEL, "messages": [ { "role": "system", ... }, { "role": "user", ... } ] }`. For OpenCode, the base URL is the fixed `https://opencode.ai/inference/go/openai/v1`, the key comes from the local CLI login for that request, and every call in one Generation/Regeneration carries the same `x-opencode-session: ses_<uuid>` header. For a manual endpoint, the base URL/key/model come from saved settings or the environment fallback.
- Each request includes the Task summary, Intake scores and Tier decision, the Artifact's key, title, purpose, and required headings, and the Artifact's deterministic Markdown. Instructions require enriching narrative content only; keeping the title heading and every required heading at the same level and in the same order; not adding, removing, or reordering top-level sections (extra subheadings inside a required section are allowed); not inventing facts (unknowns stay explicit `To confirm:` prompts); and returning Markdown only, without an outer code fence.
- The client reads the assistant text from the first choice's `message.content`. Each Artifact call has a **30-second timeout** and is attempted **once**; there are no retries.
- A network error, timeout, non-2xx status, malformed JSON response, missing assistant content, or empty content raises a structured, credential-free error (messages never include the API key, base URL, or raw provider response) and causes Fallback for that Artifact.

### Structure Validation

For each AI response the workbench runs **Structure Validation** against the Artifact Definition:

1. Outer whitespace is trimmed; empty content is rejected.
2. The Artifact's title heading `# <Title>` must be the first non-empty line.
3. Top-level sections (H2 headings, and any H1 other than the title) must be exactly the required headings at their defined levels in their defined order (currently all required headings are level 2): missing, reordered, wrong-level, duplicated, and extra top-level headings are rejected. Heading-like lines inside fenced code blocks are ignored.
4. Each required section must contain non-empty narrative or content (fenced code blocks count); an emptied section or one containing only blank lines and subheadings is rejected.
5. Extra subheadings (H3/H4 and deeper) inside a required section are allowed; extra subheadings outside a required section are rejected.

If validation passes, only the Artifact's Markdown is replaced; its key, title, group, position, and required structure come from the Deterministic Pack. If validation fails, the Artifact falls back to its deterministic Markdown.

### Fallback and outcomes

AI Tailoring is applied per Artifact and never blocks Task creation or Regeneration. If a call fails or fails Structure Validation, that Artifact keeps its deterministic Markdown and is recorded as fallen back; every other Artifact is still tailored independently.

Every Revision carries AI Tailoring metadata:

| Field | Meaning |
| --- | --- |
| `requested` | Whether AI Tailoring was requested for this Revision. |
| `outcome` | `not_requested`, `applied`, `partial_fallback`, or `fallback`. |
| `model` | The configured model name (saved settings or environment fallback) when AI Tailoring was requested; `null` when not requested. |
| `tailoredKeys` | Keys of Artifacts whose AI content passed Structure Validation, in catalog order. |
| `fallenBackKeys` | Keys of Artifacts that fell back to deterministic content, in catalog order. |
| `message` | A short human-readable summary such as `"15 of 17 Artifacts tailored; 2 fell back to deterministic content."`, or `null` when not requested. |

| Outcome | When it occurs | UI label |
| --- | --- | --- |
| `not_requested` | AI Tailoring was not requested (including every Seed Example load and deterministic Generation/Regeneration). | Not requested |
| `applied` | Every Artifact in the Output Pack was tailored successfully. | Applied |
| `partial_fallback` | At least one Artifact was tailored and at least one fell back. | Partially tailored with Fallback |
| `fallback` | AI Tailoring was requested but every Artifact fell back; the configured model is still recorded. | Fallback to Deterministic Pack |

### Metadata on Revisions and UI behavior

- **Initial Generation and Regeneration without AI** produce metadata with `outcome: "not_requested"`, `model: null`, and empty key lists.
- **Artifact edit** creates an `edited` Revision that inherits the base Revision's AI Tailoring metadata verbatim.
- **Restore** copies the source Revision's AI Tailoring metadata (and pack Tier) verbatim.
- The **Revisions** list always shows outcome, model, tailored keys, and fallen-back keys for each Revision.
- The Task Workspace shows a persistent amber fallback notice when the latest Revision's outcome is `partial_fallback` or `fallback`, explaining which Artifacts fell back and that the complete Deterministic Pack is intact.
- The **Review & generate** step of the New Task wizard and the **Regenerate** dialog show an AI Tailoring checkbox only when AI is available; it is unchecked by default, so AI use is chosen per Generation. A failed AI call never invalidates the Task or Revision — the pack is saved with Fallback and a visible notice.
- AI Tailoring never changes scoring, Tier Recommendation, Tier Override, effective Tier, Artifact keys or titles, catalog groups or order, Artifact membership, or export format.

## Revisions, editing, Regeneration, and Restore

- **Initial creation** validates the Intake and optional Tier Override, computes scoring and the effective Tier, builds the Deterministic Pack, optionally applies AI Tailoring, and then atomically persists the Task, Revision 1 (`generated`, pack Tier = effective Tier), and the `task_created` and `pack_generated` Audit Trail events. A Task is never created without Revision 1. The Intake is immutable after Task creation in v1.
- **Regeneration** rebuilds the full Output Pack for the Task's current Intake and effective Tier, optionally applies AI Tailoring, and appends the next Revision with source `regenerated` and a `pack_generated` Audit Trail event. Earlier Revisions, the Intake, and the effective Tier are never modified. Regenerating after a Tier change produces a pack for the new effective Tier and clears the pack/Tier mismatch. Because a concurrent Tier change can arrive while AI Tailoring is in flight, Regeneration verifies inside its write transaction that the Task snapshot still matches the Pack it built; if not, it never writes the stale Pack and re-runs for the new effective Tier (bounded retries, then 409 `TASK_CHANGED`).
- **Artifact edit** applies only to the latest Revision. Saving replaces one Artifact's Markdown, copies every other Artifact unchanged, and appends the next Revision with source `edited` and `baseRevisionNumber` set to the previous latest Revision. Saved Markdown must be non-empty after trimming and is stored trimmed; manual edits are free-form and are not subject to Structure Validation. The base Revision's pack Tier and AI Tailoring metadata are inherited. Records `artifact_edited`. Unsaved editor state is client-only; Discard and abandoning an edit create no Revision.
- **Restore** accepts an earlier Revision (never the latest — restoring the latest returns 409 `REVISION_IS_CURRENT`) and appends a new Revision with source `restored` and `baseRevisionNumber` set to the source Revision. It copies the source Revision's full set of Artifacts, pack Tier, and AI Tailoring metadata. It leaves earlier Revisions, the Task's Intake, scoring, Tier Override, and effective Tier unchanged, and records `revision_restored`.
- **Revision numbers** are sequential per Task starting at 1 with no gaps; a Task's current Revision is always its highest number. Revisions are immutable: no overwrites or deletes are exposed or allowed (SQLite triggers reject `UPDATE` and `DELETE` on Revisions, Revision Artifacts, and Audit Trail events).
- **Revision Comparison** is a derived, read-only view over two existing immutable Revisions of the same Task, computed on demand without new persistence, an HTTP endpoint, a Revision, or an Audit Trail event. Artifacts are matched by key: present Artifacts follow target Output Pack order, removed Artifacts follow base Output Pack order, and unchanged Artifacts follow in target Output Pack order. Markdown is compared exactly (no trimming or normalisation) with unified line-level context and no word-level highlighting. The comparison counts pack Tier changes, added/removed Artifacts, title/group/position changes, and Markdown changes as differences; Revision source, timestamp, base Revision, and AI Tailoring metadata are context only. It offers no editing, Restore, Regeneration, Change tier, copy, or comparison export actions, and any new latest Revision closes it.
- **Pack/Tier mismatch** exists when the latest Revision's pack Tier differs from the Task's effective Tier. It is surfaced in the Task Workspace, returned as `packTierMismatch` in Task detail, and recorded in exports, but does not block viewing, editing, copying, or exporting. Regenerate (or Restore a matching earlier Revision) reconciles it.
- **Unsaved changes**: the Task Workspace warns before switching Artifacts, switching views, regenerating, restoring, or leaving the page while the editor holds unsaved changes.

### Audit Trail

Audit Trail events are append-only and listed chronologically (oldest first). Each event records an id, Task, type, ISO 8601 UTC timestamp, optional Revision number, and details:

| Event type | Recorded when | Details |
| --- | --- | --- |
| `task_created` | Task creation | `revisionNumber`, `effectiveTier`, `tierRecommendation`, `totalScore`, `override` (Tier and justification, or `null`; creation-time overrides live only here) |
| `pack_generated` | Initial Generation and Regeneration | `revisionNumber`, `packTier`, `source` (`generated` or `regenerated`), `aiOutcome` |
| `tier_overridden` | Post-creation Tier Override set or changed | `fromTier`, `toTier`, `justification` |
| `tier_override_cleared` | Override cleared by selecting the Tier Recommendation | `fromTier`, `toTier` |
| `artifact_edited` | Artifact edit saved | `artifactKey`, `baseRevisionNumber`, `revisionNumber` |
| `revision_restored` | Earlier Revision restored | `sourceRevisionNumber`, `revisionNumber`, `packTier` |

Viewing Tasks or Revisions, copying Markdown, exporting, and no-op Tier changes create no Audit Trail events.

## Export formats

Exports always target the Task's **latest (current) Revision**, even if the Task Workspace is currently displaying an earlier Revision. Exports are read-only: they create no Revision, add no Audit Trail event, and do not change `updatedAt`. Export metadata always distinguishes the Task's current **effective Tier** from the Revision's **pack Tier**, so a mismatched export is self-describing.

The latest Revision can be exported as a ZIP archive, as one combined Markdown document, or opened as a read-only **Task Report** for browser Save as PDF ([details](#task-report-browser-save-as-pdf)).

### File names and slugs

- **Task slug**: the title lowercased, with runs of non-alphanumeric characters replaced by single hyphens, leading and trailing hyphens trimmed, truncated to 48 characters with any trailing hyphen exposed by truncation removed, and falling back to `task` when no alphanumeric characters remain.
- **Tier slugs**: `quick-change`, `standard-change`, `major-implementation`.
- **Export file names**: `<task-slug>-<tier-slug>-r<revision-number>.zip` and `<task-slug>-<tier-slug>-r<revision-number>.md`. The **Task Report** uses the same base filename as its browser document title, so the browser's Save as PDF default filename is `<task-slug>-<tier-slug>-r<revision-number>.pdf`. The Tier slug and Revision number always come from the **exported Revision** (its pack Tier), never from the Task's effective Tier.

Examples: `add-delivery-window-to-click-and-collect-confirm-quick-change-r1.zip`, `launch-billing-major-implementation-r12.md`, and the Task Report PDF default `add-delivery-window-to-click-and-collect-confirm-quick-change-r1.pdf`.

### ZIP archive

`GET /api/tasks/:id/export?format=zip` downloads `<task-slug>-<tier-slug>-r<N>.zip` with `Content-Type: application/zip`. Inside the archive:

- One Markdown file per Artifact in catalog order, named `NN-<artifact-key>.md` using the Artifact's catalog position padded to two digits (for example `01-task-brief.md`, `10-as-is-to-be.md`, `25-outcome-review-plan.md`). Each file contains the Revision's stored Artifact Markdown byte-for-byte.
- `manifest.json` at the archive root, written after the Artifact files. It is pretty-printed JSON with two-space indentation and a trailing newline.

The manifest has this shape:

```json
{
  "app": { "name": "Domain Architect Workbench", "version": "1.0.0" },
  "manifestSchemaVersion": 1,
  "exportedAt": "2026-05-06T07:08:09.000Z",
  "task": {
    "id": "task-uuid",
    "title": "Task title",
    "rawRequest": "Raw Request text",
    "desiredOutcome": "Desired Outcome or null",
    "requester": "Requester or null",
    "affectedSystems": ["Affected System or Team"],
    "constraints": "Known Constraints or null",
    "createdAt": "2026-05-01T09:00:00.000Z",
    "updatedAt": "2026-05-02T10:00:00.000Z"
  },
  "sizing": {
    "ratings": [
      { "key": "blastRadius", "label": "Blast Radius", "rating": 2, "anchor": "Multiple components, one team" }
    ],
    "totalScore": 11,
    "maxScore": 21,
    "tierRecommendation": "standard-change",
    "tierOverride": {
      "tier": "quick-change",
      "tierLabel": "Quick Change",
      "justification": "Contained change with a feature flag.",
      "decidedAt": "2026-05-01T09:00:00.000Z"
    },
    "effectiveTier": "quick-change"
  },
  "revision": {
    "number": 1,
    "source": "generated",
    "baseRevisionNumber": null,
    "packTier": "standard-change",
    "packTierLabel": "Standard Change",
    "createdAt": "2026-05-01T09:00:00.000Z",
    "aiTailoring": {
      "requested": false,
      "outcome": "not_requested",
      "model": null,
      "tailoredKeys": [],
      "fallenBackKeys": [],
      "message": null
    }
  },
  "packTierMismatch": true,
  "artifacts": [
    { "position": 1, "key": "task-brief", "title": "Task Brief", "group": "core", "filename": "01-task-brief.md" }
  ]
}
```

Manifest details:

- `app.name` and `app.version` identify the app (`Domain Architect Workbench`, version `1.0.0`); `manifestSchemaVersion` is `1`; `exportedAt` is the export timestamp.
- `sizing.ratings` contains all seven Scoring Factors in Scoring Factor order with `key`, `label`, `rating`, and the anchor text for that rating. `maxScore` is `21`.
- `sizing.tierOverride` is `null` when no Tier Override exists; otherwise it includes `tier`, `tierLabel`, `justification`, and `decidedAt`.
- `revision.source` is `generated`, `regenerated`, `edited`, or `restored`; `baseRevisionNumber` is `null` for Generation/Regeneration and the base Revision for edits and Restores. `revision.aiTailoring` carries the full AI Tailoring metadata (`requested`, `outcome`, `model`, `tailoredKeys`, `fallenBackKeys`, `message`).
- `packTierMismatch` is `true` when `revision.packTier` differs from `sizing.effectiveTier`.
- `artifacts` lists every Artifact in the Revision in catalog order with `position`, `key`, `title`, `group`, and the matching ZIP `filename`.

### Combined Markdown

`GET /api/tasks/:id/export?format=markdown` downloads `<task-slug>-<tier-slug>-r<N>.md` with `Content-Type: text/markdown; charset=utf-8`. The document is structured as follows:

1. Title line: `# <Task title> — Output Pack`.
2. `## Task Metadata` with a bullet list in this order:
   - `Requester` (or "Not provided"), `Task created`
   - `Effective Tier` and `Pack Tier` (label plus slug, listed separately), `Tier Recommendation`, `Total score` as `N / 21`
   - `Tier Override` (Tier, justification, decided timestamp) or "None"
   - `Revision` number, `Revision source`, `Revision created`
   - `AI Tailoring` outcome, `AI Tailoring model`, `AI tailored Artifacts` (count and keys, or None), `AI fallen-back Artifacts` (count and keys, or None), an `AI Tailoring note` when a message exists, and `Exported` timestamp
3. When the Revision's pack Tier differs from the Task's effective Tier, a blockquote beginning `> **Pack/Tier mismatch:**` states both Tiers and the Revision number.
4. `## Sizing` with a GFM table of `Scoring Factor | Rating | Anchor` for all seven Scoring Factors.
5. `## Table of Contents` with a numbered list of every Artifact in catalog order in the form `1. Artifact Title (\`artifact-key\`)`.
6. Every Artifact's stored Markdown in catalog order, separated by horizontal rules (`---`), with each Artifact body byte-for-byte identical to its stored Revision content. The document ends with a newline.

### Task Report (browser Save as PDF)

The Task Report is a self-contained, print-ready presentation of a Task and the latest Revision's Output Pack at `/tasks/:id/report`, opened in a new browser tab and printed to PDF through the browser's own print dialog. See [ADR 0006](docs/adr/0006-browser-print-pdf-export.md) for why PDF export uses browser printing instead of a server-generated PDF.

- **Opening from the Export menu**: in the Task Workspace, **Export → Print / Save as PDF** opens the Task Report for the latest Revision in a new tab. The action does not call the server Export endpoint; the report page reads the existing Task detail API on the client. Existing Export menu keyboard semantics (roles, arrow keys, Home/End, Escape, focus return) and live-region announcements are preserved. Opening the report is announced in the live region; if the browser blocks the new tab, an actionable inline error explains that pop-ups were blocked and offers retry guidance.
- **Disabled/busy behavior**: like ZIP and combined Markdown, the action is disabled while another Export is being prepared or an Artifact save is in progress. Unsaved Artifact edits do not block opening the read-only report and are never included. Opening the new tab leaves the Task Workspace, scroll and selected Artifact, unsaved editor text, and the unsaved-change navigation guard untouched.
- **Latest Revision and read-only guarantees**: the report always uses the Task's latest (current) Revision, even while the workspace displays an earlier Revision. It is read-only: it creates no Revision, appends no Audit Trail event, changes no `updatedAt`, persists nothing, and makes no server write requests.
- **Content**: the report uses the same metadata semantics as the combined Markdown export and contains the cover summary (Task title, Requester, Effective Tier, Pack Tier, Revision number/source/created, AI Tailoring metadata, and Exported timestamp), Intake details (Raw Request, Desired Outcome, Requester, Affected Systems, Known Constraints, and Task creation time, with "Not provided" for missing optional values), the Pack/Tier mismatch notice when Effective Tier and Pack Tier differ, the Sizing table with all seven Scoring Factors in order (rating and anchor), total score out of 21, Tier Recommendation, and Tier Override details or None, a numbered Table of Contents in catalog order with each Artifact's title and key, and every Artifact's stored Markdown in catalog order. Markdown renders with headings, lists, task lists, tables, blockquotes, links, and code blocks; Mermaid diagrams render as static light-theme SVGs, and broken diagrams show the same inline error and source as the workspace preview. The report contains no Audit Trail or Revision Comparison.
- **Browser print behavior**: the report always uses the light print palette even when the app is in dark theme, with no app header, navigation, theme toggle, or workspace controls, and no editing, Copy Markdown, or in-app navigation actions. Layout is A4 portrait with the cover summary first, each Artifact on a new page, and headings/tables kept from splitting across page breaks. The browser print dialog opens automatically once per report load after content renders and every Mermaid diagram has settled (rendered or failed; immediate when there are no diagrams); a visible **Print / Save as PDF** button reopens it on demand. The toolbar and button are hidden in printed output. There are no in-document page numbers; use the browser's own headers/footers option. The browser document title is the Export base filename (`<task-slug>-<tier-slug>-r<revision-number>`), so Save as PDF defaults to `<task-slug>-<tier-slug>-r<revision-number>.pdf`. Printing makes no server requests.
- **Server contract unchanged**: `GET /api/tasks/:id/export?format=pdf` is not a server format and still returns 400 `VALIDATION_ERROR`; there is no PDF endpoint or PDF library. ZIP and combined Markdown exports are unchanged.

### Export endpoint

`GET /api/tasks/:id/export?format=zip|markdown`

- Only `zip` and `markdown` are accepted server formats. A missing or other `format` value (including `format=pdf`) returns 400 `VALIDATION_ERROR` with a `format` field detail; an unknown Task returns 404 `NOT_FOUND`.
- Success responses set `Content-Type: application/zip` or `text/markdown; charset=utf-8`, `Content-Disposition: attachment; filename="<name>"`, exact `Content-Length`, and `Cache-Control: no-store`.
- Because Next.js App Router responses are streamed with chunked encoding and drop an explicit `Content-Length`, this one route is implemented as a Pages API route at `src/pages/api/tasks/[id]/export.ts`; every other API endpoint is an App Router route handler under `src/app/api/`.
- In the Task Workspace, the **Export** menu's ZIP and combined Markdown actions fetch the file, trigger a download using the filename from `Content-Disposition`, and announce confirmation or an inline retryable error. The **Print / Save as PDF** action opens the Task Report tab instead of fetching the Export endpoint.
- **Copy Markdown** is separate from file export: it copies the Markdown of whichever Artifact is currently displayed (including read-only earlier Revisions) to the clipboard and confirms the action via the live region. It does not create a Revision or download a file.

## HTTP API

All JSON payloads are camelCase. Error responses have a stable shape:

```json
{ "code": "VALIDATION_ERROR", "message": "The request is invalid.", "fields": { "title": "Title is required." } }
```

`fields` is present when field-level validation details exist, with keys such as `title`, `rawRequest`, `factorScores.blastRadius`, `override.tier`, `override.justification`, `tier`, `justification`, `markdown`, `aiTailoring`, `format`, `provider`, `baseUrl`, `model`, `apiKey`, or `body`. Request bodies are parsed strictly: unknown fields, wrong types, malformed JSON, missing required values, and invalid factor scores all return 400 `VALIDATION_ERROR`. Codes in use: `VALIDATION_ERROR` (400), `NOT_FOUND` (404), `METHOD_NOT_ALLOWED` (405), `AI_UNAVAILABLE` (409), `REVISION_IS_CURRENT` (409), `TASK_CHANGED` (409), `INTERNAL_ERROR` (500). Responses never include stack traces, API keys, OpenCode CLI output, or provider details.

| Endpoint | Behavior |
| --- | --- |
| `GET /api/ai/status` | 200 `{ available, model }`. `model` is `null` when AI Tailoring is unavailable. Never returns the API key or base URL. |
| `GET /api/ai/settings` | 200 safe AI settings: provider, source (`settings`/`environment`/`none`), availability, model, editable manual `baseUrl` (null for OpenCode), `hasApiKey`, `savedOverridesEnv`, OpenCode `{ cliAvailable, connected, label }`, and environment set/not-set flags plus `databasePath`. Never returns an API key. |
| `PUT /api/ai/settings` | Body `{ provider: "openai-compatible", baseUrl, model, apiKey? }` or `{ provider: "opencode", model }`. Manual base URL must be http(s), model is trimmed, and an API key is required on first save; a blank/omitted manual `apiKey` keeps the saved key. OpenCode accepts no manual key and saves even when the CLI is not connected. 200 updated safe settings; 400 with field details. |
| `DELETE /api/ai/settings` | Clears saved AI settings and returns 200 updated safe settings. AI falls back to the environment, or becomes unavailable when no fallback exists. |
| `GET /api/ai/opencode` | 200 `{ cliAvailable, connected, label, models }` from the local OpenCode CLI, with safe fallback model suggestions. Never returns the credential. |
| `GET /api/examples` | 200 list of the three Seed Examples in Tier order: `{ key, title, tier, totalScore }`. |
| `POST /api/examples/:key/load` | Creates a new Task from the Seed Example with deterministic Revision 1 and no AI Tailoring. 201 `TaskDetail`; unknown key 404. |
| `GET /api/tasks` | 200 list of Task summaries newest-updated first: `id`, `title`, `effectiveTier`, `tierRecommendation`, `hasOverride`, `latestRevisionNumber`, `packTier` (latest Revision), `updatedAt`. |
| `POST /api/tasks` | Body: `title`, `rawRequest`, optional `desiredOutcome`, `requester`, `affectedSystems` (string array), `constraints`, required `factorScores` (all seven keys, integers 0–3), optional `override` `{ tier, justification }`, optional `aiTailoring` boolean (default `false`). 201 `TaskDetail`; validation errors 400; AI requested but unavailable 409 `AI_UNAVAILABLE`. |
| `GET /api/tasks/:id` | 200 `TaskDetail`: Intake fields, `factorScores`, `totalScore`, `tierRecommendation`, `tierOverride`, `effectiveTier`, timestamps, `latestRevisionNumber`, `latestRevision` (full Revision with Artifacts), `revisions` (summaries newest first), `auditTrail` (oldest first), `packTierMismatch`. Unknown Task 404. |
| `GET /api/tasks/:id/revisions/:number` | 200 `RevisionDetail` — the full read-only Revision with Artifacts. Unknown Task/Revision or non-integer number 404. |
| `PATCH /api/tasks/:id/tier` | Body `{ tier, justification? }`. Sets or clears the Tier Override and returns 200 `TaskDetail`; creates no Revision. Selecting the Tier Recommendation clears the override; any other Tier requires a non-whitespace justification (missing or invalid justification 400). Unknown Task 404. |
| `POST /api/tasks/:id/revisions` | Body `{ aiTailoring?: boolean }`; an empty body is allowed and defaults to `false`. Regenerates from the current Intake and effective Tier and appends a `regenerated` Revision. 201 `TaskDetail`; AI requested but unavailable 409 `AI_UNAVAILABLE`; unknown Task 404. |
| `POST /api/tasks/:id/artifacts/:key/edit` | Body `{ markdown }`. Saves an edit to the latest Revision's Artifact as a new `edited` Revision. 200 `TaskDetail`; unknown Task or Artifact key 404; empty/whitespace-only markdown 400. |
| `POST /api/tasks/:id/revisions/:number/restore` | Restores an earlier Revision by appending a new `restored` Revision. 200 `TaskDetail`; unknown Task/Revision 404; latest Revision 409 `REVISION_IS_CURRENT`. |
| `GET /api/tasks/:id/export?format=zip\|markdown` | Downloads the latest Revision as a ZIP archive or combined Markdown file ([details](#export-formats)). Invalid or missing format—including `format=pdf`—400 `VALIDATION_ERROR`; unknown Task 404. |

Revision summary fields are `number`, `source`, `baseRevisionNumber`, `packTier`, `createdAt`, and `aiTailoring`. A Revision detail adds `taskId` and `artifacts`, where each Artifact has `key`, `title`, `group`, `position`, and `markdown`.

## Data model and persistence

- **Task** — UUID id, Intake fields (title, Raw Request, optional Desired Outcome, optional Requester, Affected Systems & Teams list, optional Known Constraints), seven Scoring Factor ratings, total score, Tier Recommendation, optional Tier Override (Tier, justification, decidedAt), effective Tier, `createdAt`, `updatedAt`. The Intake is immutable after creation in v1.
- **Revision** — id, owning Task, sequential number starting at 1 (unique per Task), source (`generated`, `regenerated`, `edited`, `restored`), optional base Revision number, pack Tier, `createdAt`, AI Tailoring metadata, and an ordered full copy of its Artifacts. Revisions are immutable; there are no update, overwrite, or delete operations.
- **Revision Artifact** — key, title, group, catalog position, and Markdown body stored with the Revision.
- **Audit Trail event** — append-only per Task: type, timestamp, optional Revision number, and details (see [Audit Trail](#audit-trail)).
- **Pack/Tier mismatch** — true when the latest Revision's pack Tier differs from the Task's effective Tier.

### SQLite storage

- Built-in `node:sqlite` (`DatabaseSync`) is the only database driver — no ORM and no external database. The database is a single SQLite file; the default location is `data/workbench.sqlite`, overridable with `DATABASE_PATH`.
- On open, the app creates the parent directory if needed, enables `PRAGMA foreign_keys = ON`, sets `busy_timeout = 5000`, enables `journal_mode = WAL` for file databases, and applies idempotent DDL (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `CREATE TRIGGER IF NOT EXISTS`) inside a transaction. The schema is applied lazily on first use and is safe to apply repeatedly.
- Tables: `app_settings`, `tasks`, `revisions`, `revision_artifacts`, and `audit_events`. `app_settings` stores local, server-only JSON values keyed by name with an `updated_at` timestamp; the single `ai` record holds the saved provider settings. `revisions.task_id`, `revision_artifacts.revision_id`, and `audit_events.task_id` reference their parents with `ON DELETE RESTRICT`. Uniqueness constraints enforce one Revision number per Task and one Artifact key and position per Revision.
- **Immutability triggers** reject `UPDATE` and `DELETE` on `revisions`, `revision_artifacts`, and `audit_events`. The repository interface exposes no update or delete methods for those tables.
- **Transactions**: multi-row writes run inside `BEGIN IMMEDIATE` … `COMMIT` (rolled back on error). `DatabaseSync` uses a synchronous shared connection, so no `await` ever happens inside a transaction; deterministic pack building, AI Tailoring calls, and export byte formatting run before the single synchronous write transaction.
- **Connections** are cached per resolved `DATABASE_PATH` on `globalThis`, so Next.js development hot reloads and concurrent route handlers share one connection per database file. Opening is lazy, per request — `next build` does not open SQLite or require environment variables.
- IDs are UUID strings and timestamps are ISO 8601 UTC strings. `updatedAt` changes on creation, on every new Revision, and on real effective-Tier changes (not on no-op Tier changes, viewing, copying, or exporting). Task listings sort by `updatedAt` descending, then `createdAt` descending, then insertion order.

## Architecture

Domain Architect Workbench is a single Next.js 16 (App Router) application written in strict TypeScript, styled with Tailwind CSS v4 and CSS custom properties for light/dark tokens. It uses React 19, `node:sqlite`, `fflate` for ZIP formatting, `react-markdown` with `remark-gfm` for preview, client-only dynamic `mermaid` rendering, and self-hosted `@fontsource-variable/*` fonts so the app works offline. There is no authentication, multi-user support, or hosted component.

### Five boundaries

Code is separated into five boundaries:

1. **Domain core — `src/domain/`**
   Pure, framework-free rules and builders with no Next.js, React, or Node I/O imports: Scoring Factors and anchors, Tier Scoring Model, Tier slugs and labels, Tier Override validation and planning, Artifact Definitions and ordered Artifact Catalog, deterministic templates, Deterministic Pack assembly, Structure Validation, export formatting (slugs, manifest, ZIP bytes, combined Markdown), Seed Examples, and shared domain types. Artifact content depends only on its inputs; no clocks, random IDs, or I/O.

2. **Application services — `src/application/`**
   Transactional use cases and ports. `services.ts` composes `createWorkbenchServices` with an injected `TaskRepository`, optional `Clock` and `IdSource`, optional `AiConfig`, and `AiClient`. Use cases cover listing and loading Seed Examples, creating a Task and initial Generation, listing Tasks, reading Task detail, changing the effective Tier, Regeneration, Artifact editing, reading a Revision, Restoring, and exporting. `ports.ts` defines the dependency contracts; `errors.ts` defines structured `ApiError` values; `requests.ts` strictly parses and validates request bodies; `ai-tailoring.ts` builds tailoring prompts and orchestrates per-Artifact tailoring, Structure Validation, and Fallback.

3. **Persistence — `src/persistence/sqlite/`**
   SQLite schema, database opening and transactions, and the `SqliteTaskRepository` implementation of the `TaskRepository` port. All SQL lives here. `db.ts` handles path normalization, directory creation, pragmas, idempotent schema application, and `withTransaction`.

4. **AI Provider client — `src/ai/`**
   Server-only AI configuration, saved-settings resolution, OpenCode CLI resolution, and the OpenAI-compatible Chat Completions client. `config.ts` is the only reader of `AI_*` environment variables and resolves saved settings over the environment fallback. `settings.ts` validates and shapes safe settings records. `opencode.ts` resolves the local CLI credential and model suggestions without exposing raw output. `openai-client.ts` is the only code that sends the API key and calls the provider; it enforces the 30-second single-attempt timeout, adds optional provider headers, and raises credential-free errors. None of these files may be imported into client components. This is the only boundary that knows AI credentials.

5. **HTTP and UI — `src/app/` and `src/ui/`**
   `src/app/` holds the App Router pages (`/`, `/tasks/new`, `/tasks/[id]`, `/tasks/[id]/report`, not-found, root layout, global tokens, fonts), App Router API route handlers under `src/app/api/`, the shared transport helpers in `src/app/api/_lib/handler.ts`, and the composition root in `src/app/api/_lib/container.ts`. `src/pages/api/tasks/[id]/export.ts` is the single Pages API route, used so the export response can set an exact `Content-Length`. `src/ui/` holds client components and primitives: theme provider and inline pre-paint theme script, header with AI status pill and theme toggle, Dashboard, New Task wizard steps, Task Workspace with Overview / Output Pack / Revisions, Revision Comparison panel and state, Change tier / Regenerate / Restore / discard dialogs, Markdown preview and Mermaid renderer, the read-only Task Report page and print hook, notice live region, API client, and export download and Task Report helpers.

Route handlers only parse and validate transport, call one application service, and map results or errors to JSON or file downloads. Business rules live in the domain core or application services, never in route handlers or UI components. Pages and client components fetch data from the API rather than embedding business logic.

### Composition and request flow

- `getServices()` in `src/app/api/_lib/container.ts` resolves `DATABASE_PATH`, obtains the lazily opened and cached SQLite connection, reads the saved AI settings record (falling back to the environment), creates the real `SqliteTaskRepository`, and builds request-scoped services plus an AI client when AI is configured. `getAiStatus()` and actual generation resolve through the same configuration function. `getAiSettings()`, `saveAiSettings()`, and `clearAiSettings()` expose only safe settings state.
- Because AI configuration and the AI client are composed per request, `next build` needs no environment variables and no database. App Router API routes set `export const dynamic = "force-dynamic"` and `Cache-Control: no-store`.
- Next.js 16 route handlers and pages receive `params` as a `Promise` and await it. The root `/` dashboard and Task Workspace are client-driven so the build does not bake Task data.
- Tests compose the same application services with a fresh temporary SQLite database, real `SqliteTaskRepository`, deterministic `Clock`/`IdSource` where needed, and the real `createOpenAiClient` pointed at a local fake OpenAI-compatible HTTP server.

### Repository layout

```
src/
  domain/
    scoring.ts, tier.ts, examples.ts, export.ts, types.ts
    artifacts/
      definition.ts, catalog.ts, structure.ts, pack.ts, types.ts
      definitions/{core,standard,major}.ts
      templates/{helpers,core,standard,major,mermaid}.ts
  application/
    ports.ts, errors.ts, requests.ts, ai-tailoring.ts, services.ts
  persistence/sqlite/
    db.ts, schema.ts, task-repository.ts, settings-repository.ts
  ai/
    config.ts, openai-client.ts, opencode.ts, settings.ts
  app/
    layout.tsx, globals.css, page.tsx, not-found.tsx, icon.svg
    settings/page.tsx
    tasks/new/page.tsx, tasks/[id]/page.tsx, tasks/[id]/report/page.tsx
    api/_lib/{container.ts,handler.ts}
    api/ai/status/route.ts, api/ai/settings/route.ts, api/ai/opencode/route.ts
    api/examples/route.ts, api/examples/[key]/load/route.ts
    api/tasks/route.ts, api/tasks/[id]/route.ts
    api/tasks/[id]/tier/route.ts
    api/tasks/[id]/revisions/route.ts
    api/tasks/[id]/revisions/[number]/route.ts
    api/tasks/[id]/revisions/[number]/restore/route.ts
    api/tasks/[id]/artifacts/[key]/edit/route.ts
  pages/api/tasks/[id]/export.ts     # Pages API route for exact Content-Length
  ui/                                # client components and primitives, including report/ Task Report UI
tests/
  domain/                            # Vitest: scoring, tier, catalog, structure, templates, exports
  application/                       # Vitest: services, AI client/tailoring/settings, exports, persistence
  ui/                                # Vitest: pure UI helper modules
  support/                           # temp SQLite, sequence clock/ID, local fake AI server
  e2e/                               # Playwright specs, fake provider/OpenCode CLI, runtime support
docs/adr/                            # ADR 0001–0006
GLOSSARY.md                          # domain vocabulary
```

## Design and accessibility

The interface follows an "architect's drafting desk" direction: warm paper and deep ink text in light mode, a deep charcoal drafting surface with warm off-white text in dark mode, cobalt primary actions and links, and amber reserved for Tier Overrides, risks, caution, and fallback notices. Newsreader (serif display), Inter (sans), and JetBrains Mono (mono) are self-hosted via `@fontsource-variable/*`, so typography works without network access. The inline head script applies the stored or system theme before first paint, avoiding a flash of the wrong theme.

The app supports keyboard-only workflows with visible focus rings, labelled controls, native radio inputs for Scoring Factor anchors, `aria-live` notices, and focus-trapped dialogs that close on Escape and return focus to their trigger. Text and controls meet WCAG AA contrast in both themes; Mermaid diagrams re-render with theme-aware styling. Below roughly 1024px the Artifact navigator collapses into a drawer/picker, below roughly 700px the editor and preview stack and the dashboard becomes cards, and core flows remain usable at 375px width. Empty, loading, saving, error, copied, and saved states are surfaced in the interface.

## Testing

Tests assert behavior at public seams — never private helpers or implementation structure, and never internal SQL inside specs — and run deterministically with no external network. No internal modules are mocked. As an explicit exception required by the Task Report spec (#18), read-only/no-mutation checks verify through the public Task detail API and compare a read-only SQLite snapshot of Revision and Audit Trail counts plus `updatedAt`; that single snapshot helper lives in the test support module `tests/e2e/support/database.ts` so specs never issue internal SQL directly.

### Vitest seam (`tests/domain`, `tests/application`, `tests/ui`)

`npm test` runs Vitest in a Node environment against fresh temporary SQLite databases (`tests/support/temp-db.ts`), real `SqliteTaskRepository`, real application services, real `createOpenAiClient`, and a local fake OpenAI-compatible HTTP server (`tests/support/fake-ai-server.ts`) bound to an ephemeral loopback port. Timeouts are tested with a small injected client timeout against a hanging fake response; non-2xx, malformed JSON, empty content, missing title, and reordered/demoted required headings are covered with the real client.

Coverage includes:

- **Scoring and Tier Override** — boundary totals 0, 5, 6, 12, 13, 21; missing/non-integer/out-of-range/unknown factors; four anchors per factor; justification validation and trimming; override plans; clearing; no-op handling; mismatch reporting; Audit Trail events without spurious Revisions.
- **Catalog, templates, and Structure Validation** — exact keys, titles, groups, positions, order, and 8/17/25 counts; title and required headings in order for every deterministic Artifact; Mermaid fenced blocks and label sanitization; determinism; missing optional Intake fields as `To confirm:` prompts; Sizing Rationale content; Structure Validation edge cases including fenced code blocks, extra/duplicate/wrong-level top-level headings, extra H1 headings, emptied sections, and allowed extra subheadings inside required sections.
- **Tasks, Revisions, editing, Restore, Regeneration, and exports** — creation atomicity; Seed Example loading; full Artifact copies and byte-identical earlier Revisions; sequential numbers; base Revision numbers; pack Tier and AI metadata inheritance/copying; newest-first summaries and chronological Audit Trail; export ZIP file set/order, manifest fields, filenames and slugs, combined Markdown structure and ordering, mismatch metadata, and read-only behavior (no new rows or `updatedAt` changes); reopening a Task from a fresh service instance against the same database file.
- **Revision Comparison** — cumulative comparison of two Revisions; unified line diff with three lines of context and omitted-lines markers; added and removed Artifacts; title/group/position metadata changes and metadata-only changes; pack Tier changes; exact Markdown handling including trailing newlines; identical Output Packs; summary counts, overall changed state, and Output Pack ordering; valid base/target pair selection, default pairs, all-changes detection, and error mapping in the pure UI helpers.
- **AI Tailoring** — saved settings override env and env fallback still requires all three variables; status exposes only availability and model; settings responses and error bodies never include the API key or CLI credential; requesting AI while unavailable returns 409 with zero writes; provider request contract (endpoint, headers, model, messages) including `x-opencode-session` on OpenCode; OpenCode resolver success, missing CLI, no credential, malformed/failed export, model listing, caching, and safe failures using a real temporary fake CLI executable; success → `applied`; one failure → `partial_fallback`; all failures → `fallback`; provider failures and invalid structure fall back per Artifact; scoring and membership unchanged; edit/restore metadata inheritance; model and key lists recorded.
- **AI settings persistence and routes** — `app_settings` schema/idempotency, JSON set/get/delete, reopen; strict request-body validation, key retention on blank edits, OpenCode rejecting manual keys, safe `GET`/`PUT`/`DELETE` response bodies, `Cache-Control: no-store`, and 405 handling; no key appears in responses, stored OpenCode records, or test snapshots.
- **UI helper modules** — pure helpers used by the wizard, Artifact editor state, Revision views and Revision Comparison selection/error state, AI settings forms, formatting, export download handling, Task Report routing/document title/print readiness/menu messaging, and theme contrast tokens are unit-tested in Node; there is no DOM/component test framework and no route-handler mocking.

The suite currently runs over 350 Vitest tests across those three folders.

### Playwright browser seam (`tests/e2e`)

`npm run test:e2e` runs Chromium against the **production build** behind `next start`, driven by `playwright.config.ts`:

- `globalSetup` starts three processes on loopback: a controllable local fake OpenAI-compatible provider (`tests/e2e/support/fake-ai-server.mjs`, with `/__control` endpoints for success, HTTP failure, malformed responses, empty content, invalid structure, missing title, and delays), a **no-AI** app instance with `AI_*` set empty, and an **AI-configured** app instance pointed at the fake provider with a fake model name and fake key. The no-AI instance also receives a fake executable (`tests/e2e/support/fake-opencode.mjs`) through the test-only `DAW_OPENCODE_BIN` override and a fake local endpoint through `DAW_OPENCODE_BASE_URL`, so Settings/OpenCode specs never need a real CLI login or external network. The AI instance points `DAW_OPENCODE_BIN` at a missing path so its CLI state is deterministic. Each app instance uses its own temporary SQLite file under an ephemeral run directory. `globalTeardown` stops every process (with fallback kill) and removes the run directory, including SQLite files and logs.
- Default ports are `3210` (no-AI app), `3211` (AI app), and `3212` (fake provider). Override them with `DAW_E2E_PORT` (which shifts the derived AI and fake-provider ports) or individually with `DAW_E2E_AI_PORT` and `DAW_E2E_FAKE_AI_PORT`. No external environment variables are required; the suite never contacts a real AI provider.
- Tests run in one Chromium project, serially (`workers: 1`, `fullyParallel: false`, `retries: 0`). Shared-instance specs reset their temporary database before each test through a test-only helper (`tests/e2e/support/database.ts`) that clears rows and restores the immutability triggers, because the app exposes no test endpoints. Revisions and Audit Trail events are created through the real APIs.
- The restart-persistence spec starts a dedicated production app on a free port against its own temporary SQLite file, stops it, restarts it against the same file, and verifies the Task, Revisions, AI metadata, and Audit Trail survive.
- Tests locate elements by accessible role, label, or visible text; print-layout assertions read computed styles from accessible regions, tables, and headings (rather than CSS class names), while Mermaid print settlement is observed through rendered SVG and alert roles. Downloads are read from disk (ZIPs unzipped with `fflate`); clipboard content is verified through granted browser permissions. On failure, traces and screenshots are retained in `test-results/`, and CI also writes an HTML report to `playwright-report/`.

Browser coverage includes the empty dashboard and Seed Examples (counts 8/17/25, groups, order, Mermaid SVGs in both themes, broken Mermaid inline error and visible source); the New Task wizard per Tier with validation, live scoring, Tier Override rules, review step, and conditional AI Tailoring checkbox; Settings opened from the header with OpenCode model save, masked manual-key validation/retention, AI provider status changes, environment fallback precedence, OpenCode CLI connection/model suggestions, a real AI-tailored Regeneration via the fake provider and fake CLI credential with `x-opencode-session`, clearing back to unavailable, and no credential in the DOM or DB; Artifact editing with live preview, unsaved-change guards, copy confirmation, read-only earlier Revisions, and Restore; Revision Comparison with single-Revision disabling, previous → selected and Revision 1 → latest defaults, constrained selectors, All changes, cumulative diffs, added/removed Artifacts and Tier changes, identical Output Packs after Restore, unchanged collapse/expand, loading/error/retry and stale selection, Back focus return, keyboard and 375px behavior, read-only/no-mutation checks, and closure on tab leave or new Revision; Regeneration and Tier changes with mismatch banner and clearing; AI Tailoring applied, partial/fallback notices, and no-AI behavior on both instances; ZIP and combined Markdown downloads from the UI plus manifest and ordering checks; Export menu **Print / Save as PDF** action opening the Task Report for the latest Revision in a new tab with live-region announcement, menu keyboard semantics, blocked-popup inline error and retry, disabled/busy handling, untouched workspace/unsaved editor state/navigation guard, and unchanged `format=pdf` validation; the Task Report page's cover/Intake/Tiers/Sizing/TOC/ordered Markdown, latest-Revision selection, Pack/Tier mismatch notice, missing optional values, AI Tailoring metadata, light-theme Mermaid including broken-diagram fallback, print-media layout and auto/on-demand print invocation, loading/error/retry/not-found states, and read-only/no-mutation checks; theme persistence (including the Task Report's DOM-level light lock across client-side navigation and restoration of the stored dark theme on leaving), contrast (including Settings in both themes and provider panels), responsive 375px layout (including Settings), keyboard navigation (including Settings) and dialog focus behavior; loading/error/not-found states; and persistence across restart.

### Running tests

```bash
npm test                 # Vitest (temporary SQLite, local fake AI server)
npm run build            # required before browser tests
npm run test:e2e         # Playwright Chromium against next start
```

Install Playwright Chromium once with `npx playwright install chromium` (or `npx playwright install --with-deps chromium` to also install OS libraries). Set `DAW_E2E_PORT` if the default ports are in use.

## Operations and CI

### GitHub Actions

`.github/workflows/ci.yml` runs on **every push and every pull request** (no branch or path filters) on `ubuntu-latest` with a 30-minute timeout and `NEXT_TELEMETRY_DISABLED=1`:

1. Checkout and set up **Node.js 24** (current LTS line supporting built-in `node:sqlite`) with npm caching.
2. `npm ci` — clean install from the lockfile.
3. `npm run lint`
4. `npm run typecheck`
5. `npm test` — Vitest domain, application, and UI-helper suites.
6. `npm run build` — production build with no environment variables.
7. `npx playwright install --with-deps chromium`
8. `npm run test:e2e` — browser tests against the production build using only local fake/provider instances and temporary SQLite files.
9. On failure, upload `playwright-report/` and `test-results/` as the `playwright-report` artifact (7-day retention).

Every CI step maps to a local npm script or documented command:

| CI step | Local equivalent |
| --- | --- |
| Install | `npm ci` |
| Lint | `npm run lint` |
| Typecheck | `npm run typecheck` |
| Unit and application tests | `npm test` |
| Production build | `npm run build` |
| Install Playwright Chromium | `npx playwright install --with-deps chromium` |
| Browser tests | `npm run test:e2e` (after `npm run build`) |

`npm run verify` runs lint, typecheck, Vitest, and the production build in one command. CI needs no repository secrets, no external network access for the app, and no real AI credentials: the browser suite spawns its own fake AI Provider, and the no-AI instance verifies behavior with AI unset.

### Local quality checks

- `.github/workflows/ci.yml` is the source of truth for gates; do not skip lint, typecheck, tests, build, or browser tests when preparing a change.
- Real environment files, SQLite databases, the local `data/` directory, build output, coverage, and Playwright artifacts are ignored by git (see `.gitignore`). `.env.example` is the only tracked environment file and contains placeholder values only.

## License

[MIT](LICENSE) © Domain Architect Workbench contributors. See `LICENSE`; `package.json` also declares `"license": "MIT"`.

## Further reading

- `GLOSSARY.md` — canonical domain vocabulary (Task, Intake, Raw Request, Tier Scoring Model, Tier Recommendation, Tier Override, effective Tier, Artifact Definition, Artifact Catalog, Output Pack, Deterministic Pack, AI Tailoring, Structure Validation, Fallback, Revision, Revision Comparison, Regeneration, Restore, Audit Trail).
- `docs/adr/0001-local-first-nextjs-sqlite.md` — local-first Next.js app with built-in SQLite.
- `docs/adr/0002-three-tier-deterministic-right-sizing.md` — three-tier deterministic right-sizing with justified override.
- `docs/adr/0003-deterministic-structure-optional-ai-tailoring.md` — deterministic structure first, optional AI narrative tailoring.
- `docs/adr/0004-immutable-revisions-non-destructive-regeneration.md` — immutable Revisions and non-destructive Regeneration.
- `docs/adr/0005-in-app-ai-settings.md` — local, server-only AI provider settings saved in the app.
- `docs/adr/0006-browser-print-pdf-export.md` — PDF export via a print-optimized Task Report and browser printing.
