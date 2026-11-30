import { exec, execFile, spawn } from "child_process";
import { promisify } from "util";
import { mkdirSync, existsSync, unlinkSync, writeFileSync, readFileSync, statSync, readdirSync } from "fs";
import * as path from "path";
import { eq, and, inArray } from "drizzle-orm";
import { db, videoJobsTable, thumbnailsTable, publishLogsTable, apiTokensTable, appConfigTable } from "@workspace/db";
import { publishToYouTube, updatePublishLog } from "./youtube-publisher";
import { publishToFacebook } from "./facebook-publisher";
import { logger } from "./logger";
import {
  fetchYtDlpMetadataShared,
  downloadVideoWithResilience,
  streamVideoToCloudDirect,
  type YtDlpMeta,
} from "./ytdlp-downloader";
import { generateAiContent } from "./ai-content";
import { getVideoStoreDir, getDiskSpaceInfo } from "./ytdlp-config";
import { registerJobAbort, clearJobAbort } from "./job-registry";
import { reclaimTempSpaceIfNeeded } from "./cleanup-scheduler";
import {
  acquireProcessingSlot,
  estimateYtDlpSizeMB,
  getLowRamFfmpegOptions,
  isLowRamMode,
  planQualityForDiskSpace,
} from "./resource-guard";
import {
  deleteCloudVideoObject,
  getCloudStorageConfig,
  getGDriveOAuthTokens,
  isCloudStorageReady,
  uploadLocalFileToCloudStorage,
} from "./cloud-storage";

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

const FONT_FILE = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const LOGO_PATH = path.resolve(process.cwd(), "artifacts/api-server/assets/watermark-logo.png");

// Resolution → { scale, bitrate } for the FFmpeg pipeline
// 4K uses 35 Mbps — matching YouTube's recommended encoding for 2160p SDR content.
const RESOLUTION_SETTINGS: Record<string, { scale: string; bitrate: string; w: number; h: number }> = {
  "360p":  { scale: "640:360",   bitrate: "1M",  w: 640,  h: 360  },
  "480p":  { scale: "854:480",   bitrate: "2M",  w: 854,  h: 480  },
  "720p":  { scale: "1280:720",  bitrate: "5M",  w: 1280, h: 720  },
  "1080p": { scale: "1920:1080", bitrate: "8M",  w: 1920, h: 1080 },
  "1440p": { scale: "2560:1440", bitrate: "16M", w: 2560, h: 1440 },
  "4k":    { scale: "3840:2160", bitrate: "35M", w: 3840, h: 2160 },
};

async function updateJob(
  id: number,
  data: Partial<typeof videoJobsTable.$inferInsert>
) {
  await db.update(videoJobsTable).set(data).where(eq(videoJobsTable.id, id));
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function detectPlatform(url: string): "youtube" | "facebook" | "other" {
  if (/youtube\.com|youtu\.be/i.test(url)) return "youtube";
  if (/facebook\.com|fb\.watch|fb\.com/i.test(url)) return "facebook";
  return "other";
}

function extractYouTubeId(url: string): string | null {
  const match = url.match(
    /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match?.[1] ?? null;
}

async function fetchYtDlpMetadata(url: string): Promise<YtDlpMeta> {
  return fetchYtDlpMetadataShared(url);
}

async function fetchYouTubeOembedFallback(url: string): Promise<YtDlpMeta> {
  const videoId = extractYouTubeId(url);
  if (!videoId) return {};
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`
    );
    if (res.ok) {
      const data = (await res.json()) as { title?: string };
      return {
        id: videoId,
        title: data.title,
        thumbnail: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
      };
    }
  } catch {
    // fall through
  }
  return {
    id: videoId,
    thumbnail: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
  };
}

function buildThumbnailVariants(
  platform: "youtube" | "facebook" | "other",
  videoId: string | null,
  ytdlpThumb?: string
) {
  const variants: { url: string; label: string }[] = [];
  if (ytdlpThumb) variants.push({ url: ytdlpThumb, label: "Source Thumbnail" });
  if (platform === "youtube" && videoId) {
    variants.push(
      { url: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`, label: "Original HD" },
      { url: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,    label: "High Quality" },
      { url: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,    label: "Medium Quality" },
      { url: `https://img.youtube.com/vi/${videoId}/sddefault.jpg`,    label: "Standard" }
    );
  }
  return variants;
}

async function verifyFfmpeg(): Promise<boolean> {
  try {
    await execAsync("ffmpeg -version", { timeout: 5_000 });
    return true;
  } catch {
    return false;
  }
}

async function downloadVideo(
  url: string,
  quality: string | null | undefined,
  outputPath: string,
  onProgress?: (pct: number) => void,
  codec?: string | null,
  signal?: AbortSignal,
  maxFilesizeMB?: number | null
): Promise<void> {
  await downloadVideoWithResilience({
    url,
    quality: quality ?? null,
    outputPath,
    onProgress,
    codec,
    jobTag: path.basename(outputPath, ".mp4"),
    maxFilesizeMB,
    signal,
  });
}

/**
 * Apply the FFmpeg processing pipeline for copyright-safety and quality:
 *   - Strip ALL original metadata (breaks fingerprinting)
 *   - Slight speed tweak (0.98×) + audio pitch shift (atempo 1.02 + asetrate)
 *   - Scale to target resolution using lanczos
 *   - Crop 2px from each edge (removes border artifacts)
 *   - Watermark in center-bottom
 *   - Re-encode with libx264 + AAC
 * These transforms are the standard suite for making content fingerprint-resistant.
 */
function pidFilePath(jobId: number) { return path.join(getVideoStoreDir(), `job-${jobId}-ffmpeg.pid`); }
function progressFilePath(jobId: number) { return path.join(getVideoStoreDir(), `job-${jobId}-ffmpeg-progress.txt`); }

async function probeMediaInfo(filePath: string): Promise<{ durationSecs: number | null; isPortrait: boolean }> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=width,height:format=duration",
        "-of", "json",
        filePath,
      ],
      { timeout: 10_000 }
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ width?: number; height?: number }>;
      format?: { duration?: string };
    };
    const stream = parsed.streams?.[0];
    const width = stream?.width ?? 0;
    const height = stream?.height ?? 0;
    const secs = parsed.format?.duration ? parseFloat(parsed.format.duration) : NaN;
    return {
      durationSecs: !Number.isNaN(secs) && secs > 0 ? secs : null,
      isPortrait: width > 0 && height > 0 && height > width,
    };
  } catch {
    return { durationSecs: null, isPortrait: false };
  }
}

