import { Router, type IRouter } from "express";
import * as zod from "zod";
import { desc, eq } from "drizzle-orm";
import { db, directPublishesTable } from "@workspace/db";
import {
  cancelDirectPublishJob,
  captureDirectUrlFrame,
  computeStaggeredScheduleSlots,
  extractFilenameTitleFromUrl,
  probeAndAutofillDirectUrl,
  runDirectPublishJob,
  runScheduledDirectPublishSweep,
  syncDirectPublishStats,
  validateDirectPublishUrl,
  validateThumbnailDataUrl,
} from "../lib/direct-publisher";

const router: IRouter = Router();

const AutofillSchema = zod.object({
  sourceUrl: zod.string().trim().min(1).max(2048),
  contextHint: zod.string().trim().max(500).optional(),
  platforms: zod.enum(["youtube", "facebook", "both"]).default("both"),
});

const CaptureFrameSchema = zod.object({
  sourceUrl: zod.string().trim().min(1).max(2048),
  offsetSecs: zod.number().int().min(0).max(3600).default(10),
});

const CreateDirectPublishSchema = zod.object({
  sourceUrl: zod.string().trim().min(1, "Video URL is required").max(2048),
  sourceTitle: zod.string().trim().max(200).nullable().optional(),
  platforms: zod.enum(["youtube", "facebook", "both"]).default("both"),
  youtubeChannelId: zod.number().int().positive().nullable().optional(),
  facebookChannelId: zod.number().int().positive().nullable().optional(),
  title: zod.string().trim().min(1, "Title is required").max(150),
  description: zod.string().max(5000).nullable().optional(),
  tags: zod.string().max(1000).nullable().optional(),
  hashtags: zod.string().max(600).nullable().optional(),
  privacyStatus: zod.enum(["public", "unlisted", "private"]).default("public"),
  thumbnailMode: zod.enum(["frame", "upload", "url", "none"]).default("frame"),
  thumbnailOffsetSecs: zod.number().int().min(0).max(3600).default(10),
  thumbnailDataUrl: zod.string().max(3_200_000).nullable().optional(),
  thumbnailSourceUrl: zod.string().trim().max(2048).nullable().optional(),
  publishMode: zod.enum(["now", "scheduled"]).default("now"),
  scheduledAt: zod.string().nullable().optional(),
});

const BulkDirectPublishSchema = zod.object({
  urlsText: zod.string().trim().min(1, "Paste at least one video URL").max(40_000),
  platforms: zod.enum(["youtube", "facebook", "both"]).default("both"),
  youtubeChannelId: zod.number().int().positive().nullable().optional(),
  facebookChannelId: zod.number().int().positive().nullable().optional(),
  titlePrefix: zod.string().trim().max(60).nullable().optional(),
  description: zod.string().max(5000).nullable().optional(),
  tags: zod.string().max(1000).nullable().optional(),
  hashtags: zod.string().max(600).nullable().optional(),
  privacyStatus: zod.enum(["public", "unlisted", "private"]).default("public"),
  thumbnailMode: zod.enum(["frame", "none"]).default("frame"),
  thumbnailOffsetSecs: zod.number().int().min(0).max(3600).default(10),
  startAt: zod.string().nullable().optional(),
  intervalMinutes: zod.number().int().min(5).max(10_080).default(60),
});

function parseIdParam(raw: string): number | null {
  const n = parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

router.get("/direct-publishes", async (_req, res): Promise<void> => {
  try {
    const rows = await db
      .select()
      .from(directPublishesTable)
      .orderBy(desc(directPublishesTable.createdAt))
      .limit(60);
    res.json(rows);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to load direct publish queue.",
    });
  }
});

router.post("/direct-publishes/autofill", async (req, res): Promise<void> => {
  const parsed = AutofillSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid URL payload." });
    return;
  }

  const urlCheck = validateDirectPublishUrl(parsed.data.sourceUrl);
  if (!urlCheck.ok) {
    res.status(400).json({ error: urlCheck.error });
    return;
  }

  try {
    const result = await probeAndAutofillDirectUrl({
      sourceUrl: urlCheck.url,
      contextHint: parsed.data.contextHint,
      platforms: parsed.data.platforms,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to inspect URL for AI auto-fill.",
    });
  }
});

router.post("/direct-publishes/capture-frame", async (req, res): Promise<void> => {
  const parsed = CaptureFrameSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid frame capture input." });
    return;
  }

  const urlCheck = validateDirectPublishUrl(parsed.data.sourceUrl);
  if (!urlCheck.ok) {
    res.status(400).json({ error: urlCheck.error });
    return;
  }

  try {
    const result = await captureDirectUrlFrame(urlCheck.url, parsed.data.offsetSecs);
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to capture video frame.",
    });
  }
});

