import { spawn, execFile, type ChildProcess } from "child_process";
import { randomBytes } from "crypto";
import { existsSync } from "fs";
import * as http from "http";
import * as net from "net";
import { Readable } from "stream";
import { promisify } from "util";
import { createYouTubeClient } from "./google-clients";
import { eq, desc } from "drizzle-orm";
import {
  db,
  channelsTable,
  liveBroadcastsTable,
  videoJobsTable,
  type LiveBroadcast,
} from "@workspace/db";
import { getYouTubeOAuth2Client } from "./youtube-publisher";
import {
  getCloudVideoSize,
  openCloudVideoReadableStream,
  readCloudVideoRange,
} from "./cloud-storage";
import { resolveDirectMediaStreams } from "./ytdlp-downloader";
import {
  buildAmbientAudioFilter,
  buildAudioRelayTracksForConfig,
  buildWorldClockFfmpegArgs,
  createWorldClockWorkspace,
  generateWorldClockThumbnailBuffer,
  normalizeWorldClockConfig,
  parseWorldClockConfigJson,
  prepareWorldClockAudioSource,
  resolveLiveBackdropVideoUrl,
  shouldUseAudioPcmRelay,
  validatePublicHttpUrl,
  WORLD_CLOCK_AMBIENT_PRESETS,
  type WorldClockConfig,
  type WorldClockWorkspace,
} from "./world-clock-live";
import {
  startLiveAudioPcmRelay,
  type LiveAudioRelayHandle,
  type LiveChimeKind,
} from "./live-audio-relay";
import {
  finalizeQuizRound,
  formatQuizLeaderboardBanner,
  formatQuizVotesLine,
  getQuizLeaderboardSnapshot,
  markQuizRoundAnnounced,
  recordQuizChatVote,
  resetQuizLeaderboard,
  syncQuizRoundState,
  type QuizLeaderboardSnapshot,
} from "./live-quiz-chat";
import {
  closeLivePoll,
  formatSubGoalBarText,
  formatTickerOverlayText,
  getLiveInteractiveSnapshot,
  processInteractiveChatMessage,
  setLiveBreakingBanner,
  setLiveChannelStats,
  setLiveSceneOverride,
  startLivePoll,
  type LiveInteractiveSnapshot,
  type WorldClockSceneVisual,
} from "./live-chat-commands";
import {
  getQuranReciter,
  getQuranSurah,
  type QuranReciterId,
  type SacredCityId,
} from "./sacred-live";
import { generateCategoryDeck } from "./live-category-ai";
import type { LiveCategoryId } from "./live-categories";
import { logger } from "./logger";

const execFileAsync = promisify(execFile);

export type LivePrivacyStatus = "public" | "unlisted" | "private";
export type LiveLatencyPreference = "normal" | "low" | "ultraLow";
export type LiveSourceMode = "external" | "cloud_job" | "url" | "world_clock";
export type LiveFfmpegMode = "copy" | "transcode";
export type LiveBroadcastStatus = "ready" | "testing" | "live" | "complete";
export type LiveFeederStatus = "idle" | "starting" | "streaming" | "stopped" | "error";

export interface LivePlaylistItem {
  id: string;
  type: "cloud_job" | "url";
  jobId?: number | null;
  url?: string | null;
  title?: string | null;
}

export interface LiveFeederTelemetry {
  active: boolean;
  broadcastId: number | null;
  fps: number | null;
  bitrateKbps: number | null;
  timeText: string | null;
  loopCount: number;
  currentTrackIndex: number | null;
  totalTracks: number | null;
  currentTrackTitle: string | null;
  startedAt: string | null;
  audioEnergy: number | null;
  currentSurahNumber: number | null;
}

export interface MaskedLiveBroadcast
  extends Omit<LiveBroadcast, "streamKey"> {
  maskedStreamKey: string | null;
  hasStreamKey: boolean;
  watchUrl: string | null;
  telemetry: LiveFeederTelemetry | null;
  playlistItems: LivePlaylistItem[];
  worldClockConfig: WorldClockConfig | null;
}

export interface LiveChatMessageItem {
  id: string;
  authorName: string;
  authorProfileImageUrl: string | null;
  isOwner: boolean;
  isModerator: boolean;
  messageText: string;
  publishedAt: string | null;
}

export interface LiveMonitorSnapshot {
  broadcastId: number;
  youtubeBroadcastId: string | null;
  status: string;
  concurrentViewers: number | null;
  likeCount: number | null;
  subscriberCount: number | null;
  activeLiveChatId: string | null;
  pollingIntervalMillis: number;
  chatMessages: LiveChatMessageItem[];
  chatSupported: boolean;
  note: string | null;
  quizLeaderboard: QuizLeaderboardSnapshot | null;
  interactive: LiveInteractiveSnapshot | null;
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

const PLATFORM_PAGE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "facebook.com",
  "www.facebook.com",
  "m.facebook.com",
  "fb.watch",
  "fb.com",
  "twitch.tv",
  "www.twitch.tv",
  "clips.twitch.tv",
  "vimeo.com",
  "www.vimeo.com",
  "player.vimeo.com",
  "dailymotion.com",
  "www.dailymotion.com",
  "dai.ly",
  "tiktok.com",
  "www.tiktok.com",
  "instagram.com",
  "www.instagram.com",
  "twitter.com",
  "x.com",
]);

