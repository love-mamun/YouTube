import { spawn, type ChildProcess } from "child_process";
import { existsSync } from "fs";
import * as net from "net";
import { PassThrough } from "stream";
import { google } from "googleapis";
import { eq, desc } from "drizzle-orm";
import {
  db,
  channelsTable,
  liveBroadcastsTable,
  videoJobsTable,
  type LiveBroadcast,
} from "@workspace/db";
import { getYouTubeOAuth2Client } from "./youtube-publisher";
import { openCloudVideoReadableStream } from "./cloud-storage";
import { logger } from "./logger";

export type LivePrivacyStatus = "public" | "unlisted" | "private";
export type LiveLatencyPreference = "normal" | "low" | "ultraLow";
export type LiveSourceMode = "external" | "cloud_job" | "url";
export type LiveFfmpegMode = "copy" | "transcode";
export type LiveBroadcastStatus = "ready" | "testing" | "live" | "complete";
export type LiveFeederStatus = "idle" | "starting" | "streaming" | "stopped" | "error";

export interface LiveFeederTelemetry {
  active: boolean;
  broadcastId: number | null;
  fps: number | null;
  bitrateKbps: number | null;
  timeText: string | null;
  loopCount: number;
  startedAt: string | null;
}

export interface MaskedLiveBroadcast
  extends Omit<LiveBroadcast, "streamKey"> {
  maskedStreamKey: string | null;
  hasStreamKey: boolean;
  watchUrl: string | null;
  telemetry: LiveFeederTelemetry | null;
}

// ── Pure Helpers (Unit Testable) ─────────────────────────────────────────────

export function maskStreamKey(key: string | null | undefined): string | null {
  const trimmed = key?.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 6) return "••••••••";
  return `••••-••••-${trimmed.slice(-4)}`;
}

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "::1" ||
    host === "::" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  if (net.isIPv6(host)) {
    if (
      host === "::1" ||
      host === "::" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:127.") ||
      host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:192.168.")
    ) {
      return true;
    }
  }

  return false;
}

export function validateLiveExternalUrl(
  raw: string
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Source stream URL is required." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid source URL format." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Only https:// and http:// stream URLs are allowed." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Embedded URL credentials are not allowed." };
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return { ok: false, error: "Private, loopback, or local network hosts are not allowed." };
  }
  return { ok: true, url: parsed.toString() };
}

export function buildLiveFfmpegArgs(opts: {
  input: string;
  rtmpDestination: string;
  ffmpegMode: LiveFfmpegMode;
  loopStream: boolean;
  isPipeInput?: boolean;
}): string[] {
  const { input, rtmpDestination, ffmpegMode, loopStream, isPipeInput = false } = opts;
  const args: string[] = ["-hide_banner", "-loglevel", "info", "-nostdin", "-re"];

  if (loopStream && !isPipeInput) {
    args.push("-stream_loop", "-1");
  }

  args.push("-i", input);

  if (ffmpegMode === "transcode") {
    args.push(
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-tune",
      "zerolatency",
      "-threads",
      "1",
      "-b:v",
      "3000k",
      "-maxrate",
      "3500k",
      "-bufsize",
      "7000k",
      "-pix_fmt",
      "yuv420p",
      "-g",
      "60",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-ar",
      "44100"
    );
  } else {
    args.push("-c:v", "copy", "-c:a", "copy");
  }

  args.push("-flvflags", "no_duration_filesize", "-f", "flv", rtmpDestination);
  return args;
}

export function isInsufficientScopeError(err: unknown): boolean {
  const anyErr = err as {
    code?: number;
    status?: number;
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
    response?: {
      status?: number;
      data?: {
        error?: {
          code?: number;
          status?: string;
          message?: string;
          errors?: Array<{ reason?: string; message?: string }>;
        };
      };
    };
  };

  const apiErrors = [
    ...(anyErr?.errors ?? []),
    ...(anyErr?.response?.data?.error?.errors ?? []),
  ];
  for (const item of apiErrors) {
    if (
      item?.reason === "insufficientPermissions" ||
      item?.reason === "ACCESS_TOKEN_SCOPE_INSUFFICIENT"
    ) {
      return true;
    }
  }

  const msg =
    anyErr?.response?.data?.error?.message ||
    anyErr?.message ||
    "";
  return /insufficient.*permission|insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(
    msg
  );
}

