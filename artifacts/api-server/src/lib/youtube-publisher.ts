import { createOAuth2Client, createYouTubeClient } from "./google-clients";
import { eq, and } from "drizzle-orm";
import { db, apiTokensTable, publishLogsTable, videoJobsTable, thumbnailsTable, channelsTable } from "@workspace/db";
import { logger } from "./logger";
import { downloadVideoWithResilience } from "./ytdlp-downloader";
import { getVideoStoreDir } from "./ytdlp-config";
import { getConfig } from "./app-config";
import { spawn, execFile } from "child_process";
import { promisify } from "util";
import { existsSync, statSync, createReadStream } from "fs";
import { unlink } from "fs/promises";
import * as path from "path";
import { Readable } from "stream";

import { getLowRamFfmpegOptions } from "./resource-guard";
import {
  downloadCloudVideoToTempFile,
  openCloudVideoReadableStream,
} from "./cloud-storage";

const execFileAsync = promisify(execFile);
/** Crop a horizontal video to 9:16 vertical for YouTube Shorts (1080×1920). */
function createShortsVersionLocal(
  inputPath: string,
  outputPath: string,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new Error("[CANCELLED] Stopped by user"));
  }
  const ffTuning = getLowRamFfmpegOptions();
  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", [
      "-y",
      "-fflags", "+nobuffer",
      "-i", inputPath,
      "-vf", `crop=ih*9/16:ih:(iw-ih*9/16)/2:0,scale=1080:1920:flags=${ffTuning.scaleFlags}`,
      "-c:v", "libx264",
      "-maxrate", "6M",
      "-bufsize", "6M",
      "-preset", ffTuning.preset,
      ...ffTuning.threadsArgs,
      "-x264-params", ffTuning.x264Params,
      "-crf", ffTuning.lowRam ? "21" : "20",
      "-max_muxing_queue_size", ffTuning.maxMuxingQueueSize,
      "-c:a", "aac", "-b:a", "192k",
      outputPath,
    ], { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      try { proc.kill("SIGKILL"); } catch { /* noop */ }
      reject(new Error("[CANCELLED] Stopped by user"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    proc.stderr?.on("data", (c: Buffer) => {
      stderr = (stderr + c.toString()).slice(-8_192);
    });
    proc.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (settled) return;
      settled = true;
      if (code === 0) resolve();
      else reject(new Error(`Shorts crop failed (code ${code}): ${stderr.slice(-300)}`));
    });
    proc.on("error", (err) => {
      signal?.removeEventListener("abort", onAbort);
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

export async function getYouTubeOAuth2Client(channelId?: number | null) {
  let token;

  if (channelId) {
    // Enforce YouTube platform — never pick a non-YouTube channel by ID
    const [ch] = await db
      .select()
      .from(channelsTable)
      .where(and(
        eq(channelsTable.id, channelId),
        eq(channelsTable.platform, "youtube"),
        eq(channelsTable.isActive, true),
      ))
      .limit(1);
    if (ch?.tokenId) {
      [token] = await db
        .select()
        .from(apiTokensTable)
        .where(and(
          eq(apiTokensTable.id, ch.tokenId),
          eq(apiTokensTable.platform, "youtube"),
          eq(apiTokensTable.isActive, true),
        ))
        .limit(1);
    }
  }

  if (!token) {
    const [defaultCh] = await db
      .select()
      .from(channelsTable)
      .where(and(eq(channelsTable.platform, "youtube"), eq(channelsTable.isActive, true), eq(channelsTable.isDefault, true)))
      .limit(1);

    if (defaultCh?.tokenId) {
      [token] = await db
        .select()
        .from(apiTokensTable)
        .where(and(eq(apiTokensTable.id, defaultCh.tokenId), eq(apiTokensTable.isActive, true)))
        .limit(1);
    }

    if (!token) {
      [token] = await db
        .select()
        .from(apiTokensTable)
        .where(and(eq(apiTokensTable.platform, "youtube"), eq(apiTokensTable.isActive, true)))
        .limit(1);
    }
  }

  if (!token) throw new Error("No active YouTube token — connect your channel in Settings first");

  const clientId = await getConfig("YOUTUBE_CLIENT_ID");
  const clientSecret = await getConfig("YOUTUBE_CLIENT_SECRET");

  if (!clientId || !clientSecret) {
    throw new Error("YouTube Client ID and Secret are not configured — add them in Settings.");
  }

  const oauth2Client = createOAuth2Client(clientId, clientSecret);
  oauth2Client.setCredentials({
    access_token: token.accessToken,
    refresh_token: token.refreshToken ?? undefined,
  });

  oauth2Client.on("tokens", async (tokens) => {
    if (tokens.access_token) {
      await db
        .update(apiTokensTable)
        .set({ accessToken: tokens.access_token })
        .where(eq(apiTokensTable.id, token.id));
    }
  });

  return oauth2Client;
}

async function getYouTubeClient(channelId?: number | null) {
  let token;

  if (channelId) {
    // Enforce YouTube platform — never pick a non-YouTube channel by ID
    const [ch] = await db
      .select()
      .from(channelsTable)
      .where(and(
        eq(channelsTable.id, channelId),
        eq(channelsTable.platform, "youtube"),
        eq(channelsTable.isActive, true),
      ))
      .limit(1);
    if (ch?.tokenId) {
      [token] = await db
        .select()
        .from(apiTokensTable)
        .where(and(
          eq(apiTokensTable.id, ch.tokenId),
          eq(apiTokensTable.platform, "youtube"),
          eq(apiTokensTable.isActive, true),
        ))
        .limit(1);
    }
  }

  if (!token) {
    // Fall back to default channel's token, then any active YouTube token
    const [defaultCh] = await db
      .select()
      .from(channelsTable)
      .where(and(eq(channelsTable.platform, "youtube"), eq(channelsTable.isActive, true), eq(channelsTable.isDefault, true)))
      .limit(1);

    if (defaultCh?.tokenId) {
      [token] = await db
        .select()
        .from(apiTokensTable)
        .where(and(eq(apiTokensTable.id, defaultCh.tokenId), eq(apiTokensTable.isActive, true)))
        .limit(1);
    }

    if (!token) {
      [token] = await db
        .select()
        .from(apiTokensTable)
        .where(and(eq(apiTokensTable.platform, "youtube"), eq(apiTokensTable.isActive, true)))
        .limit(1);
    }
  }

  if (!token) throw new Error("No active YouTube token — connect your channel in Settings first");

  const clientId = await getConfig("YOUTUBE_CLIENT_ID");
  const clientSecret = await getConfig("YOUTUBE_CLIENT_SECRET");

  if (!clientId || !clientSecret) {
    throw new Error("YouTube Client ID and Secret are not configured — add them in Settings.");
  }

  const oauth2Client = createOAuth2Client(clientId, clientSecret);

  oauth2Client.setCredentials({
    access_token: token.accessToken,
    refresh_token: token.refreshToken ?? undefined,
  });

  oauth2Client.on("tokens", async (tokens) => {
    if (tokens.access_token) {
      await db
        .update(apiTokensTable)
        .set({ accessToken: tokens.access_token })
        .where(eq(apiTokensTable.id, token.id));
      logger.info({ tokenId: token.id }, "YouTube access token refreshed");
    }
  });

  return createYouTubeClient(oauth2Client);
}

async function updateJobProgressThrottled(
  jobId: number,
  progress: number,
  state: { lastPct: number; lastAt: number }
) {
  const clamped = Math.max(0, Math.min(99, Math.round(progress)));
  const now = Date.now();
  if (clamped <= state.lastPct && now - state.lastAt < 4000) return;
  if (clamped === state.lastPct) return;
  if (now - state.lastAt < 1200 && clamped - state.lastPct < 3) return;
  state.lastPct = clamped;
  state.lastAt = now;
  await db
    .update(videoJobsTable)
    .set({ progress: clamped })
    .where(eq(videoJobsTable.id, jobId))
    .catch(() => {});
}

async function downloadVideoWithYtDlp(
  videoUrl: string,
  quality?: string | null,
  opts?: { jobId?: number; signal?: AbortSignal }
): Promise<string> {
  const storeDir = getVideoStoreDir();
  const outputPath = path.join(storeDir, `pub-${opts?.jobId ?? "tmp"}-${Date.now()}.mp4`);
  const progressState = { lastPct: 80, lastAt: 0 };

  logger.info({ jobId: opts?.jobId, videoUrl, quality }, "Downloading video via shared resilient yt-dlp pipeline for publish");

  await downloadVideoWithResilience({
    url: videoUrl,
    quality: quality ?? null,
    outputPath,
    jobTag: opts?.jobId ? `pub-${opts.jobId}` : "pub",
    signal: opts?.signal,
    onProgress: opts?.jobId
      ? (pct) => {
          const mapped = 80 + (pct / 100) * 9; // 80 -> 89%
          void updateJobProgressThrottled(opts.jobId!, mapped, progressState);
        }
      : undefined,
  });

  if (existsSync(outputPath)) return outputPath;

  throw new Error("Downloaded file not found after yt-dlp");
}

export interface PublishYouTubeOptions {
  isShorts?: boolean;
  channelId?: number | null;
  signal?: AbortSignal;
}

export async function publishToYouTube(
  jobId: number,
  options: PublishYouTubeOptions = {}
): Promise<{ videoId: string; url: string }> {
  const [job] = await db
    .select()
    .from(videoJobsTable)
    .where(eq(videoJobsTable.id, jobId));

  if (!job) throw new Error("Job not found");
  if (!job.youtubeUrl) throw new Error("No source video URL on job");

  const yt = await getYouTubeClient(options.channelId);

  let localPath: string | null = null;
  let downloadedTempPath: string | null = null;
  let cloudTempPath: string | null = null;
  let cloudStream: Readable | null = null;
  let cloudStreamBytes: number | null = null;
  let usedExistingFile = false;
  // Declared here (outside try) so the finally block can reference it safely.
  let shortsPath: string | null = null;
  try {
    // Priority 1: Use local file already staged on disk
    if (job.videoPath && existsSync(job.videoPath)) {
      localPath = job.videoPath;
      usedExistingFile = true;
      logger.info({ jobId, localPath, quality: job.quality }, "Using existing local video file for upload");
    } else if (job.cloudStorageProvider && job.cloudStorageKey) {
      // Priority 2: Video offloaded to Cloudflare R2 / S3 / Google Drive
      const needsLocalCrop = Boolean(options.isShorts && job.missionType === "4k");
      try {
        if (needsLocalCrop) {
          const storeDir = getVideoStoreDir();
          const dest = path.join(storeDir, `pub-cloud-${jobId}-${Date.now()}.mp4`);
          logger.info(
            { jobId, provider: job.cloudStorageProvider, key: job.cloudStorageKey },
            "Pulling cloud video to temp file for 4K Shorts crop"
          );
          await downloadCloudVideoToTempFile(
            job.cloudStorageProvider,
            job.cloudStorageKey,
            dest,
            options.signal
          );
          localPath = dest;
          cloudTempPath = dest;
        } else {
          logger.info(
            { jobId, provider: job.cloudStorageProvider, key: job.cloudStorageKey },
            "Streaming video directly from cloud storage to YouTube (0 MB local disk)"
          );
          const opened = await openCloudVideoReadableStream(
            job.cloudStorageProvider,
            job.cloudStorageKey,
            options.signal
          );
          cloudStream = opened.stream;
          cloudStreamBytes = opened.contentLength;
        }
      } catch (cloudErr) {
        logger.warn(
          { err: cloudErr, jobId, provider: job.cloudStorageProvider },
          "Cloud storage read failed — falling back to yt-dlp re-download"
        );
        cloudStream?.destroy();
        cloudStream = null;
      }
    }

    if (!localPath && !cloudStream) {
      if (job.videoPath) {
        logger.warn({ jobId, videoPath: job.videoPath }, "Stored video file missing — falling back to re-download");
      }
      localPath = await downloadVideoWithYtDlp(job.youtubeUrl, job.quality, {
        jobId,
        signal: options.signal,
      });
      downloadedTempPath = localPath;
    }

    // ── Shorts: auto-crop horizontal video to 9:16 vertical (4K Studio only) ──
    // Normal downloads skip FFmpeg completely and upload the downloaded file as-is.
    if (options.isShorts && localPath && job.missionType === "4k") {
      try {
        const { stdout: probeOut } = await execFileAsync(
          "ffprobe",
          ["-v", "quiet", "-print_format", "json", "-show_streams", localPath],
          { timeout: 15_000 }
        ).catch(() => ({ stdout: "{}", stderr: "" }));
        const probeData = JSON.parse(probeOut) as { streams?: Array<{ codec_type: string; width?: number; height?: number }> };
        const vStream = probeData.streams?.find((s) => s.codec_type === "video");
        const vidW = Number(vStream?.width ?? 0);
        const vidH = Number(vStream?.height ?? 0);

        if (vidW > 0 && vidH > 0 && vidW > vidH) {
          shortsPath = localPath.replace(/\.mp4$/i, "") + "_shorts.mp4";
          logger.info({ jobId, vidW, vidH, shortsPath }, "Horizontal video detected — creating Shorts vertical crop");
          await createShortsVersionLocal(localPath, shortsPath, options.signal);
          // Switch to vertical version for upload; original is preserved (it belongs to the job)
          localPath = shortsPath;
        }
      } catch (err) {
        logger.warn({ err, jobId }, "Shorts crop failed — uploading original file as-is");
      }
    }

    logger.info(
      { jobId, localPath, cloudStream: Boolean(cloudStream), isShorts: options.isShorts, usedExistingFile },
      "Video ready, starting YouTube upload"
    );

    const tagsArr = (job.tags ?? "")
      .split(",")
      .map((t: string) => t.trim())
      .filter(Boolean)
      .slice(0, 30);

    // Sanitize title: strip YouTube-invalid chars, use Unicode-safe truncation.
    // For Shorts the suffix " #Shorts" (8 chars) is appended so base must fit
    // within 100 - 8 = 92 chars; regular videos get the full 100.
    const sanitizeTitle = (raw: string, maxChars: number): string => {
      const cleaned = Array.from(
        raw
          .replace(/[<>]/g, "")
          .replace(/[\x00-\x1F]/g, "")
          .trim()
      )
        .slice(0, maxChars)
        .join("")
        .trim();
      return cleaned || "Untitled Video";
    };

    const rawTitle = job.title ?? job.originalTitle ?? "Untitled Video";
    const titleBase = sanitizeTitle(rawTitle, options.isShorts ? 92 : 100);
    const title = options.isShorts ? `${titleBase} #Shorts` : titleBase;

    // Build description: main body + hashtags (clickable in YouTube) + #Shorts tag
    const shortsTag = options.isShorts ? "\n\n#Shorts" : "";
    const hashtagsBlock = job.hashtags ? `\n\n${job.hashtags}` : "";
    const fullDescription = [
      job.description ?? "",
      hashtagsBlock,
      job.tags ? `\n\nTags: ${job.tags}` : "",
      shortsTag,
    ]
      .join("")
      .slice(0, 5000);

    if (options.isShorts && !tagsArr.includes("Shorts")) {
      tagsArr.push("Shorts");
    }

    const totalBytes = Math.max(
      1,
      localPath ? statSync(localPath).size : (cloudStreamBytes ?? 1)
    );
    let uploadedBytes = 0;
    const uploadProgState = { lastPct: 90, lastAt: 0 };
    await updateJobProgressThrottled(jobId, 90, { lastPct: 0, lastAt: 0 });

    const uploadAbort = new AbortController();
    let lastByteAt = Date.now();
    let stalledOut = false;

    const onParentAbort = () => uploadAbort.abort(new Error("Stopped by user"));
    if (options.signal?.aborted) {
      throw new Error("[CANCELLED] Stopped by user");
    }
    options.signal?.addEventListener("abort", onParentAbort, { once: true });

    const uploadWatchdog = setInterval(() => {
      const limitMs = uploadedBytes >= totalBytes ? 300_000 : 180_000;
      if (Date.now() - lastByteAt >= limitMs) {
        stalledOut = true;
        uploadAbort.abort(new Error("YouTube upload stalled with no progress"));
      }
    }, 5_000);

    // IMPORTANT: Do NOT attach mediaStream.on("data", ...) here! Attaching a data
    // listener switches ReadStream to flowing mode and drains the file before
    // yt.videos.insert finishes OAuth/resumable setup. Use googleapis onUploadProgress.
    const mediaStream = localPath ? createReadStream(localPath) : cloudStream!;

    let response;
    try {
      const insertOpts = {
        signal: uploadAbort.signal,
        onUploadProgress: (evt: { bytesRead?: number }) => {
          lastByteAt = Date.now();
          if (typeof evt?.bytesRead === "number") {
            uploadedBytes = evt.bytesRead;
            const pct =
              totalBytes > 1
                ? Math.min(100, (uploadedBytes / totalBytes) * 100)
                : 50;
            void updateJobProgressThrottled(jobId, 90 + (pct / 100) * 9, uploadProgState);
          }
        },
      };

      response = await yt.videos.insert(
        {
          part: ["snippet", "status"],
          requestBody: {
            snippet: {
              title,
              description: fullDescription,
              tags: tagsArr,
              categoryId: "22",
              defaultLanguage: "en",
            },
            status: {
              privacyStatus: "public",
              selfDeclaredMadeForKids: false,
            },
          },
          media: {
            mimeType: "video/mp4",
            body: mediaStream,
          },
        },
        insertOpts
      );
    } catch (uploadErr) {
      mediaStream.destroy();
      if (options.signal?.aborted) {
        throw new Error("[CANCELLED] Stopped by user");
      }
      if (stalledOut) {
        throw new Error("[UPLOAD_TIMEOUT] YouTube upload stalled (no progress for 3 minutes). Click Publish Now to retry.");
      }
      throw uploadErr;
    } finally {
      clearInterval(uploadWatchdog);
      options.signal?.removeEventListener("abort", onParentAbort);
    }

    const videoId = response.data.id!;
    const videoUrl = options.isShorts
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`;

    logger.info({ jobId, videoId, videoUrl, isShorts: options.isShorts }, "YouTube upload complete");

    // ── Thumbnail upload ─────────────────────────────────────────────────────
    // Resolve the selected thumbnail URL: try selectedThumbnailId first,
    // then the isSelected row, then fallback to job.thumbnailUrl.
    let thumbUrl: string | null = null;
    try {
      if (job.selectedThumbnailId) {
        const [byId] = await db
          .select()
          .from(thumbnailsTable)
          .where(eq(thumbnailsTable.id, job.selectedThumbnailId))
          .limit(1);
        thumbUrl = byId?.imageUrl ?? null;
      }
      if (!thumbUrl) {
        const [selected] = await db
          .select()
          .from(thumbnailsTable)
          .where(and(eq(thumbnailsTable.jobId, job.id), eq(thumbnailsTable.isSelected, true)))
          .limit(1);
        thumbUrl = selected?.imageUrl ?? job.thumbnailUrl ?? null;
      }

      if (thumbUrl) {
        logger.info({ jobId, videoId, thumbUrl }, "Fetching thumbnail image for upload");
        const imgResp = await fetch(thumbUrl, {
          headers: { "User-Agent": "Mozilla/5.0 (compatible; N3XUS/1.0)" },
        });
        if (!imgResp.ok) {
          logger.warn({ jobId, videoId, thumbUrl, status: imgResp.status }, "Thumbnail fetch failed — skipping");
        } else {
          // Buffer the full image before upload — avoids stream-consumption
          // issues with the googleapis resumable upload client.
          const imgBuffer = Buffer.from(await imgResp.arrayBuffer());
          const mimeType = imgResp.headers.get("content-type") || "image/jpeg";
          logger.info({ jobId, videoId, bytes: imgBuffer.byteLength, mimeType }, "Uploading thumbnail to YouTube");
          const thumbResult = await yt.thumbnails.set({
            videoId,
            media: {
              mimeType,
              body: Readable.from(imgBuffer),
            },
          });
          logger.info({ jobId, videoId, thumbResult: thumbResult.status }, "Thumbnail uploaded successfully");
        }
      } else {
        logger.warn({ jobId, videoId }, "No thumbnail URL found — skipping thumbnail upload");
      }
    } catch (thumbErr) {
      // Non-fatal: thumbnail upload fails if channel is unverified or image errors.
      // The video is already live; we just log the issue.
      logger.warn({ thumbErr, jobId, videoId }, "Thumbnail upload failed (non-fatal) — channel may need YouTube verification");
    }

    return { videoId, url: videoUrl };
  } finally {
    // Clean up temp Shorts vertical crop (never the original job file)
    if (shortsPath && existsSync(shortsPath)) {
      await unlink(shortsPath).catch(() => {});
    }
    if (cloudTempPath && existsSync(cloudTempPath)) {
      await unlink(cloudTempPath).catch(() => {});
    }
    // Clean up any temporary publish-time download (including when Shorts cropped it)
    const tempToDelete = downloadedTempPath || (!usedExistingFile && localPath !== shortsPath && localPath !== cloudTempPath ? localPath : null);
    if (tempToDelete && existsSync(tempToDelete)) {
      await unlink(tempToDelete).catch(() => {});
    }
  }
}

export async function updatePublishLog(
  jobId: number,
  platform: string,
  status: "success" | "failed",
  url?: string,
  error?: string
) {
  await db
    .update(publishLogsTable)
    .set({
      status,
      platformUrl: url ?? null,
      errorMessage: error ?? null,
    })
    .where(and(eq(publishLogsTable.jobId, jobId), eq(publishLogsTable.platform, platform)));
}
