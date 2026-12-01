import { execFile, spawn, type ChildProcess } from "child_process";
import { promisify } from "util";
import { Readable, PassThrough } from "stream";
import { createYouTubeClient } from "./google-clients";
import { and, desc, eq, inArray } from "drizzle-orm";
import {
  db,
  directPublishesTable,
  type DirectPublish,
} from "@workspace/db";
import { logger } from "./logger";
import { generateAiContent } from "./ai-content";
import { getYouTubeOAuth2Client } from "./youtube-publisher";
import { getFacebookPageToken } from "./facebook-publisher";
import {
  isDirectMediaStreamUrl,
  isPrivateOrLoopbackHost,
  buildThumbnailCaptureArgs,
  extractYouTubeApiError,
} from "./youtube-live";
import {
  getStoredProxyList,
  maskProxyUrl,
  acquireJobCookieCopy,
  YTDLP_ENV,
  JS_RUNTIME_ARGS,
  detectPotProvider,
} from "./ytdlp-config";
import {
  pruneAndRankProxyPool,
  rankAndFilterHealthyProxies,
  recordProxyFailure,
  recordProxySuccess,
  formatFfmpegHeaders,
  ensureYtDlpAvailable,
  resolveYtDlpCommand,
} from "./ytdlp-downloader";
import {
  acquireDirectUploadSlot,
  getDirectPassThroughHighWaterMark,
  getFacebookChunkSizeBytes,
  getMaxConcurrentDirectUploads,
} from "./resource-guard";

const execFileAsync = promisify(execFile);

const FB_VIDEO_API = "https://graph-video.facebook.com/v19.0";
const FB_API = "https://graph.facebook.com/v19.0";
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024; // 2 MB YouTube thumbnail limit
const DIRECT_SCHEDULE_POLL_MS = 30_000;
const DIRECT_STATS_POLL_MS = 15 * 60 * 1000;

function toZeroCopyBlobPart(buf: Buffer): Uint8Array<ArrayBuffer> {
  return new Uint8Array(buf.buffer as ArrayBuffer, buf.byteOffset, buf.byteLength);
}

export type DirectPlatformTarget = "youtube" | "facebook" | "both";
export type DirectThumbnailMode = "frame" | "upload" | "url" | "none";
export type DirectPrivacyStatus = "public" | "unlisted" | "private";
export type DirectPublishMode = "now" | "scheduled";

const activeAbortControllers = new Map<number, AbortController>();
const inFlightDirectIds = new Set<number>();

// ── Pure Unit-Testable Helpers ───────────────────────────────────────────────

export function validateDirectPublishUrl(
  raw: string
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Video URL is required." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid video URL format. Include https:// or http://." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Only https:// and http:// video URLs are supported." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Embedded URL credentials are not allowed." };
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return { ok: false, error: "Private, loopback, or local network hosts are not allowed." };
  }
  return { ok: true, url: parsed.toString() };
}

export function validateThumbnailDataUrl(
  raw: string | null | undefined
): { ok: true; dataUrl: string | null; mimeType: string; bytes: number } | { ok: false; error: string } {
  if (!raw || !raw.trim()) {
    return { ok: true, dataUrl: null, mimeType: "image/jpeg", bytes: 0 };
  }
  const match = raw.trim().match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    return { ok: false, error: "Thumbnail image must be a base64 JPEG, PNG, or WebP data URL." };
  }
  const mimeType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const buf = Buffer.from(match[2], "base64");
  if (buf.byteLength < 100) {
    return { ok: false, error: "Thumbnail image appears empty or corrupted." };
  }
  if (buf.byteLength > MAX_THUMBNAIL_BYTES) {
    return {
      ok: false,
      error: `Thumbnail image exceeds YouTube's 2 MB limit (${(buf.byteLength / (1024 * 1024)).toFixed(2)} MB).`,
    };
  }
  return { ok: true, dataUrl: raw.trim(), mimeType, bytes: buf.byteLength };
}

export function extractFilenameTitleFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const seg = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() || "");
    const stripped = seg.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_+]+/g, " ").trim();
    if (!stripped || stripped.length < 3 || /^watch$/i.test(stripped)) {
      return `Video from ${parsed.hostname.replace(/^www\./i, "")}`;
    }
    return stripped
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .slice(0, 95)
      .trim();
  } catch {
    return "Direct URL Video";
  }
}

