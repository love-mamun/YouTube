import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLiveFfmpegArgs,
  canTransitionLiveState,
  extractYouTubeApiError,
  isInsufficientScopeError,
  maskBroadcastRecord,
  maskStreamKey,
  sanitizeRtmpSecrets,
  validateLiveExternalUrl,
} from "./youtube-live";
import type { LiveBroadcast } from "@workspace/db";

test("maskStreamKey hides stream secret while keeping short tail suffix", () => {
  assert.equal(maskStreamKey(null), null);
  assert.equal(maskStreamKey("  "), null);
  assert.equal(maskStreamKey("abc12"), "••••••••");
  assert.equal(maskStreamKey("abcd-1234-efgh-9876"), "••••-••••-9876");
});

test("validateLiveExternalUrl accepts public HTTP(S) URLs and rejects loopback/private/cred URLs", () => {
  const okHttps = validateLiveExternalUrl("https://cdn.example.com/live/source.mp4");
  assert.equal(okHttps.ok, true);

  const okHttp = validateLiveExternalUrl("http://media.example.org:8080/feed.m3u8");
  assert.equal(okHttp.ok, true);

  assert.equal(validateLiveExternalUrl("http://127.0.0.1:3000/video.mp4").ok, false);
  assert.equal(validateLiveExternalUrl("https://localhost/stream.mp4").ok, false);
  assert.equal(validateLiveExternalUrl("http://192.168.1.10/live.mp4").ok, false);
  assert.equal(validateLiveExternalUrl("http://169.254.169.254/latest/meta-data").ok, false);
  assert.equal(validateLiveExternalUrl("https://user:pass@cdn.example.com/v.mp4").ok, false);
  assert.equal(validateLiveExternalUrl("rtmp://a.rtmp.youtube.com/live2/key").ok, false);
});

test("buildLiveFfmpegArgs produces copy and low-RAM single-thread transcode FLV RTMP commands", () => {
  const copyArgs = buildLiveFfmpegArgs({
    input: "https://cdn.example.com/video.mp4",
    rtmpDestination: "rtmp://a.rtmp.youtube.com/live2/secret-key",
    ffmpegMode: "copy",
    loopStream: true,
    isPipeInput: false,
  });
  assert.ok(copyArgs.includes("-re"));
  assert.ok(copyArgs.includes("-stream_loop"));
  assert.ok(copyArgs.includes("copy"));
  assert.equal(copyArgs.slice(-3).join(" "), "-f flv rtmp://a.rtmp.youtube.com/live2/secret-key");

  const transcodePipeArgs = buildLiveFfmpegArgs({
    input: "pipe:0",
    rtmpDestination: "rtmp://a.rtmp.youtube.com/live2/secret-key",
    ffmpegMode: "transcode",
    loopStream: true,
    isPipeInput: true,
  });
  assert.equal(transcodePipeArgs.includes("-stream_loop"), false);
  assert.ok(transcodePipeArgs.includes("libx264"));
  assert.ok(transcodePipeArgs.includes("-threads"));
  assert.ok(transcodePipeArgs.includes("1"));
  assert.ok(transcodePipeArgs.includes("ultrafast"));
});

test("isInsufficientScopeError and extractYouTubeApiError flag reconnect vs live not enabled", () => {
  const scopeErr = {
    response: {
      status: 403,
      data: {
        error: {
          message: "Insufficient Permission",
          errors: [{ reason: "insufficientPermissions" }],
        },
      },
    },
  };
  assert.equal(isInsufficientScopeError(scopeErr), true);
  const mappedScope = extractYouTubeApiError(scopeErr);
  assert.equal(mappedScope.needsReconnect, true);
  assert.equal(mappedScope.liveNotEnabled, false);

  const notEnabledErr = {
    response: {
      status: 403,
      data: {
        error: {
          message: "The user is not enabled for live streaming.",
          errors: [{ reason: "liveStreamingNotEnabled" }],
        },
      },
    },
  };
  assert.equal(isInsufficientScopeError(notEnabledErr), false);
  const mappedNotEnabled = extractYouTubeApiError(notEnabledErr);
  assert.equal(mappedNotEnabled.needsReconnect, false);
  assert.equal(mappedNotEnabled.liveNotEnabled, true);
});

test("canTransitionLiveState enforces valid YouTube broadcast lifecycle transitions", () => {
  assert.equal(canTransitionLiveState("ready", "testing").ok, true);
  assert.equal(canTransitionLiveState("ready", "live").ok, true);
  assert.equal(canTransitionLiveState("testing", "live").ok, true);
  assert.equal(canTransitionLiveState("live", "complete").ok, true);
  assert.equal(canTransitionLiveState("live", "testing").ok, false);
  assert.equal(canTransitionLiveState("complete", "live").ok, false);
});

test("maskBroadcastRecord strips raw streamKey and sanitizeRtmpSecrets scrubs keys from logs", () => {
  const row: LiveBroadcast = {
    id: 7,
    channelId: 1,
    youtubeBroadcastId: "yt_bc_123",
    youtubeStreamId: "yt_st_456",
    title: "Evening Ambient Stream",
    description: null,
    privacyStatus: "unlisted",
    latencyPreference: "normal",
    enableDvr: true,
    madeForKids: false,
    scheduledStartAt: null,
    rtmpUrl: "rtmp://a.rtmp.youtube.com/live2",
    streamKey: "my-super-secret-stream-key-9988",
    sourceMode: "external",
    sourceJobId: null,
    sourceUrl: null,
    loopStream: false,
    ffmpegMode: "copy",
    status: "ready",
    feederStatus: "idle",
    startedAt: null,
    endedAt: null,
    errorMessage: null,
    createdAt: new Date("2026-11-30T00:00:00Z"),
    updatedAt: new Date("2026-11-30T00:00:00Z"),
  };

  const masked = maskBroadcastRecord(row);
  assert.equal("streamKey" in masked, false);
  assert.equal(masked.maskedStreamKey, "••••-••••-9988");
  assert.equal(masked.hasStreamKey, true);
  assert.equal(masked.watchUrl, "https://www.youtube.com/watch?v=yt_bc_123");

  const scrubbed = sanitizeRtmpSecrets(
    "Failed opening rtmp://a.rtmp.youtube.com/live2/my-super-secret-stream-key-9988",
    row.streamKey
  );
  assert.equal(scrubbed.includes("my-super-secret-stream-key-9988"), false);
  assert.match(scrubbed, /••••/);
});