export function extractYouTubeApiError(err: unknown): {
  message: string;
  needsReconnect: boolean;
  liveNotEnabled: boolean;
} {
  const anyErr = err as {
    message?: string;
    response?: {
      data?: {
        error?: {
          message?: string;
          errors?: Array<{ reason?: string; message?: string }>;
        };
      };
    };
  };

  const needsReconnect = isInsufficientScopeError(err);
  const reasons = [
    ...(anyErr?.response?.data?.error?.errors ?? []).map((e) => e.reason || ""),
  ];
  const rawMsg =
    anyErr?.response?.data?.error?.message ||
    anyErr?.message ||
    "YouTube Live API request failed.";

  const liveNotEnabled =
    reasons.includes("liveStreamingNotEnabled") ||
    /not enabled for live streaming/i.test(rawMsg);

  if (needsReconnect) {
    return {
      message:
        "Your connected YouTube channel needs Live Streaming permission. Reconnect your channel in Settings to grant YouTube Live access.",
      needsReconnect: true,
      liveNotEnabled: false,
    };
  }

  if (liveNotEnabled) {
    return {
      message:
        "Live streaming is not enabled on this YouTube channel yet. Enable Live in YouTube Studio first (may take 24h on new channels).",
      needsReconnect: false,
      liveNotEnabled: true,
    };
  }

  return {
    message: rawMsg,
    needsReconnect: false,
    liveNotEnabled: false,
  };
}

export function canTransitionLiveState(
  currentStatus: string,
  targetStatus: "testing" | "live" | "complete"
): { ok: true } | { ok: false; error: string } {
  const cur = currentStatus.toLowerCase();
  if (cur === "complete") {
    return { ok: false, error: "Broadcast is already complete." };
  }
  if (targetStatus === "testing") {
    if (cur !== "ready") {
      return {
        ok: false,
        error: `Cannot move from "${cur}" to testing. Only ready broadcasts can enter testing.`,
      };
    }
    return { ok: true };
  }
  if (targetStatus === "live") {
    if (cur !== "ready" && cur !== "testing") {
      return {
        ok: false,
        error: `Cannot go live from "${cur}".`,
      };
    }
    return { ok: true };
  }
  if (targetStatus === "complete") {
    if (cur !== "testing" && cur !== "live" && cur !== "ready") {
      return { ok: false, error: `Cannot complete broadcast from "${cur}".` };
    }
    return { ok: true };
  }
  return { ok: false, error: "Invalid transition target." };
}

