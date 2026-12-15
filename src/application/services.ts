import { buildDeterministicPack, createArtifactContext } from "@/domain/artifacts/pack";
import {
  getSeedExample,
  listSeedExampleSummaries,
  type SeedExampleSummary,
} from "@/domain/examples";
import type { TierOverride, TierOverrideInput } from "@/domain/tier";
import {
  notRequestedAiTailoring,
  type Intake,
  type TaskDetail,
  type TaskSummary,
} from "@/domain/types";
import { aiUnavailableError, notFoundError } from "./errors";
import type { Clock, IdSource, RevisionRecord, TaskRecord, TaskRepository } from "./ports";
import { parseCreateTaskInput } from "./requests";

export interface WorkbenchServiceDependencies {
  repository: TaskRepository;
  clock?: Clock;
  ids?: IdSource;
}

export interface WorkbenchServices {
  listExamples(): Promise<SeedExampleSummary[]>;
  loadSeedExample(key: string): Promise<TaskDetail>;
  createTask(input: unknown): Promise<TaskDetail>;
  listTasks(): Promise<TaskSummary[]>;
  getTaskDetail(taskId: string): Promise<TaskDetail>;
}

const systemClock: Clock = {
  now: () => new Date().toISOString(),
};

const uuidSource: IdSource = {
  next: () => crypto.randomUUID(),
};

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
      packTierMismatch: latestRevision.packTier !== task.effectiveTier,
    };
  }

  /**
   * Atomically persists a new Task, its deterministic Revision 1, and the
   * task_created + pack_generated Audit Trail events. Must be called only after
   * all validation and availability guards have passed.
   */
  function persistInitialGeneration(
    intake: Intake,
    overrideInput: TierOverrideInput | null,
  ): string {
    const timestamp = clock.now();
    const taskId = ids.next();
    const revisionId = ids.next();

    const tierOverride: TierOverride | null = overrideInput
      ? { tier: overrideInput.tier, justification: overrideInput.justification, decidedAt: timestamp }
      : null;
    const ctx = createArtifactContext(intake, tierOverride);
    const artifacts = buildDeterministicPack(ctx);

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
      aiTailoring: notRequestedAiTailoring(),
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

    const taskId = persistInitialGeneration(intake, null);
    return getTaskDetail(taskId);
  }

  async function createTask(input: unknown): Promise<TaskDetail> {
    const parsed = parseCreateTaskInput(input);
    // An AI Provider is not wired in this slice. Validation runs first so an
    // invalid request is always a 400; a valid request for AI Tailoring is
    // rejected with 409 before any Task, Revision, or Audit Trail row is written.
    if (parsed.aiTailoring) {
      throw aiUnavailableError();
    }
    const taskId = persistInitialGeneration(parsed.intake, parsed.override);
    return getTaskDetail(taskId);
  }

  async function listTasks(): Promise<TaskSummary[]> {
    return repository.listTaskSummaries();
  }

  return {
    listExamples,
    loadSeedExample,
    createTask,
    listTasks,
    getTaskDetail: async (taskId: string) => getTaskDetail(taskId),
  };
}
