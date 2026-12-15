"use client";

import { useRef, useState, type FormEvent } from "react";

import { TIERS, isTier, tierLabel, type Tier } from "@/domain/tier";
import type { TaskDetail } from "@/domain/types";
import { ApiClientError, apiFetch } from "./api";
import { Button } from "./Button";
import { Callout } from "./Callout";
import { Dialog } from "./Dialog";
import { Field, controlClasses } from "./Field";
import { useNotice } from "./NoticeProvider";
import { OverrideBadge, TierBadge } from "./TierBadge";

interface ChangeTierFieldErrors {
  tier?: string;
  justification?: string;
}

function describeSaveOutcome(previous: TaskDetail, updated: TaskDetail): string {
  const effective = tierLabel(updated.effectiveTier);
  if (!previous.tierOverride && !updated.tierOverride) {
    return `No change to the effective Tier. Effective Tier: ${effective}.`;
  }
  if (previous.tierOverride && !updated.tierOverride) {
    return `Tier Override cleared. Effective Tier: ${effective}.`;
  }
  if (
    previous.tierOverride &&
    updated.tierOverride &&
    previous.tierOverride.tier === updated.tierOverride.tier &&
    previous.tierOverride.justification === updated.tierOverride.justification
  ) {
    return `No change to the effective Tier. Effective Tier: ${effective}.`;
  }
  if (previous.tierOverride && updated.tierOverride) {
    return `Tier Override updated. Effective Tier: ${effective}.`;
  }
  return `Tier Override set. Effective Tier: ${effective}.`;
}

/**
 * Change tier dialog: shows the Tier Recommendation, lets the architect choose
 * a Tier (selecting the recommendation clears any Tier Override) with a
 * conditional required justification, validates client-side, and maps server
 * validation errors back inline. Changing tier never creates a Revision.
 */