export function sanitizeRtmpSecrets(text: string, streamKey?: string | null): string {
  let clean = text;
  if (streamKey && streamKey.trim().length > 0) {
    clean = clean.split(streamKey.trim()).join("••••");
  }
  return clean.replace(/(rtmps?:\/\/[^/\s]+\/[^/\s]+\/)([^\s"']+)/gi, "$1••••");
}

function buildWatchUrl(youtubeBroadcastId: string | null | undefined): string | null {
  return youtubeBroadcastId
    ? `https://www.youtube.com/watch?v=${youtubeBroadcastId}`
    : null;
}

// ── Single-Active FFmpeg RTMP Feeder Controller ──────────────────────────────

interface ActiveFeederState {
  broadcastId: number;
  streamKey: string | null;
  startedAt: number;
  fps: number | null;
  bitrateKbps: number | null;
  timeText: string | null;
  loopCount: number;
  abortController: AbortController;
  proc: ChildProcess | null;
}

let activeFeeder: ActiveFeederState | null = null;

export function getLiveFeederTelemetry(broadcastId?: number): LiveFeederTelemetry | null {
  if (!activeFeeder) return null;
  if (broadcastId !== undefined && activeFeeder.broadcastId !== broadcastId) {
    return null;
  }
  return {
    active: true,
    broadcastId: activeFeeder.broadcastId,
    fps: activeFeeder.fps,
    bitrateKbps: activeFeeder.bitrateKbps,
    timeText: activeFeeder.timeText,
    loopCount: activeFeeder.loopCount,
    startedAt: new Date(activeFeeder.startedAt).toISOString(),
  };
}

export function maskBroadcastRecord(row: LiveBroadcast): MaskedLiveBroadcast {
  const { streamKey, ...rest } = row;
  return {
    ...rest,
    maskedStreamKey: maskStreamKey(streamKey),
    hasStreamKey: Boolean(streamKey?.trim()),
    watchUrl: buildWatchUrl(row.youtubeBroadcastId),
    telemetry: getLiveFeederTelemetry(row.id),
  };
}

function parseFfmpegProgressLine(line: string, state: ActiveFeederState) {
  const fpsMatch = line.match(/fps=\s*(\d+(?:\.\d+)?)/);
  if (fpsMatch) {
    const val = parseFloat(fpsMatch[1]);
    if (!Number.isNaN(val)) state.fps = val;
  }
  const brMatch = line.match(/bitrate=\s*(\d+(?:\.\d+)?)\s*kbits\/s/i);
  if (brMatch) {
    const val = parseFloat(brMatch[1]);
    if (!Number.isNaN(val)) state.bitrateKbps = Math.round(val);
  }
  const timeMatch = line.match(/time=(\d{2}:\d{2}:\d{2})/);
  if (timeMatch) {
    state.timeText = timeMatch[1];
  }
}

async function runSingleFfmpegFeederProcess(
  args: string[],
  state: ActiveFeederState,
  onSpawn?: (proc: ChildProcess) => void
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const proc = spawn("ffmpeg", args, {
      stdio: [onSpawn ? "pipe" : "ignore", "ignore", "pipe"],
    });
    state.proc = proc;
    onSpawn?.(proc);

    let errTail = "";
    let markedStreaming = false;
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      state.abortController.signal.removeEventListener("abort", onAbort);
      if (state.proc === proc) state.proc = null;
      if (err) reject(err);
      else resolve();
    };

    const onAbort = () => {
      try {
        proc.kill("SIGTERM");
      } catch {
        /* noop */
      }
      setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {
          /* noop */
        }
      }, 1500);
      finish();
    };

    if (state.abortController.signal.aborted) {
      onAbort();
      return;
    }
    state.abortController.signal.addEventListener("abort", onAbort, { once: true });

    proc.stderr?.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      errTail = (errTail + text).slice(-1200);
      const lines = text.split(/[\r\n]+/);
      for (const line of lines) {
        if (!line.trim()) continue;
        parseFfmpegProgressLine(line, state);
        if (!markedStreaming && (state.timeText || state.bitrateKbps)) {
          markedStreaming = true;
          void db
            .update(liveBroadcastsTable)
            .set({ feederStatus: "streaming", errorMessage: null, updatedAt: new Date() })
            .where(eq(liveBroadcastsTable.id, state.broadcastId))
            .catch(() => {});
        }
      }
    });

    proc.on("error", (err) => finish(err));
    proc.on("close", (code) => {
      if (state.abortController.signal.aborted || code === 0) {
        finish();
      } else {
        const sanitized = sanitizeRtmpSecrets(errTail, state.streamKey).slice(-400);
        finish(new Error(sanitized || `FFmpeg exited with code ${code}`));
      }
    });
  });
}

