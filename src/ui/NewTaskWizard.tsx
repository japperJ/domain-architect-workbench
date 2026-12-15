"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { FACTOR_KEYS, type FactorKey } from "@/domain/scoring";
import type { Tier } from "@/domain/tier";
import type { TaskDetail } from "@/domain/types";
import { ApiClientError, apiFetch } from "./api";
import { Callout } from "./Callout";
import { cn } from "./cn";
import { RequestStep } from "./wizard/RequestStep";
import { ReviewStep } from "./wizard/ReviewStep";
import { RightSizeStep } from "./wizard/RightSizeStep";
import {
  buildCreateTaskPayload,
  computeSizing,
  createEmptyDraft,
  firstErrorStep,
  unrenderedErrorsForStep,
  validateAllSteps,
  validateRequestStep,
  validateRightSizeStep,
  factorErrorKey,
  type FieldErrors,
  type WizardAiStatus,
  type WizardDraft,
  type WizardStep,
} from "./wizard/model";

const STEPS: ReadonlyArray<{ number: WizardStep; label: string }> = [
  { number: 1, label: "Request" },
  { number: 2, label: "Right-size" },
  { number: 3, label: "Review & generate" },
];

const REQUEST_FIELD_IDS: ReadonlyArray<readonly [string, string]> = [
  ["title", "task-title"],
  ["rawRequest", "task-raw-request"],
  ["desiredOutcome", "task-desired-outcome"],
  ["requester", "task-requester"],
  ["affectedSystems", "affected-system-input"],
  ["constraints", "task-constraints"],
];

/** Moves keyboard focus to the first highlighted field after client validation. */
function focusFirstInvalidRequestField(errors: FieldErrors): void {
  const entry = REQUEST_FIELD_IDS.find(([key]) => key in errors);
  if (entry) {
    document.getElementById(entry[1])?.focus();
  }
}

function focusFirstInvalidRightSizeField(errors: FieldErrors): void {
  const missingFactor = FACTOR_KEYS.find((key) => factorErrorKey(key) in errors);
  if (missingFactor) {
    document
      .querySelector<HTMLInputElement>(`input[name="${missingFactor}"][value="0"]`)
      ?.focus();
    return;
  }
  if ("override.tier" in errors) {
    document.getElementById("override-tier")?.focus();
    return;
  }
  if ("override.justification" in errors) {
    document.getElementById("override-justification")?.focus();
  }
}

type RequestTextField =
  | "title"
  | "rawRequest"
  | "desiredOutcome"
  | "requester"
  | "constraints";

interface AiStatusResponse {
  available: boolean;
  model: string | null;
}

function BackIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M11.5 4.5 6 10l5.5 5.5" />
    </svg>
  );
}