export function isDirectMediaStreamUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (/^rtmps?:\/\//i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (PLATFORM_PAGE_HOSTS.has(host)) return false;
    const pathname = parsed.pathname.toLowerCase();
    if (/\.(mp4|m4v|m3u8|mpd|flv|ts|mkv|webm|mov|avi|aac|mp3)$/i.test(pathname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export interface FlvEncodingPlan {
  videoAction: "copy" | "transcode";
  audioAction: "copy" | "transcode" | "silent";
  reason: string | null;
}

export function selectFlvSafeEncoding(opts: {
  requestedMode: LiveFfmpegMode;
  videoCodec: string | null;
  audioCodec: string | null;
  audioSampleRate?: number | null;
  hasAudio?: boolean;
}): FlvEncodingPlan {
  const { requestedMode, videoCodec, audioCodec, audioSampleRate, hasAudio } = opts;
  const audioAbsent = hasAudio === false || (videoCodec !== null && audioCodec === null);

  if (requestedMode === "transcode") {
    return {
      videoAction: "transcode",
      audioAction: audioAbsent ? "silent" : "transcode",
      reason: audioAbsent ? "Generated silent AAC track for video-only source." : null,
    };
  }

  const vNorm = (videoCodec || "").toLowerCase();
  const aNorm = (audioCodec || "").toLowerCase();
  const videoIsFlvCompatible = vNorm === "h264" || vNorm === "avc" || vNorm === "avc1";
  const rateOk =
    !audioSampleRate || audioSampleRate === 44100 || audioSampleRate === 22050 || audioSampleRate === 11025;
  const audioIsFlvCompatible = (aNorm === "aac" || aNorm === "mp3") && rateOk;

  if (!videoCodec && !audioCodec) {
    return { videoAction: "copy", audioAction: "copy", reason: null };
  }

  if (videoIsFlvCompatible && audioAbsent) {
    return {
      videoAction: "copy",
      audioAction: "silent",
      reason: "Source has no audio stream — synthesizing silent AAC 44.1 kHz audio for YouTube Live.",
    };
  }

  if (videoIsFlvCompatible && audioIsFlvCompatible) {
    return { videoAction: "copy", audioAction: "copy", reason: null };
  }

  if (videoIsFlvCompatible && !audioIsFlvCompatible) {
    return {
      videoAction: "copy",
      audioAction: "transcode",
      reason: `Auto-converting ${aNorm || "incompatible"} audio (${audioSampleRate ?? "?"} Hz) to AAC 44.1 kHz for YouTube RTMP while keeping H.264 video copy.`,
    };
  }

  return {
    videoAction: "transcode",
    audioAction: audioAbsent ? "silent" : audioIsFlvCompatible ? "copy" : "transcode",
    reason: `Auto-transcoding ${vNorm || "source"} video to H.264/AAC because YouTube RTMP FLV does not accept ${vNorm || "this codec"} in copy mode.`,
  };
}

export function buildLiveFfmpegArgs(opts: {
  input: string;
  audioInput?: string | null;
  rtmpDestination: string;
  ffmpegMode: LiveFfmpegMode;
  loopStream: boolean;
  isPipeInput?: boolean;
  videoAction?: "copy" | "transcode";
  audioAction?: "copy" | "transcode" | "silent";
  inputHeaders?: string | null;
  audioHeaders?: string | null;
  httpProxy?: string | null;
  reconnectHttp?: boolean;
}): string[] {
  const {
    input,
    audioInput,
    rtmpDestination,
    ffmpegMode,
    loopStream,
    isPipeInput = false,
    inputHeaders,
    audioHeaders,
    httpProxy,
    reconnectHttp = false,
  } = opts;

  const videoAction = opts.videoAction ?? (ffmpegMode === "transcode" ? "transcode" : "copy");
  const audioAction = opts.audioAction ?? (ffmpegMode === "transcode" ? "transcode" : "copy");

  const args: string[] = ["-hide_banner", "-loglevel", "info", "-nostdin", "-re"];
  const proxyArgs =
    httpProxy && /^https?:\/\//i.test(httpProxy) ? ["-http_proxy", httpProxy] : [];
  const pushHttpInputPrep = (targetUrl: string, headers?: string | null) => {
    const isRemoteHttp =
      /^https?:\/\//i.test(targetUrl) && !/^https?:\/\/127\.0\.0\.1(?::|\/)/i.test(targetUrl);
    if (isRemoteHttp) {
      args.push(...proxyArgs);
      if (reconnectHttp && !/\.m3u8(\?|$)/i.test(targetUrl)) {
        args.push("-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5");
      }
      if (headers) {
        args.push("-headers", headers);
      }
    }
  };

  if (loopStream && !isPipeInput) {
    args.push("-stream_loop", "-1");
  }
  pushHttpInputPrep(input, inputHeaders);
  args.push("-i", input);

  let nextInputIdx = 1;
  let audioInputIdx = 0;

  if (audioInput) {
    audioInputIdx = nextInputIdx++;
    if (loopStream && !isPipeInput) {
      args.push("-stream_loop", "-1");
    }
    pushHttpInputPrep(audioInput, audioHeaders);
    args.push("-i", audioInput);
  }

  let silentInputIdx: number | null = null;
  if (audioAction === "silent") {
    silentInputIdx = nextInputIdx++;
    args.push("-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100");
  }

  if (audioInput || silentInputIdx !== null) {
    args.push("-map", "0:v:0");
    if (silentInputIdx !== null) {
      args.push("-map", `${silentInputIdx}:a:0`, "-shortest");
    } else {
      args.push("-map", `${audioInputIdx}:a:0`);
    }
  }

  if (videoAction === "transcode") {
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
      "60"
    );
  } else {
    args.push("-c:v", "copy");
  }

  if (audioAction === "copy") {
    args.push("-c:a", "copy");
  } else {
    args.push("-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2");
  }

  args.push("-flvflags", "no_duration_filesize", "-f", "flv", rtmpDestination);
  return args;
}

export function parsePlaylistItemsJson(raw: string | null | undefined): LivePlaylistItem[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const items: LivePlaylistItem[] = [];
    for (let i = 0; i < parsed.length; i++) {
      const entry = parsed[i] as Partial<LivePlaylistItem> | null;
      if (!entry || typeof entry !== "object") continue;
      if (entry.type === "cloud_job" && typeof entry.jobId === "number" && Number.isInteger(entry.jobId) && entry.jobId > 0) {
        items.push({
          id: typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : `track-${i + 1}`,
          type: "cloud_job",
          jobId: entry.jobId,
          url: null,
          title: typeof entry.title === "string" && entry.title.trim() ? entry.title.trim() : `Mission #${entry.jobId}`,
        });
      } else if (entry.type === "url" && typeof entry.url === "string" && entry.url.trim()) {
        items.push({
          id: typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : `track-${i + 1}`,
          type: "url",
          jobId: null,
          url: entry.url.trim(),
          title: typeof entry.title === "string" && entry.title.trim() ? entry.title.trim() : null,
        });
      }
    }
    return items.slice(0, 50);
  } catch {
    return [];
  }
}

export function normalizeLivePlaylistItems(opts: {
  sourceMode: LiveSourceMode;
  sourceJobId?: number | null;
  sourceUrl?: string | null;
  playlistItems?: Array<{
    id?: string;
    type: "cloud_job" | "url";
    jobId?: number | null;
    url?: string | null;
    title?: string | null;
  }> | null;
}): LivePlaylistItem[] {
  if (opts.sourceMode === "external" || opts.sourceMode === "world_clock") return [];
  const normalized: LivePlaylistItem[] = [];
  if (Array.isArray(opts.playlistItems)) {
    for (let i = 0; i < opts.playlistItems.length; i++) {
      const item = opts.playlistItems[i];
      if (!item) continue;
      if (item.type === "cloud_job" && item.jobId && Number.isInteger(item.jobId) && item.jobId > 0) {
        normalized.push({
          id: item.id?.trim() || `track-${i + 1}`,
          type: "cloud_job",
          jobId: item.jobId,
          url: null,
          title: item.title?.trim() || `Mission #${item.jobId}`,
        });
      } else if (item.type === "url" && item.url?.trim()) {
        normalized.push({
          id: item.id?.trim() || `track-${i + 1}`,
          type: "url",
          jobId: null,
          url: item.url.trim(),
          title: item.title?.trim() || null,
        });
      }
    }
  }
  if (normalized.length > 0) return normalized.slice(0, 50);
  if (opts.sourceMode === "cloud_job" && opts.sourceJobId && opts.sourceJobId > 0) {
    return [
      {
        id: "track-1",
        type: "cloud_job",
        jobId: opts.sourceJobId,
        url: null,
        title: `Mission #${opts.sourceJobId}`,
      },
    ];
  }
  if (opts.sourceMode === "url" && opts.sourceUrl?.trim()) {
    return [
      {
        id: "track-1",
        type: "url",
        jobId: null,
        url: opts.sourceUrl.trim(),
        title: null,
      },
    ];
  }
  return [];
}

export function buildThumbnailCaptureArgs(opts: {
  input: string;
  offsetSecs: number;
  headers?: string | null;
  httpProxy?: string | null;
}): string[] {
  const isRemote =
    /^https?:\/\//i.test(opts.input) && !/^https?:\/\/127\.0\.0\.1(?::|\/)/i.test(opts.input);
  const safeOffset = Math.max(0, Math.min(3600, Math.floor(opts.offsetSecs)));
  const args: string[] = ["-hide_banner", "-loglevel", "error", "-nostdin"];
  if (isRemote && opts.httpProxy && /^https?:\/\//i.test(opts.httpProxy)) {
    args.push("-http_proxy", opts.httpProxy);
  }
  if (isRemote && opts.headers) {
    args.push("-headers", opts.headers);
  }
  if (safeOffset > 0) {
    args.push("-ss", String(safeOffset));
  }
  args.push(
    "-i",
    opts.input,
    "-frames:v",
    "1",
    "-vf",
    "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2",
    "-q:v",
    "4",
    "-f",
    "image2pipe",
    "-vcodec",
    "mjpeg",
    "pipe:1"
  );
  return args;
}

export function buildPlaylistTrackMpegTsArgs(opts: {
  input: string;
  audioInput?: string | null;
  hasAudio: boolean;
  inputHeaders?: string | null;
  audioHeaders?: string | null;
  httpProxy?: string | null;
  reconnectHttp?: boolean;
}): string[] {
  const args: string[] = ["-hide_banner", "-loglevel", "warning", "-nostdin", "-re"];
  const proxyArgs =
    opts.httpProxy && /^https?:\/\//i.test(opts.httpProxy)
      ? ["-http_proxy", opts.httpProxy]
      : [];
  const pushHttpInputPrep = (targetUrl: string, headers?: string | null) => {
    const isRemoteHttp =
      /^https?:\/\//i.test(targetUrl) && !/^https?:\/\/127\.0\.0\.1(?::|\/)/i.test(targetUrl);
    if (isRemoteHttp) {
      args.push(...proxyArgs);
      if (opts.reconnectHttp && !/\.m3u8(\?|$)/i.test(targetUrl)) {
        args.push("-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5");
      }
      if (headers) {
        args.push("-headers", headers);
      }
    }
  };

  pushHttpInputPrep(opts.input, opts.inputHeaders);
  args.push("-i", opts.input);

  let nextIdx = 1;
  let audioIdx = 0;
  if (opts.audioInput) {
    audioIdx = nextIdx++;
    pushHttpInputPrep(opts.audioInput, opts.audioHeaders);
    args.push("-i", opts.audioInput);
  }

  let silentIdx: number | null = null;
  if (!opts.hasAudio && !opts.audioInput) {
    silentIdx = nextIdx++;
    args.push("-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100");
  }

  if (opts.audioInput || silentIdx !== null) {
    args.push("-map", "0:v:0");
    if (silentIdx !== null) {
      args.push("-map", `${silentIdx}:a:0`, "-shortest");
    } else {
      args.push("-map", `${audioIdx}:a:0`);
    }
  }

  args.push(
    "-vf",
    "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-tune",
    "zerolatency",
    "-threads",
    "1",
    "-b:v",
    "2500k",
    "-maxrate",
    "3000k",
    "-bufsize",
    "6000k",
    "-g",
    "60",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ar",
    "44100",
    "-ac",
    "2",
    "-mpegts_flags",
    "+resend_headers",
    "-f",
    "mpegts",
    "pipe:1"
  );
  return args;
}

export function buildPlaylistBroadcasterArgs(rtmpDestination: string): string[] {
  return [
    "-hide_banner",
    "-loglevel",
    "info",
    "-fflags",
    "+genpts+discardcorrupt",
    "-f",
    "mpegts",
    "-i",
    "pipe:0",
    "-c:v",
    "copy",
    "-c:a",
    "copy",
    "-bsf:a",
    "aac_adtstoasc",
    "-flvflags",
    "no_duration_filesize",
    "-f",
    "flv",
    rtmpDestination,
  ];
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
  currentTrackIndex: number | null;
  totalTracks: number | null;
  currentTrackTitle: string | null;
  currentSurahNumber: number | null;
  cachedSubscriberCount: number | null;
  abortController: AbortController;
  proc: ChildProcess | null;
  trackProc: ChildProcess | null;
  worldClockConfig: WorldClockConfig | null;
  workspace: WorldClockWorkspace | null;
  activeLiveVideoUrl: string | null;
  restartRequested: boolean;
  audioRelay: LiveAudioRelayHandle | null;
  currentQuizCardIndex: number;
  currentQuizPhase: "think" | "reveal" | "idle";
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
    currentTrackIndex: activeFeeder.currentTrackIndex,
    totalTracks: activeFeeder.totalTracks,
    currentTrackTitle: activeFeeder.currentTrackTitle,
    startedAt: new Date(activeFeeder.startedAt).toISOString(),
    audioEnergy: activeFeeder.audioRelay ? activeFeeder.audioRelay.getAudioEnergyLevel() : null,
    currentSurahNumber: activeFeeder.currentSurahNumber,
  };
}

export function maskBroadcastRecord(row: LiveBroadcast): MaskedLiveBroadcast {
  const { streamKey, ...rest } = row;
  const playlistItems = normalizeLivePlaylistItems({
    sourceMode: (row.sourceMode as LiveSourceMode) || "external",
    sourceJobId: row.sourceJobId,
    sourceUrl: row.sourceUrl,
    playlistItems: parsePlaylistItemsJson(row.playlistItemsJson),
  });
  const worldClockConfig =
    row.sourceMode === "world_clock" || row.worldClockConfigJson
      ? parseWorldClockConfigJson(row.worldClockConfigJson)
      : null;
  return {
    ...rest,
    maskedStreamKey: maskStreamKey(streamKey),
    hasStreamKey: Boolean(streamKey?.trim()),
    watchUrl: buildWatchUrl(row.youtubeBroadcastId),
    telemetry: getLiveFeederTelemetry(row.id),
    playlistItems,
    worldClockConfig,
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
      if (state.abortController.signal.aborted || state.restartRequested || code === 0) {
        finish();
      } else {
        const sanitized = sanitizeRtmpSecrets(errTail, state.streamKey).slice(-400);
        finish(new Error(sanitized || `FFmpeg exited with code ${code}`));
      }
    });
  });
}

async function probeInputMediaCodecs(
  input: string,
  opts?: { headers?: string | null; httpProxy?: string | null; signal?: AbortSignal }
): Promise<{
  ok: boolean;
  videoCodec: string | null;
  audioCodec: string | null;
  audioSampleRate: number | null;
  hasAudio: boolean;
}> {
  try {
    const isRemote =
      /^https?:\/\//i.test(input) && !/^https?:\/\/127\.0\.0\.1(?::|\/)/i.test(input);
    const args: string[] = [
      "-v",
      "error",
      ...(isRemote && opts?.httpProxy && /^https?:\/\//i.test(opts.httpProxy)
        ? ["-http_proxy", opts.httpProxy]
        : []),
      ...(isRemote && opts?.headers ? ["-headers", opts.headers] : []),
      "-show_entries",
      "stream=codec_type,codec_name,sample_rate",
      "-of",
      "json",
      input,
    ];
    const { stdout } = await execFileAsync("ffprobe", args, {
      timeout: 15_000,
      signal: opts?.signal,
    });
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ codec_type?: string; codec_name?: string; sample_rate?: string }>;
    };
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const v = streams.find((s) => s.codec_type === "video");
    const a = streams.find((s) => s.codec_type === "audio");
    const sr = a?.sample_rate ? parseInt(a.sample_rate, 10) : NaN;
    return {
      ok: Boolean(v),
      videoCodec: v?.codec_name ?? null,
      audioCodec: a?.codec_name ?? null,
      audioSampleRate: !Number.isNaN(sr) && sr > 0 ? sr : null,
      hasAudio: Boolean(a),
    };
  } catch {
    return {
      ok: false,
      videoCodec: null,
      audioCodec: null,
      audioSampleRate: null,
      hasAudio: true,
    };
  }
}

