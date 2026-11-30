import { Router, type IRouter } from "express";
import { existsSync } from "fs";
import * as zod from "zod";
import { desc, eq } from "drizzle-orm";
import { db, liveBroadcastsTable, videoJobsTable } from "@workspace/db";
import {
  createYouTubeLiveBroadcast,
  deleteYouTubeLiveBroadcast,
  extractYouTubeApiError,
  listLiveBroadcastsMasked,
  startLiveFeeder,
  stopLiveFeeder,
  syncYouTubeLiveBroadcast,
  transitionYouTubeLiveBroadcast,
} from "../lib/youtube-live";

const router: IRouter = Router();

const CreateBroadcastSchema = zod.object({
  channelId: zod.number().int().positive().nullable().optional(),
  title: zod.string().trim().min(1, "Broadcast title is required").max(100),
  description: zod.string().max(5000).nullable().optional(),
  privacyStatus: zod.enum(["public", "unlisted", "private"]).default("unlisted"),
  latencyPreference: zod.enum(["normal", "low", "ultraLow"]).default("normal"),
  enableDvr: zod.boolean().default(true),
  madeForKids: zod.boolean().default(false),
  scheduledStartAt: zod.string().nullable().optional(),
  sourceMode: zod.enum(["external", "cloud_job", "url"]).default("external"),
  sourceJobId: zod.number().int().positive().nullable().optional(),
  sourceUrl: zod.string().trim().max(2048).nullable().optional(),
  loopStream: zod.boolean().default(false),
  ffmpegMode: zod.enum(["copy", "transcode"]).default("copy"),
  autoStartFeeder: zod.boolean().optional(),
});

const TransitionSchema = zod.object({
  targetStatus: zod.enum(["testing", "live", "complete"]),
});

function parseIdParam(raw: string): number | null {
  const n = parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function sendLiveError(res: Parameters<IRouter["get"]>[1] extends (...args: infer A) => unknown ? A[1] : never, err: unknown, fallbackStatus = 400) {
  const apiInfo = extractYouTubeApiError(err);
  const status = apiInfo.needsReconnect ? 403 : fallbackStatus;
  res.status(status).json({
    error: apiInfo.message,
    needsReconnect: apiInfo.needsReconnect,
    liveNotEnabled: apiInfo.liveNotEnabled,
  });
}

router.get("/live/broadcasts", async (_req, res): Promise<void> => {
  try {
    const broadcasts = await listLiveBroadcastsMasked();
    res.json(broadcasts);
  } catch (err) {
    sendLiveError(res, err, 500);
  }
});

router.get("/live/sources", async (_req, res): Promise<void> => {
  try {
    const rows = await db
      .select({
        id: videoJobsTable.id,
        title: videoJobsTable.title,
        originalTitle: videoJobsTable.originalTitle,
        quality: videoJobsTable.quality,
        duration: videoJobsTable.duration,
        videoPath: videoJobsTable.videoPath,
        cloudStorageProvider: videoJobsTable.cloudStorageProvider,
        cloudStorageKey: videoJobsTable.cloudStorageKey,
        status: videoJobsTable.status,
      })
      .from(videoJobsTable)
      .orderBy(desc(videoJobsTable.createdAt))
      .limit(60);

    const sources = rows
      .filter((r) => Boolean(r.cloudStorageKey) || Boolean(r.videoPath && existsSync(r.videoPath)))
      .map((r) => ({
        id: r.id,
        title: r.title || r.originalTitle || `Mission #${r.id}`,
        quality: r.quality || "source",
        duration: r.duration,
        storageType: r.cloudStorageProvider ? r.cloudStorageProvider : "local",
        status: r.status,
      }));

    res.json(sources);
  } catch (err) {
    sendLiveError(res, err, 500);
  }
});

router.post("/live/broadcasts", async (req, res): Promise<void> => {
  const parsed = CreateBroadcastSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid live broadcast parameters.",
    });
    return;
  }

  try {
    const created = await createYouTubeLiveBroadcast(parsed.data);
    res.status(201).json(created);
  } catch (err) {
    sendLiveError(res, err, 400);
  }
});

router.post("/live/broadcasts/:id/reveal-key", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  const [row] = await db
    .select({
      id: liveBroadcastsTable.id,
      rtmpUrl: liveBroadcastsTable.rtmpUrl,
      streamKey: liveBroadcastsTable.streamKey,
    })
    .from(liveBroadcastsTable)
    .where(eq(liveBroadcastsTable.id, id))
    .limit(1);

  if (!row) {
    res.status(404).json({ error: "Broadcast not found." });
    return;
  }

  res.json({
    id: row.id,
    rtmpUrl: row.rtmpUrl,
    streamKey: row.streamKey,
  });
});

router.post("/live/broadcasts/:id/sync", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  try {
    const updated = await syncYouTubeLiveBroadcast(id);
    res.json(updated);
  } catch (err) {
    sendLiveError(res, err, 400);
  }
});

router.post("/live/broadcasts/:id/transition", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  const parsed = TransitionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid target status." });
    return;
  }

  try {
    const updated = await transitionYouTubeLiveBroadcast(id, parsed.data.targetStatus);
    res.json(updated);
  } catch (err) {
    sendLiveError(res, err, 400);
  }
});

router.post("/live/broadcasts/:id/start-feeder", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  try {
    const updated = await startLiveFeeder(id);
    res.json(updated);
  } catch (err) {
    sendLiveError(res, err, 400);
  }
});

router.post("/live/broadcasts/:id/stop-feeder", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  try {
    const updated = await stopLiveFeeder(id);
    res.json(updated);
  } catch (err) {
    sendLiveError(res, err, 400);
  }
});

router.delete("/live/broadcasts/:id", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  try {
    await deleteYouTubeLiveBroadcast(id);
    res.sendStatus(204);
  } catch (err) {
    sendLiveError(res, err, 400);
  }
});

export default router;