export function computeStaggeredScheduleSlots(opts: {
  urlsText: string;
  startAtIso?: string | null;
  intervalMinutes: number;
  maxItems?: number;
}): Array<{ url: string; scheduledAt: string }> {
  const maxItems = Math.max(1, Math.min(25, opts.maxItems ?? 25));
  const rawTokens = opts.urlsText
    .split(/[\r\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const uniqueUrls: string[] = [];
  const seen = new Set<string>();
  for (const token of rawTokens) {
    const check = validateDirectPublishUrl(token);
    if (!check.ok) continue;
    if (seen.has(check.url)) continue;
    seen.add(check.url);
    uniqueUrls.push(check.url);
    if (uniqueUrls.length >= maxItems) break;
  }

  const parsedStart = opts.startAtIso ? Date.parse(opts.startAtIso) : NaN;
  const baseMs = Number.isFinite(parsedStart) ? parsedStart : Date.now() + 60_000;
  const stepMs = Math.max(5, Math.min(10_080, Math.floor(opts.intervalMinutes || 60))) * 60_000;

  return uniqueUrls.map((url, idx) => ({
    url,
    scheduledAt: new Date(baseMs + idx * stepMs).toISOString(),
  }));
}

export function buildYouTubeDirectSnippet(opts: {
  title: string;
  description?: string | null;
  tags?: string | null;
  hashtags?: string | null;
  privacyStatus?: string | null;
}): {
  title: string;
  description: string;
  tags: string[];
  privacyStatus: DirectPrivacyStatus;
} {
  const cleanedTitle = Array.from(
    (opts.title || "Untitled Video")
      .replace(/[<>]/g, "")
      .replace(/[\x00-\x1F]/g, "")
      .trim()
  )
    .slice(0, 100)
    .join("")
    .trim();

  const tagsArr = (opts.tags ?? "")
    .split(",")
    .map((t) => t.trim().replace(/[<>]/g, ""))
    .filter(Boolean)
    .slice(0, 30);

  const hashtagText = (opts.hashtags ?? "").trim();
  const descParts = [(opts.description ?? "").trim()];
  if (hashtagText) descParts.push(hashtagText);
  if (tagsArr.length > 0 && !descParts.join("\n").includes("Tags:")) {
    descParts.push(`Tags: ${tagsArr.join(", ")}`);
  }

  const fullDesc = descParts
    .filter(Boolean)
    .join("\n\n")
    .replace(/[<>]/g, "")
    .slice(0, 5000);

  const privacy: DirectPrivacyStatus =
    opts.privacyStatus === "unlisted" || opts.privacyStatus === "private"
      ? opts.privacyStatus
      : "public";

  return {
    title: cleanedTitle || "Untitled Video",
    description: fullDesc,
    tags: tagsArr,
    privacyStatus: privacy,
  };
}

export function buildFragmentedMp4PipeArgs(opts: {
  videoUrl: string;
  audioUrl?: string | null;
  videoHeaders?: string | null;
  audioHeaders?: string | null;
  httpProxy?: string | null;
  reencodeVideo?: boolean;
}): string[] {
  const args: string[] = ["-hide_banner", "-loglevel", "warning", "-nostdin"];
  const proxyArgs =
    opts.httpProxy && /^https?:\/\//i.test(opts.httpProxy)
      ? ["-http_proxy", opts.httpProxy]
      : [];

  const pushInputPrep = (targetUrl: string, headers?: string | null) => {
    const isRemote =
      /^https?:\/\//i.test(targetUrl) && !/^https?:\/\/127\.0\.0\.1(?::|\/)/i.test(targetUrl);
    if (isRemote) {
      args.push(...proxyArgs);
      if (!/\.m3u8(\?|$)/i.test(targetUrl)) {
        args.push("-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5");
      }
      if (headers) {
        args.push("-headers", headers);
      }
    }
  };

  pushInputPrep(opts.videoUrl, opts.videoHeaders);
  args.push("-i", opts.videoUrl);

  if (opts.audioUrl) {
    pushInputPrep(opts.audioUrl, opts.audioHeaders);
    args.push("-i", opts.audioUrl);
    args.push("-map", "0:v:0", "-map", "1:a:0");
  }

  if (opts.reencodeVideo) {
    args.push(
      "-c:v", "libx264",
      "-preset", "ultrafast",
      "-threads", "1",
      "-pix_fmt", "yuv420p"
    );
  } else {
    args.push("-c:v", "copy");
  }

  args.push(
    "-c:a", "aac",
    "-b:a", "128k",
    "-movflags", "frag_keyframe+empty_moov+default_base_moof",
    "-f", "mp4",
    "pipe:1"
  );
  return args;
}

// ── Remote Media Resolution & Proxy Rotation ─────────────────────────────────

interface ResolvedUploadMedia {
  videoUrl: string;
  audioUrl: string | null;
  videoHeaders: string | null;
  audioHeaders: string | null;
  httpProxy: string | null;
  rawHeadersMap: Record<string, string>;
  contentLength: number | null;
  acceptRanges: boolean;
  isProgressiveSingleStream: boolean;
  sourceTitle: string | null;
  sourceDescription: string | null;
  durationSecs: number | null;
  thumbnailUrl: string | null;
}

async function probeDirectHttpHeaders(
  url: string,
  headersMap: Record<string, string> = {},
  httpProxy: string | null = null,
  signal?: AbortSignal
): Promise<{ contentLength: number | null; acceptRanges: boolean; contentType: string | null }> {
  // Fast range-1 byte probe (or HEAD) directly via fetch when no proxy, or curl when proxy configured
  if (httpProxy) {
    try {
      const { stdout } = await execFileAsync(
        "curl",
        [
          "-sS",
          "-L",
          "-I",
          "--max-time", "15",
          "-x", httpProxy,
          ...Object.entries(headersMap).flatMap(([k, v]) => ["-H", `${k}: ${v}`]),
          url,
        ],
        { timeout: 18_000, signal }
      );
      const blocks = stdout.trim().split(/\r?\n\r?\n/);
      const lastBlock = blocks[blocks.length - 1] || "";
      const lenMatch = lastBlock.match(/^content-length:\s*(\d+)/im);
      const rangeMatch = lastBlock.match(/^accept-ranges:\s*(bytes)/im);
      const typeMatch = lastBlock.match(/^content-type:\s*([^\r\n;]+)/im);
      return {
        contentLength: lenMatch ? parseInt(lenMatch[1], 10) : null,
        acceptRanges: Boolean(rangeMatch),
        contentType: typeMatch ? typeMatch[1].trim().toLowerCase() : null,
      };
    } catch {
      return { contentLength: null, acceptRanges: false, contentType: null };
    }
  }

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; N3XUS/1.0)",
        ...headersMap,
        Range: "bytes=0-0",
      },
      redirect: "follow",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
    });
    res.body?.cancel().catch(() => {});
    const contentType = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? null;
    const contentRange = res.headers.get("content-range");
    const contentLenHeader = res.headers.get("content-length");
    let totalBytes: number | null = null;
    if (contentRange) {
      const m = contentRange.match(/\/(\d+)$/);
      if (m) totalBytes = parseInt(m[1], 10);
    } else if (res.status === 200 && contentLenHeader) {
      totalBytes = parseInt(contentLenHeader, 10);
    }
    const acceptRanges =
      res.status === 206 ||
      (res.headers.get("accept-ranges")?.toLowerCase() ?? "").includes("bytes");
    return {
      contentLength: totalBytes && Number.isFinite(totalBytes) ? totalBytes : null,
      acceptRanges,
      contentType,
    };
  } catch {
    return { contentLength: null, acceptRanges: false, contentType: null };
  }
}