async function startCloudRangeProxy(
  provider: string,
  cloudKey: string,
  signal: AbortSignal
): Promise<{ url: string; close: () => Promise<void> }> {
  const token = randomBytes(24).toString("hex");
  const expectedPath = `/${token}/video.mp4`;
  const totalSize = await getCloudVideoSize(provider, cloudKey).catch(() => null);

  const server = http.createServer(async (req, res) => {
    const reqPath = (req.url || "").split("?")[0];
    if (reqPath !== expectedPath) {
      res.writeHead(404);
      res.end();
      return;
    }

    if (req.method === "HEAD") {
      res.writeHead(200, {
        "Content-Type": "video/mp4",
        ...(totalSize ? { "Content-Length": String(totalSize), "Accept-Ranges": "bytes" } : {}),
      });
      res.end();
      return;
    }

    if (req.method !== "GET") {
      res.writeHead(405);
      res.end();
      return;
    }

    const rangeHeader = req.headers.range;
    if (rangeHeader && totalSize && totalSize > 0) {
      const m = rangeHeader.match(/bytes=(\d+)-(\d*)/i);
      if (!m) {
        res.writeHead(416, { "Content-Range": `bytes */${totalSize}` });
        res.end();
        return;
      }
      const start = parseInt(m[1], 10);
      const reqEnd = m[2] ? parseInt(m[2], 10) : totalSize - 1;
      const end = Math.min(totalSize - 1, Number.isNaN(reqEnd) ? totalSize - 1 : reqEnd);

      if (Number.isNaN(start) || start >= totalSize || start > end) {
        res.writeHead(416, { "Content-Range": `bytes */${totalSize}` });
        res.end();
        return;
      }

      res.writeHead(206, {
        "Content-Type": "video/mp4",
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes ${start}-${end}/${totalSize}`,
        "Content-Length": String(end - start + 1),
      });

      const reqAbort = new AbortController();
      const onClose = () => reqAbort.abort();
      req.on("close", onClose);
      signal.addEventListener("abort", onClose, { once: true });

      try {
        let cursor = start;
        const chunkBytes = 4 * 1024 * 1024;
        while (cursor <= end && !reqAbort.signal.aborted && !res.destroyed) {
          const sliceEnd = Math.min(end, cursor + chunkBytes - 1);
          const buf = await readCloudVideoRange(provider, cloudKey, cursor, sliceEnd, reqAbort.signal);
          if (reqAbort.signal.aborted || res.destroyed) break;
          if (!res.write(buf)) {
            await new Promise<void>((resolve) => res.once("drain", resolve));
          }
          cursor = sliceEnd + 1;
        }
        if (!res.destroyed) res.end();
      } catch {
        if (!res.destroyed) res.destroy();
      } finally {
        req.off("close", onClose);
        signal.removeEventListener("abort", onClose);
      }
      return;
    }

    try {
      const { stream, contentLength, contentType } = await openCloudVideoReadableStream(
        provider,
        cloudKey,
        signal
      );
      res.writeHead(200, {
        "Content-Type": contentType || "video/mp4",
        ...(contentLength || totalSize
          ? { "Content-Length": String(contentLength ?? totalSize), "Accept-Ranges": "bytes" }
          : {}),
      });
      stream.on("error", () => {
        if (!res.destroyed) res.destroy();
      });
      req.on("close", () => {
        if (!stream.destroyed) stream.destroy();
      });
      stream.pipe(res);
    } catch {
      if (!res.headersSent) res.writeHead(502);
      if (!res.destroyed) res.end();
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  return {
    url: `http://127.0.0.1:${port}${expectedPath}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

async function runCloudStreamFeeder(
  provider: string,
  cloudKey: string,
  rtmpDestination: string,
  ffmpegMode: LiveFfmpegMode,
  loopStream: boolean,
  state: ActiveFeederState
): Promise<void> {
  const proxy = await startCloudRangeProxy(provider, cloudKey, state.abortController.signal);
  try {
    state.loopCount = 1;
    const probed = await probeInputMediaCodecs(proxy.url, {
      signal: state.abortController.signal,
    });
    const enc = selectFlvSafeEncoding({
      requestedMode: ffmpegMode,
      videoCodec: probed.videoCodec,
      audioCodec: probed.audioCodec,
      audioSampleRate: probed.audioSampleRate,
      hasAudio: probed.hasAudio,
    });
    if (enc.reason) {
      logger.info({ broadcastId: state.broadcastId, reason: enc.reason }, "Live feeder codec compatibility adjustment");
    }

    const args = buildLiveFfmpegArgs({
      input: proxy.url,
      rtmpDestination,
      ffmpegMode,
      loopStream,
      isPipeInput: false,
      videoAction: enc.videoAction,
      audioAction: enc.audioAction,
    });
    await runSingleFfmpegFeederProcess(args, state);
  } finally {
    await proxy.close().catch(() => {});
  }
}

async function resolveSingleTrackMediaSource(
  item: LivePlaylistItem,
  signal: AbortSignal
): Promise<{
  input: string;
  audioInput: string | null;
  inputHeaders: string | null;
  audioHeaders: string | null;
  httpProxy: string | null;
  reconnectHttp: boolean;
  hasAudio: boolean;
  title: string;
  cleanup: () => Promise<void>;
}> {
  if (item.type === "cloud_job" && item.jobId) {
    const [job] = await db
      .select()
      .from(videoJobsTable)
      .where(eq(videoJobsTable.id, item.jobId))
      .limit(1);
    if (!job) {
      throw new Error(`Source Mission #${item.jobId} was not found.`);
    }
    const label = item.title || job.title || job.originalTitle || `Mission #${job.id}`;
    if (job.videoPath && existsSync(job.videoPath)) {
      const probed = await probeInputMediaCodecs(job.videoPath, { signal });
      return {
        input: job.videoPath,
        audioInput: null,
        inputHeaders: null,
        audioHeaders: null,
        httpProxy: null,
        reconnectHttp: false,
        hasAudio: probed.hasAudio,
        title: label,
        cleanup: async () => {},
      };
    }
    if (job.cloudStorageProvider && job.cloudStorageKey) {
      const proxy = await startCloudRangeProxy(
        job.cloudStorageProvider,
        job.cloudStorageKey,
        signal
      );
      const probed = await probeInputMediaCodecs(proxy.url, { signal });
      return {
        input: proxy.url,
        audioInput: null,
        inputHeaders: null,
        audioHeaders: null,
        httpProxy: null,
        reconnectHttp: false,
        hasAudio: probed.hasAudio,
        title: label,
        cleanup: async () => {
          await proxy.close().catch(() => {});
        },
      };
    }
    throw new Error(`Mission #${item.jobId} has no saved cloud object or local video file.`);
  }

  const check = validateLiveExternalUrl(item.url || "");
  if (!check.ok) throw new Error(check.error);
  const targetUrl = check.url;
  const label = item.title || targetUrl;

  let shouldResolve = !isDirectMediaStreamUrl(targetUrl);
  const directProbe = shouldResolve ? null : await probeInputMediaCodecs(targetUrl, { signal });
  if (!shouldResolve && !directProbe?.ok) {
    shouldResolve = true;
  }

  if (!shouldResolve && directProbe) {
    return {
      input: targetUrl,
      audioInput: null,
      inputHeaders: null,
      audioHeaders: null,
      httpProxy: null,
      reconnectHttp: true,
      hasAudio: directProbe.hasAudio,
      title: label,
      cleanup: async () => {},
    };
  }

  const resolved = await resolveDirectMediaStreams(targetUrl, {
    preferFlvCompatible: true,
    maxHeight: 1080,
    signal,
  });
  const probed = await probeInputMediaCodecs(resolved.videoUrl, {
    headers: resolved.videoHeaders,
    httpProxy: resolved.httpProxy,
    signal,
  });
  return {
    input: resolved.videoUrl,
    audioInput: resolved.audioUrl,
    inputHeaders: resolved.videoHeaders,
    audioHeaders: resolved.audioHeaders,
    httpProxy: resolved.httpProxy,
    reconnectHttp: true,
    hasAudio: Boolean(resolved.audioUrl) || probed.hasAudio,
    title: label,
    cleanup: async () => {},
  };
}

async function runPlaylistTrackMpegTsWorker(
  args: string[],
  broadcasterProc: ChildProcess,
  state: ActiveFeederState
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const proc = spawn("ffmpeg", args, {
      stdio: ["ignore", "pipe", "pipe"],
    });
    state.trackProc = proc;
    let errTail = "";
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      state.abortController.signal.removeEventListener("abort", onAbort);
      if (state.trackProc === proc) state.trackProc = null;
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

    proc.stdout?.on("data", (chunk: Buffer) => {
      const stdin = broadcasterProc.stdin;
      if (!stdin || stdin.destroyed || stdin.writableEnded) return;
      if (!stdin.write(chunk)) {
        proc.stdout?.pause();
        stdin.once("drain", () => {
          if (!proc.killed && proc.stdout) proc.stdout.resume();
        });
      }
    });

    proc.stderr?.on("data", (chunk: Buffer) => {
      errTail = (errTail + chunk.toString("utf8")).slice(-800);
    });

    proc.on("error", (err) => finish(err));
    proc.on("close", (code) => {
      if (state.abortController.signal.aborted || code === 0) {
        finish();
      } else {
        const sanitized = sanitizeRtmpSecrets(errTail, state.streamKey).slice(-360);
        finish(new Error(sanitized || `Playlist track exited with code ${code}`));
      }
    });
  });
}

async function runMultiTrackPlaylistFeeder(
  items: LivePlaylistItem[],
  rtmpDestination: string,
  loopStream: boolean,
  state: ActiveFeederState
): Promise<void> {
  const broadcasterArgs = buildPlaylistBroadcasterArgs(rtmpDestination);
  let broadcasterRef: ChildProcess | null = null;
  const broadcasterPromise = runSingleFfmpegFeederProcess(
    broadcasterArgs,
    state,
    (proc) => {
      broadcasterRef = proc;
    }
  );

  // Give spawn callback one microtask so broadcasterRef is assigned synchronously before writing
  if (!broadcasterRef) {
    await new Promise<void>((r) => setTimeout(r, 20));
  }
  const broadcaster = broadcasterRef as ChildProcess | null;
  if (!broadcaster || !broadcaster.stdin) {
    throw new Error("Failed to initialize continuous RTMP broadcaster pipeline.");
  }

  let succeededTracks = 0;
  try {
    do {
      if (state.abortController.signal.aborted) break;
      state.loopCount += 1;
      for (let i = 0; i < items.length; i++) {
        if (state.abortController.signal.aborted) break;
        const item = items[i];
        state.currentTrackIndex = i + 1;
        state.totalTracks = items.length;
        state.currentTrackTitle =
          item.title || (item.type === "cloud_job" ? `Mission #${item.jobId}` : item.url || `Track ${i + 1}`);

        let resolvedTrack: Awaited<ReturnType<typeof resolveSingleTrackMediaSource>> | null = null;
        try {
          resolvedTrack = await resolveSingleTrackMediaSource(item, state.abortController.signal);
          state.currentTrackTitle = resolvedTrack.title;
          const workerArgs = buildPlaylistTrackMpegTsArgs({
            input: resolvedTrack.input,
            audioInput: resolvedTrack.audioInput,
            hasAudio: resolvedTrack.hasAudio,
            inputHeaders: resolvedTrack.inputHeaders,
            audioHeaders: resolvedTrack.audioHeaders,
            httpProxy: resolvedTrack.httpProxy,
            reconnectHttp: resolvedTrack.reconnectHttp,
          });
          await runPlaylistTrackMpegTsWorker(workerArgs, broadcaster, state);
          succeededTracks += 1;
        } catch (trackErr) {
          if (state.abortController.signal.aborted) throw trackErr;
          logger.warn(
            { broadcastId: state.broadcastId, trackIndex: i + 1, err: trackErr },
            "Playlist track failed during playback"
          );
          if (succeededTracks === 0 && i === items.length - 1) {
            throw trackErr;
          }
        } finally {
          if (resolvedTrack) {
            await resolvedTrack.cleanup().catch(() => {});
          }
        }
      }
    } while (loopStream && !state.abortController.signal.aborted);
  } finally {
    try {
      if (broadcaster.stdin && !broadcaster.stdin.destroyed && !broadcaster.stdin.writableEnded) {
        broadcaster.stdin.end();
      }
    } catch {
      /* noop */
    }
  }

  await broadcasterPromise;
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

  const isWorldClock = row.sourceMode === "world_clock";
  const worldClockConfig = isWorldClock
    ? normalizeWorldClockConfig(parseWorldClockConfigJson(row.worldClockConfigJson) ?? {})
    : null;

  if (isWorldClock && worldClockConfig?.audioMode === "url") {
    const audioCheck = validatePublicHttpUrl(worldClockConfig.audioUrl || "");
    if (!audioCheck.ok) {
      throw new Error(`Invalid 24/7 audio URL: ${audioCheck.error}`);
    }
    worldClockConfig.audioUrl = audioCheck.url;
    for (const track of worldClockConfig.audioPlaylist) {
      const trackCheck = validatePublicHttpUrl(track.url);
      if (!trackCheck.ok) {
        throw new Error(`Invalid playlist audio URL: ${trackCheck.error}`);
      }
      track.url = trackCheck.url;
    }
  }

  const playlistItems = normalizeLivePlaylistItems({
    sourceMode: row.sourceMode as LiveSourceMode,
    sourceJobId: row.sourceJobId,
    sourceUrl: row.sourceUrl,
    playlistItems: parsePlaylistItemsJson(row.playlistItemsJson),
  });

  if (!isWorldClock && playlistItems.length === 0) {
    throw new Error("No video sources configured for this broadcast.");
  }

  // Pre-validate single-item mode upfront so API rejects invalid inputs synchronously
  let localInput: string | null = null;
  let externalUrlInput: string | null = null;
  let cloudRef: { provider: string; key: string } | null = null;

  if (!isWorldClock && playlistItems.length === 1) {
    const only = playlistItems[0];
    if (only.type === "cloud_job") {
      if (!only.jobId) throw new Error("Select a source job in the broadcast settings.");
      const [job] = await db
        .select()
        .from(videoJobsTable)
        .where(eq(videoJobsTable.id, only.jobId))
        .limit(1);
      if (!job) throw new Error(`Source Mission #${only.jobId} was not found.`);
      if (job.videoPath && existsSync(job.videoPath)) {
        localInput = job.videoPath;
      } else if (job.cloudStorageProvider && job.cloudStorageKey) {
        cloudRef = { provider: job.cloudStorageProvider, key: job.cloudStorageKey };
      } else {
        throw new Error(`Mission #${only.jobId} has no saved cloud object or local video file.`);
      }
    } else if (only.type === "url") {
      const check = validateLiveExternalUrl(only.url || "");
      if (!check.ok) throw new Error(check.error);
      externalUrlInput = check.url;
    }
  } else if (!isWorldClock) {
    for (const item of playlistItems) {
      if (item.type === "url") {
        const check = validateLiveExternalUrl(item.url || "");
        if (!check.ok) throw new Error(check.error);
      }
    }
  }

  const ambientLabel = worldClockConfig
    ? worldClockConfig.audioMode === "quran_all"
      ? `All 114 Surahs · ${getQuranReciter(worldClockConfig.quranConfig?.reciterId).name}`
      : worldClockConfig.audioMode === "ambient"
        ? WORLD_CLOCK_AMBIENT_PRESETS.find((p) => p.id === worldClockConfig.ambientPreset)?.label ?? "Built-in Ambient"
        : worldClockConfig.audioPlaylist.length > 1
          ? `${worldClockConfig.audioPlaylist.length}-Track Playlist`
          : worldClockConfig.audioTitle || worldClockConfig.audioUrl || "24/7 Audio Stream"
    : null;

  const startedAtAnchorMs = row.startedAt ? row.startedAt.getTime() : Date.now();
  const displayPrefix =
    worldClockConfig?.screenMode === "makkah_madinah"
      ? "Makkah & Madinah 24/7"
      : worldClockConfig?.screenMode === "pomodoro"
        ? "Pomodoro Study"
        : worldClockConfig?.screenMode === "quiz"
          ? "Quiz Live"
          : worldClockConfig?.screenMode === "category_cards"
            ? `${worldClockConfig.category?.categoryId || "Category"} 24/7`
            : "World Time";

  const initialSurahNum =
    worldClockConfig?.audioMode === "quran_all" ? (worldClockConfig.quranConfig?.startSurah ?? 1) : null;

  const state: ActiveFeederState = {
    broadcastId,
    streamKey: row.streamKey,
    startedAt: startedAtAnchorMs,
    fps: null,
    bitrateKbps: null,
    timeText: null,
    loopCount: 0,
    currentTrackIndex: 1,
    totalTracks: isWorldClock
      ? worldClockConfig?.audioMode === "quran_all"
        ? 114
        : Math.max(1, worldClockConfig?.audioMode === "url" ? worldClockConfig.audioPlaylist.length : 1)
      : playlistItems.length,
    currentTrackTitle: isWorldClock
      ? `${displayPrefix} · ${ambientLabel}`
      : playlistItems[0]?.title ||
        (playlistItems[0]?.type === "cloud_job"
          ? `Mission #${playlistItems[0].jobId}`
          : playlistItems[0]?.url || null),
    currentSurahNumber: initialSurahNum,
    cachedSubscriberCount: null,
    abortController: new AbortController(),
    proc: null,
    trackProc: null,
    worldClockConfig,
    workspace: null,
    activeLiveVideoUrl: null,
    restartRequested: false,
    audioRelay: null,
    currentQuizCardIndex: 0,
    currentQuizPhase: worldClockConfig?.screenMode === "quiz" ? "think" : "idle",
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
      if (isWorldClock && worldClockConfig) {
        let consecutiveFailures = 0;
        let chatPollTimer: ReturnType<typeof setTimeout> | null = null;

        const scheduleChatQuizPoll = (delayMs: number) => {
          if (state.abortController.signal.aborted) return;
          if (chatPollTimer) clearTimeout(chatPollTimer);
          chatPollTimer = setTimeout(async () => {
            if (state.abortController.signal.aborted) return;
            let nextDelay = 12_000;
            try {
              const cfg = state.worldClockConfig;
              const needsChatPoll =
                (cfg?.screenMode === "quiz" && cfg.chatQuiz?.enabled) ||
                Boolean(cfg?.chatInteractive?.enabled);
              if (needsChatPoll) {
                const snap = await getBroadcastLiveMonitor(broadcastId);
                if (typeof snap.subscriberCount === "number") {
                  state.cachedSubscriberCount = snap.subscriberCount;
                }
                nextDelay = Math.max(8_000, Math.min(25_000, snap.pollingIntervalMillis || 10_000));
              }
            } catch {
              nextDelay = 15_000;
            }
            scheduleChatQuizPoll(nextDelay);
          }, delayMs);
        };

        if (
          (worldClockConfig.screenMode === "quiz" && worldClockConfig.chatQuiz?.enabled) ||
          worldClockConfig.chatInteractive?.enabled
        ) {
          scheduleChatQuizPoll(6_000);
        }

        // Prime subscriber count asynchronously for Sub Goal bar
        void fetchChannelSubscriberCount(row.channelId)
          .then((count) => {
            if (typeof count === "number") state.cachedSubscriberCount = count;
          })
          .catch(() => {});

        try {
          while (!state.abortController.signal.aborted) {
            state.loopCount += 1;
            const runId = `${broadcastId}-${state.loopCount}`;
            const audioWorkDir = `/tmp/n3xus-247-aud-${runId}`;
            let ws: WorldClockWorkspace | null = null;
            let relay: LiveAudioRelayHandle | null = null;
            let tickTimer: ReturnType<typeof setInterval> | null = null;
            const beforeTimeText = state.timeText;

            try {
              const activeConfig = state.worldClockConfig ?? worldClockConfig;
              const { mkdirSync, rmSync } = await import("fs");
              rmSync(audioWorkDir, { recursive: true, force: true });
              mkdirSync(audioWorkDir, { recursive: true });

              ws = await createWorldClockWorkspace(
                runId,
                activeConfig,
                ambientLabel || "Built-in Ambient",
                state.abortController.signal,
                startedAtAnchorMs
              );
              state.workspace = ws;

              let preparedAudio;
              if (shouldUseAudioPcmRelay(activeConfig)) {
                const tracks = buildAudioRelayTracksForConfig(activeConfig, audioWorkDir);
                const ambientFallback = buildAmbientAudioFilter(activeConfig.ambientPreset);
                relay = await startLiveAudioPcmRelay({
                  tracks,
                  fallbackLavfi: ambientFallback,
                  signal: state.abortController.signal,
                  onTrackPlaying: (label, idx, total) => {
                    const formattedLabel = total > 1 ? `[${idx}/${total}] ${label}` : label;
                    state.currentTrackIndex = idx;
                    state.totalTracks = total;
                    state.currentTrackTitle = `${displayPrefix} · ${formattedLabel}`;
                    ws?.setAudioDisplayLabel(formattedLabel);

                    if (activeConfig.audioMode === "quran_all") {
                      const startNum = activeConfig.quranConfig?.startSurah ?? 1;
                      const surahNum = ((startNum - 1 + (idx - 1)) % 114) + 1;
                      const surahMeta = getQuranSurah(surahNum);
                      const reciter = getQuranReciter(activeConfig.quranConfig?.reciterId);
                      state.currentSurahNumber = surahMeta.number;
                      const fullTitle = `${surahMeta.number}. ${surahMeta.name} — ${surahMeta.meaning} (${surahMeta.ayahs} Ayahs · ${surahMeta.revelation})`;
                      const counterStr = `SURAH ${String(surahMeta.number).padStart(3, "0")} OF 114  ·  ${reciter.name.toUpperCase().slice(0, 32)}`;
                      setLiveChannelStats(broadcastId, {
                        currentSurahNumber: surahMeta.number,
                        currentSurahLabel: `${surahMeta.number}. ${surahMeta.name}`,
                      });
                      ws?.setSurahOverlay(fullTitle, counterStr);
                    }
                  },
                });
                state.audioRelay = relay;
                preparedAudio = {
                  kind: "pcm_relay" as const,
                  url: relay.streamUrl,
                  displayLabel: ambientLabel || "Playlist & Chimes",
                  isInfinite: true as const,
                  httpProxy: null,
                  audioHeaders: null,
                };
              } else {
                preparedAudio = await prepareWorldClockAudioSource(
                  activeConfig,
                  audioWorkDir,
                  state.abortController.signal
                );
                state.currentTrackTitle = `${displayPrefix} · ${preparedAudio.displayLabel}`;
                ws.setAudioDisplayLabel(preparedAudio.displayLabel);
              }

              let prevPomodoroPhase: string | undefined;
              const runLiveTick = () => {
                if (!ws) return;
                const cfg = state.worldClockConfig ?? activeConfig;
                const meta = ws.updateTick(new Date());

                const iSnap = getLiveInteractiveSnapshot(broadcastId);
                ws.setSubGoalOverlay(
                  formatSubGoalBarText(
                    state.cachedSubscriberCount ?? iSnap.lastSubscriberCount,
                    cfg.subGoal.targetCount,
                    cfg.subGoal.label
                  )
                );
                ws.setTickerOverlay(
                  formatTickerOverlayText(cfg.ticker.items, iSnap.breakingBanner ?? cfg.ticker.breakingText)
                );
                ws.setInteractiveOverlay(
                  iSnap.poll.active
                    ? iSnap.activePollSummaryLine
                    : `${iSnap.reactionsSummaryLine}  ·  ${iSnap.activePollSummaryLine}`
                );

                if (meta.screenMode === "pomodoro" && meta.pomodoroPhase) {
                  if (prevPomodoroPhase && prevPomodoroPhase !== meta.pomodoroPhase && cfg.enableChimes) {
                    relay?.triggerChime(meta.pomodoroPhase === "focus" ? "pomodoro_focus" : "pomodoro_break");
                  }
                  prevPomodoroPhase = meta.pomodoroPhase;
                }

                if (meta.screenMode === "quiz" && typeof meta.quizCardIndex === "number") {
                  const phase = meta.quizPhase === "reveal" ? "reveal" : "think";
                  state.currentQuizCardIndex = meta.quizCardIndex;
                  state.currentQuizPhase = phase;
                  const { transitionedToReveal } = syncQuizRoundState(broadcastId, meta.quizCardIndex, phase);

                  if (transitionedToReveal) {
                    if (cfg.enableChimes) {
                      relay?.triggerChime("quiz_reveal");
                    }
                    if (cfg.chatQuiz?.enabled) {
                      const fin = finalizeQuizRound({
                        broadcastId,
                        cardIndex: meta.quizCardIndex,
                        correctIndex: meta.quizCorrectIndex ?? 0,
                        pointsPerCorrect: cfg.chatQuiz.pointsPerCorrect,
                        streakBonus: cfg.chatQuiz.streakBonus,
                      });
                      if (
                        fin.newlyScored &&
                        fin.shoutoutText &&
                        cfg.chatQuiz.announceWinnersInChat &&
                        markQuizRoundAnnounced(broadcastId, meta.quizCardIndex)
                      ) {
                        void postBroadcastLiveChatMessage(broadcastId, fin.shoutoutText).catch(() => {});
                      }
                    }
                  }

                  const snap = getQuizLeaderboardSnapshot(broadcastId, Boolean(cfg.chatQuiz?.enabled));
                  ws.setQuizLeaderboardOverlay(
                    formatQuizLeaderboardBanner(snap),
                    formatQuizVotesLine(snap)
                  );
                }
              };

              runLiveTick();
              tickTimer = setInterval(() => {
                try {
                  runLiveTick();
                } catch {
                  /* noop */
                }
              }, 1000);

              let activeLiveVideoUrl: string | null = null;
              if (ws.liveVideoUrl) {
                const liveProbe = await probeInputMediaCodecs(ws.liveVideoUrl, {
                  signal: state.abortController.signal,
                });
                if (liveProbe.ok) {
                  activeLiveVideoUrl = ws.liveVideoUrl;
                  logger.info(
                    { broadcastId, liveVideoUrl: activeLiveVideoUrl, codec: liveProbe.videoCodec },
                    "Live video backdrop stream verified — compositing moving feed into RTMP output"
                  );
                } else {
                  logger.warn(
                    { broadcastId, liveVideoUrl: ws.liveVideoUrl },
                    "Live video backdrop stream offline or unreachable — falling back to static sanctuary backdrop"
                  );
                }
              }
              state.activeLiveVideoUrl = activeLiveVideoUrl;

              const args = buildWorldClockFfmpegArgs({
                backdropPngPath: ws.backdropPngPath,
                liveFilterScriptPath: ws.liveFilterScriptPath,
                complexFilterScriptPath: ws.complexFilterScriptPath,
                liveVideoUrl: activeLiveVideoUrl,
                hudOverlayPngPath: activeLiveVideoUrl ? ws.hudOverlayPngPath : null,
                liveVideoComplexFilterScriptPath: activeLiveVideoUrl
                  ? ws.liveVideoComplexFilterScriptPath
                  : null,
                rtmpDestination,
                audio: preparedAudio,
              });
              await runSingleFfmpegFeederProcess(args, state);
              consecutiveFailures = 0;
            } catch (wcErr) {
              if (state.abortController.signal.aborted) throw wcErr;
              if (state.restartRequested) {
                consecutiveFailures = 0;
              } else {
                const madeProgress = Boolean(state.timeText && state.timeText !== beforeTimeText);
                if (!madeProgress || consecutiveFailures >= 4) {
                  throw wcErr;
                }
                consecutiveFailures += 1;
                logger.warn(
                  { broadcastId, consecutiveFailures, err: wcErr },
                  "24/7 World Clock stream interrupted after playback — restarting audio pipeline"
                );
              }
            } finally {
              if (tickTimer) clearInterval(tickTimer);
              if (relay) await relay.stop().catch(() => {});
              if (state.audioRelay === relay) state.audioRelay = null;
              if (state.workspace === ws) state.workspace = null;
              ws?.cleanup();
              try {
                const { rmSync } = await import("fs");
                rmSync(audioWorkDir, { recursive: true, force: true });
              } catch {
                /* noop */
              }
            }

            if (state.abortController.signal.aborted) break;
            const wasRestart = state.restartRequested;
            state.restartRequested = false;
            await new Promise((r) => setTimeout(r, wasRestart ? 400 : 1500));
          }
        } finally {
          if (chatPollTimer) clearTimeout(chatPollTimer);
        }
      } else if (playlistItems.length > 1) {
        await runMultiTrackPlaylistFeeder(playlistItems, rtmpDestination, loopStream, state);
      } else if (cloudRef) {
        await runCloudStreamFeeder(
          cloudRef.provider,
          cloudRef.key,
          rtmpDestination,
          ffmpegMode,
          loopStream,
          state
        );
      } else if (localInput) {
        state.loopCount = 1;
        const probed = await probeInputMediaCodecs(localInput, {
          signal: state.abortController.signal,
        });
        const enc = selectFlvSafeEncoding({
          requestedMode: ffmpegMode,
          videoCodec: probed.videoCodec,
          audioCodec: probed.audioCodec,
          audioSampleRate: probed.audioSampleRate,
          hasAudio: probed.hasAudio,
        });
        const args = buildLiveFfmpegArgs({
          input: localInput,
          rtmpDestination,
          ffmpegMode,
          loopStream,
          isPipeInput: false,
          videoAction: enc.videoAction,
          audioAction: enc.audioAction,
        });
        await runSingleFfmpegFeederProcess(args, state);
      } else if (externalUrlInput) {
        let shouldResolveWithYtDlp = !isDirectMediaStreamUrl(externalUrlInput);
        let directProbe = shouldResolveWithYtDlp
          ? null
          : await probeInputMediaCodecs(externalUrlInput, {
              signal: state.abortController.signal,
            });

        if (!shouldResolveWithYtDlp && !directProbe?.ok) {
          shouldResolveWithYtDlp = true;
        }

        if (!shouldResolveWithYtDlp && directProbe) {
          state.loopCount = 1;
          const enc = selectFlvSafeEncoding({
            requestedMode: ffmpegMode,
            videoCodec: directProbe.videoCodec,
            audioCodec: directProbe.audioCodec,
            audioSampleRate: directProbe.audioSampleRate,
            hasAudio: directProbe.hasAudio,
          });
          const args = buildLiveFfmpegArgs({
            input: externalUrlInput,
            rtmpDestination,
            ffmpegMode,
            loopStream,
            isPipeInput: false,
            videoAction: enc.videoAction,
            audioAction: enc.audioAction,
            reconnectHttp: true,
          });
          await runSingleFfmpegFeederProcess(args, state);
        } else {
          do {
            if (state.abortController.signal.aborted) break;
            state.loopCount += 1;
            const resolved = await resolveDirectMediaStreams(externalUrlInput, {
              preferFlvCompatible: true,
              maxHeight: 1080,
              signal: state.abortController.signal,
            });
            const probed = await probeInputMediaCodecs(resolved.videoUrl, {
              headers: resolved.videoHeaders,
              httpProxy: resolved.httpProxy,
              signal: state.abortController.signal,
            });
            let audioSampleRate = probed.audioSampleRate;
            let audioCodec = probed.audioCodec ?? resolved.acodec;
            let hasAudio = resolved.audioUrl ? true : probed.hasAudio;
            if (resolved.audioUrl) {
              const aProbe = await probeInputMediaCodecs(resolved.audioUrl, {
                headers: resolved.audioHeaders,
                httpProxy: resolved.httpProxy,
                signal: state.abortController.signal,
              });
              if (aProbe.audioCodec) audioCodec = aProbe.audioCodec;
              if (aProbe.audioSampleRate) audioSampleRate = aProbe.audioSampleRate;
              hasAudio = aProbe.ok || Boolean(resolved.audioUrl);
            }
            const enc = selectFlvSafeEncoding({
              requestedMode: ffmpegMode,
              videoCodec: probed.videoCodec ?? resolved.vcodec,
              audioCodec,
              audioSampleRate,
              hasAudio,
            });
            if (enc.reason) {
              logger.info({ broadcastId, reason: enc.reason }, "Resolved URL live feeder codec adjustment");
            }
            const args = buildLiveFfmpegArgs({
              input: resolved.videoUrl,
              audioInput: resolved.audioUrl,
              rtmpDestination,
              ffmpegMode,
              loopStream: false,
              isPipeInput: false,
              videoAction: enc.videoAction,
              audioAction: enc.audioAction,
              inputHeaders: resolved.videoHeaders,
              audioHeaders: resolved.audioHeaders,
              httpProxy: resolved.httpProxy,
              reconnectHttp: true,
            });
            await runSingleFfmpegFeederProcess(args, state);
          } while (loopStream && !state.abortController.signal.aborted);
        }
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
      if (activeFeeder === state) {
        activeFeeder = null;
      }
      if (state.abortController.signal.aborted) {
        await db
          .update(liveBroadcastsTable)
          .set({
            feederStatus: "stopped",
            updatedAt: new Date(),
          })
          .where(eq(liveBroadcastsTable.id, broadcastId))
          .catch(() => {});
        return;
      }
      const msg = sanitizeRtmpSecrets(
        err instanceof Error ? err.message : "Live feeder failed",
        row.streamKey
      );
      logger.error({ broadcastId, err: msg }, "YouTube Live FFmpeg feeder failed");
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
    if (current.trackProc) {
      try {
        current.trackProc.kill("SIGTERM");
      } catch {
        /* noop */
      }
    }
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
      autoResume: false,
      updatedAt: new Date(),
    })
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .returning();

  if (!updated) throw new Error("Broadcast not found.");
  return maskBroadcastRecord(updated);
}

export async function toggleLiveBroadcastAutoResume(
  broadcastId: number,
  autoResume: boolean
): Promise<MaskedLiveBroadcast> {
  const [row] = await db
    .select()
    .from(liveBroadcastsTable)
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .limit(1);

  if (!row) throw new Error("Broadcast not found.");
  if (autoResume && row.status === "complete") {
    throw new Error("Completed broadcasts cannot enable auto-resume.");
  }

  const [updated] = await db
    .update(liveBroadcastsTable)
    .set({
      autoResume,
      updatedAt: new Date(),
    })
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .returning();

  return maskBroadcastRecord(updated);
}

export function selectAutoResumeBroadcastCandidate<
  T extends { id: number; title?: string; sourceMode: string; autoResume: boolean; status: string }
>(rows: T[]): T | null {
  for (const row of rows) {
    if (
      row.sourceMode === "world_clock" &&
      row.autoResume === true &&
      row.status !== "complete"
    ) {
      return row;
    }
  }
  return null;
}

export async function resumeAutoStartLiveBroadcasts(): Promise<number | null> {
  if (activeFeeder) return activeFeeder.broadcastId;

  const rows = await db
    .select()
    .from(liveBroadcastsTable)
    .orderBy(desc(liveBroadcastsTable.createdAt))
    .limit(30);

  const candidate = selectAutoResumeBroadcastCandidate(rows);
  if (!candidate) return null;

  try {
    const synced = await syncYouTubeLiveBroadcast(candidate.id);
    if (synced.status === "complete") {
      await db
        .update(liveBroadcastsTable)
        .set({ autoResume: false, updatedAt: new Date() })
        .where(eq(liveBroadcastsTable.id, candidate.id))
        .catch(() => {});
      return null;
    }
  } catch (err) {
    logger.warn(
      { broadcastId: candidate.id, err },
      "Could not verify YouTube status before auto-resuming 24/7 broadcast; attempting feeder restart anyway"
    );
  }

  const currentFeeder = getLiveFeederTelemetry();
  if (currentFeeder) return currentFeeder.broadcastId;
  await startLiveFeeder(candidate.id);
  logger.info(
    { broadcastId: candidate.id, title: candidate.title },
    "Auto-resumed saved 24/7 broadcast feeder after server startup"
  );
  return candidate.id;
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
  playlistItems?: Array<{
    id?: string;
    type: "cloud_job" | "url";
    jobId?: number | null;
    url?: string | null;
    title?: string | null;
  }> | null;
  loopStream: boolean;
  ffmpegMode: LiveFfmpegMode;
  autoStartFeeder?: boolean;
  autoResume?: boolean;
  autoThumbnail?: boolean;
  thumbnailOffsetSecs?: number;
  worldClockConfig?: Partial<
    Omit<WorldClockConfig, "cities" | "pomodoro" | "category" | "audioPlaylist" | "chatQuiz" | "autoRefresh" | "sacred" | "quranConfig" | "subGoal" | "ticker" | "chatInteractive">
  > & {
    cities?: Array<{ id?: string; label: string; timeZone: string }>;
    pomodoro?: Partial<WorldClockConfig["pomodoro"]>;
    audioPlaylist?: Array<{ id?: string; url: string; title?: string | null }>;
    chatQuiz?: Partial<WorldClockConfig["chatQuiz"]>;
    autoRefresh?: Partial<WorldClockConfig["autoRefresh"]>;
    sacred?: Partial<WorldClockConfig["sacred"]>;
    quranConfig?: Partial<WorldClockConfig["quranConfig"]>;
    subGoal?: Partial<WorldClockConfig["subGoal"]>;
    ticker?: Partial<WorldClockConfig["ticker"]>;
    chatInteractive?: Partial<WorldClockConfig["chatInteractive"]>;
    category?: Partial<Omit<NonNullable<WorldClockConfig["category"]>, "cards">> & {
      cards?: Array<{
        id?: string;
        kicker?: string;
        headline: string;
        body?: string;
        takeaway?: string;
        options?: string[];
        correctIndex?: number;
      }>;
    };
  } | null;
}): Promise<MaskedLiveBroadcast> {
  let normalizedWorldClock: WorldClockConfig | null = null;
  if (input.sourceMode === "world_clock") {
    normalizedWorldClock = normalizeWorldClockConfig(input.worldClockConfig as Partial<WorldClockConfig>);
    if (normalizedWorldClock.audioMode === "url") {
      if (!normalizedWorldClock.audioUrl) {
        throw new Error("Please paste a valid audio or YouTube URL, or switch to Built-in Ambient.");
      }
      const audioCheck = validatePublicHttpUrl(normalizedWorldClock.audioUrl);
      if (!audioCheck.ok) {
        throw new Error(audioCheck.error);
      }
      normalizedWorldClock.audioUrl = audioCheck.url;
      for (const track of normalizedWorldClock.audioPlaylist) {
        const trackCheck = validatePublicHttpUrl(track.url);
        if (!trackCheck.ok) {
          throw new Error(trackCheck.error);
        }
        track.url = trackCheck.url;
      }
    }
  }

  const normalizedPlaylist = normalizeLivePlaylistItems({
    sourceMode: input.sourceMode,
    sourceJobId: input.sourceJobId,
    sourceUrl: input.sourceUrl,
    playlistItems: input.playlistItems,
  });

  if (input.sourceMode !== "external" && input.sourceMode !== "world_clock") {
    if (normalizedPlaylist.length === 0) {
      throw new Error(
        input.sourceMode === "cloud_job"
          ? "Please select at least one Cloud / Processed Mission video."
          : "Please provide at least one video URL."
      );
    }

    for (const item of normalizedPlaylist) {
      if (item.type === "url") {
        const urlCheck = validateLiveExternalUrl(item.url || "");
        if (!urlCheck.ok) {
          throw new Error(urlCheck.error);
        }
        item.url = urlCheck.url;
      } else if (item.type === "cloud_job" && item.jobId) {
        const [job] = await db
          .select()
          .from(videoJobsTable)
          .where(eq(videoJobsTable.id, item.jobId))
          .limit(1);
        if (!job || (!job.cloudStorageKey && !job.videoPath)) {
          throw new Error(`Mission #${item.jobId} does not have an active cloud or local video.`);
        }
        if (!item.title || item.title === `Mission #${item.jobId}`) {
          item.title = job.title || job.originalTitle || `Mission #${job.id}`;
        }
      }
    }
  }

  const firstItem = normalizedPlaylist[0];
  const primaryJobId =
    input.sourceMode !== "external" && input.sourceMode !== "world_clock" && firstItem?.type === "cloud_job"
      ? firstItem.jobId ?? input.sourceJobId ?? null
      : null;
  const primaryUrl =
    input.sourceMode === "world_clock"
      ? normalizedWorldClock?.audioMode === "url"
        ? normalizedWorldClock.audioUrl
        : null
      : input.sourceMode !== "external" && firstItem?.type === "url"
        ? firstItem.url ?? input.sourceUrl?.trim() ?? null
        : null;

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
  const yt = createYouTubeClient(oauth2Client);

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
  const wantsAutoThumb = Boolean(input.autoThumbnail) && input.sourceMode !== "external";
  const thumbOffsetSecs = Math.max(0, Math.min(3600, Math.floor(input.thumbnailOffsetSecs ?? 10)));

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
      sourceJobId: primaryJobId,
      sourceUrl: primaryUrl,
      loopStream: input.sourceMode === "world_clock" ? true : input.loopStream,
      ffmpegMode: input.sourceMode === "world_clock" ? "transcode" : input.ffmpegMode,
      autoThumbnail: wantsAutoThumb,
      thumbnailOffsetSecs: thumbOffsetSecs,
      thumbnailStatus: wantsAutoThumb ? "pending" : "none",
      thumbnailDataUrl: null,
      playlistItemsJson: normalizedPlaylist.length > 0 ? JSON.stringify(normalizedPlaylist) : null,
      worldClockConfigJson: normalizedWorldClock ? JSON.stringify(normalizedWorldClock) : null,
      status: mapYouTubeLifeCycleStatus(broadcastRes.data.status?.lifeCycleStatus),
      feederStatus: "idle",
      autoResume:
        input.sourceMode === "world_clock"
          ? input.autoResume ?? input.autoStartFeeder !== false
          : false,
      startedAt: input.sourceMode === "world_clock" ? new Date() : null,
      errorMessage: null,
    })
    .returning();

  let latestRecord = maskBroadcastRecord(created);

  if (wantsAutoThumb) {
    try {
      latestRecord = await captureAndUploadLiveThumbnail(created.id, {
        offsetSecs: thumbOffsetSecs,
      });
    } catch (thumbErr) {
      logger.warn(
        { broadcastId: created.id, err: thumbErr },
        "Optional auto-thumbnail capture failed after broadcast creation"
      );
    }
  }

  const shouldAutoStart =
    input.sourceMode !== "external" && input.autoStartFeeder !== false;
  if (shouldAutoStart) {
    try {
      return await startLiveFeeder(created.id);
    } catch (feederErr) {
      logger.warn(
        { broadcastId: created.id, err: feederErr },
        "Auto-start live feeder skipped after broadcast creation"
      );
    }
  }

  return latestRecord;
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
  const yt = createYouTubeClient(oauth2Client);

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
  const yt = createYouTubeClient(oauth2Client);

  if ((targetStatus === "testing" || targetStatus === "live") && row.youtubeStreamId) {
    if (row.sourceMode !== "external" && (!activeFeeder || activeFeeder.broadcastId !== broadcastId)) {
      if (!activeFeeder) {
        await startLiveFeeder(broadcastId);
      }
    }

    let ytStreamStatus = "unknown";
    for (let attempt = 0; attempt < 5; attempt++) {
      const sRes = await yt.liveStreams.list({
        id: [row.youtubeStreamId],
        part: ["id", "status"],
      });
      ytStreamStatus = (sRes.data.items?.[0]?.status?.streamStatus || "inactive").toLowerCase();
      if (ytStreamStatus === "active") break;

      const [latestRow] = await db
        .select({
          feederStatus: liveBroadcastsTable.feederStatus,
          errorMessage: liveBroadcastsTable.errorMessage,
        })
        .from(liveBroadcastsTable)
        .where(eq(liveBroadcastsTable.id, broadcastId))
        .limit(1);
      if (latestRow?.feederStatus === "error" && latestRow.errorMessage) {
        throw new Error(`Video feeder failed before RTMP went active: ${latestRow.errorMessage}`);
      }
      if (attempt < 4) {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }

    if (ytStreamStatus !== "active") {
      throw new Error(
        row.sourceMode === "external"
          ? `YouTube has not received video from OBS yet (streamStatus: "${ytStreamStatus}"). Start streaming to the RTMP URL + Stream Key in OBS, then click Go Live.`
          : `YouTube is still waiting for incoming RTMP video frames (streamStatus: "${ytStreamStatus}"). Wait a few seconds until Feeder says "streaming", then click ${targetStatus === "live" ? "Go Live" : "Test"}.`
      );
    }
  }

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
      const yt = createYouTubeClient(oauth2Client);
      await yt.liveBroadcasts.delete({ id: row.youtubeBroadcastId });
    } catch (err) {
      logger.warn({ broadcastId, err }, "Best-effort YouTube broadcast deletion failed");
    }
  }

  await db.delete(liveBroadcastsTable).where(eq(liveBroadcastsTable.id, broadcastId));
  liveChatCache.delete(broadcastId);
}

