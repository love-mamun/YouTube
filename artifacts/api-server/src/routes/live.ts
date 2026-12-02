import { Router, type IRouter } from "express";
import { existsSync } from "fs";
import * as zod from "zod";
import { desc, eq } from "drizzle-orm";
import { db, liveBroadcastsTable, videoJobsTable } from "@workspace/db";
import {
  captureAndUploadLiveThumbnail,
  createYouTubeLiveBroadcast,
  deleteYouTubeLiveBroadcast,
  executeBroadcastDirectorAction,
  extractYouTubeApiError,
  getBroadcastLiveMonitor,
  listLiveBroadcastsMasked,
  postBroadcastLiveChatMessage,
  refreshBroadcastCategoryDeckNow,
  resetBroadcastQuizLeaderboard,
  startLiveFeeder,
  stopLiveFeeder,
  syncYouTubeLiveBroadcast,
  toggleLiveBroadcastAutoResume,
  transitionYouTubeLiveBroadcast,
} from "../lib/youtube-live";
import { isDirectAudioStreamUrl, validatePublicHttpUrl } from "../lib/world-clock-live";
import { resolveBestAudioStream } from "../lib/ytdlp-downloader";
import { LIVE_CATEGORY_PRESETS, type LiveCategoryId } from "../lib/live-categories";
import { generateCategoryDeck, getCategoryAiStatus } from "../lib/live-category-ai";

const router: IRouter = Router();

const WorldClockCitySchema = zod.object({
  id: zod.string().max(40).optional(),
  label: zod.string().trim().min(1).max(32),
  timeZone: zod.string().trim().min(1).max(64),
});

const PomodoroConfigSchema = zod.object({
  focusMinutes: zod.number().int().min(1).max(120).default(25),
  breakMinutes: zod.number().int().min(1).max(60).default(5),
  longBreakMinutes: zod.number().int().min(1).max(90).default(15),
  cyclesBeforeLongBreak: zod.number().int().min(1).max(8).default(4),
  quoteRotateSeconds: zod.number().int().min(10).max(600).default(45),
  quotes: zod.array(zod.string().trim().min(1).max(140)).max(30).optional(),
  showLocalClock: zod.boolean().default(true),
  localTimeZone: zod.string().trim().min(1).max(64).default("Asia/Dhaka"),
  localCityLabel: zod.string().trim().min(1).max(28).default("Dhaka"),
});

const LiveCategoryIdSchema = zod.enum([
  "education",
  "gaming",
  "music",
  "nature",
  "space",
  "news",
  "technology",
  "quiz",
  "productivity",
  "finance",
  "history",
  "relaxation",
  "geography",
  "science",
  "creativity",
]);

const LiveCategoryCardSchema = zod.object({
  id: zod.string().max(40).optional(),
  kicker: zod.string().trim().max(48).optional(),
  headline: zod.string().trim().min(1).max(110),
  body: zod.string().trim().max(240).optional(),
  takeaway: zod.string().trim().max(110).optional(),
  options: zod.array(zod.string().trim().max(68)).length(4).optional(),
  correctIndex: zod.number().int().min(0).max(3).optional(),
});

const LiveCategoryConfigSchema = zod.object({
  categoryId: LiveCategoryIdSchema,
  topicPrompt: zod.string().trim().max(180).optional(),
  cardDurationSecs: zod.number().int().min(8).max(180).default(25),
  revealDurationSecs: zod.number().int().min(0).max(30).default(7),
  showLocalClock: zod.boolean().default(true),
  localTimeZone: zod.string().trim().min(1).max(64).default("Asia/Dhaka"),
  localCityLabel: zod.string().trim().min(1).max(28).default("Dhaka"),
  cards: zod.array(LiveCategoryCardSchema).min(1).max(30),
});

const WorldClockAudioTrackSchema = zod.object({
  id: zod.string().max(48).optional(),
  url: zod.string().trim().min(1).max(2048),
  title: zod.string().trim().max(120).nullable().optional(),
});

