"use client";

import type { RefObject } from "react";

import {
  MAX_TOTAL_SCORE,
  SCORING_FACTORS,
  TIER_THRESHOLDS,
  type FactorKey,
} from "@/domain/scoring";
import { TIERS, isTier, tierLabel, type Tier } from "@/domain/tier";
import { Button } from "../Button";
import { Callout } from "../Callout";
import { Field, controlClasses } from "../Field";
import { OverrideBadge, TierBadge } from "../TierBadge";
import { cn } from "../cn";
import {
  FACTOR_COUNT,
  computeSizing,
  errorFieldLabel,
  factorErrorKey,
  type FieldErrors,
  type WizardDraft,
} from "./model";

function FactorCard({
  factor,
  index,
  value,
  error,
  onRate,
}: {
  factor: (typeof SCORING_FACTORS)[number];
  index: number;
  value: number | undefined;
  error: string | undefined;
  onRate(rating: number): void;
}) {
  const errorId = `factor-${factor.key}-error`;
  return (
    <fieldset
      aria-describedby={error ? errorId : undefined}
      className={cn(
        "min-w-0 rounded-lg border bg-surface p-4 shadow-[0_1px_0_var(--rule)] sm:p-5",
        error ? "border-danger" : "border-rule",
      )}
    >
      <legend className="sr-only">{factor.label}</legend>
      <div aria-hidden="true" className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex items-baseline gap-2.5">
          <span className="font-mono text-[11px] tabular-nums text-ink-muted">
            {String(index + 1).padStart(2, "0")}
          </span>
          <span className="font-serif text-lg font-semibold leading-snug text-ink">
            {factor.label}
          </span>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
          {value === undefined ? "Not rated" : `Rated ${value} / 3`}
        </span>
      </div>

      <div className="mt-3 grid gap-2">
        {factor.anchors.map((anchor, rating) => {
          const id = `factor-${factor.key}-${rating}`;
          const checked = value === rating;
          return (
            <label
              key={rating}
              htmlFor={id}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus",
                checked
                  ? "border-primary bg-primary-soft"
                  : "border-rule bg-surface hover:bg-surface-muted/60",
              )}
            >
              <input
                id={id}
                type="radio"
                name={factor.key}
                value={rating}
                checked={checked}
                onChange={() => onRate(rating)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
              />
              <span
                className={cn(
                  "mt-px inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border font-mono text-[11px] font-medium tabular-nums",
                  checked
                    ? "border-primary bg-primary text-primary-ink"
                    : "border-rule-strong bg-surface text-ink",
                )}
              >
                {rating}
              </span>
              <span className="min-w-0 text-sm leading-relaxed text-ink">{anchor}</span>
            </label>
          );
        })}
      </div>

      {error ? (
        <p id={errorId} className="mt-2 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function SizingSummary({ sizing }: { sizing: ReturnType<typeof computeSizing> }) {
  return (
    <div aria-live="polite" className="mt-4 space-y-4">
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
          Total score
        </p>
        <p className="mt-1 font-serif text-4xl font-semibold tabular-nums text-ink">
          {sizing.totalScore} <span className="font-sans text-lg font-medium text-ink-muted">/ {MAX_TOTAL_SCORE}</span>
        </p>
        <p className="mt-1 text-xs text-ink-muted">
          {sizing.ratedCount} of {FACTOR_COUNT} Scoring Factors rated
        </p>
      </div>

      <div className="border-t border-rule pt-3">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-ink">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
            Tier Recommendation:
          </span>{" "}
          <TierBadge tier={sizing.tierRecommendation} />
        </p>
        {!sizing.complete ? (
          <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
            Provisional based on ratings so far. Rate all seven Scoring Factors for the final Tier
            Recommendation.
          </p>
        ) : null}
      </div>

      <div className="border-t border-rule pt-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-ink">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
            Effective Tier:
          </span>{" "}
          <TierBadge tier={sizing.effectiveTier} />
          {sizing.override ? <OverrideBadge /> : null}
        </div>
        {sizing.overrideRequested && !sizing.override ? (
          <p className="mt-1.5 text-xs leading-relaxed text-caution">
            Tier Override incomplete. Choose a Tier different from the Tier Recommendation and add
            a justification; until then the effective Tier follows the Tier Recommendation.
          </p>
        ) : null}
        {sizing.override ? (
          <p className="mt-2 break-words text-sm leading-relaxed text-ink">
            <span className="font-medium">Justification:</span> {sizing.override.justification}
          </p>
        ) : null}
      </div>

      <div className="border-t border-rule pt-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
          Tier bands
        </p>
        <ul className="mt-1.5 space-y-1 text-xs text-ink-muted">
          {TIER_THRESHOLDS.map((band) => (
            <li
              key={band.tier}
              className={cn(
                "flex items-baseline justify-between gap-2",
                sizing.tierRecommendation === band.tier && "font-medium text-ink",
              )}
            >
              <span className="font-mono tabular-nums">
                {band.min}–{band.max}
              </span>
              <span>{band.label}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export interface RightSizeStepProps {
  draft: WizardDraft;
  errors: FieldErrors;
  unrenderedErrors: Array<{ key: string; message: string }>;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onRate(key: FactorKey, rating: number): void;
  onOverrideEnabledChange(enabled: boolean): void;
  onOverrideTierChange(tier: Tier | ""): void;
  onOverrideJustificationChange(value: string): void;
  onBack(): void;
  onContinue(): void;
}

export function RightSizeStep({
  draft,
  errors,
  unrenderedErrors,
  headingRef,
  onRate,
  onOverrideEnabledChange,
  onOverrideTierChange,
  onOverrideJustificationChange,
  onBack,
  onContinue,
}: RightSizeStepProps) {
  const sizing = computeSizing(draft);
  const overrideTierError = errors["override.tier"];
  const overrideJustificationError = errors["override.justification"];

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onContinue();
      }}
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"
    >
      <section
        aria-labelledby="right-sizing-summary-heading"
        className="order-1 min-w-0 rounded-lg border border-rule bg-surface p-5 shadow-[0_1px_0_var(--rule)] lg:sticky lg:top-24 lg:order-2 lg:self-start"
      >
        <div className="flex items-baseline justify-between gap-2 border-b border-rule pb-3">
          <h2 id="right-sizing-summary-heading" className="font-serif text-lg font-semibold text-ink">
            Right-sizing summary
          </h2>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
            Live
          </span>
        </div>
        <SizingSummary sizing={sizing} />
      </section>

      <div className="order-2 min-w-0 space-y-5 lg:order-1">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
            Step 2 of 3 · Tier Scoring Model
          </p>
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="mt-1 font-serif text-2xl font-semibold tracking-tight text-ink focus:outline-none"
          >
            Right-size
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-muted">
            Rate all seven Scoring Factors from 0 to 3 using the anchor descriptions. The Tier
            Scoring Model sums the ratings into a total from 0 to 21 and a Tier Recommendation.
          </p>
        </div>

        {unrenderedErrors.length > 0 ? (
          <Callout tone="error" role="alert">
            <ul className="space-y-1">
              {unrenderedErrors.map((entry) => (
                <li key={entry.key}>
                  <span className="font-semibold">{errorFieldLabel(entry.key)}:</span> {entry.message}
                </li>
              ))}
            </ul>
          </Callout>
        ) : null}

        <div className="space-y-4">
          {SCORING_FACTORS.map((factor, index) => (
            <FactorCard
              key={factor.key}
              factor={factor}
              index={index}
              value={draft.ratings[factor.key]}
              error={errors[factorErrorKey(factor.key)]}
              onRate={(rating) => onRate(factor.key, rating)}
            />
          ))}
        </div>

        <fieldset
          className={cn(
            "min-w-0 rounded-lg border p-4 shadow-[0_1px_0_var(--rule)] sm:p-5",
            draft.overrideEnabled
              ? "border-caution-rule bg-caution-surface/40"
              : "border-rule bg-surface",
          )}
          aria-describedby="tier-override-hint"
        >
          <legend className="sr-only">Tier decision</legend>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-serif text-lg font-semibold text-ink">Tier decision</h3>
            {draft.overrideEnabled ? <OverrideBadge /> : null}
          </div>
          <p id="tier-override-hint" className="mt-1 text-sm leading-relaxed text-ink-muted">
            Keep the Tier Recommendation, or override it with a different Tier and a written
            justification.
          </p>

          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <label
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus",
                !draft.overrideEnabled
                  ? "border-primary bg-primary-soft text-ink"
                  : "border-rule bg-surface text-ink hover:bg-surface-muted/60",
              )}
            >
              <input
                type="radio"
                name="tierDecision"
                value="recommendation"
                checked={!draft.overrideEnabled}
                onChange={() => onOverrideEnabledChange(false)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
              />
              <span className="leading-snug">Keep Tier Recommendation</span>
            </label>
            <label
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus",
                draft.overrideEnabled
                  ? "border-caution-rule bg-caution-surface text-ink"
                  : "border-rule bg-surface text-ink hover:bg-surface-muted/60",
              )}
            >
              <input
                type="radio"
                name="tierDecision"
                value="override"
                checked={draft.overrideEnabled}
                onChange={() => onOverrideEnabledChange(true)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
              />
              <span className="leading-snug">Override Tier Recommendation</span>
            </label>
          </div>

          {draft.overrideEnabled ? (
            <div className="mt-5 grid gap-5 border-t border-caution-rule/60 pt-5">
              <Field
                id="override-tier"
                label="Override Tier"
                hint={`Choose a Tier other than the Tier Recommendation (${tierLabel(sizing.tierRecommendation)}).`}
                error={overrideTierError}
              >
                {(control) => (
                  <select
                    {...control}
                    value={draft.overrideTier}
                    onChange={(event) => {
                      const value = event.target.value;
                      onOverrideTierChange(isTier(value) ? value : "");
                    }}
                    className={controlClasses(Boolean(overrideTierError), "h-10 pr-8")}
                  >
                    <option value="">Select a Tier…</option>
                    {TIERS.map((tier) => (
                      <option key={tier.slug} value={tier.slug}>
                        {tier.label}
                        {tier.slug === sizing.tierRecommendation ? " (Tier Recommendation)" : ""}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field
                id="override-justification"
                label="Justification"
                hint="Explain why the effective Tier should differ from the Tier Recommendation. A Tier Override needs a non-empty justification."
                error={overrideJustificationError}
              >
                {(control) => (
                  <textarea
                    {...control}
                    value={draft.overrideJustification}
                    onChange={(event) => onOverrideJustificationChange(event.target.value)}
                    rows={3}
                    className={controlClasses(Boolean(overrideJustificationError), "resize-y leading-relaxed")}
                  />
                )}
              </Field>
            </div>
          ) : null}
        </fieldset>
      </div>

      <div className="order-3 flex flex-col-reverse gap-3 border-t border-rule pt-4 sm:flex-row sm:items-center sm:justify-between lg:col-span-2">
        <Button variant="ghost" onClick={onBack} className="self-start sm:self-auto">
          Back to Request
        </Button>
        <Button type="submit" variant="primary" className="w-full sm:w-auto">
          Continue to Review
        </Button>
      </div>
    </form>
  );
}