// ── Auto-Captured Live Thumbnail & Live Chat Monitor ────────────────────────

async function captureJpegFrameBuffer(
  args: string[],
  signal: AbortSignal
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const proc = spawn("ffmpeg", args, {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const chunks: Buffer[] = [];
    let errTail = "";
    let settled = false;

    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        /* noop */
      }
      if (!settled) {
        settled = true;
        reject(new Error("Thumbnail frame capture timed out after 30s."));
      }
    }, 30_000);

    const onAbort = () => {
      try {
        proc.kill("SIGKILL");
      } catch {
        /* noop */
      }
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(new Error("Thumbnail capture cancelled."));
      }
    };
    signal.addEventListener("abort", onAbort, { once: true });

    proc.stdout?.on("data", (d: Buffer) => {
      chunks.push(d);
    });
    proc.stderr?.on("data", (d: Buffer) => {
      errTail = (errTail + d.toString("utf8")).slice(-400);
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (settled) return;
      settled = true;
      const merged = Buffer.concat(chunks);
      if (code === 0 && merged.length > 500) {
        resolve(merged);
      } else {
        reject(new Error(errTail || `FFmpeg thumbnail extraction failed (code ${code}, ${merged.length} bytes)`));
      }
    });
  });
}

export async function captureAndUploadLiveThumbnail(
  broadcastId: number,
  opts?: { offsetSecs?: number }
): Promise<MaskedLiveBroadcast> {
  const [row] = await db
    .select()
    .from(liveBroadcastsTable)
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .limit(1);

  if (!row) throw new Error("Broadcast not found.");
  if (!row.youtubeBroadcastId) {
    throw new Error("Broadcast is missing a YouTube Broadcast ID.");
  }
  if (row.sourceMode === "external") {
    throw new Error("Auto-capture thumbnail requires a Cloud Video, Direct URL, or 24/7 World Clock source.");
  }

  const offsetSecs = Math.max(
    0,
    Math.min(3600, Math.floor(opts?.offsetSecs ?? row.thumbnailOffsetSecs ?? 10))
  );
  const ac = new AbortController();
  let cleanup = async () => {};

  try {
    let jpegBuf: Buffer;

    if (row.sourceMode === "world_clock") {
      const wcConfig = parseWorldClockConfigJson(row.worldClockConfigJson) ?? normalizeWorldClockConfig({});
      jpegBuf = await generateWorldClockThumbnailBuffer(wcConfig, ac.signal);
    } else {
      const playlist = normalizeLivePlaylistItems({
        sourceMode: row.sourceMode as LiveSourceMode,
        sourceJobId: row.sourceJobId,
        sourceUrl: row.sourceUrl,
        playlistItems: parsePlaylistItemsJson(row.playlistItemsJson),
      });
      const firstTrack = playlist[0];
      if (!firstTrack) {
        throw new Error("No video source is linked to capture a thumbnail frame.");
      }

      const resolved = await resolveSingleTrackMediaSource(firstTrack, ac.signal);
      cleanup = resolved.cleanup;

      try {
        const args = buildThumbnailCaptureArgs({
          input: resolved.input,
          offsetSecs,
          headers: resolved.inputHeaders,
          httpProxy: resolved.httpProxy,
        });
        jpegBuf = await captureJpegFrameBuffer(args, ac.signal);
      } catch (firstErr) {
        if (offsetSecs > 0) {
          const fallbackArgs = buildThumbnailCaptureArgs({
            input: resolved.input,
            offsetSecs: 0,
            headers: resolved.inputHeaders,
            httpProxy: resolved.httpProxy,
          });
          jpegBuf = await captureJpegFrameBuffer(fallbackArgs, ac.signal);
        } else {
          throw firstErr;
        }
      }
    }

    if (jpegBuf.length > 1_950_000) {
      throw new Error("Captured JPEG thumbnail exceeded YouTube's 2 MB limit.");
    }

    const dataUrl = `data:image/jpeg;base64,${jpegBuf.toString("base64")}`;
    const oauth2Client = await getYouTubeOAuth2Client(row.channelId);
    const yt = createYouTubeClient(oauth2Client);

    await yt.thumbnails.set({
      videoId: row.youtubeBroadcastId,
      media: {
        mimeType: "image/jpeg",
        body: Readable.from(jpegBuf),
      },
    });

    const [updated] = await db
      .update(liveBroadcastsTable)
      .set({
        autoThumbnail: true,
        thumbnailOffsetSecs: offsetSecs,
        thumbnailStatus: "uploaded",
        thumbnailDataUrl: dataUrl,
        updatedAt: new Date(),
      })
      .where(eq(liveBroadcastsTable.id, broadcastId))
      .returning();

    return maskBroadcastRecord(updated);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to capture/upload live thumbnail";
    await db
      .update(liveBroadcastsTable)
      .set({
        thumbnailStatus: "error",
        updatedAt: new Date(),
      })
      .where(eq(liveBroadcastsTable.id, broadcastId))
      .catch(() => {});
    throw new Error(msg);
  } finally {
    await cleanup().catch(() => {});
  }
}