const ChatQuizConfigSchema = zod.object({
  enabled: zod.boolean().default(true),
  announceWinnersInChat: zod.boolean().default(false),
  pointsPerCorrect: zod.number().int().min(1).max(100).default(10),
  streakBonus: zod.number().int().min(0).max(50).default(5),
});

const AiAutoRefreshConfigSchema = zod.object({
  enabled: zod.boolean().default(false),
  intervalHours: zod.union([zod.literal(2), zod.literal(4), zod.literal(6), zod.literal(12), zod.literal(24)]).default(6),
  provider: zod.enum(["gemini", "nvidia"]).default("gemini"),
  language: zod.string().trim().max(40).default("English"),
  lastRefreshedAt: zod.string().nullable().optional(),
  refreshCount: zod.number().int().min(0).default(0),
  lastError: zod.string().max(300).nullable().optional(),
});

const SceneVisualSchema = zod.enum([
  "auto",
  "makkah_haram",
  "madinah_nabawi",
  "cosmos_earth",
  "coral_aquarium",
  "lofi_study",
  "custom_video",
]);

const SacredLiveConfigSchema = zod.object({
  cityId: zod.enum(["makkah", "madinah", "dhaka", "istanbul", "london", "new_york", "jakarta"]).default("makkah"),
  showMadinahClock: zod.boolean().default(true),
  showPrayerTimes: zod.boolean().default(true),
  showHijriDate: zod.boolean().default(true),
  reflectionRotateSeconds: zod.number().int().min(10).max(300).default(35),
  useLiveVideo: zod.boolean().default(true),
});

const QuranPlaylistConfigSchema = zod.object({
  reciterId: zod.enum(["sudais", "maher", "alafasy"]).default("sudais"),
  startSurah: zod.number().int().min(1).max(114).default(1),
  autoContinue: zod.boolean().default(true),
});

const LiveSubGoalConfigSchema = zod.object({
  enabled: zod.boolean().default(true),
  targetCount: zod.number().int().min(10).max(100_000_000).default(1000),
  label: zod.string().trim().max(60).default("Subscribe to join 24/7 Live"),
});

const LiveTickerConfigSchema = zod.object({
  enabled: zod.boolean().default(true),
  items: zod.array(zod.string().trim().max(100)).max(10).default([]),
  breakingText: zod.string().trim().max(110).nullable().optional(),
});

const LiveChatInteractiveConfigSchema = zod.object({
  enabled: zod.boolean().default(true),
  allowSceneCommands: zod.boolean().default(true),
  allowSurahCommands: zod.boolean().default(true),
  autoSwitchVotes: zod.number().int().min(1).max(50).default(3),
});

const WorldClockConfigSchema = zod.object({
  screenMode: zod
    .enum(["makkah_madinah", "world_clock", "pomodoro", "category_cards", "quiz"])
    .default("world_clock"),
  theme: zod
    .enum(["obsidian", "observatory", "emerald", "amber_archive", "violet_cosmos"])
    .default("obsidian"),
  sceneVisual: SceneVisualSchema.default("auto"),
  headline: zod.string().trim().max(60).optional(),
  tagline: zod.string().trim().max(90).optional(),
  timeFormat: zod.enum(["12h", "24h"]).default("12h"),
  showSeconds: zod.boolean().default(true),
  cities: zod.array(WorldClockCitySchema).min(1).max(7).optional(),
  audioMode: zod.enum(["ambient", "url", "quran_all"]).default("ambient"),
  audioUrl: zod.string().trim().max(2048).nullable().optional(),
  audioTitle: zod.string().trim().max(120).nullable().optional(),
  audioPlaylist: zod.array(WorldClockAudioTrackSchema).max(12).optional(),
  enableChimes: zod.boolean().default(true),
  ambientPreset: zod
    .enum([
      "warm_drone",
      "soft_rain",
      "harmonic_chord",
      "makkah_peace",
      "ocean_waves",
      "midnight_lofi",
      "rain_thunder",
    ])
    .default("warm_drone"),
  backgroundImageUrl: zod.string().trim().max(2048).nullable().optional(),
  backgroundVideoUrl: zod.string().trim().max(2048).nullable().optional(),
  pomodoro: PomodoroConfigSchema.optional(),
  category: LiveCategoryConfigSchema.optional(),
  chatQuiz: ChatQuizConfigSchema.optional(),
  autoRefresh: AiAutoRefreshConfigSchema.optional(),
  sacred: SacredLiveConfigSchema.optional(),
  quranConfig: QuranPlaylistConfigSchema.optional(),
  subGoal: LiveSubGoalConfigSchema.optional(),
  ticker: LiveTickerConfigSchema.optional(),
  chatInteractive: LiveChatInteractiveConfigSchema.optional(),
});

