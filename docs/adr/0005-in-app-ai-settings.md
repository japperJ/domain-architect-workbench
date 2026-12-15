# In-app AI settings with local storage and OpenCode CLI login

ADR 0003 introduced optional AI Tailoring against an OpenAI-compatible AI Provider, configured only through `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL` environment variables; the README and API status endpoint deliberately kept those values server-only and never stored credentials in SQLite. That env-only setup is awkward for a local desktop-style workflow: changing a model or endpoint requires editing a file and restarting, and OpenCode users already have a usable credential in their local CLI login. This ADR intentionally extends the earlier configuration approach without changing the deterministic-pack, scoring, Revision, or Export decisions in ADR 0002–0004.

## Decision

The workbench has an in-app **Settings** page at `/settings` and a local `app_settings` SQLite table. The single `ai` settings record is server-only and is one of two shapes:

- **OpenAI-compatible endpoint** — `{ provider: "openai-compatible", baseUrl, apiKey, model }`.
- **OpenCode (local login)** — `{ provider: "opencode", model }`.

Saved settings take precedence over environment variables. The environment is a fallback only when no saved record exists; with neither, AI Tailoring is unavailable. Saving or clearing settings takes effect on the next request, so no restart is required. `DATABASE_PATH` remains environment-only and changing it still requires a restart.

For the manual provider, the API key is stored locally in SQLite, sent only from the server to the configured endpoint, and never returned to the browser after saving. `GET /api/ai/settings` exposes a `hasApiKey` boolean, not the key; the key field is always blank and masked in the form. Structured validation errors never echo submitted secrets.

For OpenCode, no API key is copied or retained. At request time the server runs the local CLI (`opencode auth export opencode-go` by default), selects the active key-type OpenCode Go credential, and uses it with the fixed OpenAI-compatible base URL `https://opencode.ai/inference/go/openai/v1`. Requests include a stable per-generation `x-opencode-session` header. CLI output is treated as a secret: it is parsed and discarded, never put into logs, errors, the database, or the UI, and failures produce only safe availability states. The resolver caches briefly (60 seconds) and is cleared when settings change. Saving an OpenCode model while the CLI is disconnected is allowed; the Settings page explains the log-in step and AI remains unavailable until the CLI is connected.

The app remains a **local, single-user** application: there is no authentication, multi-user isolation, hosted secret management, or claim that SQLite encryption/backups are handled. Credentials live on the same machine as the app and database. Tests use fake keys and a fake OpenCode executable; no real login or external network is required.

## Consequences

- Settings are convenient and discoverable, and model/endpoint changes no longer need an environment edit or restart.
- A manual API key now exists at rest in the local SQLite file. Anyone who can read that file can read the key; protecting the local user account and file permissions is the operator's responsibility.
- Environment configuration remains supported and is never silently discarded: clearing saved settings returns to the env fallback, and the Settings page shows which variables are set.
- OpenCode support depends on the local CLI and its credential format. A missing, changed, or logged-out CLI leaves AI unavailable with safe guidance rather than falling through to an unrelated environment key.
- The browser-facing settings surface and status semantics are larger than the earlier status-only API, but keys and CLI credentials stay behind the server boundary.
- Test-only executable and endpoint overrides exist so the browser suite can use a fake CLI and local fake provider; they never supply a real credential and are not exposed in the UI.

Rejected alternatives: keeping env-only configuration (poor local UX and OpenCode reuse); storing the key in browser `localStorage` (unnecessarily exposes it to page scripts); copying the OpenCode CLI key into SQLite (duplicates and prolongs a credential the CLI owns); and a hosted secret manager or multi-user settings model (out of scope for the local-first v1).