const subscriberCountCache = new Map<number, { count: number | null; fetchedAt: number }>();

async function fetchChannelSubscriberCount(channelId: number | null): Promise<number | null> {
  const key = channelId ?? 0;
  const cached = subscriberCountCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < 120_000) {
    return cached.count;
  }
  try {
    const oauth2Client = await getYouTubeOAuth2Client(channelId);
    const yt = createYouTubeClient(oauth2Client);
    const res = await yt.channels.list({
      mine: true,
      part: ["statistics"],
    });
    const rawCount = res.data.items?.[0]?.statistics?.subscriberCount;
    const count = rawCount ? parseInt(rawCount, 10) : NaN;
    const val = !Number.isNaN(count) && count >= 0 ? count : null;
    subscriberCountCache.set(key, { count: val, fetchedAt: Date.now() });
    return val;
  } catch {
    return cached?.count ?? null;
  }
}

const liveChatCache = new Map<
  number,
  {
    liveChatId: string | null;
    nextPageToken?: string;
    messages: LiveChatMessageItem[];
  }
>();

export async function getBroadcastLiveMonitor(
  broadcastId: number
): Promise<LiveMonitorSnapshot> {
  const [row] = await db
    .select()
    .from(liveBroadcastsTable)
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .limit(1);

  if (!row) throw new Error("Broadcast not found.");
  const wcCfg = parseWorldClockConfigJson(row.worldClockConfigJson);
  const isQuizBroadcast = wcCfg?.screenMode === "quiz";
  const quizLeaderboard = isQuizBroadcast
    ? getQuizLeaderboardSnapshot(broadcastId, Boolean(wcCfg?.chatQuiz?.enabled))
    : null;
  const subscriberCount = await fetchChannelSubscriberCount(row.channelId);
  if (wcCfg) {
    setLiveChannelStats(broadcastId, { subscriberCount });
  }

  if (!row.youtubeBroadcastId) {
    return {
      broadcastId,
      youtubeBroadcastId: null,
      status: row.status,
      concurrentViewers: null,
      likeCount: null,
      subscriberCount,
      activeLiveChatId: null,
      pollingIntervalMillis: 10_000,
      chatMessages: [],
      chatSupported: false,
      note: "Broadcast does not have a YouTube video ID yet.",
      quizLeaderboard,
      interactive: wcCfg ? getLiveInteractiveSnapshot(broadcastId) : null,
    };
  }

  const oauth2Client = await getYouTubeOAuth2Client(row.channelId);
  const yt = createYouTubeClient(oauth2Client);

  const cached = liveChatCache.get(broadcastId) ?? {
    liveChatId: null,
    messages: [],
  };

  let concurrentViewers: number | null = null;
  let likeCount: number | null = null;
  let activeLiveChatId = cached.liveChatId;

  const vRes = await yt.videos.list({
    id: [row.youtubeBroadcastId],
    part: ["liveStreamingDetails", "statistics"],
  });
  const ytVideo = vRes.data.items?.[0];
  if (ytVideo?.liveStreamingDetails?.concurrentViewers) {
    const v = parseInt(ytVideo.liveStreamingDetails.concurrentViewers, 10);
    if (!Number.isNaN(v)) concurrentViewers = v;
  }
  if (ytVideo?.statistics?.likeCount) {
    const l = parseInt(ytVideo.statistics.likeCount, 10);
    if (!Number.isNaN(l)) likeCount = l;
  }
  if (ytVideo?.liveStreamingDetails?.activeLiveChatId) {
    activeLiveChatId = ytVideo.liveStreamingDetails.activeLiveChatId;
  }

  if (!activeLiveChatId) {
    const bRes = await yt.liveBroadcasts.list({
      id: [row.youtubeBroadcastId],
      part: ["snippet"],
    });
    const fromBroadcast = bRes.data.items?.[0]?.snippet?.liveChatId;
    if (fromBroadcast) activeLiveChatId = fromBroadcast;
  }

  let pollingIntervalMillis = 10_000;
  let note: string | null = null;
  let chatSupported = Boolean(activeLiveChatId);

  if (activeLiveChatId) {
    try {
      const chatRes = await yt.liveChatMessages.list({
        liveChatId: activeLiveChatId,
        part: ["id", "snippet", "authorDetails"],
        maxResults: 40,
        ...(cached.nextPageToken ? { pageToken: cached.nextPageToken } : {}),
      });

      if (chatRes.data.pollingIntervalMillis) {
        pollingIntervalMillis = Math.max(5_000, Math.min(30_000, chatRes.data.pollingIntervalMillis));
      }
      if (chatRes.data.nextPageToken) {
        cached.nextPageToken = chatRes.data.nextPageToken;
      }

      const incoming: LiveChatMessageItem[] = [];
      for (const item of chatRes.data.items ?? []) {
        const msgId = item.id || "";
        const text =
          item.snippet?.displayMessage ||
          item.snippet?.textMessageDetails?.messageText ||
          "";
        if (!msgId || !text) continue;
        const authorName = item.authorDetails?.displayName || "Viewer";
        const playerKey = item.authorDetails?.channelId || authorName;
        const isOwner = Boolean(item.authorDetails?.isChatOwner);

        incoming.push({
          id: msgId,
          authorName,
          authorProfileImageUrl: item.authorDetails?.profileImageUrl || null,
          isOwner,
          isModerator: Boolean(item.authorDetails?.isChatModerator),
          messageText: text,
          publishedAt: item.snippet?.publishedAt || null,
        });

        if (
          isQuizBroadcast &&
          wcCfg?.chatQuiz?.enabled &&
          activeFeeder?.broadcastId === broadcastId &&
          !isOwner
        ) {
          recordQuizChatVote({
            broadcastId,
            messageId: msgId,
            playerKey,
            displayName: authorName,
            messageText: text,
            cardIndex: activeFeeder.currentQuizCardIndex,
            phase: activeFeeder.currentQuizPhase,
          });
        }

        if (wcCfg?.chatInteractive?.enabled) {
          const cmdRes = processInteractiveChatMessage({
            broadcastId,
            messageId: msgId,
            playerKey,
            displayName: authorName,
            messageText: text,
            isOwner,
            autoSwitchThreshold: wcCfg.chatInteractive.autoSwitchVotes,
          });
          if (cmdRes.matched) {
            if (
              cmdRes.requestedSurahNumber &&
              wcCfg.chatInteractive.allowSurahCommands &&
              activeFeeder?.broadcastId === broadcastId &&
              activeFeeder.audioRelay &&
              wcCfg.audioMode === "quran_all"
            ) {
              const startNum = wcCfg.quranConfig?.startSurah ?? 1;
              const queueIdx = (cmdRes.requestedSurahNumber - startNum + 114) % 114;
              activeFeeder.audioRelay.jumpToTrack(queueIdx);
              if (wcCfg.enableChimes) {
                activeFeeder.audioRelay.triggerChime("makkah_chime");
              }
            }
            if (
              cmdRes.switchedSceneVisual &&
              wcCfg.chatInteractive.allowSceneCommands &&
              activeFeeder?.broadcastId === broadcastId
            ) {
              const nextCfg: WorldClockConfig = {
                ...wcCfg,
                sceneVisual: cmdRes.switchedSceneVisual,
              };
              applyLiveWorldClockConfigUpdate(broadcastId, nextCfg);
              if (wcCfg.enableChimes) {
                activeFeeder.audioRelay?.triggerChime("soft_bell");
              }
            }
          }
        }
      }

      const seen = new Set(cached.messages.map((m) => m.id));
      const merged = [...cached.messages];
      for (const msg of incoming) {
        if (!seen.has(msg.id)) {
          seen.add(msg.id);
          merged.push(msg);
        }
      }
      cached.liveChatId = activeLiveChatId;
      cached.messages = merged.slice(-60);
      liveChatCache.set(broadcastId, cached);
    } catch (chatErr) {
      const msg = extractYouTubeApiError(chatErr).message;
      if (/disabled|not found|ended/i.test(msg)) {
        chatSupported = false;
        note = "YouTube Live Chat is closed or disabled for this broadcast.";
      } else {
        note = msg;
      }
    }
  } else {
    note =
      row.status === "ready"
        ? "Live chat activates once the broadcast enters Testing or Live."
        : "No active YouTube Live Chat ID found on this broadcast.";
  }

  return {
    broadcastId,
    youtubeBroadcastId: row.youtubeBroadcastId,
    status: row.status,
    concurrentViewers,
    likeCount,
    subscriberCount,
    activeLiveChatId,
    pollingIntervalMillis,
    chatMessages: cached.messages,
    chatSupported,
    note,
    quizLeaderboard: isQuizBroadcast
      ? getQuizLeaderboardSnapshot(broadcastId, Boolean(wcCfg?.chatQuiz?.enabled))
      : null,
    interactive: wcCfg ? getLiveInteractiveSnapshot(broadcastId) : null,
  };
}