async function resolveViaYtDlpWithProxy(
  url: string,
  proxyUrl: string | null,
  preferSingleProgressive: boolean,
  signal?: AbortSignal
): Promise<ResolvedUploadMedia> {
  const cookieCopy = await acquireJobCookieCopy("direct-pub");
  const formatSelector = preferSingleProgressive
    ? "best[ext=mp4][vcodec!=none][acodec!=none]/best[vcodec!=none][acodec!=none]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best"
    : "bestvideo[vcodec^=avc1][height<=1080]+bestaudio[acodec^=mp4a]/best[vcodec^=avc1]/bestvideo[height<=1080]+bestaudio/best";

  try {
    const pot = await detectPotProvider().catch(() => ({ extractorArgs: [] as string[] }));
    const args = [
      "--dump-single-json",
      "--no-playlist",
      "--no-warnings",
      "--no-cache-dir",
      "-f", formatSelector,
      ...JS_RUNTIME_ARGS,
      ...pot.extractorArgs,
      ...(cookieCopy.hasCookies && cookieCopy.path ? ["--cookies", cookieCopy.path] : []),
      ...(proxyUrl ? ["--proxy", proxyUrl] : []),
      url,
    ];

    await ensureYtDlpAvailable(signal);
    const resolvedCmd = resolveYtDlpCommand();
    const started = Date.now();
    const { stdout } = await execFileAsync(resolvedCmd.bin, [...resolvedCmd.prefixArgs, ...args], {
      env: {
        ...YTDLP_ENV,
        ...(resolvedCmd.extraPythonPath ? { PYTHONPATH: resolvedCmd.extraPythonPath } : {}),
      },
      timeout: 45_000,
      maxBuffer: 8 * 1024 * 1024,
      signal,
    });

    if (proxyUrl) {
      recordProxySuccess(proxyUrl, Date.now() - started);
    }

    const meta = JSON.parse(stdout.trim()) as {
      title?: string;
      description?: string;
      duration?: number;
      thumbnail?: string;
      filesize?: number;
      filesize_approx?: number;
      url?: string;
      http_headers?: Record<string, string>;
      requested_formats?: Array<{
        url?: string;
        filesize?: number;
        http_headers?: Record<string, string>;
      }>;
    };

    const reqFmts = Array.isArray(meta.requested_formats) ? meta.requested_formats : [];
    if (reqFmts.length >= 2 && reqFmts[0]?.url && reqFmts[1]?.url) {
      return {
        videoUrl: reqFmts[0].url,
        audioUrl: reqFmts[1].url,
        videoHeaders: formatFfmpegHeaders(reqFmts[0].http_headers),
        audioHeaders: formatFfmpegHeaders(reqFmts[1].http_headers),
        httpProxy: proxyUrl && /^https?:\/\//i.test(proxyUrl) ? proxyUrl : null,
        rawHeadersMap: reqFmts[0].http_headers ?? {},
        contentLength: null,
        acceptRanges: false,
        isProgressiveSingleStream: false,
        sourceTitle: meta.title ?? null,
        sourceDescription: meta.description ?? null,
        durationSecs: typeof meta.duration === "number" ? Math.round(meta.duration) : null,
        thumbnailUrl: meta.thumbnail ?? null,
      };
    }

    if (!meta.url) {
      throw new Error("Extractor returned no playable stream URL.");
    }

    const vHeaders = meta.http_headers ?? {};
    const probe = await probeDirectHttpHeaders(meta.url, vHeaders, proxyUrl, signal);
    const knownLength = probe.contentLength ?? (typeof meta.filesize === "number" ? meta.filesize : null);

    return {
      videoUrl: meta.url,
      audioUrl: null,
      videoHeaders: formatFfmpegHeaders(vHeaders),
      audioHeaders: null,
      httpProxy: proxyUrl && /^https?:\/\//i.test(proxyUrl) ? proxyUrl : null,
      rawHeadersMap: vHeaders,
      contentLength: knownLength,
      acceptRanges: probe.acceptRanges || Boolean(knownLength && knownLength > 0),
      isProgressiveSingleStream: !/\.m3u8(\?|$)/i.test(meta.url),
      sourceTitle: meta.title ?? null,
      sourceDescription: meta.description ?? null,
      durationSecs: typeof meta.duration === "number" ? Math.round(meta.duration) : null,
      thumbnailUrl: meta.thumbnail ?? null,
    };
  } catch (err) {
    if (proxyUrl) {
      recordProxyFailure(proxyUrl);
    }
    throw err;
  } finally {
    cookieCopy.cleanup();
  }
}

async function getRankedProxyCandidates(attemptOffset = 0): Promise<Array<string | null>> {
  const pool = await getStoredProxyList().catch(() => []);
  if (pool.length === 0) return [null];
  const preRanked = rankAndFilterHealthyProxies(pool).slice(0, 8);
  const ranked = await pruneAndRankProxyPool(preRanked)
    .then((r) => r.workingProxies)
    .catch(() => preRanked);
  const baseList = ranked.length > 0 ? ranked : preRanked;
  const shifted = [
    ...baseList.slice(attemptOffset % baseList.length),
    ...baseList.slice(0, attemptOffset % baseList.length),
  ].slice(0, 3);
  return [...shifted, null];
}