async function runCloudStreamFeeder(
  provider: string,
  cloudKey: string,
  rtmpDestination: string,
  ffmpegMode: LiveFfmpegMode,
  loopStream: boolean,
  state: ActiveFeederState
): Promise<void> {
  do {
    if (state.abortController.signal.aborted) break;
    state.loopCount += 1;
    const args = buildLiveFfmpegArgs({
      input: "pipe:0",
      rtmpDestination,
      ffmpegMode,
      loopStream: false,
      isPipeInput: true,
    });

    const { stream } = await openCloudVideoReadableStream(
      provider,
      cloudKey,
      state.abortController.signal
    );
    const pass = new PassThrough();
    stream.on("error", (err) => {
      if (!pass.destroyed) pass.destroy(err);
    });
    stream.pipe(pass);

    await runSingleFfmpegFeederProcess(args, state, (proc) => {
      if (!proc.stdin) return;
      proc.stdin.on("error", () => {
        stream.destroy();
        pass.destroy();
      });
      pass.pipe(proc.stdin);
    });
  } while (loopStream && !state.abortController.signal.aborted);
}

export async function startLiveFeeder(broadcastId: number): Promise<MaskedLiveBroadcast> {
  if (activeFeeder) {
    if (activeFeeder.broadcastId === broadcastId) {
      throw new Error("Feeder is already streaming for this broadcast.");
    }
    throw new Error(
      `Broadcast #${activeFeeder.broadcastId} is currently streaming. Stop it before starting another live stream (low-RAM single-stream guard).`
    );
  }

  const [row] = await db
    .select()
    .from(liveBroadcastsTable)
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .limit(1);

  if (!row) throw new Error("Broadcast not found.");
  if (row.status === "complete") {
    throw new Error("Completed broadcasts cannot start streaming.");
  }
  if (!row.rtmpUrl || !row.streamKey) {
    throw new Error("Broadcast does not have an RTMP URL and stream key.");
  }
  if (row.sourceMode === "external") {
    throw new Error("This broadcast is set to External OBS/Encoder mode.");
  }

  const cleanBase = row.rtmpUrl.replace(/\/+$/, "");
  const rtmpDestination = `${cleanBase}/${row.streamKey}`;
  const ffmpegMode: LiveFfmpegMode = row.ffmpegMode === "transcode" ? "transcode" : "copy";
  const loopStream = Boolean(row.loopStream);

  let directInput: string | null = null;
  let cloudRef: { provider: string; key: string } | null = null;

  if (row.sourceMode === "cloud_job") {
    if (!row.sourceJobId) {
      throw new Error("Select a source job in the broadcast settings.");
    }
    const [job] = await db
      .select()
      .from(videoJobsTable)
      .where(eq(videoJobsTable.id, row.sourceJobId))
      .limit(1);
    if (!job) {
      throw new Error(`Source Mission #${row.sourceJobId} was not found.`);
    }
    if (job.videoPath && existsSync(job.videoPath)) {
      directInput = job.videoPath;
    } else if (job.cloudStorageProvider && job.cloudStorageKey) {
      cloudRef = { provider: job.cloudStorageProvider, key: job.cloudStorageKey };
    } else {
      throw new Error(
        `Mission #${row.sourceJobId} has no saved cloud object or local video file.`
      );
    }
  } else if (row.sourceMode === "url") {
    const check = validateLiveExternalUrl(row.sourceUrl || "");
    if (!check.ok) throw new Error(check.error);
    directInput = check.url;
  }

  const state: ActiveFeederState = {
    broadcastId,
    streamKey: row.streamKey,
    startedAt: Date.now(),
    fps: null,
    bitrateKbps: null,
    timeText: null,
    loopCount: 0,
    abortController: new AbortController(),
    proc: null,
  };
  activeFeeder = state;

  const [updated] = await db
    .update(liveBroadcastsTable)
    .set({
      feederStatus: "starting",
      errorMessage: null,
      updatedAt: new Date(),
    })
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .returning();

  void (async () => {
    try {
      if (cloudRef) {
        await runCloudStreamFeeder(
          cloudRef.provider,
          cloudRef.key,
          rtmpDestination,
          ffmpegMode,
          loopStream,
          state
        );
      } else if (directInput) {
        state.loopCount = 1;
        const args = buildLiveFfmpegArgs({
          input: directInput,
          rtmpDestination,
          ffmpegMode,
          loopStream,
          isPipeInput: false,
        });
        await runSingleFfmpegFeederProcess(args, state);
      }

      if (activeFeeder === state) {
        activeFeeder = null;
      }
      await db
        .update(liveBroadcastsTable)
        .set({
          feederStatus: state.abortController.signal.aborted ? "stopped" : "idle",
          updatedAt: new Date(),
        })
        .where(eq(liveBroadcastsTable.id, broadcastId));
    } catch (err) {
      const msg = sanitizeRtmpSecrets(
        err instanceof Error ? err.message : "Live feeder failed",
        row.streamKey
      );
      logger.error({ broadcastId, err: msg }, "YouTube Live FFmpeg feeder failed");
      if (activeFeeder === state) {
        activeFeeder = null;
      }
      await db
        .update(liveBroadcastsTable)
        .set({
          feederStatus: "error",
          errorMessage: msg.slice(0, 600),
          updatedAt: new Date(),
        })
        .where(eq(liveBroadcastsTable.id, broadcastId))
        .catch(() => {});
    }
  })();

  return maskBroadcastRecord(updated);
}