/** Read out_time_us from FFmpeg -progress file and convert to seconds */
function readFFmpegProgressSecs(jobId: number): number | null {
  try {
    const txt = readFileSync(progressFilePath(jobId), "utf8");
    const m = txt.match(/out_time_us=(\d+)/g);
    if (!m) return null;
    const last = m[m.length - 1];
    const usec = parseInt(last.replace("out_time_us=", ""), 10);
    return isNaN(usec) ? null : usec / 1_000_000;
  } catch { return null; }
}

/** Return true if a PID is currently alive in the OS */
function isPidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/**
 * Spawn FFmpeg detached so it survives a server restart.
 * PID is written to a file; progress is written by FFmpeg itself via -progress.
 * proc.unref() lets Node.js exit freely without killing FFmpeg.
 */
/**
 * Apply the FFmpeg processing pipeline for copyright-safety and quality:
 *   - Strip ALL original metadata (breaks fingerprinting)
 *   - Slight speed tweak (0.98×) + audio pitch shift (atempo 1.02 + asetrate)
 *   - Scale to target resolution using lanczos
 *   - Crop 2px from each edge (removes border artifacts)
 *   - Amon-style logo watermark in two corners (top-right + bottom-left)
 *     using the NK NOVAKING ENTERTAINMENT PNG; falls back to drawtext if logo missing
 *   - Re-encode with libx264 + AAC
 */
export type AspectMode = "source" | "vertical_blur" | "vertical_crop";

export interface ShortFormPipelineOptions {
  aspectMode?: AspectMode | string | null;
  clipStartSecs?: number | null;
  clipMaxSecs?: number | null;
  audioNormalize?: string | null;
  applyCopyrightSuite?: boolean;
}

export type MetadataMode = "smart" | "ai" | "original";

export function resolveMetadataStrategy(opts: {
  metadataMode?: string | null;
  platforms?: string[];
  aspectMode?: string | null;
}): "ai_short" | "ai_long" | "original" {
  const mode = opts.metadataMode ?? "smart";
  const platforms = opts.platforms ?? [];
  const isShortTarget =
    platforms.includes("youtube-shorts") ||
    opts.aspectMode === "vertical_blur" ||
    opts.aspectMode === "vertical_crop";

  if (mode === "original") return "original";
  if (mode === "ai") return isShortTarget ? "ai_short" : "ai_long";
  return isShortTarget ? "ai_short" : "original";
}

export function jobNeedsFfmpegPipeline(job: {
  quality?: string | null;
  missionType?: string | null;
  aspectMode?: string | null;
  clipStartSecs?: number | null;
  clipMaxSecs?: number | null;
  audioNormalize?: string | null;
}): boolean {
  if (!job.quality) return false;
  // Normal downloads strictly skip FFmpeg and cuts; all FFmpeg transforms live in 4K missions.
  return job.missionType === "4k";
}

