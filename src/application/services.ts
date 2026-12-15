import { buildDeterministicPack, createArtifactContext } from "@/domain/artifacts/pack";
import type { ArtifactContext } from "@/domain/artifacts/types";
import {
  getSeedExample,
  listSeedExampleSummaries,
  type SeedExampleSummary,
} from "@/domain/examples";
import { buildCombinedMarkdown, buildExportZip, exportFilename } from "@/domain/export";
import {
  hasPackTierMismatch,
  planTierChange,
  type TierOverride,
  type TierOverrideInput,
} from "@/domain/tier";
import {
  copyAiTailoringMetadata,
  notRequestedAiTailoring,
  type AiTailoringMetadata,
  type ArtifactSnapshot,
  type Intake,
  type RevisionDetail,
  type TaskDetail,
  type TaskSummary,
} from "@/domain/types";
import { tailorPack } from "./ai-tailoring";
import {
  aiUnavailableError,
  notFoundError,
  revisionIsCurrentError,
  taskChangedError,
  validationError,
} from "./errors";
import type {
  AiClient,
  AiConfig,
  Clock,
  IdSource,
  RevisionRecord,
  TaskRecord,
  TaskRepository,
} from "./ports";
import {
  parseArtifactEditInput,
  parseCreateTaskInput,
  parseExportFormat,
  parseRegenerateInput,
  parseRevisionNumber,
  parseTierChangeInput,
} from "./requests";

export interface WorkbenchServiceDependencies {
  repository: TaskRepository;
  clock?: Clock;
  ids?: IdSource;
  /** Server-only AI Provider configuration; null means AI Tailoring is unavailable. */
  ai?: AiConfig | null;
  /** Real or injected AI Provider client paired with `ai`. */
  aiClient?: AiClient | null;
}

export interface ExportDownload {
  filename: string;
  contentType: "application/zip" | "text/markdown; charset=utf-8";
  body: Uint8Array<ArrayBuffer>;
}

export interface WorkbenchServices {
  listExamples(): Promise<SeedExampleSummary[]>;
  loadSeedExample(key: string): Promise<TaskDetail>;
  createTask(input: unknown): Promise<TaskDetail>;
  listTasks(): Promise<TaskSummary[]>;
  getTaskDetail(taskId: string): Promise<TaskDetail>;
  changeTier(taskId: string, input: unknown): Promise<TaskDetail>;
  regenerate(taskId: string, input?: unknown): Promise<TaskDetail>;
  editArtifact(taskId: string, artifactKey: string, input: unknown): Promise<TaskDetail>;
  getRevision(taskId: string, revisionNumber: unknown): Promise<RevisionDetail>;
  restoreRevision(taskId: string, revisionNumber: unknown): Promise<TaskDetail>;
  exportTask(taskId: string, format: unknown): Promise<ExportDownload>;
}

const systemClock: Clock = {
  now: () => new Date().toISOString(),
};

const uuidSource: IdSource = {
  next: () => crypto.randomUUID(),
};

/** Bound on optimistic Regeneration retries when the Task changes mid-flight. */
const MAX_REGENERATE_ATTEMPTS = 5;

function intakeFromTask(task: TaskRecord): Intake {
  return {
    title: task.title,
    rawRequest: task.rawRequest,
    desiredOutcome: task.desiredOutcome,
    requester: task.requester,
    affectedSystems: [...task.affectedSystems],
    constraints: task.constraints,
    factorScores: { ...task.factorScores },
  };
}

/**
 * True when every Task field that determines the Deterministic Pack and the AI
 * Tailoring prompt is unchanged between the snapshot used to build the pack and
 * the Task read inside the write transaction.
 */
