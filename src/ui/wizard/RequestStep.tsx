"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent, type RefObject } from "react";

import { Button, buttonClasses } from "../Button";
import { Callout } from "../Callout";
import { Field, controlClasses } from "../Field";
import { cn } from "../cn";
import { errorFieldLabel, type FieldErrors, type WizardDraft } from "./model";

type RequestTextField =
  | "title"
  | "rawRequest"
  | "desiredOutcome"
  | "requester"
  | "constraints";

export interface RequestStepProps {
  draft: WizardDraft;
  errors: FieldErrors;
  unrenderedErrors: Array<{ key: string; message: string }>;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onFieldChange(field: RequestTextField, value: string): void;
  onAffectedSystemsChange(next: string[]): void;
  onContinue(): void;
}

export function RequestStep({
  draft,
  errors,
  unrenderedErrors,
  headingRef,
  onFieldChange,
  onAffectedSystemsChange,
  onContinue,
}: RequestStepProps) {
  const [systemInput, setSystemInput] = useState("");
  const systemInputRef = useRef<HTMLInputElement>(null);

  function addSystem() {
    const trimmed = systemInput.trim();
    if (trimmed.length === 0) {
      return;
    }
    onAffectedSystemsChange([...draft.affectedSystems, trimmed]);
    setSystemInput("");
    // Adding disables the Add button, so keep focus on the entry input.
    systemInputRef.current?.focus();
  }

  function removeSystem(index: number) {
    onAffectedSystemsChange(draft.affectedSystems.filter((_, current) => current !== index));
    // The Remove button disappears with its row; return focus to the entry input.
    systemInputRef.current?.focus();
  }

  function handleSystemKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      addSystem();
    }
  }

  const systemsHintId = "affected-systems-hint";
  const systemsError = errors.affectedSystems;
  const systemsErrorId = systemsError ? "affected-systems-error" : undefined;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onContinue();
      }}
      className="max-w-3xl rounded-lg border border-rule bg-surface shadow-[0_1px_0_var(--rule)]"
    >
      <div className="border-b border-rule bg-surface-muted/50 px-5 py-4 sm:px-8">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
          Step 1 of 3 · Intake
        </p>
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="mt-1 font-serif text-2xl font-semibold tracking-tight text-ink focus:outline-none"
        >
          Request
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-muted">
          Capture the incoming request. Only Title and Raw Request are required; the other fields
          add context to the generated Artifacts and can be left for later confirmation.
        </p>
      </div>

      {unrenderedErrors.length > 0 ? (
        <div className="px-5 pt-5 sm:px-8">
          <Callout tone="error" role="alert">
            <ul className="space-y-1">
              {unrenderedErrors.map((entry) => (
                <li key={entry.key}>
                  <span className="font-semibold">{errorFieldLabel(entry.key)}:</span> {entry.message}
                </li>
              ))}
            </ul>
          </Callout>
        </div>
      ) : null}

      <div className="space-y-6 px-5 py-6 sm:px-8">
        <Field
          id="task-title"
          label="Title"
          required
          hint="A short, recognizable name for the Task."
          error={errors.title}
        >
          {(control) => (
            <input
              {...control}
              type="text"
              value={draft.title}
              onChange={(event) => onFieldChange("title", event.target.value)}
              autoComplete="off"
              placeholder="e.g. Add delivery-window to click-and-collect confirmation email"
              className={controlClasses(Boolean(errors.title))}
            />
          )}
        </Field>

        <Field
          id="task-raw-request"
          label="Raw Request"
          required
          hint="Paste the original ticket, email, or brief. It is kept as the Task's Raw Request."
          error={errors.rawRequest}
        >
          {(control) => (
            <textarea
              {...control}
              value={draft.rawRequest}
              onChange={(event) => onFieldChange("rawRequest", event.target.value)}
              rows={8}
              placeholder="Paste the ticket, email, or brief here…"
              className={controlClasses(Boolean(errors.rawRequest), "min-h-44 resize-y leading-relaxed")}
            />
          )}
        </Field>

        <div className="grid gap-6 border-t border-rule pt-6 sm:grid-cols-2">
          <Field
            id="task-desired-outcome"
            label="Desired Outcome"
            optional
            hint="What should be true once this Task is complete?"
            error={errors.desiredOutcome}
            className="sm:col-span-2"
          >
            {(control) => (
              <textarea
                {...control}
                value={draft.desiredOutcome}
                onChange={(event) => onFieldChange("desiredOutcome", event.target.value)}
                rows={2}
                className={controlClasses(Boolean(errors.desiredOutcome), "resize-y leading-relaxed")}
              />
            )}
          </Field>

          <Field
            id="task-requester"
            label="Requester"
            optional
            hint="Who asked for this work?"
            error={errors.requester}
            className="sm:col-span-2"
          >
            {(control) => (
              <input
                {...control}
                type="text"
                value={draft.requester}
                onChange={(event) => onFieldChange("requester", event.target.value)}
                autoComplete="off"
                className={controlClasses(Boolean(errors.requester))}
              />
            )}
          </Field>

          <fieldset
            aria-describedby={[systemsHintId, systemsErrorId].filter(Boolean).join(" ") || undefined}
            className="sm:col-span-2"
          >
            <legend className="text-sm font-medium text-ink">Affected Systems &amp; Teams</legend>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
              <p id={systemsHintId} className="text-sm leading-relaxed text-ink-muted">
                Add each affected system or team as its own entry. Leave empty if unknown; the
                Output Pack will include prompts to confirm.
              </p>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                Optional
              </span>
            </div>

            {draft.affectedSystems.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {draft.affectedSystems.map((entry, index) => (
                  <li
                    key={`${entry}-${index}`}
                    className="flex items-center justify-between gap-3 rounded-md border border-rule bg-surface-muted/40 px-3 py-2"
                  >
                    <span className="min-w-0 break-words text-sm text-ink">{entry}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${entry}`}
                      onClick={() => removeSystem(index)}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <div className="min-w-0 flex-1">
                <label htmlFor="affected-system-input" className="sr-only">
                  Add a system or team
                </label>
                <input
                  ref={systemInputRef}
                  id="affected-system-input"
                  type="text"
                  value={systemInput}
                  onChange={(event) => setSystemInput(event.target.value)}
                  onKeyDown={handleSystemKeyDown}
                  autoComplete="off"
                  placeholder="e.g. Checkout API, Payments Team"
                  aria-describedby={systemsErrorId}
                  className={cn(controlClasses(false))}
                />
              </div>
              <Button
                variant="secondary"
                onClick={addSystem}
                disabled={systemInput.trim().length === 0}
                className="shrink-0"
              >
                Add
              </Button>
            </div>
            {systemsError ? (
              <p id={systemsErrorId} className="mt-1.5 text-sm font-medium text-danger">
                {systemsError}
              </p>
            ) : null}
          </fieldset>

          <Field
            id="task-constraints"
            label="Known Constraints"
            optional
            hint="Deadlines, budget, technology, policy, or anything else that limits the solution."
            error={errors.constraints}
            className="sm:col-span-2"
          >
            {(control) => (
              <textarea
                {...control}
                value={draft.constraints}
                onChange={(event) => onFieldChange("constraints", event.target.value)}
                rows={2}
                className={controlClasses(Boolean(errors.constraints), "resize-y leading-relaxed")}
              />
            )}
          </Field>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-rule bg-surface-muted/30 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <Link href="/" className={buttonClasses("ghost", "md", "self-start sm:self-auto")}>
          Cancel
        </Link>
        <Button type="submit" variant="primary" className="w-full sm:w-auto">
          Continue to Right-size
        </Button>
      </div>
    </form>
  );
}