export function buildShortFormVideoFilter(options: {
  aspectMode?: AspectMode | string | null;
  quality: string;
  isPortrait?: boolean;
  applyCopyrightSuite?: boolean;
  watermarkText?: string;
  hasLogo?: boolean;
  logoInputIdx?: number;
  lowRam?: boolean;
}): { filterComplex: string | null; videoFilter: string | null; outW: number } {
  const {
    aspectMode = "source",
    quality,
    isPortrait = false,
    applyCopyrightSuite = false,
    watermarkText = "NovaKing",
    hasLogo = false,
    lowRam = isLowRamMode(),
  } = options;

  const isVertical = aspectMode === "vertical_blur" || aspectMode === "vertical_crop";
  const res = RESOLUTION_SETTINGS[quality] ?? RESOLUTION_SETTINGS["1080p"];
  const verticalW = quality === "4k" ? 2160 : 1080;
  const verticalH = quality === "4k" ? 3840 : 1920;
  const scaleFlags = lowRam ? "bilinear" : "lanczos";

  const outW = isVertical ? verticalW : isPortrait ? res.h : res.w;
  const targetScale = isPortrait ? `${res.h}:${res.w}` : res.scale;

  const preSteps: string[] = [];
  if (applyCopyrightSuite) {
    preSteps.push(
      "setpts=0.98*PTS",
      "hue=h=1.8",
      "eq=brightness=0.02:contrast=1.02:saturation=1.05",
      lowRam ? "unsharp=3:3:0.3:3:3:0.0" : "unsharp=5:5:0.4:5:5:0.0"
    );
  }

  // Watermark overlay / drawtext runs ONLY when applyCopyrightSuite is enabled (4K missions)
  const useWatermarkLogo = applyCopyrightSuite && hasLogo;
  const useWatermarkText = applyCopyrightSuite && !hasLogo;
  const safeText = watermarkText.replace(/'/g, "'\\''");
  const drawTextFilter = `drawtext=fontfile='${FONT_FILE}':text='${safeText}':fontsize=72:fontcolor=white@0.5:x=(w-text_w)/2:y=h-text_h-60`;

  if (aspectMode === "vertical_blur") {
    const preChain = preSteps.length > 0 ? `[0:v]${preSteps.join(",")}[pre];[pre]` : "[0:v]";
    // In low-RAM mode, shrink the background branch to 180x320 BEFORE blurring, then scale up.
    // Visually indistinguishable soft backdrop while cutting blur RAM usage by ~100x.
    const bgFilter = lowRam
      ? `[bg_src]scale=180:320:force_original_aspect_ratio=increase:flags=fast_bilinear,crop=180:320,gblur=sigma=8,eq=brightness=-0.06,scale=${verticalW}:${verticalH}:flags=fast_bilinear[bg]`
      : `[bg_src]scale=${verticalW}:${verticalH}:force_original_aspect_ratio=increase,crop=${verticalW}:${verticalH},gblur=sigma=28,eq=brightness=-0.06[bg]`;

    const chains = [
      `${preChain}split=2[fg_src][bg_src]`,
      bgFilter,
      `[fg_src]scale=${verticalW}:${verticalH}:force_original_aspect_ratio=decrease:flags=${scaleFlags}[fg]`,
    ];

    if (useWatermarkLogo) {
      const logoW = Math.floor(outW * 0.16);
      const padding = Math.floor(outW * 0.012);
      chains.push(
        `[1:v]scale=${logoW}:-1:flags=${scaleFlags},split=2[wm1][wm2]`,
        `[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[base]`,
        `[base][wm1]overlay=main_w-overlay_w-${padding}:${padding}[v1]`,
        `[v1][wm2]overlay=${padding}:main_h-overlay_h-${padding}[vout]`
      );
    } else if (useWatermarkText) {
      chains.push(`[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,${drawTextFilter}[vout]`);
    } else {
      chains.push(`[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[vout]`);
    }

    return { filterComplex: chains.join(";"), videoFilter: null, outW };
  }

  const singleSteps = [...preSteps];
  if (aspectMode === "vertical_crop") {
    singleSteps.push(
      `crop='min(iw\\,ih*9/16)':'min(ih\\,iw*16/9)':(iw-min(iw\\,ih*9/16))/2:(ih-min(ih\\,iw*16/9))/2`,
      `scale=${verticalW}:${verticalH}:flags=${scaleFlags}`,
      `setsar=1`
    );
  } else {
    singleSteps.push(`scale=${targetScale}:flags=${scaleFlags}`);
    if (applyCopyrightSuite) {
      singleSteps.push("crop=iw-2:ih-2");
    } else {
      singleSteps.push("setsar=1");
    }
  }

  if (useWatermarkLogo) {
    const logoW = Math.floor(outW * 0.16);
    const padding = Math.floor(outW * 0.012);
    const filterComplex = [
      `[1:v]scale=${logoW}:-1:flags=${scaleFlags},split=2[wm1][wm2]`,
      `[0:v]${singleSteps.join(",")}[base]`,
      `[base][wm1]overlay=main_w-overlay_w-${padding}:${padding}[v1]`,
      `[v1][wm2]overlay=${padding}:main_h-overlay_h-${padding}[vout]`,
    ].join(";");
    return { filterComplex, videoFilter: null, outW };
  }

  if (useWatermarkText) {
    singleSteps.push(drawTextFilter);
  }

  return { filterComplex: null, videoFilter: singleSteps.join(","), outW };
}

async function processWithFFmpegPipeline(
  inputPath: string,
  outputPath: string,
  watermarkText: string,
  quality: string,
  durationSecs: number | null,
  onProgress?: (pct: number) => void,
  jobId?: number,
  signal?: AbortSignal,
  isPortrait = false,
  shortOpts: ShortFormPipelineOptions = {}
): Promise<void> {
  const res = RESOLUTION_SETTINGS[quality] ?? RESOLUTION_SETTINGS["1080p"];
  const { bitrate } = res;
  const is4k = quality === "4k";
  const applyCopyrightSuite = shortOpts.applyCopyrightSuite ?? is4k;
  const ffTuning = getLowRamFfmpegOptions();
  const progFile = jobId ? progressFilePath(jobId) : null;
  const diskInfo = getDiskSpaceInfo(getVideoStoreDir());
  const useFastStart = diskInfo.availableMB === null || diskInfo.availableMB >= 900;

  const audioFilters: string[] = [];
  if (applyCopyrightSuite) {
    audioFilters.push("atempo=1.02", "asetrate=44982", "aresample=44100");
  }
  if (shortOpts.audioNormalize === "loudnorm") {
    audioFilters.push("loudnorm=I=-14:TP=-1.5:LRA=11");
  }

  const logoExists = existsSync(LOGO_PATH);
  const useWatermarkLogoInput = applyCopyrightSuite && logoExists;

  const graph = buildShortFormVideoFilter({
    aspectMode: shortOpts.aspectMode ?? "source",
    quality,
    isPortrait,
    applyCopyrightSuite,
    watermarkText,
    hasLogo: logoExists,
    lowRam: ffTuning.lowRam,
  });

  const clipStart =
    shortOpts.clipStartSecs != null && shortOpts.clipStartSecs > 0
      ? shortOpts.clipStartSecs
      : null;
  const clipMax =
    shortOpts.clipMaxSecs != null && shortOpts.clipMaxSecs > 0
      ? shortOpts.clipMaxSecs
      : null;

  let effectiveDuration = durationSecs;
  if (effectiveDuration && clipStart) {
    effectiveDuration = Math.max(1, effectiveDuration - clipStart);
  }
  if (clipMax) {
    effectiveDuration = effectiveDuration ? Math.min(effectiveDuration, clipMax) : clipMax;
  }

  logger.info(
    {
      jobId,
      quality,
      lowRam: ffTuning.lowRam,
      preset: ffTuning.preset,
      useFastStart,
      aspectMode: shortOpts.aspectMode ?? "source",
      clipStart,
      clipMax,
      audioNormalize: shortOpts.audioNormalize ?? null,
      applyCopyrightSuite,
      useWatermarkLogoInput,
    },
    "Building FFmpeg pipeline"
  );

  const args: string[] = [
    "-y",
    "-fflags", "+nobuffer",
    ...(clipStart ? ["-ss", String(clipStart)] : []),
    "-i", inputPath,
    ...(useWatermarkLogoInput ? ["-i", LOGO_PATH] : []),
    "-map_metadata", "-1",
    ...(graph.filterComplex
      ? ["-filter_complex", graph.filterComplex, "-map", "[vout]", "-map", "0:a?"]
      : ["-vf", graph.videoFilter!]),
    ...(audioFilters.length > 0 ? ["-af", audioFilters.join(",")] : []),
    "-c:v", "libx264",
    "-preset", ffTuning.preset,
    ...ffTuning.threadsArgs,
    "-x264-params", ffTuning.x264Params,
    "-crf", ffTuning.lowRam ? "21" : "19",
    ...(is4k || graph.filterComplex || ffTuning.lowRam
      ? ["-maxrate", bitrate, "-bufsize", bitrate]
      : []),
    "-max_muxing_queue_size", ffTuning.maxMuxingQueueSize,
    "-c:a", "aac",
    "-b:a", "192k",
    ...(clipMax ? ["-t", String(clipMax)] : []),
    ...(useFastStart ? ["-movflags", "+faststart"] : []),
    ...(progFile ? ["-progress", progFile] : []),
    outputPath,
  ];

  if (signal?.aborted) {
    throw new Error("[CANCELLED] Stopped by user");
  }

  return new Promise((resolve, reject) => {
    // detached: true → FFmpeg runs in its own process group and survives Node.js exit
    const proc = spawn("ffmpeg", args, {
      detached: true,
      stdio: ["ignore", "ignore", "pipe"], // keep stderr for error capture
    });

    // Write PID so we can re-attach on server restart
    if (jobId) {
      try { writeFileSync(pidFilePath(jobId), String(proc.pid), "utf8"); } catch { /* noop */ }
    }

    // Unref: Node.js event loop won't wait for FFmpeg — it can keep running after server exit
    proc.unref();

    let stderrBuf = "";
    let lastReportedPct = -1;
    let pollInterval: ReturnType<typeof setInterval> | null = null;
    let settled = false;

    const onAbort = () => {
      if (settled) return;
      settled = true;
      if (pollInterval) clearInterval(pollInterval);
      try {
        if (proc.pid) process.kill(-proc.pid, "SIGKILL");
      } catch {
        try { proc.kill("SIGKILL"); } catch { /* noop */ }
      }
      reject(new Error("[CANCELLED] Stopped by user"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    // Poll the -progress file every 3s for progress updates
    if (onProgress && effectiveDuration && effectiveDuration > 0 && progFile) {
      pollInterval = setInterval(() => {
        const elapsed = readFFmpegProgressSecs(jobId!);
        if (elapsed !== null) {
          const pct = Math.min(100, Math.floor((elapsed / effectiveDuration) * 100));
          if (pct > lastReportedPct) {
            lastReportedPct = pct;
            onProgress(pct);
          }
        }
      }, 3_000);
    }

    proc.stderr?.on("data", (chunk: Buffer) => {
      stderrBuf = (stderrBuf + chunk.toString()).slice(-16_384);
    });

    proc.on("close", (code) => {
      if (pollInterval) clearInterval(pollInterval);
      signal?.removeEventListener("abort", onAbort);
      // Clean up helper files
      if (jobId) {
        try { if (existsSync(pidFilePath(jobId))) unlinkSync(pidFilePath(jobId)); } catch { /* noop */ }
        try { if (progFile && existsSync(progFile)) unlinkSync(progFile); } catch { /* noop */ }
      }
      if (settled) return;
      settled = true;
      if (code === 0) { resolve(); return; }
      reject(new Error(`FFmpeg processing failed (code ${code}): ${stderrBuf.slice(-600)}`));
    });
    proc.on("error", (err) => {
      if (pollInterval) clearInterval(pollInterval);
      signal?.removeEventListener("abort", onAbort);
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

/**
 * Crop a horizontal video to a vertical 9:16 format for YouTube Shorts.
 * Center-crops to maintain the most important part of the frame.
 * Output is scaled to 1080×1920.
 */
export async function createShortsVersion(inputPath: string, outputPath: string): Promise<void> {
  logger.info({ inputPath, outputPath }, "Creating vertical Shorts version");
  const ffTuning = getLowRamFfmpegOptions();
  return new Promise((resolve, reject) => {
    const args = [
      "-y", "-i", inputPath,
      "-vf", `crop=ih*9/16:ih:(iw-ih*9/16)/2:0,scale=1080:1920:flags=${ffTuning.scaleFlags}`,
      "-c:v", "libx264",
      "-maxrate", "6M",
      "-bufsize", "6M",
      "-preset", ffTuning.preset,
      ...ffTuning.threadsArgs,
      "-x264-params", ffTuning.x264Params,
      "-crf", ffTuning.lowRam ? "21" : "20",
      "-max_muxing_queue_size", ffTuning.maxMuxingQueueSize,
      "-c:a", "aac",
      "-b:a", "192k",
      outputPath,
    ];
    const proc = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    proc.stderr?.on("data", (c: Buffer) => {
      stderr = (stderr + c.toString()).slice(-8_192);
    });
    proc.on("close", (code) => {
      if (code === 0) { resolve(); return; }
      reject(new Error(`Shorts crop failed (code ${code}): ${stderr.slice(-300)}`));
    });
    proc.on("error", reject);
  });
}

/**
 * Re-attach to a detached FFmpeg process that is still running.
 * Polls the progress file every 3s until the PID dies, then verifies the output.
 */
async function waitForDetachedFFmpeg(
  jobId: number,
  pid: number,
  outputPath: string,
  durationSecs: number | null,
  onProgress?: (pct: number) => void
): Promise<void> {
  logger.info({ jobId, pid }, "Re-attaching to running FFmpeg process");
  let lastReportedPct = -1;

  return new Promise((resolve, reject) => {
    const poll = setInterval(async () => {
      // Report progress from file
      if (onProgress && durationSecs && durationSecs > 0) {
        const elapsed = readFFmpegProgressSecs(jobId);
        if (elapsed !== null) {
          const pct = Math.min(100, Math.floor((elapsed / durationSecs) * 100));
          if (pct > lastReportedPct) {
            lastReportedPct = pct;
            onProgress(pct);
          }
        }
      }

      if (!isPidAlive(pid)) {
        clearInterval(poll);
        // Clean up helper files
        try { if (existsSync(pidFilePath(jobId))) unlinkSync(pidFilePath(jobId)); } catch { /* noop */ }
        try { if (existsSync(progressFilePath(jobId))) unlinkSync(progressFilePath(jobId)); } catch { /* noop */ }

        // Verify output exists and has content
        if (existsSync(outputPath)) {
          const size = statSync(outputPath).size;
          if (size > 100_000) { resolve(); return; }
        }
        reject(new Error("FFmpeg process exited but output file is missing or too small"));
      }
    }, 3_000);
  });
}

/** Safely delete a file if it exists */
function tryUnlink(targetPath: string) {
  try { if (existsSync(targetPath)) unlinkSync(targetPath); } catch { /* noop */ }
}

function cleanupJobArtifacts(jobId: number) {
  try {
    const dir = getVideoStoreDir();
    const prefix = `job-${jobId}-`;
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith(prefix)) {
        tryUnlink(path.join(dir, entry));
      }
    }
  } catch {
    // noop
  }
}

export async function offloadProcessedFileIfConfigured(
  jobId: number,
  filePath: string | null | undefined,
  signal?: AbortSignal
): Promise<boolean> {
  if (!filePath || !existsSync(filePath)) return false;
  try {
    const cfg = await getCloudStorageConfig();
    if (cfg.provider === "none" || !cfg.offloadAfterProcess) return false;

    const uploaded = await uploadLocalFileToCloudStorage(jobId, filePath, { signal });
    await db
      .update(videoJobsTable)
      .set({
        cloudStorageProvider: uploaded.provider,
        cloudStorageKey: uploaded.key,
        cloudStorageUrl: uploaded.url,
        videoPath: null,
      })
      .where(eq(videoJobsTable.id, jobId));

    tryUnlink(filePath);
    logger.info(
      { jobId, provider: uploaded.provider, key: uploaded.key, bytes: uploaded.bytes },
      "Offloaded staged video to cloud storage and reclaimed local temp space"
    );
    return true;
  } catch (err) {
    logger.warn(
      { err, jobId },
      "Cloud storage offload failed — keeping local video file on disk so job can continue"
    );
    return false;
  }
}

export async function cleanupJobVideoFile(
  jobId: number,
  explicitPath?: string | null,
  options?: { forceDeleteCloud?: boolean }
): Promise<void> {
  try {
    const [row] = await db
      .select({
        videoPath: videoJobsTable.videoPath,
        cloudStorageProvider: videoJobsTable.cloudStorageProvider,
        cloudStorageKey: videoJobsTable.cloudStorageKey,
      })
      .from(videoJobsTable)
      .where(eq(videoJobsTable.id, jobId))
      .limit(1);

    const targetPath = explicitPath ?? row?.videoPath ?? null;
    if (targetPath && existsSync(targetPath)) {
      tryUnlink(targetPath);
    }
    cleanupJobArtifacts(jobId);

    const cloudProvider = row?.cloudStorageProvider ?? null;
    const cloudKey = row?.cloudStorageKey ?? null;
    let cloudDeleted = false;

    if (cloudProvider && cloudKey) {
      let shouldDeleteCloud = Boolean(options?.forceDeleteCloud);
      if (!shouldDeleteCloud) {
        const cfg = await getCloudStorageConfig().catch(() => null);
        shouldDeleteCloud = cfg?.deleteAfterPublish ?? false;
      }
      if (shouldDeleteCloud) {
        try {
          await deleteCloudVideoObject(cloudProvider, cloudKey);
          cloudDeleted = true;
          logger.info({ jobId, provider: cloudProvider, key: cloudKey }, "Deleted cloud storage object after cleanup");
        } catch (cloudErr) {
          logger.warn({ err: cloudErr, jobId, provider: cloudProvider, key: cloudKey }, "Failed to delete cloud object");
        }
      }
    }

    await db
      .update(videoJobsTable)
      .set({
        videoPath: null,
        ...(cloudDeleted
          ? { cloudStorageProvider: null, cloudStorageKey: null, cloudStorageUrl: null }
          : {}),
      })
      .where(eq(videoJobsTable.id, jobId))
      .catch(() => {});
  } catch (err) {
    logger.warn({ err, jobId }, "Failed to clean up job video file after publish");
  }
}

async function getWatermarkText(): Promise<string> {
  try {
    const [row] = await db
      .select()
      .from(appConfigTable)
      .where(eq(appConfigTable.key, "watermark_text"))
      .limit(1);
    return row?.value || "NovaKing";
  } catch {
    return "NovaKing";
  }
}

export async function runPublishPipeline(jobId: number, platformsStr: string): Promise<void> {
  const platforms = platformsStr.split(",").map((p) => p.trim()).filter(Boolean);
  const pubAbort = registerJobAbort(jobId);

  for (const platform of platforms) {
    await db
      .insert(publishLogsTable)
      .values({ jobId, platform, status: "pending" })
      .onConflictDoUpdate({
        target: [publishLogsTable.jobId, publishLogsTable.platform],
        set: { status: "pending", platformUrl: null, errorMessage: null },
      })
      .catch(() => db.insert(publishLogsTable).values({ jobId, platform, status: "pending" }));
  }

  await db.update(videoJobsTable)
    .set({ status: "publishing", progress: 80, errorMessage: null })
    .where(eq(videoJobsTable.id, jobId));

  try {
    for (const platform of platforms) {
      if (pubAbort.signal.aborted) throw new Error("[CANCELLED] Stopped by user");
      if (platform === "youtube" || platform === "youtube-shorts") {
        const isShorts = platform === "youtube-shorts";
        const [ytToken] = await db
          .select()
          .from(apiTokensTable)
          .where(and(eq(apiTokensTable.platform, "youtube"), eq(apiTokensTable.isActive, true)))
          .limit(1);

        if (ytToken) {
          const result = await publishToYouTube(jobId, { isShorts, signal: pubAbort.signal });
          await updatePublishLog(jobId, platform, "success", result.url);
        } else {
          await new Promise((r) => setTimeout(r, 2000));
          const simUrl = isShorts
            ? `https://youtube.com/shorts/sim-${jobId}-${Date.now()}`
            : `https://youtube.com/watch?v=sim-${jobId}-${Date.now()}`;
          await updatePublishLog(jobId, platform, "success", simUrl);
        }
      } else if (platform === "facebook") {
        const [fbToken] = await db
          .select()
          .from(apiTokensTable)
          .where(and(eq(apiTokensTable.platform, "facebook"), eq(apiTokensTable.isActive, true)))
          .limit(1);
        if (fbToken) {
          const [currentJob] = await db.select().from(videoJobsTable).where(eq(videoJobsTable.id, jobId)).limit(1);
          const videoUrl = currentJob?.youtubeUrl?.trim() ?? "";
          const hasLocalFile = Boolean(currentJob?.videoPath && existsSync(currentJob.videoPath));
          const hasCloudFile = Boolean(currentJob?.cloudStorageProvider && currentJob?.cloudStorageKey);
          if (!hasLocalFile && !hasCloudFile) {
            if (!videoUrl) throw new Error("Cannot publish to Facebook: job has no source video URL.");
            await downloadVideoForJob(idOrFallback(jobId), videoUrl, currentJob?.quality ?? "720p", pubAbort.signal);
          }
          const result = await publishToFacebook(jobId);
          await updatePublishLog(jobId, platform, "success", result.url);
        } else {
          await new Promise((r) => setTimeout(r, 2000));
          await updatePublishLog(jobId, platform, "success", `https://facebook.com/video/sim-${jobId}-${Date.now()}`);
        }
      } else {
        await new Promise((r) => setTimeout(r, 1500));
        await updatePublishLog(jobId, platform, "success", `https://${platform}.com/posts/sim-${jobId}`);
      }
    }

    await db.update(videoJobsTable)
      .set({ status: "published", progress: 100 })
      .where(eq(videoJobsTable.id, jobId));

    await cleanupJobVideoFile(jobId);

    logger.info({ jobId, platforms }, "Auto-publish pipeline completed");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Publish failed";
    logger.error({ err, jobId }, "Auto-publish pipeline failed");
    for (const platform of platforms) {
      await updatePublishLog(jobId, platform, "failed", undefined, msg).catch(() => {});
    }
    await db.update(videoJobsTable)
      .set({ status: "failed", errorMessage: msg })
      .where(eq(videoJobsTable.id, jobId));
  } finally {
    clearJobAbort(jobId, pubAbort);
  }
}

function idOrFallback(id: number): number { return id; }

interface ProcessingOptions {
  /** Skip the download stage — use an already-downloaded raw file */
  skipDownload?: boolean;
  /** Path to an existing raw file when skipDownload is true */
  existingRawPath?: string;
  /** Skip straight to Stage 4 (content/thumbnails) — FFmpeg + download already done */
  skipToContentStage?: boolean;
}

/**
 * Download a video for a job and store the path in the DB.
 * Used when a job was created without a download (metadata-only) but
 * then needs to be published to a platform that requires a file (e.g. Facebook).
 */
export async function downloadVideoForJob(
  jobId: number,
  url: string,
  quality = "720p",
  signal?: AbortSignal
): Promise<string> {
  const storeDir = getVideoStoreDir();
  if (!existsSync(storeDir)) mkdirSync(storeDir, { recursive: true });
  await reclaimTempSpaceIfNeeded(700, jobId);
  const diskPlan = planQualityForDiskSpace({
    requestedQuality: quality,
    needsFfmpeg: false,
    availableMB: getDiskSpaceInfo(storeDir).availableMB,
    estimatedSourceMB: null,
  });
  const effectiveQuality = diskPlan.effectiveQuality ?? quality;
  if (diskPlan.downgradedFrom4K) {
    logger.warn({ jobId, reason: diskPlan.reason }, "Pre-publish 4K download auto-downgraded to 1080p");
  }

  const outputPath = path.join(storeDir, `job-${jobId}-raw.mp4`);
  logger.info({ jobId, url, quality: effectiveQuality, outputPath }, "Downloading video for job (pre-publish)");
  let lastPct = 80;
  let lastWriteAt = 0;
  await downloadVideo(
    url,
    effectiveQuality,
    outputPath,
    (pct) => {
      const mapped = Math.min(89, 80 + Math.floor(pct * 0.09));
      const now = Date.now();
      if (mapped > lastPct && (now - lastWriteAt >= 1200 || mapped - lastPct >= 2)) {
        lastPct = mapped;
        lastWriteAt = now;
        void updateJob(jobId, { progress: mapped }).catch(() => {});
      }
    },
    null,
    signal,
    diskPlan.maxFilesizeMB
  );
  await updateJob(jobId, { videoPath: outputPath, progress: 89 });
  logger.info({ jobId, outputPath }, "Pre-publish download complete");
  return outputPath;
}

export async function startVideoProcessing(
  jobId: number,
  videoUrl: string,
  opts: ProcessingOptions = {}
): Promise<void> {
  const { skipDownload = false, existingRawPath, skipToContentStage = false } = opts;
  logger.info({ jobId, videoUrl, skipDownload, skipToContentStage }, "Starting video processing pipeline");

  const jobAbort = registerJobAbort(jobId);

  const [jobRow0] = await db.select().from(videoJobsTable).where(eq(videoJobsTable.id, jobId)).limit(1);
  let effectiveQuality = jobRow0?.quality ?? null;
  const jobCodec = jobRow0?.codec ?? null;

  // Any quality set = download the actual video file
  const isDownloadJob = !!effectiveQuality;
  const needsFFmpegPipeline = jobNeedsFfmpegPipeline(jobRow0 ?? {});

  let releaseSlot: (() => void) | null = null;
  try {
    if ((isDownloadJob || needsFFmpegPipeline) && !skipToContentStage) {
      await updateJob(jobId, { status: "pending", progress: 2, errorMessage: null });
      releaseSlot = await acquireProcessingSlot(jobId, jobAbort.signal);
    }

    // ── Stage 1: Fetch metadata ──────────────────────────────────────────────
    if (!skipToContentStage) await updateJob(jobId, { status: "downloading", progress: 5, errorMessage: null });

    const platform = detectPlatform(videoUrl);
    logger.info({ jobId, platform, isDownloadJob, needsFFmpegPipeline }, "Detected source platform");

    let meta = await fetchYtDlpMetadata(videoUrl);

    if (!meta.title && platform === "youtube") {
      meta = await fetchYouTubeOembedFallback(videoUrl);
    }

    const youtubeId = platform === "youtube" ? (meta.id || extractYouTubeId(videoUrl)) : null;
    const platformLabel =
      platform === "facebook" ? "Facebook Video" :
      platform === "youtube"  ? "YouTube Video" :
      "Video";

    const originalTitle = meta.title || platformLabel;
    const originalDescription = meta.description ?? null;

    await updateJob(jobId, {
      originalTitle,
      originalDescription,
      thumbnailUrl: meta.thumbnail || (youtubeId ? `https://img.youtube.com/vi/${youtubeId}/maxresdefault.jpg` : null),
      duration: meta.duration ? Math.round(meta.duration) : null,
      progress: 15,
    });

    // ── Stage 2: Download full video ─────────────────────────────────────────
    let processedVideoPath: string | null = null;

    if (skipToContentStage) {
      // Resumed from after FFmpeg — videoPath already set in DB, skip to Stage 4
      logger.info({ jobId }, "Skipping to content stage (FFmpeg/download already done)");
    } else if (isDownloadJob) {
      const storeDir = getVideoStoreDir();
      if (!existsSync(storeDir)) mkdirSync(storeDir, { recursive: true });

      let streamedDirectToCloud = false;
      if (!skipDownload && !needsFFmpegPipeline) {
        const [cloudCfg, gdriveOAuth] = await Promise.all([
          getCloudStorageConfig().catch(() => null),
          getGDriveOAuthTokens().catch(() => null),
        ]);
        if (
          cloudCfg &&
          cloudCfg.provider !== "none" &&
          isCloudStorageReady(cloudCfg, gdriveOAuth) &&
          cloudCfg.offloadAfterProcess
        ) {
          await updateJob(jobId, { status: "downloading", progress: 20 });
          logger.info(
            { jobId, provider: cloudCfg.provider, quality: effectiveQuality },
            "Attempting zero-disk direct cloud stream download (bypassing 2 GB local disk limit)"
          );
          let lastPipePct = 20;
          let lastPipeWriteAt = 0;
          const directRes = await streamVideoToCloudDirect({
            jobId,
            url: videoUrl,
            quality: effectiveQuality,
            codec: jobCodec,
            signal: jobAbort.signal,
            onProgress: (pct) => {
              const mapped = Math.min(74, 20 + Math.floor(pct * 0.54));
              const now = Date.now();
              if (mapped > lastPipePct && (now - lastPipeWriteAt >= 1200 || mapped - lastPipePct >= 2)) {
                lastPipePct = mapped;
                lastPipeWriteAt = now;
                void updateJob(jobId, { progress: mapped }).catch(() => {});
              }
            },
          });

          if (directRes.streamed) {
            streamedDirectToCloud = true;
            processedVideoPath = null;
            await updateJob(jobId, {
              videoPath: null,
              cloudStorageProvider: directRes.upload.provider,
              cloudStorageKey: directRes.upload.key,
              cloudStorageUrl: directRes.upload.url,
              progress: 76,
            });
            logger.info(
              {
                jobId,
                provider: directRes.upload.provider,
                key: directRes.upload.key,
                bytes: directRes.upload.bytes,
              },
              "Zero-disk direct cloud stream completed (0 MB local disk used)"
            );
          } else {
            logger.info({ jobId, reason: directRes.reason }, "Falling back to disk-guarded download");
          }
        }
      }

      if (!streamedDirectToCloud) {
        const reclaimRes = await reclaimTempSpaceIfNeeded(900, jobId);
        const availableMB = reclaimRes.availableMB ?? getDiskSpaceInfo(storeDir).availableMB;
        const estimatedSourceMB = estimateYtDlpSizeMB(meta, effectiveQuality);
        const diskPlan = planQualityForDiskSpace({
          requestedQuality: effectiveQuality,
          needsFfmpeg: needsFFmpegPipeline,
          availableMB,
          estimatedSourceMB,
        });

        if (diskPlan.downgradedFrom4K && diskPlan.effectiveQuality) {
          effectiveQuality = diskPlan.effectiveQuality;
          logger.warn(
            { jobId, availableMB, estimatedSourceMB, reason: diskPlan.reason },
            "Auto-downgraded 4K mission to 1080p to fit free temp storage"
          );
          await updateJob(jobId, { quality: effectiveQuality });
        }

        const rawPath = existingRawPath ?? path.join(storeDir, `job-${jobId}-raw.mp4`);

        if (skipDownload && existsSync(rawPath)) {
          logger.info({ jobId, rawPath }, "Skipping download — raw file already exists");
          await updateJob(jobId, { progress: 43 });
        } else {
          await updateJob(jobId, { status: "downloading", progress: 20 });
          logger.info(
            { jobId, quality: effectiveQuality, maxFilesizeMB: diskPlan.maxFilesizeMB, availableMB },
            "Starting full video download"
          );

          let lastDlProgress = 20;
          let lastDlWriteAt = 0;

          await downloadVideo(
            videoUrl,
            effectiveQuality!,
            rawPath,
            (pct) => {
              const progress = Math.min(42, 20 + Math.floor(pct * 0.22));
              const now = Date.now();
              if (progress > lastDlProgress && (now - lastDlWriteAt >= 1200 || progress - lastDlProgress >= 2)) {
                lastDlProgress = progress;
                lastDlWriteAt = now;
                void updateJob(jobId, { progress }).catch(() => {});
              }
            },
            jobCodec,
            jobAbort.signal,
            diskPlan.maxFilesizeMB
          );

          logger.info({ jobId }, "Download complete");
          await updateJob(jobId, { progress: 43 });
        }

        if (needsFFmpegPipeline) {
          // ── Stage 3: FFmpeg pipeline (4K / short-form transform) ─────────────
          await updateJob(jobId, { status: "processing", progress: 45 });
          logger.info({ jobId, quality: effectiveQuality }, "Starting FFmpeg pipeline");

          const outPath = path.join(storeDir, `job-${jobId}-processed.mp4`);
          const watermark = await getWatermarkText();
          const mediaInfo = await probeMediaInfo(rawPath);
          const durationSecs = meta.duration ?? mediaInfo.durationSecs;
          let lastFfProgress = 45;
          let lastFfWriteAt = 0;

          await processWithFFmpegPipeline(
            rawPath,
            outPath,
            watermark,
            effectiveQuality!,
            durationSecs,
            async (pct) => {
              // Map FFmpeg % (0–100) to overall progress range 45–72%
              const progress = Math.min(72, 45 + Math.floor(pct * 0.27));
              const now = Date.now();
              if (progress > lastFfProgress && (now - lastFfWriteAt >= 1200 || progress - lastFfProgress >= 2)) {
                lastFfProgress = progress;
                lastFfWriteAt = now;
                await updateJob(jobId, { progress }).catch(() => {});
              }
            },
            jobId,
            jobAbort.signal,
            mediaInfo.isPortrait,
            {
              aspectMode: jobRow0?.aspectMode ?? "source",
              clipStartSecs: jobRow0?.clipStartSecs ?? null,
              clipMaxSecs: jobRow0?.clipMaxSecs ?? null,
              audioNormalize: jobRow0?.audioNormalize ?? null,
              applyCopyrightSuite: jobRow0?.missionType === "4k",
            }
          );

          tryUnlink(rawPath);
          processedVideoPath = outPath;
          await updateJob(jobId, { videoPath: outPath, progress: 73 });
          logger.info({ jobId, outPath, quality: effectiveQuality }, "FFmpeg pipeline complete");
        } else {
          // 360p–1080p without short-form transforms: publish downloaded file directly
          processedVideoPath = rawPath;
          await updateJob(jobId, { videoPath: rawPath, progress: 73 });
          logger.info({ jobId, rawPath, quality: effectiveQuality }, "FFmpeg skipped — using raw download for publish");
        }

        if (processedVideoPath) {
          await updateJob(jobId, { progress: 76 });
          const offloaded = await offloadProcessedFileIfConfigured(
            jobId,
            processedVideoPath,
            jobAbort.signal
          );
          if (offloaded) {
            processedVideoPath = null;
          }
        }
      }

    } else {
      // Metadata-only normal job (no video download, no FFmpeg)
      await updateJob(jobId, { status: "generating", progress: 65 });
    }

    // Release heavy processing queue slot before AI metadata / upload stages so next queued job can start
    if (releaseSlot) {
      releaseSlot();
      releaseSlot = null;
    }

    // ── Stage 4: Populate content (AI Short-Form copy when Shorts/vertical targeted) ──
    const originalTags = Array.isArray(meta.tags) && meta.tags.length > 0
      ? meta.tags.slice(0, 30).join(", ")
      : null;

    const jobPlatforms = (jobRow0?.platforms ?? "youtube")
      .split(",")
      .map((p: string) => p.trim())
      .filter(Boolean);
    const strategy = resolveMetadataStrategy({
      metadataMode: (jobRow0 as { metadataMode?: string | null } | undefined)?.metadataMode,
      platforms: jobPlatforms,
      aspectMode: jobRow0?.aspectMode,
    });

    let finalTitle = originalTitle;
    let finalDescription = originalDescription;
    let finalTags = originalTags;
    let finalHashtags: string | null = null;

    if (strategy !== "original") {
      const copyStyle = strategy === "ai_short" ? "short" : "long";
      await updateJob(jobId, { status: "generating", progress: 82 });
      try {
        const aiCopy = await generateAiContent(
          originalTitle,
          originalDescription ?? undefined,
          undefined,
          originalTags ?? undefined,
          { copyStyle, platforms: jobPlatforms }
        );
        finalTitle = aiCopy.title || originalTitle;
        finalDescription = aiCopy.description || originalDescription;
        finalTags = aiCopy.tags || originalTags;
        finalHashtags = aiCopy.hashtags || null;
      } catch (aiErr) {
        logger.warn({ err: aiErr, jobId, copyStyle }, "AI metadata generation fell back to original metadata");
      }
    }

    await updateJob(jobId, {
      title: finalTitle,
      description: finalDescription,
      tags: finalTags,
      hashtags: finalHashtags,
      progress: 90,
    });

    // Generate thumbnail variants
    const variants = buildThumbnailVariants(platform, youtubeId, meta.thumbnail);
    for (let i = 0; i < variants.length; i++) {
      await db.insert(thumbnailsTable).values({
        jobId,
        variantIndex: i,
        imageUrl: variants[i].url,
        label: variants[i].label,
        isSelected: i === 0,
      });
    }

    // ── Stage 5: Ready ───────────────────────────────────────────────────────
    await updateJob(jobId, { status: "ready", progress: 100 });
    logger.info({ jobId, isDownloadJob, needsFFmpegPipeline }, "Video processing pipeline completed successfully");

    // Auto-publish if configured
    const [jobRow] = await db.select().from(videoJobsTable).where(eq(videoJobsTable.id, jobId)).limit(1);
    if (jobRow?.publishMode === "auto") {
      logger.info({ jobId }, "Auto-publish mode detected — starting publish pipeline");
      await runPublishPipeline(jobId, jobRow.platforms ?? "youtube");
    }

  } catch (err) {
    logger.error({ err, jobId }, "Video processing pipeline failed");
    cleanupJobArtifacts(jobId);
    await updateJob(jobId, {
      status: "failed",
      errorMessage: err instanceof Error ? err.message : "Processing failed",
    });
  } finally {
    if (releaseSlot) releaseSlot();
    clearJobAbort(jobId, jobAbort);
  }
}

export async function resumeStuckJobs(): Promise<void> {
  const stuckJobs = await db
    .select()
    .from(videoJobsTable)
    .where(inArray(videoJobsTable.status, ["pending", "downloading", "processing", "publishing"]));

  if (stuckJobs.length === 0) {
    logger.info("No stuck jobs to resume");
    return;
  }

  logger.info({ count: stuckJobs.length }, "Resuming stuck jobs after server restart");

  for (const job of stuckJobs) {
    const jobId = job.id;

    if (job.status === "publishing") {
      logger.warn({ jobId }, "Job was interrupted mid-publish on restart — restoring to approved state");
      await updateJob(jobId, {
        status: "approved",
        progress: 73,
        errorMessage: "[PUBLISH_INTERRUPTED] Publishing was interrupted by a server restart. Click Publish Now to try again.",
      });
      continue;
    }

    const videoUrl = job.youtubeUrl ?? "";
    if (!videoUrl) {
      logger.warn({ jobId }, "Stuck job has no URL — marking failed");
      await updateJob(jobId, { status: "failed", errorMessage: "No video URL — resubmit the job" });
      continue;
    }

    const storeDir = getVideoStoreDir();
    const rawPath       = path.join(storeDir, `job-${jobId}-raw.mp4`);
    const processedPath = path.join(storeDir, `job-${jobId}-processed.mp4`);
    const needsFFmpeg   = jobNeedsFfmpegPipeline(job);

    // ── Case 1: FFmpeg is still alive (survived server restart) ──────────────
    const pidFile = pidFilePath(jobId);
    if (needsFFmpeg && existsSync(pidFile)) {
      const pid = parseInt(readFileSync(pidFile, "utf8").trim(), 10);
      if (!isNaN(pid) && isPidAlive(pid)) {
        logger.info({ jobId, pid }, "FFmpeg still running — waiting for it to finish");
        // Run in background so startup doesn't block
        (async () => {
          try {
            await updateJob(jobId, { status: "processing" });
            await waitForDetachedFFmpeg(jobId, pid, processedPath, job.duration ?? null, async (pct) => {
              await updateJob(jobId, { progress: 45 + Math.floor(pct * 0.27) });
            });
            tryUnlink(rawPath);
            await updateJob(jobId, { videoPath: processedPath, progress: 73 });
            await offloadProcessedFileIfConfigured(jobId, processedPath);
            // Continue with content generation + thumbnails
            await startVideoProcessing(jobId, videoUrl, { skipToContentStage: true });
          } catch (err) {
            logger.error({ err, jobId }, "Resume (FFmpeg alive) failed");
            await updateJob(jobId, { status: "failed", errorMessage: err instanceof Error ? err.message : "Resume failed" });
          }
        })().catch(() => {});
        continue;
      }
    }

    // ── Case 2: Processed file already exists and is complete ────────────────
    if (needsFFmpeg && existsSync(processedPath) && statSync(processedPath).size > 100_000) {
      logger.info({ jobId, processedPath }, "Processed file exists — resuming from content stage");
      await updateJob(jobId, { videoPath: processedPath });
      await offloadProcessedFileIfConfigured(jobId, processedPath);
      startVideoProcessing(jobId, videoUrl, { skipToContentStage: true }).catch((err) =>
        logger.error({ err, jobId }, "Resume (processed exists) failed")
      );
      continue;
    }

    // ── Case 3: Raw file exists — skip download, re-run FFmpeg ───────────────
    if (!!job.quality && existsSync(rawPath) && statSync(rawPath).size > 100_000) {
      logger.info({ jobId, rawPath }, "Raw file exists — resuming from FFmpeg stage");
      startVideoProcessing(jobId, videoUrl, { skipDownload: true, existingRawPath: rawPath }).catch((err) =>
        logger.error({ err, jobId }, "Resume (raw exists) failed")
      );
      continue;
    }

    // ── Case 4: Full restart ──────────────────────────────────────────────────
    logger.info({ jobId }, "No recoverable files — restarting full pipeline");
    startVideoProcessing(jobId, videoUrl).catch((err) =>
      logger.error({ err, jobId }, "Resume (full restart) failed")
    );
  }
}