export function ChangeTierDialog({
  detail,
  onClose,
  onUpdated,
}: {
  detail: TaskDetail;
  onClose(): void;
  onUpdated(updated: TaskDetail): void;
}) {
  const { announce } = useNotice();
  const [tier, setTier] = useState<Tier>(detail.effectiveTier);
  const [justification, setJustification] = useState(detail.tierOverride?.justification ?? "");
  const [fieldErrors, setFieldErrors] = useState<ChangeTierFieldErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const selectRef = useRef<HTMLSelectElement>(null);
  const justificationRef = useRef<HTMLTextAreaElement>(null);

  const recommendation = detail.tierRecommendation;
  const needsJustification = tier !== recommendation;

  function requestClose() {
    if (submitting) {
      return;
    }
    onClose();
  }

  function validate(): ChangeTierFieldErrors {
    const errors: ChangeTierFieldErrors = {};
    if (!isTier(tier)) {
      errors.tier = "Select a valid Tier.";
    }
    if (tier !== recommendation && justification.trim().length === 0) {
      errors.justification = "Enter a justification for the Tier Override.";
    }
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) {
      return;
    }

    const errors = validate();
    if (errors.tier || errors.justification) {
      setFieldErrors(errors);
      setGeneralError(null);
      if (errors.tier) {
        selectRef.current?.focus();
      } else {
        justificationRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setGeneralError(null);
    setSubmitting(true);

    try {
      const payload: { tier: Tier; justification?: string } = { tier };
      if (needsJustification) {
        payload.justification = justification.trim();
      }
      const updated = await apiFetch<TaskDetail>(
        `/api/tasks/${encodeURIComponent(detail.id)}/tier`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      );
      const message = describeSaveOutcome(detail, updated);
      onUpdated(updated);
      announce(message);
      setSubmitting(false);
      onClose();
    } catch (error) {
      setSubmitting(false);
      if (error instanceof ApiClientError) {
        if (error.status === 400 && error.fields) {
          const nextFieldErrors: ChangeTierFieldErrors = {};
          const unmapped: string[] = [];
          for (const [key, message] of Object.entries(error.fields)) {
            if (key === "tier") {
              nextFieldErrors.tier = message;
            } else if (key === "justification") {
              nextFieldErrors.justification = message;
            } else {
              unmapped.push(`${key}: ${message}`);
            }
          }
          setFieldErrors(nextFieldErrors);
          if (unmapped.length > 0) {
            setGeneralError(`${error.message} ${unmapped.join(" ")}`);
          } else if (!nextFieldErrors.tier && !nextFieldErrors.justification) {
            setGeneralError(error.message);
          } else {
            setGeneralError(null);
          }
          if (nextFieldErrors.tier) {
            selectRef.current?.focus();
          } else if (nextFieldErrors.justification) {
            justificationRef.current?.focus();
          }
          announce(`The Tier change was rejected. ${error.message}`);
        } else {
          setGeneralError(error.message);
          announce(`Could not save the Tier change. ${error.message}`);
        }
      } else {
        const message =
          "Could not save the Tier change. Check that the local server is running and try again.";
        setGeneralError(message);
        announce(message);
      }
    }
  }

  return (
    <Dialog
      open
      onClose={requestClose}
      titleId="change-tier-dialog-title"
      describedById="change-tier-dialog-description"
      initialFocusRef={selectRef}
      className="sm:max-w-lg"
    >
      <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
            Task Workspace · Right-sizing
          </p>
          <h2
            id="change-tier-dialog-title"
            className="mt-1 font-serif text-xl font-semibold text-ink"
          >
            Change tier
          </h2>
        </div>
        <Button variant="ghost" size="sm" onClick={requestClose} disabled={submitting}>
          Close
        </Button>
      </div>

      <form noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="space-y-5 overflow-y-auto px-5 py-5">
          <p
            id="change-tier-dialog-description"
            className="text-sm leading-relaxed text-ink-muted"
          >
            Choose the Tier Recommendation to clear any Tier Override, or select a different Tier
            and record a justification. Changing the effective Tier does not create a Revision or
            regenerate the Output Pack.
          </p>

          <dl className="space-y-3 rounded-md border border-rule bg-surface-muted/40 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                Tier Recommendation
              </dt>
              <dd>
                <TierBadge tier={recommendation} />
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                Current effective Tier
              </dt>
              <dd className="flex flex-wrap items-center gap-2">
                <TierBadge tier={detail.effectiveTier} />
                {detail.tierOverride ? <OverrideBadge /> : null}
              </dd>
            </div>
          </dl>

          {generalError ? (
            <Callout tone="error" role="alert">
              {generalError}
            </Callout>
          ) : null}

          <Field
            id="change-tier-select"
            label="Tier"
            hint={`Select the Tier Recommendation (${tierLabel(recommendation)}) to follow rule-based right-sizing, or another Tier to record a Tier Override.`}
            error={fieldErrors.tier}
          >
            {(control) => (
              <select
                {...control}
                ref={selectRef}
                value={tier}
                onChange={(event) => {
                  const value = event.target.value;
                  if (!isTier(value)) {
                    return;
                  }
                  setTier(value);
                  setFieldErrors((current) => ({
                    ...current,
                    tier: undefined,
                    justification: value === recommendation ? undefined : current.justification,
                  }));
                  setGeneralError(null);
                }}
                className={controlClasses(Boolean(fieldErrors.tier), "h-10 pr-8")}
              >
                {TIERS.map((option) => (
                  <option key={option.slug} value={option.slug}>
                    {option.label}
                    {option.slug === recommendation ? " (Tier Recommendation)" : ""}
                  </option>
                ))}
              </select>
            )}
          </Field>

          {needsJustification ? (
            <Field
              id="change-tier-justification"
              label="Justification"
              required
              hint="Explain why the effective Tier should differ from the Tier Recommendation. A Tier Override needs a non-empty justification."
              error={fieldErrors.justification}
            >
              {(control) => (
                <textarea
                  {...control}
                  ref={justificationRef}
                  value={justification}
                  onChange={(event) => {
                    setJustification(event.target.value);
                    if (fieldErrors.justification) {
                      setFieldErrors((current) => ({ ...current, justification: undefined }));
                    }
                    if (generalError) {
                      setGeneralError(null);
                    }
                  }}
                  rows={4}
                  className={controlClasses(
                    Boolean(fieldErrors.justification),
                    "resize-y leading-relaxed",
                  )}
                />
              )}
            </Field>
          ) : (
            <p className="rounded-md border border-rule bg-surface-muted/40 px-4 py-3 text-sm leading-relaxed text-ink-muted">
              {detail.tierOverride
                ? `Selecting the Tier Recommendation (${tierLabel(recommendation)}) clears the current Tier Override.`
                : `The effective Tier follows the Tier Recommendation (${tierLabel(recommendation)}); no Tier Override is recorded.`}
            </p>
          )}
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-rule px-5 py-4 sm:flex-row sm:items-center sm:justify-end">
          <Button
            variant="ghost"
            onClick={requestClose}
            disabled={submitting}
            className="self-start sm:self-auto"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={submitting}
            aria-busy={submitting || undefined}
            className="w-full sm:w-auto"
          >
            {submitting ? (
              <>
                <span
                  aria-hidden="true"
                  className="draft-spinner h-3.5 w-3.5 rounded-full border-2 border-primary-ink/40 border-t-primary-ink"
                />
                Saving tier…
              </>
            ) : (
              "Save tier"
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