const PlaylistItemSchema = zod.object({
  id: zod.string().max(64).optional(),
  type: zod.enum(["cloud_job", "url"]),
  jobId: zod.number().int().positive().nullable().optional(),
  url: zod.string().trim().max(2048).nullable().optional(),
  title: zod.string().trim().max(200).nullable().optional(),
});

const CreateBroadcastSchema = zod.object({
  channelId: zod.number().int().positive().nullable().optional(),
  title: zod.string().trim().min(1, "Broadcast title is required").max(100),
  description: zod.string().max(5000).nullable().optional(),
  privacyStatus: zod.enum(["public", "unlisted", "private"]).default("unlisted"),
  latencyPreference: zod.enum(["normal", "low", "ultraLow"]).default("normal"),
  enableDvr: zod.boolean().default(true),
  madeForKids: zod.boolean().default(false),
  scheduledStartAt: zod.string().nullable().optional(),
  sourceMode: zod.enum(["external", "cloud_job", "url", "world_clock"]).default("external"),
  sourceJobId: zod.number().int().positive().nullable().optional(),
  sourceUrl: zod.string().trim().max(2048).nullable().optional(),
  playlistItems: zod.array(PlaylistItemSchema).max(50).nullable().optional(),
  worldClockConfig: WorldClockConfigSchema.nullable().optional(),
  loopStream: zod.boolean().default(false),
  ffmpegMode: zod.enum(["copy", "transcode"]).default("copy"),
  autoStartFeeder: zod.boolean().optional(),
  autoResume: zod.boolean().optional(),
  autoThumbnail: zod.boolean().default(false),
  thumbnailOffsetSecs: zod.number().int().min(0).max(3600).default(10),
});

const TransitionSchema = zod.object({
  targetStatus: zod.enum(["testing", "live", "complete"]),
});

const CaptureThumbnailSchema = zod.object({
  offsetSecs: zod.number().int().min(0).max(3600).optional(),
});