export async function resolveSourceWithProxyFailover(opts: {
  sourceUrl: string;
  preferSingleProgressive: boolean;
  retryOffset?: number;
  signal?: AbortSignal;
  onProxyAttempt?: (maskedProxy: string, note: string) => Promise<void> | void;
}): Promise<{ media: ResolvedUploadMedia; activeProxy: string | null; maskedProxy: string }> {
  const urlCheck = validateDirectPublishUrl(opts.sourceUrl);
  if (!urlCheck.ok) {
    throw new Error(urlCheck.error);
  }
  const safeUrl = urlCheck.url;
  const candidates = await getRankedProxyCandidates(opts.retryOffset ?? 0);

  let lastError = "Unable to resolve remote video source.";

  for (let i = 0; i < candidates.length; i++) {
    if (opts.signal?.aborted) {
      throw new Error("[CANCELLED] Stopped by user");
    }
    const proxy = candidates[i];
    const masked = proxy ? maskProxyUrl(proxy) : "Direct (No Proxy)";
    await opts.onProxyAttempt?.(
      masked,
      `Attempt ${i + 1}/${candidates.length} via ${masked}`
    );

    // Try fast direct HTTP header probe if URL is direct media (mp4/mov/mkv/cdn binary)
    if (isDirectMediaStreamUrl(safeUrl) && !/\.m3u8(\?|$)/i.test(safeUrl)) {
      const probe = await probeDirectHttpHeaders(safeUrl, {}, proxy, opts.signal);
      if (probe.contentType && !probe.contentType.includes("text/html")) {
        if (proxy) recordProxySuccess(proxy, null);
        return {
          media: {
            videoUrl: safeUrl,
            audioUrl: null,
            videoHeaders: null,
            audioHeaders: null,
            httpProxy: proxy && /^https?:\/\//i.test(proxy) ? proxy : null,
            rawHeadersMap: {},
            contentLength: probe.contentLength,
            acceptRanges: probe.acceptRanges,
            isProgressiveSingleStream: true,
            sourceTitle: extractFilenameTitleFromUrl(safeUrl),
            sourceDescription: null,
            durationSecs: null,
            thumbnailUrl: null,
          },
          activeProxy: proxy,
          maskedProxy: masked,
        };
      }
    }

    try {
      const media = await resolveViaYtDlpWithProxy(
        safeUrl,
        proxy,
        opts.preferSingleProgressive,
        opts.signal
      );
      return { media, activeProxy: proxy, maskedProxy: masked };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (opts.signal?.aborted || /\[CANCELLED\]/i.test(lastError)) {
        throw new Error("[CANCELLED] Stopped by user");
      }
      logger.warn(
        { sourceUrl: safeUrl, proxy: masked, err: lastError.slice(0, 180) },
        "Direct URL probe failed; trying next proxy candidate"
      );
    }
  }

  throw new Error(`All proxy/direct resolution attempts failed: ${lastError.slice(0, 260)}`);
}

// ── Probe, AI Auto-Fill & Zero-Disk Frame Capture ────────────────────────────

export async function probeAndAutofillDirectUrl(opts: {
  sourceUrl: string;
  contextHint?: string;
  platforms?: DirectPlatformTarget;
}): Promise<{
  sourceTitle: string;
  durationSecs: number | null;
  thumbnailUrl: string | null;
  contentLength: number | null;
  activeProxyMasked: string;
  ai: { title: string; description: string; tags: string; hashtags: string };
}> {
  const { media, maskedProxy } = await resolveSourceWithProxyFailover({
    sourceUrl: opts.sourceUrl,
    preferSingleProgressive: opts.platforms !== "youtube",
  });

  const discoveredTitle = media.sourceTitle || extractFilenameTitleFromUrl(opts.sourceUrl);
  const targetPlatforms =
    opts.platforms === "facebook"
      ? ["facebook"]
      : opts.platforms === "youtube"
      ? ["youtube"]
      : ["youtube", "facebook"];

  const ai = await generateAiContent(
    discoveredTitle,
    media.sourceDescription ?? undefined,
    opts.contextHint,
    undefined,
    { platforms: targetPlatforms, copyStyle: "long" }
  );

  return {
    sourceTitle: discoveredTitle,
    durationSecs: media.durationSecs,
    thumbnailUrl: media.thumbnailUrl,
    contentLength: media.contentLength,
    activeProxyMasked: maskedProxy,
    ai,
  };
}

export async function captureDirectUrlFrame(
  sourceUrl: string,
  offsetSecs = 10
): Promise<{ thumbnailDataUrl: string; width: number; height: number; bytes: number }> {
  const { media } = await resolveSourceWithProxyFailover({
    sourceUrl,
    preferSingleProgressive: false,
  });

  const runCapture = async (ss: number): Promise<Buffer> => {
    const args = buildThumbnailCaptureArgs({
      input: media.videoUrl,
      offsetSecs: ss,
      headers: media.videoHeaders,
      httpProxy: media.httpProxy,
    });
    const { stdout } = await execFileAsync("ffmpeg", args, {
      encoding: "buffer",
      maxBuffer: 4 * 1024 * 1024,
      timeout: 35_000,
    });
    return stdout as unknown as Buffer;
  };

  let jpegBuf: Buffer | null = null;
  try {
    jpegBuf = await runCapture(offsetSecs);
  } catch {
    jpegBuf = null;
  }

  if (!jpegBuf || jpegBuf.byteLength < 500) {
    jpegBuf = await runCapture(0);
  }

  if (!jpegBuf || jpegBuf.byteLength < 500) {
    throw new Error("Could not extract a video frame from that URL.");
  }
  if (jpegBuf.byteLength > 1_950_000) {
    throw new Error("Captured thumbnail frame exceeds 2 MB YouTube limit.");
  }

  const thumbnailDataUrl = `data:image/jpeg;base64,${jpegBuf.toString("base64")}`;
  return {
    thumbnailDataUrl,
    width: 1280,
    height: 720,
    bytes: jpegBuf.byteLength,
  };
}

// ── Zero-Disk Video Streaming Uploads ────────────────────────────────────────

async function readRemoteRangeBuffer(opts: {
  url: string;
  start: number;
  endInclusive: number;
  headersMap: Record<string, string>;
  httpProxy: string | null;
  signal?: AbortSignal;
}): Promise<Buffer> {
  if (opts.httpProxy) {
    const { stdout } = await execFileAsync(
      "curl",
      [
        "-sS",
        "-f",
        "-L",
        "--max-time", "90",
        "-x", opts.httpProxy,
        "-r", `${opts.start}-${opts.endInclusive}`,
        ...Object.entries(opts.headersMap).flatMap(([k, v]) => ["-H", `${k}: ${v}`]),
        opts.url,
      ],
      {
        encoding: "buffer",
        maxBuffer: opts.endInclusive - opts.start + 1024 * 1024,
        timeout: 95_000,
        signal: opts.signal,
      }
    );
    return stdout as unknown as Buffer;
  }

  const res = await fetch(opts.url, {
    method: "GET",
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; N3XUS/1.0)",
      ...opts.headersMap,
      Range: `bytes=${opts.start}-${opts.endInclusive}`,
    },
    signal: opts.signal
      ? AbortSignal.any([opts.signal, AbortSignal.timeout(90_000)])
      : AbortSignal.timeout(90_000),
  });

  if (!res.ok && res.status !== 206) {
    throw new Error(`Source range read failed (HTTP ${res.status})`);
  }
  const arr = await res.arrayBuffer();
  return Buffer.from(arr);
}

