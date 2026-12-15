"use client";

import { useEffect, useState, type ReactNode } from "react";

import { notifyAiStatusChanged } from "./aiStatus";
import {
  OPENCODE_FALLBACK_MODELS,
  clearSettingsNotice,
  formFromSettings,
  hasSavedManualKey,
  providerLabel,
  settingsPayload,
  sourceLabel,
  type AiProvider,
  type AiSettingsForm,
  type AiSettingsResponse,
  type OpenCodeConnectionSummary,
  type OpenCodeSettingsResponse,
} from "./aiSettings";
import { ApiClientError, apiFetch } from "./api";
import { Button } from "./Button";
import { Callout } from "./Callout";
import { Field, controlClasses } from "./Field";
import { cn } from "./cn";
import { ErrorState, LoadingState } from "./states";

type BusyState = "idle" | "saving" | "clearing";

interface SettingsBundle {
  view: AiSettingsResponse;
  opencode: OpenCodeSettingsResponse;
}

const EMPTY_FORM: AiSettingsForm = {
  provider: "openai-compatible",
  baseUrl: "",
  model: "",
  apiKey: "",
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiClientError ? error.message : fallback;
}

function SummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[9.5rem_minmax(0,1fr)] sm:gap-4">
      <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
        {label}
      </dt>
      <dd className="min-w-0 break-words text-sm leading-relaxed text-ink">{children}</dd>
    </div>
  );
}

function EnvironmentValue({ set, variable }: { set: boolean; variable: string }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink">
        {variable}
      </code>
      <span
        className={cn(
          "rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em]",
          set
            ? "border-success/40 bg-success-surface text-success"
            : "border-rule-strong bg-surface text-ink-muted",
        )}
      >
        {set ? "Set" : "Not set"}
      </span>
    </span>
  );
}

function opencodeStatusLabel(info: OpenCodeConnectionSummary): string {
  if (info.connected) {
    return `Connected · ${info.label ?? "OpenCode Go"}`;
  }
  return info.cliAvailable ? "CLI found · not logged in" : "CLI not found";
}

function ProviderOption({
  provider,
  selected,
  info,
  disabled,
  onSelect,
}: {
  provider: AiProvider;
  selected: boolean;
  info: OpenCodeConnectionSummary;
  disabled: boolean;
  onSelect(provider: AiProvider): void;
}) {
  const isOpenCode = provider === "opencode";
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-md border px-3.5 py-3 transition-colors",
        selected ? "border-primary bg-primary-soft" : "border-rule bg-surface hover:bg-surface-muted/60",
      )}
    >
      <input
        type="radio"
        name="ai-provider"
        value={provider}
        checked={selected}
        disabled={disabled}
        onChange={() => onSelect(provider)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink">
          {isOpenCode ? "OpenCode (local login)" : "OpenAI-compatible endpoint"}
        </span>
        <span className="mt-1 block text-sm leading-relaxed text-ink-muted">
          {isOpenCode
            ? "Reuse the existing OpenCode CLI login. No API key is stored by this app."
            : "Send requests to a Chat Completions endpoint with a locally saved API key."}
        </span>
        {isOpenCode ? (
          <span className="mt-2 block font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">
            {opencodeStatusLabel(info)}
          </span>
        ) : null}
      </span>
    </label>
  );
}

async function fetchSettingsBundle(): Promise<SettingsBundle> {
  const [view, opencode] = await Promise.all([
    apiFetch<AiSettingsResponse>("/api/ai/settings"),
    apiFetch<OpenCodeSettingsResponse>("/api/ai/opencode").catch(() => null),
  ]);
  return {
    view,
    opencode:
      opencode ??
      ({ ...view.opencode, models: [...OPENCODE_FALLBACK_MODELS] } satisfies OpenCodeSettingsResponse),
  };
}