export async function postBroadcastLiveChatMessage(
  broadcastId: number,
  messageText: string
): Promise<LiveChatMessageItem> {
  const trimmed = messageText.trim();
  if (!trimmed || trimmed.length > 200) {
    throw new Error("Chat message must be between 1 and 200 characters.");
  }

  const [row] = await db
    .select()
    .from(liveBroadcastsTable)
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .limit(1);
  if (!row || !row.youtubeBroadcastId) {
    throw new Error("Broadcast not found.");
  }

  const monitor = await getBroadcastLiveMonitor(broadcastId);
  if (!monitor.activeLiveChatId) {
    throw new Error("Live chat is not active yet for this broadcast.");
  }

  const oauth2Client = await getYouTubeOAuth2Client(row.channelId);
  const yt = createYouTubeClient(oauth2Client);

  const inserted = await yt.liveChatMessages.insert({
    part: ["snippet"],
    requestBody: {
      snippet: {
        liveChatId: monitor.activeLiveChatId,
        type: "textMessageEvent",
        textMessageDetails: {
          messageText: trimmed,
        },
      },
    },
  });

  const item: LiveChatMessageItem = {
    id: inserted.data.id || `host-${Date.now()}`,
    authorName: inserted.data.authorDetails?.displayName || "Channel Host",
    authorProfileImageUrl: inserted.data.authorDetails?.profileImageUrl || null,
    isOwner: true,
    isModerator: false,
    messageText: inserted.data.snippet?.displayMessage || trimmed,
    publishedAt: inserted.data.snippet?.publishedAt || new Date().toISOString(),
  };

  const cached = liveChatCache.get(broadcastId);
  if (cached) {
    cached.messages = [...cached.messages.filter((m) => m.id !== item.id), item].slice(-60);
  }

  return item;
}