async function resolveDirectThumbnailBuffer(
  row: DirectPublish
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (row.thumbnailMode === "none") return null;

  if (row.thumbnailDataUrl) {
    const check = validateThumbnailDataUrl(row.thumbnailDataUrl);
    if (check.ok && check.dataUrl) {
      const b64 = check.dataUrl.split(",")[1];
      return { buffer: Buffer.from(b64, "base64"), mimeType: check.mimeType };
    }
  }

  if (row.thumbnailMode === "frame") {
    try {
      const cap = await captureDirectUrlFrame(row.sourceUrl, row.thumbnailOffsetSecs ?? 10);
      await db
        .update(directPublishesTable)
        .set({ thumbnailDataUrl: cap.thumbnailDataUrl, updatedAt: new Date() })
        .where(eq(directPublishesTable.id, row.id));
      const b64 = cap.thumbnailDataUrl.split(",")[1];
      return { buffer: Buffer.from(b64, "base64"), mimeType: "image/jpeg" };
    } catch (err) {
      logger.warn({ err, id: row.id }, "On-demand thumbnail frame capture skipped (non-fatal)");
      return null;
    }
  }

  if (row.thumbnailMode === "url" && row.thumbnailSourceUrl) {
    const check = validateDirectPublishUrl(row.thumbnailSourceUrl);
    if (!check.ok) return null;
    try {
      const res = await fetch(check.url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; N3XUS/1.0)" },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength < 100 || buf.byteLength > MAX_THUMBNAIL_BYTES) return null;
      const mimeType = res.headers.get("content-type")?.split(";")[0]?.trim() || "image/jpeg";
      return { buffer: buf, mimeType };
    } catch {
      return null;
    }
  }

  return null;
}

async function openYouTubeZeroDiskMediaStream(
  media: ResolvedUploadMedia,
  signal?: AbortSignal
): Promise<{ stream: Readable; cleanup: () => void }> {
  // Fast direct Node fetch stream when progressive single-file MP4 with no proxy
  if (
    media.isProgressiveSingleStream &&
    !media.audioUrl &&
    !media.httpProxy &&
    Object.keys(media.rawHeadersMap).length === 0
  ) {
    const res = await fetch(media.videoUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; N3XUS/1.0)" },
      redirect: "follow",
      signal,
    });
    if (res.ok && res.body) {
      const readable = Readable.fromWeb(res.body as unknown as import("stream/web").ReadableStream);
      return {
        stream: readable,
        cleanup: () => {
          readable.destroy();
        },
      };
    }
  }

  // Otherwise spawn FFmpeg writing fragmented MP4 directly to stdout pipe (0 MB local disk!)
  const args = buildFragmentedMp4PipeArgs({
    videoUrl: media.videoUrl,
    audioUrl: media.audioUrl,
    videoHeaders: media.videoHeaders,
    audioHeaders: media.audioHeaders,
    httpProxy: media.httpProxy,
  });

  const ffProc: ChildProcess = spawn("ffmpeg", args, {
    stdio: ["ignore", "pipe", "pipe"],
  });

  const pass = new PassThrough({ highWaterMark: getDirectPassThroughHighWaterMark() });
  let stderrTail = "";

  ffProc.stdout?.pipe(pass);
  ffProc.stderr?.on("data", (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-2000);
  });

  ffProc.on("close", (code) => {
    if (code !== 0 && !signal?.aborted) {
      pass.destroy(new Error(`FFmpeg stream pipe exited ${code}: ${stderrTail.slice(-240)}`));
    } else if (!pass.writableEnded) {
      pass.end();
    }
  });

  ffProc.on("error", (err) => {
    pass.destroy(err);
  });

  const cleanup = () => {
    try {
      if (!ffProc.killed) ffProc.kill("SIGTERM");
    } catch {
      /* ignore */
    }
    pass.destroy();
  };

  signal?.addEventListener("abort", cleanup, { once: true });
  return { stream: pass, cleanup };
}

async function uploadToYouTubeZeroDisk(
  row: DirectPublish,
  media: ResolvedUploadMedia,
  thumb: { buffer: Buffer; mimeType: string } | null,
  signal: AbortSignal,
  onProgress: (pct: number) => void
): Promise<{ videoId: string; videoUrl: string }> {
  const oauth = await getYouTubeOAuth2Client(row.youtubeChannelId);
  const yt = createYouTubeClient(oauth);

  const snippet = buildYouTubeDirectSnippet({
    title: row.title,
    description: row.description,
    tags: row.tags,
    hashtags: row.hashtags,
    privacyStatus: row.privacyStatus,
  });

  const { stream, cleanup } = await openYouTubeZeroDiskMediaStream(media, signal);
  const expectedBytes = media.contentLength ?? 0;

  try {
    const response = await yt.videos.insert(
      {
        part: ["snippet", "status"],
        requestBody: {
          snippet: {
            title: snippet.title,
            description: snippet.description,
            tags: snippet.tags,
            categoryId: "22",
            defaultLanguage: "en",
          },
          status: {
            privacyStatus: snippet.privacyStatus,
            selfDeclaredMadeForKids: false,
          },
        },
        media: {
          mimeType: "video/mp4",
          body: stream,
        },
      },
      {
        signal,
        onUploadProgress: (evt: { bytesRead?: number }) => {
          if (typeof evt?.bytesRead === "number") {
            const pct =
              expectedBytes > 0
                ? Math.min(95, Math.round((evt.bytesRead / expectedBytes) * 90) + 5)
                : 50;
            onProgress(pct);
          }
        },
      }
    );

    const videoId = response.data.id;
    if (!videoId) {
      throw new Error("YouTube upload finished without returning a video ID.");
    }
    const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;

    if (thumb) {
      try {
        await yt.thumbnails.set({
          videoId,
          media: {
            mimeType: thumb.mimeType,
            body: Readable.from(thumb.buffer),
          },
        });
      } catch (thumbErr) {
        logger.warn({ thumbErr, videoId, id: row.id }, "YouTube thumbnail upload failed (non-fatal)");
      }
    }

    return { videoId, videoUrl };
  } finally {
    cleanup();
  }
}

