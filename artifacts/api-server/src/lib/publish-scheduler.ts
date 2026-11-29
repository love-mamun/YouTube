import { and, eq, inArray } from "drizzle-orm";
import { db, videoJobsTable } from "@workspace/db";
import { logger } from "./logger";
import { runPublishPipeline } from "./video-processor";

const SCHEDULE_POLL_INTERVAL_MS = 30_000;
const inFlightScheduledIds = new Set<number>();

export interface SchedulableJobCandidate {
  id: number;
  status: string;
  publishMode?: string | null;
  scheduledAt?: string | null;
  platforms?: string | null;
}

export function findDueScheduledJobs<T extends SchedulableJobCandidate>(
  jobs: T[],
  nowMs = Date.now(),
  skipIds?: Set<number>
): T[] {
  return jobs.filter((job) => {
    if (skipIds?.has(job.id)) return false;
    if (job.publishMode !== "scheduled") return false;
    if (job.status !== "ready" && job.status !== "approved") return false;
    const raw = job.scheduledAt?.trim();
    if (!raw) return false;
    const ts = Date.parse(raw);
    if (!Number.isFinite(ts)) return false;
    return ts <= nowMs;
  });
}

export async function runScheduledPublishSweep(nowMs = Date.now()): Promise<number> {
  try {
    const candidates = await db
      .select({
        id: videoJobsTable.id,
        status: videoJobsTable.status,
        publishMode: videoJobsTable.publishMode,
        scheduledAt: videoJobsTable.scheduledAt,
        platforms: videoJobsTable.platforms,
      })
      .from(videoJobsTable)
      .where(
        and(
          eq(videoJobsTable.publishMode, "scheduled"),
          inArray(videoJobsTable.status, ["ready", "approved"])
        )
      );

    const due = findDueScheduledJobs(candidates, nowMs, inFlightScheduledIds);
    for (const job of due) {
      inFlightScheduledIds.add(job.id);
      logger.info(
        { jobId: job.id, scheduledAt: job.scheduledAt, platforms: job.platforms },
        "Scheduled publish time reached — triggering publish pipeline"
      );
      void runPublishPipeline(job.id, job.platforms ?? "youtube")
        .catch((err) => {
          logger.error({ err, jobId: job.id }, "Scheduled publish run failed");
        })
        .finally(() => {
          inFlightScheduledIds.delete(job.id);
        });
    }
    return due.length;
  } catch (err) {
    logger.warn({ err }, "Scheduled publish sweep error");
    return 0;
  }
}

export function startScheduledPublishLoop(): void {
  setTimeout(() => {
    void runScheduledPublishSweep();
  }, 5_000);

  setInterval(() => {
    void runScheduledPublishSweep();
  }, SCHEDULE_POLL_INTERVAL_MS);

  logger.info(
    { intervalMs: SCHEDULE_POLL_INTERVAL_MS },
    "Scheduled auto-publish dispatcher started"
  );
}