export function resetBroadcastQuizLeaderboard(broadcastId: number): QuizLeaderboardSnapshot {
  const snap = resetQuizLeaderboard(broadcastId);
  if (activeFeeder?.broadcastId === broadcastId && activeFeeder.workspace) {
    activeFeeder.workspace.setQuizLeaderboardOverlay(
      formatQuizLeaderboardBanner(snap),
      formatQuizVotesLine(snap)
    );
  }
  return snap;
}

function applyLiveWorldClockConfigUpdate(broadcastId: number, nextCfg: WorldClockConfig): void {
  if (!activeFeeder || activeFeeder.broadcastId !== broadcastId) return;
  activeFeeder.worldClockConfig = nextCfg;
  const nextVideoUrl = resolveLiveBackdropVideoUrl(nextCfg);
  const currentVideoUrl = activeFeeder.activeLiveVideoUrl ?? null;
  if (nextVideoUrl !== currentVideoUrl && activeFeeder.proc) {
    activeFeeder.restartRequested = true;
    const procRef = activeFeeder.proc;
    try {
      procRef.kill("SIGTERM");
    } catch {
      /* noop */
    }
    const timer = setTimeout(() => {
      if (activeFeeder?.proc === procRef && activeFeeder.restartRequested) {
        try {
          procRef.kill("SIGKILL");
        } catch {
          /* noop */
        }
      }
    }, 2500);
    timer.unref?.();
    return;
  }
  activeFeeder.workspace?.updateConfig(nextCfg);
}

export type BroadcastDirectorAction =
  | { type: "set_scene"; sceneVisual: WorldClockSceneVisual }
  | { type: "set_sacred_city"; cityId: SacredCityId }
  | { type: "jump_surah"; surahNumber: number; reciterId?: QuranReciterId }
  | { type: "push_breaking"; text: string | null }
  | { type: "start_poll"; question: string; option1: string; option2: string }
  | { type: "close_poll" }
  | { type: "trigger_chime"; chime: LiveChimeKind }
  | { type: "simulate_chat"; viewerName?: string; messageText: string };