async function uploadToFacebookZeroDisk(
  row: DirectPublish,
  media: ResolvedUploadMedia,
  thumb: { buffer: Buffer; mimeType: string } | null,
  signal: AbortSignal,
  onProgress: (pct: number) => void
): Promise<{ videoId: string; videoUrl: string }> {
  if (!media.isProgressiveSingleStream || !media.contentLength || media.contentLength <= 0) {
    throw new Error(
      "Facebook chunked zero-disk upload requires a direct/progressive video URL with known Content-Length (HLS .m3u8 live playlists cannot be ranged directly)."
    );
  }

  const { token: pageToken, pageId } = await getFacebookPageToken(row.facebookChannelId);
  const fileSize = media.contentLength;

  const startForm = new globalThis.FormData();
  startForm.append("access_token", pageToken);
  startForm.append("upload_phase", "start");
  startForm.append("file_size", String(fileSize));

  const startRes = await fetch(`${FB_VIDEO_API}/${pageId}/videos`, {
    method: "POST",
    body: startForm,
    signal,
  });
  if (!startRes.ok) {
    throw new Error(`Facebook upload start failed: ${(await startRes.text()).slice(0, 260)}`);
  }

  const startData = (await startRes.json()) as {
    upload_session_id: string;
    start_offset: string;
    end_offset: string;
  };
  const sessionId = startData.upload_session_id;
  let startOffset = parseInt(startData.start_offset, 10);
  let serverEndOffset = parseInt(startData.end_offset, 10);

  const directChunkBytes = getFacebookChunkSizeBytes();
  while (startOffset < fileSize) {
    if (signal.aborted) throw new Error("[CANCELLED] Stopped by user");

    const maxStep =
      !Number.isNaN(serverEndOffset) && serverEndOffset > startOffset
        ? Math.min(directChunkBytes, serverEndOffset - startOffset)
        : directChunkBytes;
    const chunkBytes = Math.min(maxStep, fileSize - startOffset);
    const endInclusive = startOffset + chunkBytes - 1;

    const chunkBuf = await readRemoteRangeBuffer({
      url: media.videoUrl,
      start: startOffset,
      endInclusive,
      headersMap: media.rawHeadersMap,
      httpProxy: media.httpProxy,
      signal,
    });

    const chunkForm = new globalThis.FormData();
    chunkForm.append("access_token", pageToken);
    chunkForm.append("upload_phase", "transfer");
    chunkForm.append("upload_session_id", sessionId);
    chunkForm.append("start_offset", String(startOffset));
    chunkForm.append(
      "video_file_chunk",
      new globalThis.Blob([toZeroCopyBlobPart(chunkBuf)], { type: "video/mp4" }),
      "chunk.mp4"
    );

    const chunkRes = await fetch(`${FB_VIDEO_API}/${pageId}/videos`, {
      method: "POST",
      body: chunkForm,
      signal,
    });
    if (!chunkRes.ok) {
      throw new Error(
        `Facebook chunk transfer failed at ${startOffset}: ${(await chunkRes.text()).slice(0, 220)}`
      );
    }

    const chunkData = (await chunkRes.json()) as {
      start_offset: string;
      end_offset: string;
    };
    startOffset = parseInt(chunkData.start_offset, 10);
    serverEndOffset = parseInt(chunkData.end_offset, 10);

    const pct = Math.min(95, Math.round((startOffset / fileSize) * 90) + 5);
    onProgress(pct);
  }

  const title = (row.title || "Untitled Video").slice(0, 255);
  const descParts = [row.description?.trim() ?? ""];
  if (row.hashtags?.trim()) descParts.push(row.hashtags.trim());
  if (row.tags?.trim()) descParts.push(`Tags: ${row.tags.trim()}`);
  const fbDescription = descParts.filter(Boolean).join("\n\n").slice(0, 10000);

  const finishForm = new globalThis.FormData();
  finishForm.append("access_token", pageToken);
  finishForm.append("upload_phase", "finish");
  finishForm.append("upload_session_id", sessionId);
  finishForm.append("title", title);
  finishForm.append("description", fbDescription);
  finishForm.append("published", "true");

  const finishRes = await fetch(`${FB_VIDEO_API}/${pageId}/videos`, {
    method: "POST",
    body: finishForm,
    signal,
  });
  if (!finishRes.ok) {
    throw new Error(`Facebook upload finish failed: ${(await finishRes.text()).slice(0, 260)}`);
  }

  const finishData = (await finishRes.json()) as { success?: boolean; video_id?: string };
  const idRes = await fetch(
    `${FB_API}/${pageId}/videos?upload_session_id=${encodeURIComponent(sessionId)}&access_token=${encodeURIComponent(pageToken)}`,
    { signal }
  ).catch(() => null);
  const idData = idRes && idRes.ok ? ((await idRes.json()) as { data?: Array<{ id: string }> }) : null;
  const videoId = idData?.data?.[0]?.id ?? finishData.video_id ?? sessionId;
  const videoUrl = `https://www.facebook.com/${pageId}/videos/${videoId}`;

  if (thumb && videoId !== sessionId) {
    try {
      const thumbForm = new globalThis.FormData();
      thumbForm.append("access_token", pageToken);
      thumbForm.append("is_preferred", "true");
      thumbForm.append(
        "source",
        new globalThis.Blob([toZeroCopyBlobPart(thumb.buffer)], { type: thumb.mimeType }),
        "thumb.jpg"
      );
      await fetch(`${FB_VIDEO_API}/${videoId}/thumbnails`, {
        method: "POST",
        body: thumbForm,
        signal,
      });
    } catch (thumbErr) {
      logger.warn({ thumbErr, videoId, id: row.id }, "Facebook thumbnail upload failed (non-fatal)");
    }
  }

  return { videoId, videoUrl };
}

// ── Main Multi-Proxy Retry & Orchestration Pipeline ──────────────────────────

async function patchRow(id: number, values: Record<string, unknown>): Promise<void> {
  await db
    .update(directPublishesTable)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(directPublishesTable.id, id));
}