export function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [view, setView] = useState<AiSettingsResponse | null>(null);
  const [models, setModels] = useState<string[]>([...OPENCODE_FALLBACK_MODELS]);
  const [form, setForm] = useState<AiSettingsForm>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<BusyState>("idle");

  useEffect(() => {
    let cancelled = false;
    void fetchSettingsBundle()
      .then((bundle) => {
        if (cancelled) {
          return;
        }
        setView(bundle.view);
        setModels(bundle.opencode.models.length > 0 ? bundle.opencode.models : [...OPENCODE_FALLBACK_MODELS]);
        setForm(formFromSettings(bundle.view));
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoading(false);
          setLoadError(errorMessage(error, "Could not load AI settings. Check that the local server is running."));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  function retryLoad() {
    setLoading(true);
    setLoadError(null);
    setReloadKey((current) => current + 1);
  }

  function applyBundle(bundle: SettingsBundle) {
    setView(bundle.view);
    setModels(bundle.opencode.models.length > 0 ? bundle.opencode.models : [...OPENCODE_FALLBACK_MODELS]);
    setForm(formFromSettings(bundle.view));
  }

  async function refreshOpenCode(viewAfterSave: AiSettingsResponse): Promise<OpenCodeSettingsResponse> {
    try {
      return await apiFetch<OpenCodeSettingsResponse>("/api/ai/opencode");
    } catch {
      return { ...viewAfterSave.opencode, models: models.length > 0 ? models : [...OPENCODE_FALLBACK_MODELS] };
    }
  }

  function clearFeedback() {
    setFieldErrors({});
    setGeneralError(null);
    setNotice(null);
  }

  function selectProvider(provider: AiProvider) {
    setForm((current) => ({ ...current, provider }));
    clearFeedback();
  }

  function updateField(field: "baseUrl" | "model" | "apiKey", value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => {
      if (!(field in current)) {
        return current;
      }
      const next = { ...current };
      delete next[field];
      return next;
    });
    setGeneralError(null);
    setNotice(null);
  }

  function presentApiError(error: unknown, fallback: string) {
    if (error instanceof ApiClientError) {
      setFieldErrors(error.fields ?? {});
      setGeneralError(error.message);
      return;
    }
    setGeneralError(fallback);
  }

  async function saveSettings() {
    if (busy !== "idle") {
      return;
    }
    setBusy("saving");
    clearFeedback();
    try {
      const updated = await apiFetch<AiSettingsResponse>("/api/ai/settings", {
        method: "PUT",
        body: JSON.stringify(settingsPayload(form)),
      });
      const opencode = await refreshOpenCode(updated);
      applyBundle({ view: updated, opencode });
      setNotice(
        updated.provider === "opencode"
          ? "AI settings saved. OpenCode uses the local CLI login; no API key was stored."
          : "AI settings saved. The API key is stored locally and will not be shown again.",
      );
      notifyAiStatusChanged();
    } catch (error) {
      presentApiError(error, "Could not save AI settings. Check that the local server is running.");
    } finally {
      setBusy("idle");
    }
  }

  async function clearSettings() {
    if (busy !== "idle") {
      return;
    }
    setBusy("clearing");
    clearFeedback();
    try {
      const updated = await apiFetch<AiSettingsResponse>("/api/ai/settings", {
        method: "DELETE",
      });
      const opencode = await refreshOpenCode(updated);
      applyBundle({ view: updated, opencode });
      setNotice(clearSettingsNotice(updated));
      notifyAiStatusChanged();
    } catch (error) {
      presentApiError(error, "Could not clear AI settings. Check that the local server is running.");
    } finally {
      setBusy("idle");
    }
  }

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <LoadingState label="Loading AI settings…" />
      </main>
    );
  }

  if (loadError || !view) {
    return (
      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <ErrorState
          title="Could not load Settings"
          message={loadError ?? "The settings response was empty."}
          onRetry={retryLoad}
        />
      </main>
    );
  }

  const savedManualKey = hasSavedManualKey(view);
  const opencode = view.opencode;
  const selectedProvider = form.provider;
  const disabled = busy !== "idle";

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <header className="border-b border-rule pb-6">
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-primary">
          Drafting desk
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          Settings
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-muted">
          Choose how AI Tailoring reaches a provider. Saved settings live in the local SQLite
          database and take precedence over environment variables; no restart is needed.
        </p>
      </header>

      <div className="mt-6 space-y-6">
        {notice ? (
          <Callout tone="success" role="status">
            {notice}
          </Callout>
        ) : null}

        {generalError ? (
          <Callout tone="error" role="alert">
            {generalError}
          </Callout>
        ) : null}

        <section
          aria-labelledby="ai-status-heading"
          className="rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
        >
          <div className="border-b border-rule bg-surface-muted/50 px-5 py-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
              Current configuration
            </p>
            <h2 id="ai-status-heading" className="mt-1 font-serif text-xl font-semibold text-ink">
              AI status
            </h2>
          </div>
          <dl className="space-y-3 px-5 py-5">
            <SummaryRow label="Availability">
              <span className="inline-flex flex-wrap items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    view.available ? "bg-success" : "bg-rule-strong",
                  )}
                />
                {view.available ? "Available" : "Unavailable"}
              </span>
            </SummaryRow>
            <SummaryRow label="Source">{sourceLabel(view.source)}</SummaryRow>
            <SummaryRow label="Provider">{providerLabel(view.provider)}</SummaryRow>
            <SummaryRow label="Model">
              {view.model ? (
                <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink">
                  {view.model}
                </code>
              ) : (
                "Not configured"
              )}
            </SummaryRow>
            <SummaryRow label="API key">
              {view.provider === "opencode"
                ? "Provided by the local OpenCode CLI login"
                : view.hasApiKey
                  ? view.savedOverridesEnv
                    ? "Saved locally (masked)"
                    : "From environment"
                  : "Not configured"}
            </SummaryRow>
          </dl>
        </section>

        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void saveSettings();
          }}
          aria-busy={disabled}
          className="rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
        >
          <div className="border-b border-rule bg-surface-muted/50 px-5 py-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
              Provider settings
            </p>
            <h2 id="ai-provider-heading" className="mt-1 font-serif text-xl font-semibold text-ink">
              AI Provider
            </h2>
          </div>

          <div className="space-y-6 px-5 py-5 sm:px-6">
            <fieldset disabled={disabled}>
              <legend className="text-sm font-medium text-ink">Choose a provider</legend>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <ProviderOption
                  provider="opencode"
                  selected={selectedProvider === "opencode"}
                  info={opencode}
                  disabled={disabled}
                  onSelect={selectProvider}
                />
                <ProviderOption
                  provider="openai-compatible"
                  selected={selectedProvider === "openai-compatible"}
                  info={opencode}
                  disabled={disabled}
                  onSelect={selectProvider}
                />
              </div>
              {fieldErrors.provider ? (
                <p className="mt-1.5 text-sm font-medium text-danger">{fieldErrors.provider}</p>
              ) : null}
            </fieldset>

            {selectedProvider === "opencode" ? (
              <div className="space-y-5 border-t border-rule pt-5">
                <div>
                  <h3 className="font-serif text-lg font-semibold text-ink">OpenCode (local login)</h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-muted">
                    Uses the credential from your existing OpenCode CLI login. The key is resolved
                    on the server for each request and is never copied into this app or the browser.
                  </p>
                </div>

                <dl className="grid gap-x-4 gap-y-1.5 rounded-md border border-rule bg-surface-muted/40 px-4 py-3 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
                  <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
                    CLI
                  </dt>
                  <dd className="min-w-0 break-words text-ink">
                    {opencode.cliAvailable ? "Available" : "Not found"}
                  </dd>
                  <dt className="font-mono text-[10px] uppercase leading-5 tracking-[0.14em] text-ink-muted">
                    Local login
                  </dt>
                  <dd className="min-w-0 break-words text-ink">
                    {opencode.connected
                      ? `Connected · ${opencode.label ?? "OpenCode Go"}`
                      : opencode.cliAvailable
                        ? "Not connected"
                        : "Unavailable"}
                  </dd>
                </dl>

                {opencode.connected ? (
                  <Callout tone="success">
                    Connected through the local OpenCode CLI login. The credential stays with
                    OpenCode and is never stored, returned, or logged by this app.
                  </Callout>
                ) : opencode.cliAvailable ? (
                  <Callout tone="caution">
                    The OpenCode CLI is installed but not logged in. Run{" "}
                    <code className="rounded bg-surface px-1 font-mono text-[11px]">
                      opencode auth login
                    </code>{" "}
                    and choose OpenCode Go, then reload this page. You can save a model now; AI
                    stays unavailable until the CLI is connected.
                  </Callout>
                ) : (
                  <Callout tone="caution">
                    The OpenCode CLI was not found on this machine. Install OpenCode, run{" "}
                    <code className="rounded bg-surface px-1 font-mono text-[11px]">
                      opencode auth login
                    </code>
                    , or use an OpenAI-compatible endpoint instead. You can still save a model now.
                  </Callout>
                )}

                <Field
                  id="opencode-model"
                  label="Model"
                  required
                  hint="Use an OpenCode Go model id from the local CLI, for example kimi-k3."
                  error={fieldErrors.model}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      list="opencode-model-options"
                      value={form.model}
                      disabled={disabled}
                      onChange={(event) => updateField("model", event.target.value)}
                      autoComplete="off"
                      placeholder="e.g. kimi-k3"
                      className={controlClasses(Boolean(fieldErrors.model))}
                    />
                  )}
                </Field>
                <datalist id="opencode-model-options">
                  {models.map((model) => (
                    <option key={model} value={model} />
                  ))}
                </datalist>
                <p className="-mt-3 text-sm leading-relaxed text-ink-muted">
                  Model suggestions from the local CLI:{" "}
                  <span className="font-mono text-[11px] text-ink">
                    {models.slice(0, 8).join(", ")}
                  </span>
                </p>
              </div>
            ) : (
              <div className="space-y-5 border-t border-rule pt-5">
                <div>
                  <h3 className="font-serif text-lg font-semibold text-ink">
                    OpenAI-compatible endpoint
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-muted">
                    ChatGPT-compatible Chat Completions endpoints are supported. Settings are stored
                    locally on this machine; the key is masked after saving and never returned to the
                    browser.
                  </p>
                </div>

                <Field
                  id="manual-base-url"
                  label="Base URL"
                  required
                  hint="For example https://api.openai.com/v1. Trailing slashes are removed."
                  error={fieldErrors.baseUrl}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="url"
                      value={form.baseUrl}
                      disabled={disabled}
                      onChange={(event) => updateField("baseUrl", event.target.value)}
                      autoComplete="off"
                      placeholder="https://api.openai.com/v1"
                      className={controlClasses(Boolean(fieldErrors.baseUrl))}
                    />
                  )}
                </Field>

                <Field
                  id="manual-model"
                  label="Model"
                  required
                  hint="Model name sent to the provider and recorded in Revision metadata."
                  error={fieldErrors.model}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      value={form.model}
                      disabled={disabled}
                      onChange={(event) => updateField("model", event.target.value)}
                      autoComplete="off"
                      placeholder="e.g. gpt-4o-mini"
                      className={controlClasses(Boolean(fieldErrors.model))}
                    />
                  )}
                </Field>

                <Field
                  id="manual-api-key"
                  label="API key"
                  required={!savedManualKey}
                  optional={savedManualKey}
                  hint={
                    savedManualKey
                      ? "A key is saved for this endpoint. Leave the field blank to keep the saved key."
                      : "Stored locally on this machine. The key is never returned to the browser after saving."
                  }
                  error={fieldErrors.apiKey}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="password"
                      value={form.apiKey}
                      disabled={disabled}
                      onChange={(event) => updateField("apiKey", event.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={
                        savedManualKey ? "Leave blank to keep the saved key" : "Enter an API key"
                      }
                      className={controlClasses(Boolean(fieldErrors.apiKey))}
                    />
                  )}
                </Field>
                {savedManualKey ? (
                  <p className="-mt-3 flex items-center gap-2 text-sm font-medium text-success">
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />A
                    key is saved for this endpoint.
                  </p>
                ) : null}
              </div>
            )}

            <div className="flex flex-col gap-3 border-t border-rule pt-5 sm:flex-row sm:flex-wrap sm:items-center">
              <Button type="submit" variant="primary" disabled={disabled}>
                {busy === "saving" ? "Saving settings…" : "Save settings"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void clearSettings()}
                disabled={disabled || !view.savedOverridesEnv}
              >
                {busy === "clearing" ? "Clearing…" : "Clear saved settings"}
              </Button>
              {!view.savedOverridesEnv ? (
                <span className="text-sm text-ink-muted">No saved settings to clear.</span>
              ) : null}
            </div>
          </div>
        </form>

        <section
          aria-labelledby="environment-heading"
          className="rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
        >
          <div className="border-b border-rule bg-surface-muted/50 px-5 py-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
              Read-only fallback
            </p>
            <h2 id="environment-heading" className="mt-1 font-serif text-xl font-semibold text-ink">
              Environment fallback
            </h2>
          </div>
          <div className="space-y-4 px-5 py-5">
            <p className="text-sm leading-relaxed text-ink-muted">
              Environment variables are used only when no saved settings exist. Clearing saved
              settings returns to this fallback; if the fallback is incomplete, AI Tailoring is
              unavailable.
            </p>
            <dl className="space-y-3">
              <SummaryRow label="AI_BASE_URL">
                <EnvironmentValue set={view.environment.aiBaseUrlSet} variable="AI_BASE_URL" />
              </SummaryRow>
              <SummaryRow label="AI_API_KEY">
                <EnvironmentValue set={view.environment.aiApiKeySet} variable="AI_API_KEY" />
              </SummaryRow>
              <SummaryRow label="AI_MODEL">
                <EnvironmentValue set={view.environment.aiModelSet} variable="AI_MODEL" />
              </SummaryRow>
              <SummaryRow label="DATABASE_PATH">
                <code className="break-all rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink">
                  {view.environment.databasePath}
                </code>
                <p className="mt-1 text-sm leading-relaxed text-ink-muted">
                  The database path is read from the environment at startup. Changing it requires
                  restarting the app and is not editable here.
                </p>
              </SummaryRow>
            </dl>
          </div>
        </section>

        <Callout tone="info">
          <p className="font-semibold text-ink">Local-only credentials</p>
          <p className="mt-1">
            Saved AI settings live in the local SQLite database on this machine. API keys are
            server-only, masked in this interface, and never returned by the API. OpenCode
            credentials stay in the OpenCode CLI login and are resolved only when a request is
            made.
          </p>
        </Callout>
      </div>
    </main>
  );
}