export async function executeBroadcastDirectorAction(
  broadcastId: number,
  action: BroadcastDirectorAction
): Promise<{
  ok: true;
  broadcast: MaskedLiveBroadcast;
  interactive: LiveInteractiveSnapshot;
  quizLeaderboard: QuizLeaderboardSnapshot | null;
}> {
  const [row] = await db
    .select()
    .from(liveBroadcastsTable)
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .limit(1);
  if (!row) throw new Error("Broadcast not found.");

  let cfg = normalizeWorldClockConfig(parseWorldClockConfigJson(row.worldClockConfigJson) ?? {});
  let persistConfig = false;

  if (action.type === "set_scene") {
    cfg = { ...cfg, sceneVisual: action.sceneVisual };
    persistConfig = true;
    setLiveSceneOverride(broadcastId, action.sceneVisual);
    if (activeFeeder?.broadcastId === broadcastId) {
      applyLiveWorldClockConfigUpdate(broadcastId, cfg);
      activeFeeder.audioRelay?.triggerChime("soft_bell");
    }
  } else if (action.type === "set_sacred_city") {
    cfg = {
      ...cfg,
      sacred: { ...cfg.sacred, cityId: action.cityId },
      sceneVisual:
        action.cityId === "madinah"
          ? "madinah_nabawi"
          : action.cityId === "makkah"
            ? "makkah_haram"
            : cfg.sceneVisual,
    };
    persistConfig = true;
    if (activeFeeder?.broadcastId === broadcastId) {
      applyLiveWorldClockConfigUpdate(broadcastId, cfg);
    }
  } else if (action.type === "jump_surah") {
    const surah = getQuranSurah(action.surahNumber);
    const reciter = getQuranReciter(action.reciterId ?? cfg.quranConfig.reciterId);
    cfg = {
      ...cfg,
      quranConfig: {
        ...cfg.quranConfig,
        reciterId: reciter.id,
        startSurah: cfg.quranConfig.startSurah,
      },
    };
    setLiveChannelStats(broadcastId, {
      currentSurahNumber: surah.number,
      currentSurahLabel: `${surah.number}. ${surah.name}`,
    });
    if (activeFeeder?.broadcastId === broadcastId) {
      activeFeeder.currentSurahNumber = surah.number;
      if (activeFeeder.audioRelay && cfg.audioMode === "quran_all") {
        const startNum = cfg.quranConfig.startSurah || 1;
        const queueIdx = (surah.number - startNum + 114) % 114;
        activeFeeder.audioRelay.jumpToTrack(queueIdx);
        activeFeeder.audioRelay.triggerChime("makkah_chime");
      }
      activeFeeder.workspace?.setSurahOverlay(
        `${surah.number}. ${surah.name} — ${surah.meaning} (${surah.ayahs} Ayahs · ${surah.revelation})`,
        `SURAH ${String(surah.number).padStart(3, "0")} OF 114  ·  ${reciter.name.toUpperCase().slice(0, 32)}`
      );
    }
  } else if (action.type === "push_breaking") {
    const clean = action.text ? action.text.trim().slice(0, 110) : null;
    cfg = { ...cfg, ticker: { ...cfg.ticker, breakingText: clean || null } };
    persistConfig = true;
    setLiveBreakingBanner(broadcastId, clean);
    if (activeFeeder?.broadcastId === broadcastId) {
      activeFeeder.worldClockConfig = cfg;
      activeFeeder.workspace?.setTickerOverlay(
        formatTickerOverlayText(cfg.ticker.items, clean)
      );
      if (clean) activeFeeder.audioRelay?.triggerChime("soft_bell");
    }
  } else if (action.type === "start_poll") {
    const snap = startLivePoll(broadcastId, action.question, action.option1, action.option2);
    if (activeFeeder?.broadcastId === broadcastId) {
      activeFeeder.workspace?.setInteractiveOverlay(snap.activePollSummaryLine);
      activeFeeder.audioRelay?.triggerChime("quiz_reveal");
    }
  } else if (action.type === "close_poll") {
    const snap = closeLivePoll(broadcastId);
    if (activeFeeder?.broadcastId === broadcastId) {
      activeFeeder.workspace?.setInteractiveOverlay(snap.reactionsSummaryLine);
    }
  } else if (action.type === "trigger_chime") {
    if (activeFeeder?.broadcastId === broadcastId) {
      activeFeeder.audioRelay?.triggerChime(action.chime);
    }
  } else if (action.type === "simulate_chat") {
    const viewerName = action.viewerName?.trim().slice(0, 26) || "Viewer";
    const msgId = `sim-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const playerKey = `sim-${viewerName.toLowerCase()}`;

    if (cfg.screenMode === "quiz" && cfg.chatQuiz.enabled) {
      recordQuizChatVote({
        broadcastId,
        messageId: msgId,
        playerKey,
        displayName: viewerName,
        messageText: action.messageText,
        cardIndex: activeFeeder?.broadcastId === broadcastId ? activeFeeder.currentQuizCardIndex : 0,
        phase: activeFeeder?.broadcastId === broadcastId ? activeFeeder.currentQuizPhase : "think",
      });
    }

    const res = processInteractiveChatMessage({
      broadcastId,
      messageId: msgId,
      playerKey,
      displayName: viewerName,
      messageText: action.messageText,
      bypassCooldown: true,
      autoSwitchThreshold: 1,
    });

    if (res.switchedSceneVisual) {
      cfg = { ...cfg, sceneVisual: res.switchedSceneVisual };
      persistConfig = true;
      if (activeFeeder?.broadcastId === broadcastId) {
        applyLiveWorldClockConfigUpdate(broadcastId, cfg);
      }
    }
    if (res.requestedSurahNumber && activeFeeder?.broadcastId === broadcastId && activeFeeder.audioRelay && cfg.audioMode === "quran_all") {
      const startNum = cfg.quranConfig.startSurah || 1;
      const queueIdx = (res.requestedSurahNumber - startNum + 114) % 114;
      activeFeeder.audioRelay.jumpToTrack(queueIdx);
    }
  }

  let updatedRow = row;
  if (persistConfig) {
    const [saved] = await db
      .update(liveBroadcastsTable)
      .set({
        worldClockConfigJson: JSON.stringify(cfg),
        updatedAt: new Date(),
      })
      .where(eq(liveBroadcastsTable.id, broadcastId))
      .returning();
    if (saved) updatedRow = saved;
  }

  return {
    ok: true,
    broadcast: maskBroadcastRecord(updatedRow),
    interactive: getLiveInteractiveSnapshot(broadcastId),
    quizLeaderboard:
      cfg.screenMode === "quiz"
        ? getQuizLeaderboardSnapshot(broadcastId, Boolean(cfg.chatQuiz?.enabled))
        : null,
  };
}

export async function refreshBroadcastCategoryDeckNow(
  broadcastId: number,
  opts?: {
    allowFallback?: boolean;
    provider?: "gemini" | "nvidia";
    language?: string;
    count?: number;
  }
): Promise<{
  broadcast: MaskedLiveBroadcast;
  providerUsed: "gemini" | "nvidia";
  model: string;
  cardCount: number;
}> {
  const [row] = await db
    .select()
    .from(liveBroadcastsTable)
    .where(eq(liveBroadcastsTable.id, broadcastId))
    .limit(1);

  if (!row) throw new Error("Broadcast not found.");
  if (row.sourceMode !== "world_clock") {
    throw new Error("Only 24/7 Live Category or Quiz broadcasts can refresh AI decks.");
  }

  const currentConfig = normalizeWorldClockConfig(
    parseWorldClockConfigJson(row.worldClockConfigJson) ?? {}
  );
  if (
    (currentConfig.screenMode !== "category_cards" && currentConfig.screenMode !== "quiz") ||
    !currentConfig.category
  ) {
    throw new Error("Switch this 24/7 broadcast to a Category or Quiz mode to refresh AI cards.");
  }

  const categoryId = currentConfig.category.categoryId as LiveCategoryId;
  const excludeHeadlines = currentConfig.category.cards.map((c) => c.headline).slice(0, 12);
  const targetProvider = opts?.provider ?? currentConfig.autoRefresh.provider;
  const targetLanguage = opts?.language?.trim() || currentConfig.autoRefresh.language || "English";
  const targetCount = opts?.count
    ? Math.max(4, Math.min(20, opts.count))
    : Math.max(8, Math.min(16, currentConfig.category.cards.length || 10));

  try {
    const generated = await generateCategoryDeck({
      categoryId,
      topicPrompt: currentConfig.category.topicPrompt,
      count: targetCount,
      language: targetLanguage,
      provider: targetProvider,
      excludeHeadlines,
      allowFallback: opts?.allowFallback !== false,
    });

    const nextConfig: WorldClockConfig = {
      ...currentConfig,
      category: {
        ...currentConfig.category,
        cards: generated.cards,
      },
      autoRefresh: {
        ...currentConfig.autoRefresh,
        lastRefreshedAt: new Date().toISOString(),
        refreshCount: (currentConfig.autoRefresh.refreshCount || 0) + 1,
        lastError: null,
      },
    };

    const [updated] = await db
      .update(liveBroadcastsTable)
      .set({
        worldClockConfigJson: JSON.stringify(nextConfig),
        updatedAt: new Date(),
      })
      .where(eq(liveBroadcastsTable.id, broadcastId))
      .returning();

    if (activeFeeder?.broadcastId === broadcastId) {
      activeFeeder.worldClockConfig = nextConfig;
      activeFeeder.workspace?.updateConfig(nextConfig);
    }

    logger.info(
      {
        broadcastId,
        categoryId,
        providerUsed: generated.providerUsed,
        cardCount: generated.cards.length,
        refreshCount: nextConfig.autoRefresh.refreshCount,
      },
      "Refreshed 24/7 Live AI category/quiz deck in-place"
    );

    return {
      broadcast: maskBroadcastRecord(updated),
      providerUsed: generated.providerUsed,
      model: generated.model,
      cardCount: generated.cards.length,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Scheduled AI refresh failed.";
    const erroredConfig: WorldClockConfig = {
      ...currentConfig,
      autoRefresh: {
        ...currentConfig.autoRefresh,
        lastError: msg.slice(0, 220),
      },
    };
    await db
      .update(liveBroadcastsTable)
      .set({
        worldClockConfigJson: JSON.stringify(erroredConfig),
        updatedAt: new Date(),
      })
      .where(eq(liveBroadcastsTable.id, broadcastId))
      .catch(() => {});
    throw err;
  }
}

let autoRefreshTimer: ReturnType<typeof setInterval> | null = null;
let autoRefreshRunning = false;

export function startLiveAutoRefreshScheduler(): void {
  if (autoRefreshTimer) return;
  autoRefreshTimer = setInterval(async () => {
    if (autoRefreshRunning) return;
    autoRefreshRunning = true;
    try {
      const targetId = activeFeeder?.broadcastId ?? null;
      if (!targetId) return;
      const [row] = await db
        .select()
        .from(liveBroadcastsTable)
        .where(eq(liveBroadcastsTable.id, targetId))
        .limit(1);
      if (!row || row.status === "complete" || row.sourceMode !== "world_clock") return;

      const cfg = normalizeWorldClockConfig(parseWorldClockConfigJson(row.worldClockConfigJson) ?? {});
      if (
        !cfg.autoRefresh.enabled ||
        (cfg.screenMode !== "category_cards" && cfg.screenMode !== "quiz")
      ) {
        return;
      }

      const intervalMs = Math.max(1, cfg.autoRefresh.intervalHours) * 3_600_000;
      const lastMs = cfg.autoRefresh.lastRefreshedAt
        ? Date.parse(cfg.autoRefresh.lastRefreshedAt)
        : row.startedAt
          ? row.startedAt.getTime()
          : 0;
      if (!Number.isFinite(lastMs) || Date.now() - lastMs >= intervalMs) {
        await refreshBroadcastCategoryDeckNow(targetId, { allowFallback: true });
      }
    } catch (err) {
      logger.warn({ err }, "Scheduled 24/7 Live AI auto-refresh tick failed");
    } finally {
      autoRefreshRunning = false;
    }
  }, 60_000);
}