export async function runDirectPublishJob(id: number): Promise<void> {
  if (inFlightDirectIds.has(id)) return;
  inFlightDirectIds.add(id);

  const ac = new AbortController();
  activeAbortControllers.set(id, ac);
  let releaseHeavySlot: (() => void) | null = null;

  try {
    releaseHeavySlot = await acquireDirectUploadSlot(id, ac.signal);
    const [row] = await db
      .select()
      .from(directPublishesTable)
      .where(eq(directPublishesTable.id, id))
      .limit(1);

    if (!row || row.status === "cancelled") return;

    const maxRetries = Math.max(1, row.maxRetries || 3);
    const wantsYoutube = row.platforms === "youtube" || row.platforms === "both";
    const wantsFacebook = row.platforms === "facebook" || row.platforms === "both";

    let attemptIndex = row.retryCount ?? 0;
    let lastError = "";
    let ytResult: { videoId: string; videoUrl: string } | null =
      row.youtubeVideoId && row.youtubeVideoUrl
        ? { videoId: row.youtubeVideoId, videoUrl: row.youtubeVideoUrl }
        : null;
    let fbResult: { videoId: string; videoUrl: string } | null =
      row.facebookVideoId && row.facebookVideoUrl
        ? { videoId: row.facebookVideoId, videoUrl: row.facebookVideoUrl }
        : null;

    while (attemptIndex <= maxRetries) {
      if (ac.signal.aborted) {
        await patchRow(id, { status: "cancelled", stageLabel: "Cancelled", errorMessage: "Cancelled by user." });
        return;
      }

      try {
        await patchRow(id, {
          status: "resolving",
          stageLabel: "Resolving Source URL",
          progressPct: 10,
          retryCount: attemptIndex,
          errorMessage: null,
        });

        const { media, maskedProxy } = await resolveSourceWithProxyFailover({
          sourceUrl: row.sourceUrl,
          preferSingleProgressive: wantsFacebook,
          retryOffset: attemptIndex,
          signal: ac.signal,
          onProxyAttempt: async (proxyLabel, note) => {
            await patchRow(id, {
              activeProxyMasked: proxyLabel,
              proxyHealthNote: note,
            });
          },
        });

        await patchRow(id, {
          sourceTitle: row.sourceTitle || media.sourceTitle || extractFilenameTitleFromUrl(row.sourceUrl),
          activeProxyMasked: maskedProxy,
          proxyHealthNote: `Connected via ${maskedProxy}${media.contentLength ? ` · ${Math.round(media.contentLength / (1024 * 1024))} MB` : ""}`,
          status: "streaming",
          stageLabel: "Preparing Thumbnail",
          progressPct: 18,
        });

        const thumb = await resolveDirectThumbnailBuffer(row);

        let ytErr: string | null = null;
        let fbErr: string | null = null;

        if (wantsYoutube && !ytResult) {
          await patchRow(id, { stageLabel: "Streaming to YouTube", progressPct: 25 });
          try {
            let lastDbPct = 25;
            ytResult = await uploadToYouTubeZeroDisk(
              row,
              media,
              thumb,
              ac.signal,
              (pct) => {
                const scaled = wantsFacebook ? Math.round(25 + (pct / 100) * 35) : pct;
                if (scaled - lastDbPct >= 8) {
                  lastDbPct = scaled;
                  void patchRow(id, { progressPct: scaled });
                }
              }
            );
            await patchRow(id, {
              youtubeVideoId: ytResult.videoId,
              youtubeVideoUrl: ytResult.videoUrl,
              progressPct: wantsFacebook ? 62 : 98,
            });
          } catch (err) {
            ytErr = extractYouTubeApiError(err).message;
          }
        }

        if (wantsFacebook && !fbResult) {
          await patchRow(id, { stageLabel: "Streaming to Facebook", progressPct: wantsYoutube ? 65 : 25 });
          try {
            let lastDbPct = wantsYoutube ? 65 : 25;
            fbResult = await uploadToFacebookZeroDisk(
              row,
              media,
              thumb,
              ac.signal,
              (pct) => {
                const scaled = wantsYoutube ? Math.round(65 + (pct / 100) * 32) : pct;
                if (scaled - lastDbPct >= 8) {
                  lastDbPct = scaled;
                  void patchRow(id, { progressPct: scaled });
                }
              }
            );
            await patchRow(id, {
              facebookVideoId: fbResult.videoId,
              facebookVideoUrl: fbResult.videoUrl,
              progressPct: 98,
            });
          } catch (err) {
            fbErr = err instanceof Error ? err.message : String(err);
          }
        }

        const anyOk = Boolean((wantsYoutube && ytResult) || (wantsFacebook && fbResult));
        const allOk = (!wantsYoutube || Boolean(ytResult)) && (!wantsFacebook || Boolean(fbResult));

        if (allOk) {
          await patchRow(id, {
            status: "published",
            stageLabel: "Published",
            progressPct: 100,
            publishedAt: new Date(),
            errorMessage: null,
          });
          void syncDirectPublishStats(id).catch(() => {});
          return;
        }

        const combinedErr = [ytErr ? `YouTube: ${ytErr}` : null, fbErr ? `Facebook: ${fbErr}` : null]
          .filter(Boolean)
          .join(" | ");
        lastError = combinedErr || "Upload failed.";

        if (anyOk) {
          await patchRow(id, {
            status: "partial",
            stageLabel: "Partially Published",
            progressPct: 95,
            publishedAt: new Date(),
            errorMessage: lastError.slice(0, 500),
          });
          void syncDirectPublishStats(id).catch(() => {});
          return;
        }

        throw new Error(lastError);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = msg;

        if (ac.signal.aborted || /\[CANCELLED\]/i.test(msg)) {
          await patchRow(id, { status: "cancelled", stageLabel: "Cancelled", errorMessage: "Cancelled by user." });
          return;
        }

        attemptIndex++;
        if (attemptIndex <= maxRetries) {
          const backoffMs = attemptIndex * 2500;
          await patchRow(id, {
            retryCount: attemptIndex,
            stageLabel: `Retrying (${attemptIndex}/${maxRetries})`,
            proxyHealthNote: `Previous attempt failed — rotating proxy in ${Math.round(backoffMs / 1000)}s`,
            errorMessage: msg.slice(0, 400),
          });
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, backoffMs);
            ac.signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
          });
          continue;
        }

        await patchRow(id, {
          status: "failed",
          stageLabel: "Failed",
          errorMessage: msg.slice(0, 500),
        });
        return;
      }
    }
  } finally {
    releaseHeavySlot?.();
    activeAbortControllers.delete(id);
    inFlightDirectIds.delete(id);
  }
}

