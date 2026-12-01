import { readdirSync, statSync, unlinkSync, rmSync, existsSync } from "fs";
import * as os from "os";
import * as path from "path";
import { eq, isNotNull, inArray } from "drizzle-orm";
import { appConfigTable, db, videoJobsTable } from "@workspace/db";
import { logger } from "./logger";
import { getVideoStoreDir, getDiskSpaceInfo } from "./ytdlp-config";
import { getLiveMemoryStats, type LiveMemoryStats } from "./resource-guard";
import { getLiveFeederTelemetry } from "./youtube-live";

const STALE_SWEEP_INTERVAL_MS = 30 * 60 * 1000;
const MEMORY_CHECK_INTERVAL_MS = 60 * 1000;
const AUTO_CLEANUP_RAM_COOLDOWN_MS = 5 * 60 * 1000;
export const AUTO_CLEANUP_POLICY_DB_KEY = "AUTO_CLEANUP_POLICY";

export interface AutoCleanupPolicy {
  enabled: boolean;
  ramThresholdPct: number;
  intervalMinutes: number;
}

export interface CleanupExecutionReport {
  trigger: "manual" | "auto_ram" | "scheduled" | "startup";
  ranAt: string;
  deletedFiles: number;
  deletedDirs: number;
  reclaimedMB: number;
  availableDiskMB: number | null;
  memoryBefore: LiveMemoryStats;
  memoryAfter: LiveMemoryStats;
  protectedBroadcastId: number | null;
}

const DEFAULT_AUTO_CLEANUP_POLICY: AutoCleanupPolicy = {
  enabled: true,
  ramThresholdPct: 82,
  intervalMinutes: 15,
};

let lastCleanupReport: CleanupExecutionReport | null = null;
let lastRamTriggeredCleanupAt = 0;
let periodicSweepTimer: ReturnType<typeof setInterval> | null = null;

export function normalizeAutoCleanupPolicy(input: unknown): AutoCleanupPolicy {
  const raw = (input && typeof input === "object" ? input : {}) as Partial<AutoCleanupPolicy>;
  const enabled = typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_AUTO_CLEANUP_POLICY.enabled;
  const rawPct = typeof raw.ramThresholdPct === "number" ? raw.ramThresholdPct : Number(raw.ramThresholdPct);
  const ramThresholdPct = Number.isFinite(rawPct)
    ? Math.max(50, Math.min(95, Math.round(rawPct)))
    : DEFAULT_AUTO_CLEANUP_POLICY.ramThresholdPct;
  const rawMins = typeof raw.intervalMinutes === "number" ? raw.intervalMinutes : Number(raw.intervalMinutes);
  const intervalMinutes = Number.isFinite(rawMins)
    ? Math.max(5, Math.min(180, Math.round(rawMins)))
    : DEFAULT_AUTO_CLEANUP_POLICY.intervalMinutes;
  return { enabled, ramThresholdPct, intervalMinutes };
}

export async function getAutoCleanupConfig(): Promise<AutoCleanupPolicy> {
  try {
    const [row] = await db
      .select({ value: appConfigTable.value })
      .from(appConfigTable)
      .where(eq(appConfigTable.key, AUTO_CLEANUP_POLICY_DB_KEY))
      .limit(1);
    if (row?.value) {
      return normalizeAutoCleanupPolicy(JSON.parse(row.value));
    }
  } catch {
    // ignore parse/db issue and fall back to defaults
  }
  return { ...DEFAULT_AUTO_CLEANUP_POLICY };
}

export async function saveAutoCleanupConfig(input: unknown): Promise<AutoCleanupPolicy> {
  const policy = normalizeAutoCleanupPolicy(input);
  await db
    .insert(appConfigTable)
    .values({ key: AUTO_CLEANUP_POLICY_DB_KEY, value: JSON.stringify(policy) })
    .onConflictDoUpdate({
      target: appConfigTable.key,
      set: { value: JSON.stringify(policy), updatedAt: new Date() },
    });
  reschedulePeriodicSweep(policy.intervalMinutes);
  return policy;
}

export function getLastCleanupReport(): CleanupExecutionReport | null {
  return lastCleanupReport;
}