function taskSnapshotMatches(snapshot: TaskRecord, current: TaskRecord): boolean {
  return (
    snapshot.title === current.title &&
    snapshot.rawRequest === current.rawRequest &&
    snapshot.desiredOutcome === current.desiredOutcome &&
    snapshot.requester === current.requester &&
    snapshot.constraints === current.constraints &&
    snapshot.effectiveTier === current.effectiveTier &&
    snapshot.tierRecommendation === current.tierRecommendation &&
    snapshot.totalScore === current.totalScore &&
    snapshot.affectedSystems.length === current.affectedSystems.length &&
    snapshot.affectedSystems.every((entry, index) => entry === current.affectedSystems[index]) &&
    (Object.keys(snapshot.factorScores) as Array<keyof typeof snapshot.factorScores>).every(
      (key) =>
        snapshot.factorScores[key] === current.factorScores[key] &&
        key in current.factorScores,
    ) &&
    snapshot.tierOverride?.tier === current.tierOverride?.tier &&
    snapshot.tierOverride?.justification === current.tierOverride?.justification
  );
}

/**
 * Application services for the workbench: Task Intake, initial deterministic
 * Generation, Tier changes, Revisions, and queries.
 */
export function createWorkbenchServices(
  dependencies: WorkbenchServiceDependencies,
): WorkbenchServices {
  const { repository } = dependencies;
  const clock = dependencies.clock ?? systemClock;
  const ids = dependencies.ids ?? uuidSource;
  const aiConfig = dependencies.ai ?? null;
  const aiClient = dependencies.aiClient ?? null;
  const aiAvailable = aiConfig !== null && aiClient !== null;

  function getTaskDetail(taskId: string): TaskDetail {
    const task = repository.getTask(taskId);
    if (!task) {
      throw notFoundError(`Task "${taskId}" was not found.`);
    }
    const latestRevision = repository.getLatestRevisionWithArtifacts(taskId);
    if (!latestRevision) {
      throw new Error(`Task "${taskId}" has no Revision.`);
    }
    return {
      ...task,
      latestRevisionNumber: latestRevision.number,
      latestRevision,
      revisions: repository.listRevisionSummaries(taskId),
      auditTrail: repository.listAuditEvents(taskId),
      packTierMismatch: hasPackTierMismatch(task.effectiveTier, latestRevision.packTier),
    };
  }

  /**
   * Builds the complete Deterministic Pack for an Intake and optional Tier
   * Override outside any SQLite transaction. The Artifacts feed both
   * deterministic Generation and AI Tailoring, so scoring, effective Tier, and
   * catalog membership are decided before any provider call.
   */
  function buildInitialDeterministicPack(
    intake: Intake,
    overrideInput: TierOverrideInput | null,
  ): { ctx: ArtifactContext; artifacts: ArtifactSnapshot[] } {
    // decidedAt is assigned when the Task is persisted; template rendering and
    // the AI Tailoring prompt never read it.
    const tierOverride: TierOverride | null = overrideInput
      ? { tier: overrideInput.tier, justification: overrideInput.justification, decidedAt: "" }
      : null;
    const ctx = createArtifactContext(intake, tierOverride);
    return { ctx, artifacts: buildDeterministicPack(ctx) };
  }

  /**
   * Atomically persists a new Task, its Revision 1, and the task_created +
   * pack_generated Audit Trail events. Must be called only after all
   * validation, availability guards, Deterministic Pack building, and AI
   * Tailoring have completed: no await may occur inside the transaction.
   */
  function persistInitialGeneration(
    intake: Intake,
    overrideInput: TierOverrideInput | null,
    ctx: ArtifactContext,
    artifacts: readonly ArtifactSnapshot[],
    aiTailoring: AiTailoringMetadata,
  ): string {
    const timestamp = clock.now();
    const taskId = ids.next();
    const revisionId = ids.next();

    const tierOverride: TierOverride | null = overrideInput
      ? { tier: overrideInput.tier, justification: overrideInput.justification, decidedAt: timestamp }
      : null;

    const task: TaskRecord = {
      id: taskId,
      ...intake,
      totalScore: ctx.totalScore,
      tierRecommendation: ctx.tierRecommendation,
      tierOverride,
      effectiveTier: ctx.effectiveTier,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const revision: RevisionRecord = {
      id: revisionId,
      taskId,
      number: 1,
      source: "generated",
      baseRevisionNumber: null,
      packTier: ctx.effectiveTier,
      createdAt: timestamp,
      aiTailoring,
    };

    repository.runInTransaction(() => {
      repository.insertTask(task);
      repository.insertRevision(revision, artifacts);
      repository.insertAuditEvent({
        taskId,
        type: "task_created",
        timestamp,
        revisionNumber: 1,
        details: {
          revisionNumber: 1,
          effectiveTier: ctx.effectiveTier,
          tierRecommendation: ctx.tierRecommendation,
          totalScore: ctx.totalScore,
          override: tierOverride
            ? { tier: tierOverride.tier, justification: tierOverride.justification }
            : null,
        },
      });
      repository.insertAuditEvent({
        taskId,
        type: "pack_generated",
        timestamp,
        revisionNumber: 1,
        details: {
          revisionNumber: 1,
          packTier: ctx.effectiveTier,
          source: "generated",
          aiOutcome: revision.aiTailoring.outcome,
        },
      });
    });

    return taskId;
  }

  async function listExamples(): Promise<SeedExampleSummary[]> {
    return listSeedExampleSummaries();
  }

  async function loadSeedExample(key: string): Promise<TaskDetail> {
    const example = getSeedExample(key);
    if (!example) {
      throw notFoundError(`Seed Example "${key}" was not found.`);
    }

    const intake: Intake = {
      title: example.intake.title,
      rawRequest: example.intake.rawRequest,
      desiredOutcome: example.intake.desiredOutcome,
      requester: example.intake.requester,
      affectedSystems: [...example.intake.affectedSystems],
      constraints: example.intake.constraints,
      factorScores: { ...example.intake.factorScores },
    };

    const { ctx, artifacts } = buildInitialDeterministicPack(intake, null);
    const taskId = persistInitialGeneration(
      intake,
      null,
      ctx,
      artifacts,
      notRequestedAiTailoring(),
    );
    return getTaskDetail(taskId);
  }

  /**
   * Creates a Task from a validated Intake. When AI Tailoring is requested and
   * available, the complete Deterministic Pack is built first and each Artifact
   * is tailored sequentially with the AI Provider outside any SQLite
   * transaction. Provider failures and Structure Validation failures fall back
   * per Artifact, so the Task is always created with a complete pack.
   * Requesting AI Tailoring while unavailable is rejected with 409 before any
   * clock tick, ID allocation, provider call, or database write.
   */
  async function createTask(input: unknown): Promise<TaskDetail> {
    const parsed = parseCreateTaskInput(input);
    // The guard runs after body validation, before any clock, ID, database
    // write, or AI Provider call.
    if (parsed.aiTailoring && !aiAvailable) {
      throw aiUnavailableError();
    }

    const { ctx, artifacts: deterministicPack } = buildInitialDeterministicPack(
      parsed.intake,
      parsed.override,
    );

    let artifacts = deterministicPack;
    let aiTailoring = notRequestedAiTailoring();
    if (parsed.aiTailoring && aiConfig !== null && aiClient !== null) {
      const tailored = await tailorPack({
        pack: deterministicPack,
        ctx,
        client: aiClient,
        model: aiConfig.model,
      });
      artifacts = tailored.artifacts;
      aiTailoring = tailored.aiTailoring;
    }

    const taskId = persistInitialGeneration(
      parsed.intake,
      parsed.override,
      ctx,
      artifacts,
      aiTailoring,
    );
    return getTaskDetail(taskId);
  }

  async function listTasks(): Promise<TaskSummary[]> {
    return repository.listTaskSummaries();
  }

  async function changeTier(taskId: string, input: unknown): Promise<TaskDetail> {
    const parsed = parseTierChangeInput(input);

    repository.runInTransaction(() => {
      const task = repository.getTask(taskId);
      if (!task) {
        throw notFoundError(`Task "${taskId}" was not found.`);
      }

      const plan = planTierChange(
        {
          effectiveTier: task.effectiveTier,
          tierRecommendation: task.tierRecommendation,
          tierOverride: task.tierOverride,
        },
        parsed,
      );

      if (plan.kind === "invalid") {
        throw validationError("The Tier change contains invalid or missing fields.", plan.fields);
      }
      if (plan.kind === "noop") {
        return;
      }

      // Only real changes consume clock time and touch the Task / Audit Trail.
      const timestamp = clock.now();
      if (plan.kind === "clear") {
        repository.updateTaskTier(taskId, {
          tierOverride: null,
          effectiveTier: plan.toTier,
          updatedAt: timestamp,
        });
        repository.insertAuditEvent({
          taskId,
          type: "tier_override_cleared",
          timestamp,
          revisionNumber: null,
          details: { fromTier: plan.fromTier, toTier: plan.toTier },
        });
        return;
      }

      const tierOverride: TierOverride = {
        tier: plan.tier,
        justification: plan.justification,
        decidedAt: timestamp,
      };
      repository.updateTaskTier(taskId, {
        tierOverride,
        effectiveTier: plan.toTier,
        updatedAt: timestamp,
      });
      repository.insertAuditEvent({
        taskId,
        type: "tier_overridden",
        timestamp,
        revisionNumber: null,
        details: {
          fromTier: plan.fromTier,
          toTier: plan.toTier,
          justification: plan.justification,
        },
      });
    });

    return getTaskDetail(taskId);
  }

  /**
   * Regenerates the Output Pack from the Task's current Intake and effective
   * Tier as a new `regenerated` Revision. When AI Tailoring is requested and
   * available, the full Deterministic Pack is built first and each Artifact is
   * tailored sequentially with the AI Provider outside any SQLite transaction.
   * Provider failures and Structure Validation failures fall back per Artifact
   * and Regeneration still persists the complete pack. Requesting AI Tailoring
   * while unavailable is rejected with 409 before any clock tick, ID
   * allocation, or database write.
   */
  async function regenerate(taskId: string, input: unknown = {}): Promise<TaskDetail> {
    const parsed = parseRegenerateInput(input);

    // Optimistic retry loop: build the Deterministic Pack and run AI Tailoring
    // outside any transaction, then commit only when the Task snapshot still
    // matches inside the synchronous write transaction. A concurrent Tier
    // change re-runs the whole pipeline for the new effective Tier.
    for (let attempt = 0; attempt < MAX_REGENERATE_ATTEMPTS; attempt += 1) {
      const existingTask = repository.getTask(taskId);
      if (!existingTask) {
        throw notFoundError(`Task "${taskId}" was not found.`);
      }
      // The guard runs after body validation and Task lookup, before any clock,
      // ID, database write, or AI Provider call.
      if (parsed.aiTailoring && !aiAvailable) {
        throw aiUnavailableError();
      }

      const intake = intakeFromTask(existingTask);
      const ctx = createArtifactContext(intake, existingTask.tierOverride);
      const deterministicPack = buildDeterministicPack(ctx);

      let artifacts = deterministicPack;
      let aiTailoring = notRequestedAiTailoring();
      if (parsed.aiTailoring && aiConfig !== null && aiClient !== null) {
        const tailored = await tailorPack({
          pack: deterministicPack,
          ctx,
          client: aiClient,
          model: aiConfig.model,
        });
        artifacts = tailored.artifacts;
        aiTailoring = tailored.aiTailoring;
      }

      const committed = repository.runInTransaction(() => {
        const task = repository.getTask(taskId);
        if (!task) {
          throw notFoundError(`Task "${taskId}" was not found.`);
        }
        if (!taskSnapshotMatches(existingTask, task)) {
          return false;
        }

        const timestamp = clock.now();
        const number = repository.getNextRevisionNumber(taskId);
        const revision: RevisionRecord = {
          id: ids.next(),
          taskId,
          number,
          source: "regenerated",
          baseRevisionNumber: null,
          packTier: ctx.effectiveTier,
          createdAt: timestamp,
          aiTailoring,
        };

        repository.insertRevision(revision, artifacts);
        repository.touchTaskUpdatedAt(taskId, timestamp);
        repository.insertAuditEvent({
          taskId,
          type: "pack_generated",
          timestamp,
          revisionNumber: number,
          details: {
            revisionNumber: number,
            packTier: ctx.effectiveTier,
            source: "regenerated",
            aiOutcome: revision.aiTailoring.outcome,
          },
        });
        return true;
      });

      if (committed) {
        return getTaskDetail(taskId);
      }
    }

    throw taskChangedError(
      "The Task changed while the Output Pack was being regenerated. Try again.",
    );
  }

  /**
   * Saves one Artifact's Markdown as a new edited Revision of the latest
   * Revision. Every other Artifact is copied unchanged, and the base Revision's
   * pack Tier and AI Tailoring metadata are carried forward verbatim.
   */
  async function editArtifact(
    taskId: string,
    artifactKey: string,
    input: unknown,
  ): Promise<TaskDetail> {
    const parsed = parseArtifactEditInput(input);

    repository.runInTransaction(() => {
      const task = repository.getTask(taskId);
      if (!task) {
        throw notFoundError(`Task "${taskId}" was not found.`);
      }
      const baseRevision = repository.getLatestRevisionWithArtifacts(taskId);
      if (!baseRevision) {
        throw new Error(`Task "${taskId}" has no Revision.`);
      }
      const target = baseRevision.artifacts.find((artifact) => artifact.key === artifactKey);
      if (!target) {
        throw notFoundError(
          `Artifact "${artifactKey}" was not found in the latest Revision.`,
        );
      }

      const markdown = parsed.markdown.trim();
      if (markdown.length === 0) {
        throw validationError("The Artifact edit contains invalid or missing fields.", {
          markdown: "Enter non-empty Markdown for the Artifact.",
        });
      }

      const timestamp = clock.now();
      const number = repository.getNextRevisionNumber(taskId);
      const artifacts = baseRevision.artifacts.map((artifact) =>
        artifact.key === artifactKey ? { ...artifact, markdown } : { ...artifact },
      );
      const revision: RevisionRecord = {
        id: ids.next(),
        taskId,
        number,
        source: "edited",
        baseRevisionNumber: baseRevision.number,
        packTier: baseRevision.packTier,
        createdAt: timestamp,
        aiTailoring: copyAiTailoringMetadata(baseRevision.aiTailoring),
      };

      repository.insertRevision(revision, artifacts);
      repository.touchTaskUpdatedAt(taskId, timestamp);
      repository.insertAuditEvent({
        taskId,
        type: "artifact_edited",
        timestamp,
        revisionNumber: number,
        details: {
          artifactKey,
          baseRevisionNumber: baseRevision.number,
          revisionNumber: number,
        },
      });
    });

    return getTaskDetail(taskId);
  }

  /**
   * Reads one Revision's full snapshot without mutating the Task or history.
   * Unknown Tasks, unknown Revisions, and non-integer numbers are all 404.
   */
  async function getRevision(taskId: string, revisionNumber: unknown): Promise<RevisionDetail> {
    const number = parseRevisionNumber(revisionNumber);
    if (number === null) {
      throw notFoundError(`Revision "${String(revisionNumber)}" was not found.`);
    }
    const task = repository.getTask(taskId);
    if (!task) {
      throw notFoundError(`Task "${taskId}" was not found.`);
    }
    const revision = repository.getRevisionWithArtifacts(taskId, number);
    if (!revision) {
      throw notFoundError(`Revision ${number} was not found for Task "${taskId}".`);
    }
    return revision;
  }

  /**
   * Restores an earlier Revision by appending a new `restored` Revision that
   * copies the source Revision's full Artifact snapshot, pack Tier, and AI
   * Tailoring metadata verbatim. The Task's Intake, scoring, Tier Override, and
   * effective Tier are left untouched, and earlier Revisions are never changed.
   */
  async function restoreRevision(
    taskId: string,
    revisionNumber: unknown,
  ): Promise<TaskDetail> {
    const number = parseRevisionNumber(revisionNumber);
    if (number === null) {
      throw notFoundError(`Revision "${String(revisionNumber)}" was not found.`);
    }

    repository.runInTransaction(() => {
      const task = repository.getTask(taskId);
      if (!task) {
        throw notFoundError(`Task "${taskId}" was not found.`);
      }
      const sourceRevision = repository.getRevisionWithArtifacts(taskId, number);
      if (!sourceRevision) {
        throw notFoundError(`Revision ${number} was not found for Task "${taskId}".`);
      }
      const latestRevision = repository.getLatestRevisionWithArtifacts(taskId);
      if (!latestRevision) {
        throw new Error(`Task "${taskId}" has no Revision.`);
      }
      if (sourceRevision.number === latestRevision.number) {
        throw revisionIsCurrentError();
      }

      // Only real Restores consume clock time and IDs.
      const timestamp = clock.now();
      const nextNumber = repository.getNextRevisionNumber(taskId);
      const artifacts = sourceRevision.artifacts.map((artifact) => ({ ...artifact }));
      const revision: RevisionRecord = {
        id: ids.next(),
        taskId,
        number: nextNumber,
        source: "restored",
        baseRevisionNumber: sourceRevision.number,
        packTier: sourceRevision.packTier,
        createdAt: timestamp,
        aiTailoring: copyAiTailoringMetadata(sourceRevision.aiTailoring),
      };

      repository.insertRevision(revision, artifacts);
      repository.touchTaskUpdatedAt(taskId, timestamp);
      repository.insertAuditEvent({
        taskId,
        type: "revision_restored",
        timestamp,
        revisionNumber: nextNumber,
        details: {
          sourceRevisionNumber: sourceRevision.number,
          revisionNumber: nextNumber,
          packTier: sourceRevision.packTier,
        },
      });
    });

    return getTaskDetail(taskId);
  }

  /**
   * Formats the Task's latest Revision as a read-only ZIP or combined Markdown
   * download. Formatting runs after the Revision read and outside any SQLite
   * transaction; no Revision, Audit Trail event, or `updatedAt` change occurs.
   */
  async function exportTask(taskId: string, rawFormat: unknown): Promise<ExportDownload> {
    const format = parseExportFormat(rawFormat);
    const task = repository.getTask(taskId);
    if (!task) {
      throw notFoundError(`Task "${taskId}" was not found.`);
    }
    const revision = repository.getLatestRevisionWithArtifacts(taskId);
    if (!revision) {
      throw new Error(`Task "${taskId}" has no Revision.`);
    }

    const exportedAt = clock.now();
    if (format === "zip") {
      return {
        filename: exportFilename(task.title, revision, "zip"),
        contentType: "application/zip",
        body: buildExportZip({ task, revision, exportedAt }),
      };
    }
    return {
      filename: exportFilename(task.title, revision, "markdown"),
      contentType: "text/markdown; charset=utf-8",
      body: new TextEncoder().encode(
        buildCombinedMarkdown({ task, revision, exportedAt }),
      ),
    };
  }

  return {
    listExamples,
    loadSeedExample,
    createTask,
    listTasks,
    getTaskDetail: async (taskId: string) => getTaskDetail(taskId),
    changeTier,
    regenerate,
    editArtifact,
    getRevision,
    restoreRevision,
    exportTask,
  };
}