export async function cancelDirectPublishJob(id: number): Promise<void> {
  const ac = activeAbortControllers.get(id);
  if (ac) {
    ac.abort(new Error("[CANCELLED] Cancelled by user"));
  }
  await patchRow(id, {
    status: "cancelled",
    stageLabel: "Cancelled",
    errorMessage: "Cancelled by user.",
  });
}

// ── Post-Upload Views & Likes Analytics Sync ─────────────────────────────────

export async function syncDirectPublishStats(id: number): Promise<DirectPublish> {
  const [row] = await db
    .select()
    .from(directPublishesTable)
    .where(eq(directPublishesTable.id, id))
    .limit(1);

  if (!row) throw new Error("Direct publish entry not found.");

  const updates: Record<string, unknown> = {
    statsUpdatedAt: new Date(),
    updatedAt: new Date(),
  };

  if (row.youtubeVideoId) {
    try {
      const oauth = await getYouTubeOAuth2Client(row.youtubeChannelId);
      const yt = createYouTubeClient(oauth);
      const res = await yt.videos.list({
        part: ["statistics"],
        id: [row.youtubeVideoId],
      });
      const stats = res.data.items?.[0]?.statistics;
      if (stats) {
        if (stats.viewCount !== undefined && stats.viewCount !== null) {
          updates.youtubeViews = parseInt(stats.viewCount, 10) || 0;
        }
        if (stats.likeCount !== undefined && stats.likeCount !== null) {
          updates.youtubeLikes = parseInt(stats.likeCount, 10) || 0;
        }
        if (stats.commentCount !== undefined && stats.commentCount !== null) {
          updates.youtubeComments = parseInt(stats.commentCount, 10) || 0;
        }
      }
    } catch (err) {
      logger.warn({ err, id, ytId: row.youtubeVideoId }, "YouTube stats sync skipped");
    }
  }

  if (row.facebookVideoId) {
    try {
      const { token } = await getFacebookPageToken(row.facebookChannelId);
      const fbUrl = `${FB_API}/${encodeURIComponent(row.facebookVideoId)}?fields=views,likes.limit(0).summary(total_count),comments.limit(0).summary(total_count)&access_token=${encodeURIComponent(token)}`;
      const fbRes = await fetch(fbUrl, { signal: AbortSignal.timeout(15_000) });
      if (fbRes.ok) {
        const fbData = (await fbRes.json()) as {
          views?: number;
          likes?: { summary?: { total_count?: number } };
          comments?: { summary?: { total_count?: number } };
        };
        if (typeof fbData.views === "number") updates.facebookViews = fbData.views;
        if (typeof fbData.likes?.summary?.total_count === "number") {
          updates.facebookLikes = fbData.likes.summary.total_count;
        }
        if (typeof fbData.comments?.summary?.total_count === "number") {
          updates.facebookComments = fbData.comments.summary.total_count;
        }
      }
    } catch (err) {
      logger.warn({ err, id, fbId: row.facebookVideoId }, "Facebook stats sync skipped");
    }
  }

  const [updated] = await db
    .update(directPublishesTable)
    .set(updates)
    .where(eq(directPublishesTable.id, id))
    .returning();

  return updated ?? row;
}

export async function runScheduledDirectPublishSweep(nowMs = Date.now()): Promise<number> {
  const maxConcurrent = getMaxConcurrentDirectUploads();
  if (inFlightDirectIds.size >= maxConcurrent) return 0;

  try {
    const queued = await db
      .select()
      .from(directPublishesTable)
      .where(eq(directPublishesTable.status, "queued"))
      .orderBy(desc(directPublishesTable.createdAt));

    let triggered = 0;
    for (const item of queued) {
      if (inFlightDirectIds.size + triggered >= maxConcurrent) break;
      if (inFlightDirectIds.has(item.id)) continue;

      const isDue =
        item.publishMode !== "scheduled" ||
        !item.scheduledAt ||
        (Number.isFinite(Date.parse(item.scheduledAt)) && Date.parse(item.scheduledAt) <= nowMs);

      if (isDue) {
        triggered++;
        void runDirectPublishJob(item.id);
      }
    }
    return triggered;
  } catch (err) {
    logger.warn({ err }, "Direct publish schedule sweep error");
    return 0;
  }
}

export async function syncRecentDirectPublishStats(): Promise<void> {
  try {
    const published = await db
      .select({ id: directPublishesTable.id })
      .from(directPublishesTable)
      .where(inArray(directPublishesTable.status, ["published", "partial"]))
      .orderBy(desc(directPublishesTable.createdAt))
      .limit(15);

    for (const row of published) {
      await syncDirectPublishStats(row.id).catch(() => {});
    }
  } catch (err) {
    logger.warn({ err }, "Background direct publish stats sync error");
  }
}

export async function startDirectPublishSchedulers(): Promise<void> {
  // Recover any entries left in resolving/streaming after a server restart
  await db
    .update(directPublishesTable)
    .set({
      status: "failed",
      stageLabel: "Interrupted by server restart",
      errorMessage: "Server restarted while streaming. Click Retry to resume with next proxy.",
      updatedAt: new Date(),
    })
    .where(inArray(directPublishesTable.status, ["resolving", "streaming"]))
    .catch(() => {});

  setInterval(() => {
    void runScheduledDirectPublishSweep();
  }, DIRECT_SCHEDULE_POLL_MS).unref?.();

  setInterval(() => {
    void syncRecentDirectPublishStats();
  }, DIRECT_STATS_POLL_MS).unref?.();

  setTimeout(() => {
    void runScheduledDirectPublishSweep();
  }, 6_000).unref?.();

  logger.info("Direct URL zero-disk publisher & analytics sync schedulers started");
}