export async function stopLiveFeeder(broadcastId: number): Promise<MaskedLiveBroadcast> {
  if (activeFeeder && activeFeeder.broadcastId === broadcastId) {
    const current = activeFeeder;
    activeFeeder = null;
    current.abortController.abort();
    if (current.proc) {
      try {
        current.proc.kill("SIGTERM");
      } catch {
        /* noop */
      }
    }
  }

  const [updated] = await db
    .update(liveBroadcastsTable)
    .set({
      feederStatus: "stopped",
      updatedAt: new Date(),
    })
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .returning();

  if (!updated) throw new Error("Broadcast not found.");
  return maskBroadcastRecord(updated);
}

// ── YouTube Live Data API Orchestration ──────────────────────────────────────

function mapYouTubeLifeCycleStatus(raw: string | null | undefined): LiveBroadcastStatus {
  const s = (raw || "").toLowerCase();
  if (s === "testing" || s === "teststarting") return "testing";
  if (s === "live" || s === "livestarting") return "live";
  if (s === "complete") return "complete";
  return "ready";
}

export async function listLiveBroadcastsMasked(): Promise<MaskedLiveBroadcast[]> {
  const rows = await db
    .select()
    .from(liveBroadcastsTable)
    .orderBy(desc(liveBroadcastsTable.createdAt))
    .limit(40);
  return rows.map(maskBroadcastRecord);
}