export function NewTaskWizard() {
  const router = useRouter();
  const [draft, setDraft] = useState<WizardDraft>(createEmptyDraft);
  const [step, setStep] = useState<WizardStep>(1);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [fieldBanner, setFieldBanner] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [aiStatus, setAiStatus] = useState<WizardAiStatus>({ status: "loading" });
  const [aiTailoring, setAiTailoring] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousStepRef = useRef<WizardStep>(1);
  const submitLockRef = useRef(false);

  // AI availability is read from the server on every visit to Review & generate
  // so environment changes take effect without a reload. When AI is
  // unavailable the choice is reset and no checkbox is rendered.
  useEffect(() => {
    if (step !== 3) {
      return;
    }
    let cancelled = false;
    apiFetch<AiStatusResponse>("/api/ai/status")
      .then((response) => {
        if (cancelled) {
          return;
        }
        const available =
          response.available === true && typeof response.model === "string";
        setAiStatus({
          status: "ready",
          available,
          model: typeof response.model === "string" ? response.model : null,
        });
        if (!available) {
          setAiTailoring(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAiStatus({ status: "ready", available: false, model: null });
          setAiTailoring(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [step]);

  useEffect(() => {
    if (previousStepRef.current !== step) {
      previousStepRef.current = step;
      window.scrollTo({ top: 0 });
      headingRef.current?.focus();
    }
  }, [step]);

  const sizing = useMemo(() => computeSizing(draft), [draft]);
  const unrenderedErrors = useMemo(
    () => unrenderedErrorsForStep(errors, step),
    [errors, step],
  );
  const hasFieldErrors = Object.keys(errors).length > 0;

  function resetFeedback() {
    setErrors({});
    setFieldBanner(null);
    setGeneralError(null);
  }

  function clearErrors(keys: string[]) {
    setErrors((current) => {
      if (Object.keys(current).length === 0) {
        return current;
      }
      const next = { ...current };
      let changed = false;
      for (const key of keys) {
        if (key in next) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }

  function handleTextField(field: RequestTextField, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    clearErrors([field]);
    setGeneralError(null);
  }

  function handleAffectedSystems(next: string[]) {
    setDraft((current) => ({ ...current, affectedSystems: next }));
    clearErrors(["affectedSystems"]);
    setGeneralError(null);
  }

  function handleRate(key: FactorKey, rating: number) {
    setDraft((current) => ({ ...current, ratings: { ...current.ratings, [key]: rating } }));
    clearErrors([`factorScores.${key}`, "override.tier"]);
    setGeneralError(null);
  }

  function handleOverrideEnabledChange(enabled: boolean) {
    setDraft((current) => ({ ...current, overrideEnabled: enabled }));
    clearErrors(enabled ? ["override"] : ["override", "override.tier", "override.justification"]);
    setGeneralError(null);
  }

  function handleOverrideTierChange(tier: Tier | "") {
    setDraft((current) => ({ ...current, overrideTier: tier }));
    clearErrors(["override.tier", "override"]);
    setGeneralError(null);
  }

  function handleOverrideJustificationChange(value: string) {
    setDraft((current) => ({ ...current, overrideJustification: value }));
    clearErrors(["override.justification", "override"]);
    setGeneralError(null);
  }

  function handleRequestContinue() {
    const stepErrors = validateRequestStep(draft);
    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      setFieldBanner("Check the highlighted fields to continue.");
      focusFirstInvalidRequestField(stepErrors);
      return;
    }
    resetFeedback();
    setStep(2);
  }

  function handleRightSizeContinue() {
    const stepErrors = validateRightSizeStep(draft);
    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      setFieldBanner("Check the highlighted fields to continue.");
      focusFirstInvalidRightSizeField(stepErrors);
      return;
    }
    resetFeedback();
    setStep(3);
  }

  function handleBackFromRightSize() {
    resetFeedback();
    setStep(1);
  }

  function handleBackFromReview() {
    if (submitting) {
      return;
    }
    resetFeedback();
    setStep(2);
  }

  async function handleCreate() {
    if (submitLockRef.current) {
      return;
    }
    const allErrors = validateAllSteps(draft);
    if (Object.keys(allErrors).length > 0) {
      setErrors(allErrors);
      setFieldBanner("Check the highlighted fields before creating the Task.");
      setGeneralError(null);
      setStep(firstErrorStep(allErrors));
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    resetFeedback();

    try {
      const aiRequested =
        aiStatus.status === "ready" && aiStatus.available && aiTailoring;
      const detail = await apiFetch<TaskDetail>("/api/tasks", {
        method: "POST",
        body: JSON.stringify(buildCreateTaskPayload(draft, { aiTailoring: aiRequested })),
      });
      router.push(`/tasks/${detail.id}`);
    } catch (error) {
      submitLockRef.current = false;
      setSubmitting(false);
      // The visible role="alert" banners (inline field summary or general
      // error) are the single announcements for a failed creation.
      if (error instanceof ApiClientError) {
        if (error.fields && Object.keys(error.fields).length > 0) {
          setErrors(error.fields);
          setFieldBanner(error.message);
          setStep(firstErrorStep(error.fields));
        } else {
          setGeneralError(error.message);
        }
      } else {
        setGeneralError(
          "Could not create the Task. Check that the local server is running and try again.",
        );
      }
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
      >
        <BackIcon />
        Back to dashboard
      </Link>

      <header className="mt-4 border-b border-rule pb-6">
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-primary">
          Drafting desk
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          New Task
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-muted">
          Capture the Intake, rate the seven Scoring Factors, and review the Output Pack before
          creating the Task.
        </p>

        <nav aria-label="New Task steps" className="mt-6">
          <ol className="grid gap-2 sm:grid-cols-3">
            {STEPS.map((item) => {
              const isCurrent = item.number === step;
              const isComplete = item.number < step;
              return (
                <li
                  key={item.number}
                  aria-current={isCurrent ? "step" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-md border px-3 py-2.5",
                    isCurrent
                      ? "border-primary bg-primary-soft"
                      : "border-rule bg-surface",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid h-6 w-6 shrink-0 place-items-center rounded-full border font-mono text-[11px]",
                      isCurrent
                        ? "border-primary bg-primary text-primary-ink"
                        : isComplete
                          ? "border-primary/40 bg-surface text-primary"
                          : "border-rule-strong text-ink-muted",
                    )}
                  >
                    {isComplete ? "✓" : item.number}
                  </span>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                      Step {item.number}
                      {isComplete ? <span className="sr-only"> (completed)</span> : null}
                    </span>
                    <span
                      className={cn(
                        "text-sm font-medium",
                        isCurrent ? "text-ink" : "text-ink-muted",
                      )}
                    >
                      {item.label}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        </nav>
      </header>

      <div className="mt-8">
        {fieldBanner && hasFieldErrors ? (
          <Callout tone="error" role="alert" className="mb-5">
            {fieldBanner}
          </Callout>
        ) : null}

        {step === 1 ? (
          <RequestStep
            draft={draft}
            errors={errors}
            unrenderedErrors={unrenderedErrors}
            headingRef={headingRef}
            onFieldChange={handleTextField}
            onAffectedSystemsChange={handleAffectedSystems}
            onContinue={handleRequestContinue}
          />
        ) : null}

        {step === 2 ? (
          <RightSizeStep
            draft={draft}
            errors={errors}
            unrenderedErrors={unrenderedErrors}
            headingRef={headingRef}
            onRate={handleRate}
            onOverrideEnabledChange={handleOverrideEnabledChange}
            onOverrideTierChange={handleOverrideTierChange}
            onOverrideJustificationChange={handleOverrideJustificationChange}
            onBack={handleBackFromRightSize}
            onContinue={handleRightSizeContinue}
          />
        ) : null}

        {step === 3 ? (
          <ReviewStep
            draft={draft}
            sizing={sizing}
            unrenderedErrors={unrenderedErrors}
            generalError={generalError}
            submitting={submitting}
            aiStatus={aiStatus}
            aiTailoring={aiTailoring}
            headingRef={headingRef}
            onAiTailoringChange={setAiTailoring}
            onBack={handleBackFromReview}
            onCreate={handleCreate}
          />
        ) : null}
      </div>
    </main>
  );
}