router.post("/direct-publishes", async (req, res): Promise<void> => {
  const parsed = CreateDirectPublishSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid direct publish fields." });
    return;
  }

  const d = parsed.data;
  const urlCheck = validateDirectPublishUrl(d.sourceUrl);
  if (!urlCheck.ok) {
    res.status(400).json({ error: urlCheck.error });
    return;
  }

  if (d.thumbnailMode === "url" && d.thumbnailSourceUrl) {
    const tUrlCheck = validateDirectPublishUrl(d.thumbnailSourceUrl);
    if (!tUrlCheck.ok) {
      res.status(400).json({ error: `Thumbnail URL error: ${tUrlCheck.error}` });
      return;
    }
  }

  const thumbCheck = validateThumbnailDataUrl(d.thumbnailDataUrl);
  if (!thumbCheck.ok) {
    res.status(400).json({ error: thumbCheck.error });
    return;
  }

  if (d.publishMode === "scheduled") {
    const ts = d.scheduledAt ? Date.parse(d.scheduledAt) : NaN;
    if (!Number.isFinite(ts)) {
      res.status(400).json({ error: "Valid scheduled date/time is required for scheduled publishing." });
      return;
    }
  }

  try {
    const [inserted] = await db
      .insert(directPublishesTable)
      .values({
        sourceUrl: urlCheck.url,
        sourceTitle: d.sourceTitle ?? null,
        platforms: d.platforms,
        youtubeChannelId: d.youtubeChannelId ?? null,
        facebookChannelId: d.facebookChannelId ?? null,
        title: d.title,
        description: d.description ?? null,
        tags: d.tags ?? null,
        hashtags: d.hashtags ?? null,
        privacyStatus: d.privacyStatus,
        thumbnailMode: d.thumbnailMode,
        thumbnailOffsetSecs: d.thumbnailOffsetSecs,
        thumbnailDataUrl: thumbCheck.dataUrl,
        thumbnailSourceUrl: d.thumbnailSourceUrl ?? null,
        publishMode: d.publishMode,
        scheduledAt: d.publishMode === "scheduled" ? d.scheduledAt ?? null : null,
        status: "queued",
        stageLabel: d.publishMode === "scheduled" ? "Scheduled" : "Queued",
        progressPct: 0,
      })
      .returning();

    if (d.publishMode === "now" && inserted) {
      void runDirectPublishJob(inserted.id);
    }

    res.status(201).json(inserted);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to queue direct URL upload.",
    });
  }
});

router.post("/direct-publishes/bulk", async (req, res): Promise<void> => {
  const parsed = BulkDirectPublishSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid bulk batch payload." });
    return;
  }

  const d = parsed.data;
  const slots = computeStaggeredScheduleSlots({
    urlsText: d.urlsText,
    startAtIso: d.startAt,
    intervalMinutes: d.intervalMinutes,
  });

  if (slots.length === 0) {
    res.status(400).json({
      error: "No valid public https:// or http:// video URLs found in the batch list.",
    });
    return;
  }

  try {
    const inserted = [];
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const baseTitle = extractFilenameTitleFromUrl(slot.url);
      const title = d.titlePrefix ? `${d.titlePrefix} — ${baseTitle}`.slice(0, 100) : baseTitle;
      const [row] = await db
        .insert(directPublishesTable)
        .values({
          sourceUrl: slot.url,
          sourceTitle: baseTitle,
          platforms: d.platforms,
          youtubeChannelId: d.youtubeChannelId ?? null,
          facebookChannelId: d.facebookChannelId ?? null,
          title,
          description: d.description ?? null,
          tags: d.tags ?? null,
          hashtags: d.hashtags ?? null,
          privacyStatus: d.privacyStatus,
          thumbnailMode: d.thumbnailMode,
          thumbnailOffsetSecs: d.thumbnailOffsetSecs,
          publishMode: "scheduled",
          scheduledAt: slot.scheduledAt,
          status: "queued",
          stageLabel: "Scheduled Slot",
          progressPct: 0,
        })
        .returning();
      if (row) inserted.push(row);
    }

    void runScheduledDirectPublishSweep();

    res.status(201).json({ count: inserted.length, items: inserted });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to schedule bulk URL batch.",
    });
  }
});

router.post("/direct-publishes/:id/retry", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid entry ID." });
    return;
  }

  const [existing] = await db
    .select()
    .from(directPublishesTable)
    .where(eq(directPublishesTable.id, id))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: "Direct publish entry not found." });
    return;
  }

  const nextRetry = (existing.retryCount ?? 0) + 1;
  const [updated] = await db
    .update(directPublishesTable)
    .set({
      status: "queued",
      stageLabel: "Retrying via Next Proxy",
      retryCount: nextRetry,
      maxRetries: Math.max(existing.maxRetries ?? 3, nextRetry + 2),
      errorMessage: null,
      updatedAt: new Date(),
    })
    .where(eq(directPublishesTable.id, id))
    .returning();

  void runDirectPublishJob(id);
  res.json(updated);
});

router.post("/direct-publishes/:id/cancel", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid entry ID." });
    return;
  }
  await cancelDirectPublishJob(id);
  const [updated] = await db
    .select()
    .from(directPublishesTable)
    .where(eq(directPublishesTable.id, id))
    .limit(1);
  res.json(updated ?? { ok: true });
});

router.post("/direct-publishes/:id/sync-stats", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid entry ID." });
    return;
  }
  try {
    const updated = await syncDirectPublishStats(id);
    res.json(updated);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to sync views and likes.",
    });
  }
});

router.delete("/direct-publishes/:id", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid entry ID." });
    return;
  }
  await cancelDirectPublishJob(id).catch(() => {});
  await db.delete(directPublishesTable).where(eq(directPublishesTable.id, id));
  res.sendStatus(204);
});

export default router;