export async function createYouTubeLiveBroadcast(input: {
  channelId?: number | null;
  title: string;
  description?: string | null;
  privacyStatus: LivePrivacyStatus;
  latencyPreference: LiveLatencyPreference;
  enableDvr: boolean;
  madeForKids: boolean;
  scheduledStartAt?: string | null;
  sourceMode: LiveSourceMode;
  sourceJobId?: number | null;
  sourceUrl?: string | null;
  loopStream: boolean;
  ffmpegMode: LiveFfmpegMode;
}): Promise<MaskedLiveBroadcast> {
  if (input.sourceMode === "url") {
    const urlCheck = validateLiveExternalUrl(input.sourceUrl || "");
    if (!urlCheck.ok) {
      throw new Error(urlCheck.error);
    }
  }

  if (input.sourceMode === "cloud_job") {
    if (!input.sourceJobId) {
      throw new Error("Please select a Cloud / Processed Mission video.");
    }
    const [job] = await db
      .select()
      .from(videoJobsTable)
      .where(eq(videoJobsTable.id, input.sourceJobId))
      .limit(1);
    if (!job || (!job.cloudStorageKey && !job.videoPath)) {
      throw new Error("Selected Mission does not have an active cloud or local video.");
    }
  }

  let resolvedChannelId = input.channelId ?? null;
  if (!resolvedChannelId) {
    const [defaultCh] = await db
      .select()
      .from(channelsTable)
      .where(eq(channelsTable.platform, "youtube"))
      .limit(1);
    resolvedChannelId = defaultCh?.id ?? null;
  }

  const oauth2Client = await getYouTubeOAuth2Client(resolvedChannelId);
  const yt = google.youtube({ version: "v3", auth: oauth2Client });

  const scheduledStartTime = input.scheduledStartAt
    ? new Date(input.scheduledStartAt).toISOString()
    : new Date().toISOString();

  const broadcastRes = await yt.liveBroadcasts.insert({
    part: ["snippet", "contentDetails", "status"],
    requestBody: {
      snippet: {
        title: input.title.trim().slice(0, 100),
        description: (input.description || "").trim().slice(0, 5000),
        scheduledStartTime,
      },
      status: {
        privacyStatus: input.privacyStatus,
        selfDeclaredMadeForKids: input.madeForKids,
      },
      contentDetails: {
        enableDvr: input.enableDvr,
        enableEmbed: true,
        latencyPreference: input.latencyPreference,
        monitorStream: {
          enableMonitorStream: true,
        },
      },
    },
  });

  const youtubeBroadcastId = broadcastRes.data.id;
  if (!youtubeBroadcastId) {
    throw new Error("YouTube did not return a broadcast ID.");
  }

  const streamRes = await yt.liveStreams.insert({
    part: ["snippet", "cdn", "contentDetails"],
    requestBody: {
      snippet: {
        title: `${input.title.trim().slice(0, 75)} (N3XUS Ingest)`,
      },
      cdn: {
        frameRate: "variable",
        ingestionType: "rtmp",
        resolution: "variable",
      },
      contentDetails: {
        isReusable: false,
      },
    },
  });

  const youtubeStreamId = streamRes.data.id;
  if (!youtubeStreamId) {
    throw new Error("YouTube did not return a live stream ingest ID.");
  }

  await yt.liveBroadcasts.bind({
    id: youtubeBroadcastId,
    part: ["id", "contentDetails"],
    streamId: youtubeStreamId,
  });

  const ingestion = streamRes.data.cdn?.ingestionInfo;
  const rtmpUrl = ingestion?.ingestionAddress ?? "rtmp://a.rtmp.youtube.com/live2";
  const streamKey = ingestion?.streamName ?? null;

  const [created] = await db
    .insert(liveBroadcastsTable)
    .values({
      channelId: resolvedChannelId,
      youtubeBroadcastId,
      youtubeStreamId,
      title: input.title.trim().slice(0, 100),
      description: input.description?.trim() || null,
      privacyStatus: input.privacyStatus,
      latencyPreference: input.latencyPreference,
      enableDvr: input.enableDvr,
      madeForKids: input.madeForKids,
      scheduledStartAt: scheduledStartTime,
      rtmpUrl,
      streamKey,
      sourceMode: input.sourceMode,
      sourceJobId: input.sourceMode === "cloud_job" ? input.sourceJobId ?? null : null,
      sourceUrl: input.sourceMode === "url" ? input.sourceUrl?.trim() ?? null : null,
      loopStream: input.loopStream,
      ffmpegMode: input.ffmpegMode,
      status: mapYouTubeLifeCycleStatus(broadcastRes.data.status?.lifeCycleStatus),
      feederStatus: "idle",
      errorMessage: null,
    })
    .returning();

  return maskBroadcastRecord(created);
}