async function getProtectedJobIds(): Promise<Set<number>> {
  const protectedJobIds = new Set<number>();
  try {
    const keepRows = await db
      .select({ id: videoJobsTable.id })
      .from(videoJobsTable)
      .where(
        inArray(videoJobsTable.status, [
          "pending",
          "downloading",
          "processing",
          "generating",
          "ready",
          "approved",
          "publishing",
        ])
      );
    for (const r of keepRows) protectedJobIds.add(r.id);
  } catch (e) {
    logger.warn({ err: e }, "Could not query protected jobs during cleanup");
  }
  return protectedJobIds;
}

function getDirByteSizeSafe(dirPath: string): number {
  let total = 0;
  try {
    for (const entry of readdirSync(dirPath)) {
      const full = path.join(dirPath, entry);
      try {
        const st = statSync(full);
        if (st.isDirectory()) total += getDirByteSizeSafe(full);
        else total += st.size;
      } catch {
        // noop
      }
    }
  } catch {
    // noop
  }
  return total;
}

async function runCleanup(options: {
  onlyOrphaned?: boolean;
  trigger?: CleanupExecutionReport["trigger"];
} = {}): Promise<CleanupExecutionReport> {
  const { onlyOrphaned = false, trigger = "scheduled" } = options;
  const storeDir = getVideoStoreDir();
  const memoryBefore = getLiveMemoryStats();
  const activeTelemetry = getLiveFeederTelemetry();
  const activeBroadcastId = activeTelemetry?.active ? activeTelemetry.broadcastId : null;

  logger.info({ onlyOrphaned, storeDir, trigger }, "Running video & temp workspace cleanup");

  let deletedFiles = 0;
  let deletedDirs = 0;
  let deletedBytes = 0;

  const protectedJobIds = onlyOrphaned ? await getProtectedJobIds() : new Set<number>();

  if (existsSync(storeDir)) {
    try {
      const files = readdirSync(storeDir);
      for (const file of files) {
        if (onlyOrphaned) {
          const m = file.match(/^(?:job|pub)-(\d+)-/);
          if (m && protectedJobIds.has(parseInt(m[1], 10))) {
            continue;
          }
        }
        const fullPath = path.join(storeDir, file);
        try {
          const stat = statSync(fullPath);
          deletedBytes += stat.size;
          unlinkSync(fullPath);
          deletedFiles++;
          logger.info({ file }, "Deleted stale video file");
        } catch (e) {
          logger.warn({ file, err: e }, "Could not stat/delete file");
        }
      }
    } catch (e) {
      logger.warn({ err: e }, "Could not read video store dir");
    }
  }

  // Sweep leftover /tmp/n3xus_*.mp4 publish temps and stale /tmp/n3xus-247-* workspaces
  try {
    const tmpRoot = os.tmpdir();
    for (const entry of readdirSync(tmpRoot)) {
      const fullPath = path.join(tmpRoot, entry);
      if (entry.startsWith("n3xus_") && entry.endsWith(".mp4")) {
        try {
          const stat = statSync(fullPath);
          if (!onlyOrphaned || Date.now() - stat.mtimeMs > 10 * 60 * 1000) {
            deletedBytes += stat.size;
            unlinkSync(fullPath);
            deletedFiles++;
          }
        } catch {
          // noop
        }
      } else if (entry.startsWith("n3xus-247-")) {
        // Protect currently active 24/7 live broadcast workspace/audio cache directories
        const m = entry.match(/^n3xus-247-(?:aud-)?(\d+)-/);
        const entryBroadcastId = m ? parseInt(m[1], 10) : null;
        if (activeBroadcastId !== null && entryBroadcastId === activeBroadcastId) {
          continue;
        }
        try {
          const stat = statSync(fullPath);
          const ageMs = Date.now() - stat.mtimeMs;
          if (!onlyOrphaned || ageMs > 5 * 60 * 1000 || trigger === "manual") {
            if (stat.isDirectory()) {
              deletedBytes += getDirByteSizeSafe(fullPath);
              rmSync(fullPath, { recursive: true, force: true });
              deletedDirs++;
            } else {
              deletedBytes += stat.size;
              unlinkSync(fullPath);
              deletedFiles++;
            }
          }
        } catch {
          // noop
        }
      }
    }
  } catch {
    // noop
  }

  // Clear videoPath in DB for jobs whose file no longer exists
  try {
    const jobs = await db
      .select({ id: videoJobsTable.id, videoPath: videoJobsTable.videoPath })
      .from(videoJobsTable)
      .where(isNotNull(videoJobsTable.videoPath));

    for (const job of jobs) {
      if (job.videoPath && !existsSync(job.videoPath)) {
        await db
          .update(videoJobsTable)
          .set({ videoPath: null })
          .where(eq(videoJobsTable.id, job.id));
        logger.info({ jobId: job.id }, "Cleared missing videoPath from DB");
      }
    }
  } catch (e) {
    logger.warn({ err: e }, "Could not sync DB videoPath after cleanup");
  }

  // Trigger optional V8 GC if exposed (--expose-gc) during high memory pressure or manual cleanup
  if (trigger === "manual" || trigger === "auto_ram") {
    try {
      const maybeGc = (global as unknown as { gc?: () => void }).gc;
      if (typeof maybeGc === "function") maybeGc();
    } catch {
      // noop
    }
  }

  const disk = getDiskSpaceInfo(storeDir);
  const memoryAfter = getLiveMemoryStats();
  const report: CleanupExecutionReport = {
    trigger,
    ranAt: new Date().toISOString(),
    deletedFiles,
    deletedDirs,
    reclaimedMB: Math.round((deletedBytes / (1024 * 1024)) * 10) / 10,
    availableDiskMB: disk.availableMB,
    memoryBefore,
    memoryAfter,
    protectedBroadcastId: activeBroadcastId,
  };
  lastCleanupReport = report;

  logger.info(
    {
      trigger,
      deletedFiles,
      deletedDirs,
      reclaimedMB: report.reclaimedMB,
      ramPctBefore: memoryBefore.usagePct,
      ramPctAfter: memoryAfter.usagePct,
    },
    "Cleanup complete"
  );
  return report;
}