const ChatMessageSchema = zod.object({
  message: zod.string().trim().min(1, "Message is required").max(200),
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

const HARAMAIN_HLS_BASES = {
  makkah: "https://cdn-globecast.akamaized.net/live/eds/saudi_quran/hls_roku/",
  madinah: "https://cdn-globecast.akamaized.net/live/eds/saudi_sunnah/hls_roku/",
} as const;

router.get("/live/sacred-hls/:city/{*assetPath}", async (req, res): Promise<void> => {
  const city = req.params.city;
  if (city !== "makkah" && city !== "madinah") {
    res.status(404).json({ error: "Unknown sanctuary feed." });
    return;
  }

  const rawParam = (req.params as Record<string, string | string[] | undefined>).assetPath;
  const relPath = (Array.isArray(rawParam) ? rawParam.join("/") : String(rawParam || ""))
    .replace(/^\/+/, "")
    .trim();

  if (
    !relPath ||
    relPath.includes("..") ||
    relPath.includes("\\") ||
    !/^[a-zA-Z0-9_./-]+\.(?:m3u8|ts|aac|mp4|m4s|vtt)$/i.test(relPath)
  ) {
    res.status(400).json({ error: "Invalid HLS asset path." });
    return;
  }

  const baseUrl = HARAMAIN_HLS_BASES[city];
  const baseParsed = new URL(baseUrl);
  let targetUrl: URL;
  try {
    targetUrl = new URL(relPath, baseUrl);
  } catch {
    res.status(400).json({ error: "Invalid HLS target path." });
    return;
  }

  if (
    targetUrl.protocol !== "https:" ||
    targetUrl.hostname !== baseParsed.hostname ||
    !targetUrl.pathname.startsWith(baseParsed.pathname)
  ) {
    res.status(403).json({ error: "Forbidden HLS target." });
    return;
  }

  try {
    const upstream = await fetch(targetUrl.toString(), {
      redirect: "error",
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!upstream.ok) {
      res.status(upstream.status).json({ error: "Upstream Haramain HLS unavailable." });
      return;
    }

    const lower = relPath.toLowerCase();
    if (lower.endsWith(".m3u8")) {
      const manifest = await upstream.text();
      res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      res.setHeader("Cache-Control", "no-store");
      res.status(200).send(manifest);
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    const contentType = lower.endsWith(".ts")
      ? "video/mp2t"
      : lower.endsWith(".aac")
        ? "audio/aac"
        : lower.endsWith(".mp4") || lower.endsWith(".m4s")
          ? "video/mp4"
          : "application/octet-stream";
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=10");
    res.status(200).send(buf);
  } catch {
    res.status(502).json({ error: "Failed to relay Haramain live video segment." });
  }
});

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

router.get("/live/categories/presets", async (_req, res): Promise<void> => {
  res.json({
    presets: LIVE_CATEGORY_PRESETS,
    aiStatus: await getCategoryAiStatus(),
  });
});

router.post("/live/categories/generate", async (req, res): Promise<void> => {
  const schema = zod.object({
    categoryId: LiveCategoryIdSchema,
    topicPrompt: zod.string().trim().max(180).optional(),
    count: zod.number().int().min(4).max(20).default(10),
    language: zod.string().trim().max(40).default("English"),
    provider: zod.enum(["gemini", "nvidia"]).default("gemini"),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid category generation request.",
    });
    return;
  }

  try {
    const result = await generateCategoryDeck({
      categoryId: parsed.data.categoryId as LiveCategoryId,
      topicPrompt: parsed.data.topicPrompt,
      count: parsed.data.count,
      language: parsed.data.language,
      provider: parsed.data.provider,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate automated category deck.";
    const status = /not configured|API key/i.test(message) ? 400 : 502;
    res.status(status).json({ error: message });
  }
});

router.post("/live/world-clock/probe-audio", async (req, res): Promise<void> => {
  const schema = zod.object({
    url: zod.string().trim().min(1, "Audio URL is required").max(2048),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid audio URL." });
    return;
  }

  const urlCheck = validatePublicHttpUrl(parsed.data.url);
  if (!urlCheck.ok) {
    res.status(400).json({ error: urlCheck.error });
    return;
  }

  const targetUrl = urlCheck.url;
  if (isDirectAudioStreamUrl(targetUrl)) {
    let filename = "Direct Audio Stream";
    try {
      const base = decodeURIComponent(new URL(targetUrl).pathname.split("/").pop() || "");
      if (base) filename = base;
    } catch {
      /* noop */
    }
    res.json({
      ok: true,
      isDirectAudio: true,
      title: filename,
      durationSecs: null,
      acodec: null,
      isLive: /\.(m3u8|pls|m3u)(\?|$)/i.test(targetUrl),
    });
    return;
  }

  try {
    const resolved = await resolveBestAudioStream(targetUrl, {
      signal: AbortSignal.timeout(45_000),
    });
    res.json({
      ok: true,
      isDirectAudio: false,
      title: resolved.title || "Extracted Stream Audio",
      durationSecs: resolved.durationSecs,
      acodec: resolved.acodec,
      isLive: resolved.isLive,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Could not resolve audio from URL.",
    });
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

router.post("/live/broadcasts/:id/toggle-auto-resume", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  const parsed = zod.object({ autoResume: zod.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Expected { autoResume: boolean }." });
    return;
  }

  try {
    const updated = await toggleLiveBroadcastAutoResume(id, parsed.data.autoResume);
    res.json(updated);
  } catch (err) {
    sendLiveError(res, err, 400);
  }
});

router.post("/live/broadcasts/:id/capture-thumbnail", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  const parsed = CaptureThumbnailSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid thumbnail capture offset." });
    return;
  }

  try {
    const updated = await captureAndUploadLiveThumbnail(id, parsed.data);
    res.json(updated);
  } catch (err) {
    sendLiveError(res, err, 400);
  }
});

router.get("/live/broadcasts/:id/monitor", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  try {
    const snapshot = await getBroadcastLiveMonitor(id);
    res.json(snapshot);
  } catch (err) {
    sendLiveError(res, err, 400);
  }
});

router.post("/live/broadcasts/:id/chat", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  const parsed = ChatMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid chat message." });
    return;
  }

  try {
    const item = await postBroadcastLiveChatMessage(id, parsed.data.message);
    res.status(201).json(item);
  } catch (err) {
    sendLiveError(res, err, 400);
  }
});

router.post("/live/broadcasts/:id/refresh-deck", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  const bodySchema = zod
    .object({
      provider: zod.enum(["gemini", "nvidia"]).optional(),
      language: zod.string().trim().max(40).optional(),
      count: zod.number().int().min(4).max(20).optional(),
    })
    .optional();
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid AI deck refresh parameters." });
    return;
  }

  try {
    const result = await refreshBroadcastCategoryDeckNow(id, parsed.data ?? {});
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to refresh AI deck.";
    const status = /not configured|API key/i.test(message) ? 400 : 502;
    res.status(status).json({ error: message });
  }
});

router.post("/live/broadcasts/:id/quiz-reset", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  try {
    const leaderboard = resetBroadcastQuizLeaderboard(id);
    res.json({ ok: true, leaderboard });
  } catch (err) {
    sendLiveError(res, err, 400);
  }
});

const DirectorActionSchema = zod.discriminatedUnion("type", [
  zod.object({
    type: zod.literal("set_scene"),
    sceneVisual: SceneVisualSchema,
  }),
  zod.object({
    type: zod.literal("set_sacred_city"),
    cityId: zod.enum(["makkah", "madinah", "dhaka", "istanbul", "london", "new_york", "jakarta"]),
  }),
  zod.object({
    type: zod.literal("jump_surah"),
    surahNumber: zod.number().int().min(1).max(114),
    reciterId: zod.enum(["sudais", "maher", "alafasy"]).optional(),
  }),
  zod.object({
    type: zod.literal("push_breaking"),
    text: zod.string().trim().max(110).nullable(),
  }),
  zod.object({
    type: zod.literal("start_poll"),
    question: zod.string().trim().min(1).max(90),
    option1: zod.string().trim().min(1).max(32),
    option2: zod.string().trim().min(1).max(32),
  }),
  zod.object({
    type: zod.literal("close_poll"),
  }),
  zod.object({
    type: zod.literal("trigger_chime"),
    chime: zod.enum([
      "pomodoro_focus",
      "pomodoro_break",
      "quiz_reveal",
      "makkah_chime",
      "sub_milestone",
      "applause_swell",
      "soft_bell",
    ]),
  }),
  zod.object({
    type: zod.literal("simulate_chat"),
    viewerName: zod.string().trim().max(26).optional(),
    messageText: zod.string().trim().min(1).max(96),
  }),
]);

router.post("/live/broadcasts/:id/director", async (req, res): Promise<void> => {
  const id = parseIdParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid broadcast ID." });
    return;
  }

  const parsed = DirectorActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid live director action.",
    });
    return;
  }

  try {
    const result = await executeBroadcastDirectorAction(id, parsed.data);
    res.json(result);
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