export async function syncYouTubeLiveBroadcast(broadcastId: number): Promise<MaskedLiveBroadcast> {
  const [row] = await db
    .select()
    .from(liveBroadcastsTable)
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .limit(1);

  if (!row) throw new Error("Broadcast not found.");
  if (!row.youtubeBroadcastId) return maskBroadcastRecord(row);

  const oauth2Client = await getYouTubeOAuth2Client(row.channelId);
  const yt = google.youtube({ version: "v3", auth: oauth2Client });

  const bRes = await yt.liveBroadcasts.list({
    id: [row.youtubeBroadcastId],
    part: ["id", "snippet", "status", "contentDetails"],
  });
  const ytBroadcast = bRes.data.items?.[0];

  let nextRtmpUrl = row.rtmpUrl;
  let nextStreamKey = row.streamKey;
  if (row.youtubeStreamId) {
    const sRes = await yt.liveStreams.list({
      id: [row.youtubeStreamId],
      part: ["id", "cdn", "status"],
    });
    const info = sRes.data.items?.[0]?.cdn?.ingestionInfo;
    if (info?.ingestionAddress) nextRtmpUrl = info.ingestionAddress;
    if (info?.streamName) nextStreamKey = info.streamName;
  }

  const nextStatus = ytBroadcast
    ? mapYouTubeLifeCycleStatus(ytBroadcast.status?.lifeCycleStatus)
    : (row.status as LiveBroadcastStatus);

  const [updated] = await db
    .update(liveBroadcastsTable)
    .set({
      status: nextStatus,
      rtmpUrl: nextRtmpUrl,
      streamKey: nextStreamKey,
      updatedAt: new Date(),
    })
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .returning();

  return maskBroadcastRecord(updated);
}

export async function transitionYouTubeLiveBroadcast(
  broadcastId: number,
  targetStatus: "testing" | "live" | "complete"
): Promise<MaskedLiveBroadcast> {
  const [row] = await db
    .select()
    .from(liveBroadcastsTable)
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .limit(1);

  if (!row) throw new Error("Broadcast not found.");
  const check = canTransitionLiveState(row.status, targetStatus);
  if (!check.ok) throw new Error(check.error);
  if (!row.youtubeBroadcastId) {
    throw new Error("Broadcast is missing a YouTube Broadcast ID.");
  }

  const oauth2Client = await getYouTubeOAuth2Client(row.channelId);
  const yt = google.youtube({ version: "v3", auth: oauth2Client });

  const res = await yt.liveBroadcasts.transition({
    id: row.youtubeBroadcastId,
    broadcastStatus: targetStatus,
    part: ["id", "status"],
  });

  if (targetStatus === "complete") {
    await stopLiveFeeder(broadcastId).catch(() => {});
  }

  const mappedStatus = mapYouTubeLifeCycleStatus(res.data.status?.lifeCycleStatus ?? targetStatus);
  const [updated] = await db
    .update(liveBroadcastsTable)
    .set({
      status: mappedStatus,
      startedAt: mappedStatus === "live" && !row.startedAt ? new Date() : row.startedAt,
      endedAt: mappedStatus === "complete" ? new Date() : row.endedAt,
      errorMessage: null,
      updatedAt: new Date(),
    })
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .returning();

  return maskBroadcastRecord(updated);
}

export async function deleteYouTubeLiveBroadcast(broadcastId: number): Promise<void> {
  const [row] = await db
    .select()
    .from(liveBroadcastsTable)
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .limit(1);
  if (!row) throw new Error("Broadcast not found.");

  await stopLiveFeeder(broadcastId).catch(() => {});

  if (row.youtubeBroadcastId) {
    try {
      const oauth2Client = await getYouTubeOAuth2Client(row.channelId);
      const yt = google.youtube({ version: "v3", auth: oauth2Client });
      await yt.liveBroadcasts.delete({ id: row.youtubeBroadcastId });
    } catch (err) {
      logger.warn({ broadcastId, err }, "Best-effort YouTube broadcast deletion failed");
    }
  }

  await db.delete(liveBroadcastsTable).where(eq(liveBroadcastsTable.id, broadcastId));
}