export async function runServerCleanupNow(opts?: {
  evictCachedVideos?: boolean;
  trigger?: CleanupExecutionReport["trigger"];
}): Promise<CleanupExecutionReport> {
  const trigger = opts?.trigger ?? "manual";
  const report = await runCleanup({ onlyOrphaned: true, trigger });

  if (opts?.evictCachedVideos) {
    const reclaimed = await reclaimTempSpaceIfNeeded(10_000);
    report.reclaimedMB = Math.round((report.reclaimedMB + reclaimed.reclaimedMB) * 10) / 10;
    report.availableDiskMB = reclaimed.availableMB;
    report.memoryAfter = getLiveMemoryStats();
    lastCleanupReport = report;
  }

  return report;
}

/**
 * Reclaim disk space right before starting a download on tight 2 GB temp storage.
 * 1) Deletes orphaned / published / failed / partial files first.
 * 2) If free disk is still below `minFreeMB`, evicts oldest cached ready/approved
 *    files (jobs not actively downloading/processing/publishing) so the new download
 *    won't hit ENOSPC; evicted jobs can still re-download on publish.
 */
export async function reclaimTempSpaceIfNeeded(
  minFreeMB = 900,
  excludeJobId?: number
): Promise<{ reclaimedMB: number; availableMB: number | null }> {
  const storeDir = getVideoStoreDir();
  await runCleanup({ onlyOrphaned: true, trigger: "auto_ram" });

  let disk = getDiskSpaceInfo(storeDir);
  if (disk.availableMB === null || disk.availableMB >= minFreeMB) {
    return { reclaimedMB: 0, availableMB: disk.availableMB };
  }

  let reclaimedBytes = 0;
  try {
    const activeRows = await db
      .select({ id: videoJobsTable.id })
      .from(videoJobsTable)
      .where(inArray(videoJobsTable.status, ["downloading", "processing", "generating", "publishing"]));
    const activeIds = new Set(activeRows.map((r) => r.id));
    if (excludeJobId !== undefined) activeIds.add(excludeJobId);

    if (existsSync(storeDir)) {
      const candidates = readdirSync(storeDir)
        .map((name) => {
          const fullPath = path.join(storeDir, name);
          try {
            const st = statSync(fullPath);
            return { name, fullPath, size: st.size, mtimeMs: st.mtimeMs };
          } catch {
            return null;
          }
        })
        .filter((f): f is NonNullable<typeof f> => Boolean(f))
        .sort((a, b) => a.mtimeMs - b.mtimeMs);

      for (const file of candidates) {
        const m = file.name.match(/^(?:job|pub)-(\d+)-/);
        const fileJobId = m ? parseInt(m[1], 10) : null;
        if (fileJobId !== null && activeIds.has(fileJobId)) continue;

        try {
          unlinkSync(file.fullPath);
          reclaimedBytes += file.size;
          if (fileJobId !== null) {
            await db
              .update(videoJobsTable)
              .set({ videoPath: null })
              .where(eq(videoJobsTable.id, fileJobId))
              .catch(() => {});
          }
          logger.info(
            { file: file.name, freedMB: (file.size / (1024 * 1024)).toFixed(1) },
            "Evicted cached temp video to free space for next download"
          );
        } catch {
          // noop
        }

        disk = getDiskSpaceInfo(storeDir);
        if (disk.availableMB !== null && disk.availableMB >= minFreeMB) break;
      }
    }
  } catch (err) {
    logger.warn({ err }, "Failed while reclaiming cached temp space");
  }

  return {
    reclaimedMB: Math.round(reclaimedBytes / (1024 * 1024)),
    availableMB: getDiskSpaceInfo(storeDir).availableMB,
  };
}

function msUntilMidnight(): number {
  const now = new Date();
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  return midnight.getTime() - now.getTime();
}

function reschedulePeriodicSweep(intervalMinutes: number): void {
  if (periodicSweepTimer) {
    clearInterval(periodicSweepTimer);
    periodicSweepTimer = null;
  }
  const intervalMs = Math.max(5 * 60 * 1000, intervalMinutes * 60 * 1000);
  periodicSweepTimer = setInterval(() => {
    runCleanup({ onlyOrphaned: true, trigger: "scheduled" }).catch((e) =>
      logger.warn({ err: e }, "Periodic orphan cleanup failed")
    );
  }, intervalMs);
}

export function startCleanupScheduler() {
  // On startup only clean orphaned files so active/ready/approved jobs can resume intact
  runCleanup({ onlyOrphaned: true, trigger: "startup" }).catch((e) =>
    logger.warn({ err: e }, "Startup cleanup failed")
  );

  getAutoCleanupConfig()
    .then((policy) => {
      reschedulePeriodicSweep(policy.intervalMinutes);
    })
    .catch(() => {
      reschedulePeriodicSweep(STALE_SWEEP_INTERVAL_MS / 60_000);
    });

  // Auto-cleanup RAM threshold monitor (runs every 60s)
  setInterval(async () => {
    try {
      const policy = await getAutoCleanupConfig();
      if (!policy.enabled) return;
      const stats = getLiveMemoryStats();
      if (stats.usagePct < policy.ramThresholdPct) return;
      const now = Date.now();
      if (now - lastRamTriggeredCleanupAt < AUTO_CLEANUP_RAM_COOLDOWN_MS) return;
      lastRamTriggeredCleanupAt = now;
      logger.warn(
        {
          usagePct: stats.usagePct,
          thresholdPct: policy.ramThresholdPct,
          usedMB: stats.containerUsedMB,
          limitMB: stats.containerLimitMB,
        },
        "Container RAM threshold exceeded — running automatic cleanup"
      );
      await runServerCleanupNow({ evictCachedVideos: false, trigger: "auto_ram" });
    } catch (err) {
      logger.warn({ err }, "RAM pressure auto-cleanup check failed");
    }
  }, MEMORY_CHECK_INTERVAL_MS);

  function scheduleNext() {
    const delay = msUntilMidnight();
    const nextMidnight = new Date(Date.now() + delay);
    logger.info(
      { nextRunAt: nextMidnight.toISOString() },
      "Video cleanup scheduled for midnight"
    );

    setTimeout(() => {
      runCleanup({ onlyOrphaned: false, trigger: "scheduled" })
        .catch((e) => logger.warn({ err: e }, "Midnight cleanup failed"))
        .finally(() => scheduleNext());
    }, delay);
  }

  scheduleNext();
}
