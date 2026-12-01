import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLiveFfmpegArgs,
  buildPlaylistBroadcasterArgs,
  buildPlaylistTrackMpegTsArgs,
  buildThumbnailCaptureArgs,
  canTransitionLiveState,
  extractYouTubeApiError,
  isDirectMediaStreamUrl,
  isInsufficientScopeError,
  maskBroadcastRecord,
  maskStreamKey,
  normalizeLivePlaylistItems,
  parsePlaylistItemsJson,
  sanitizeRtmpSecrets,
  selectAutoResumeBroadcastCandidate,
  selectFlvSafeEncoding,
  validateLiveExternalUrl,
} from "./youtube-live";
import {
  buildAmbientAudioFilter,
  buildWorldClockFfmpegArgs,
  computePomodoroState,
  formatWorldClockLines,
  isDirectAudioStreamUrl,
  isValidIanaTimeZone,
  normalizePomodoroConfig,
  normalizeWorldClockConfig,
  wrapStudyQuoteLines,
} from "./world-clock-live";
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
    autoThumbnail: false,
    thumbnailOffsetSecs: 10,
    thumbnailStatus: "none",
    thumbnailDataUrl: null,
    playlistItemsJson: null,
    worldClockConfigJson: null,
    autoResume: false,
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

test("isDirectMediaStreamUrl distinguishes direct media files/RTMP from platform webpage links", () => {
  assert.equal(isDirectMediaStreamUrl("https://cdn.example.com/live/video.mp4?token=1"), true);
  assert.equal(isDirectMediaStreamUrl("https://stream.example.org/hls/master.m3u8"), true);
  assert.equal(isDirectMediaStreamUrl("rtmp://live.example.com/app/key"), true);

  assert.equal(isDirectMediaStreamUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), false);
  assert.equal(isDirectMediaStreamUrl("https://youtu.be/dQw4w9WgXcQ"), false);
  assert.equal(isDirectMediaStreamUrl("https://www.facebook.com/watch/?v=123456"), false);
  assert.equal(isDirectMediaStreamUrl("https://cdn.example.com/watch/12345"), false);
});

test("selectFlvSafeEncoding picks copy, hybrid audio transcode, full transcode, or silent AAC cleanly", () => {
  assert.deepEqual(
    selectFlvSafeEncoding({
      requestedMode: "copy",
      videoCodec: "h264",
      audioCodec: "aac",
      audioSampleRate: 44100,
      hasAudio: true,
    }),
    { videoAction: "copy", audioAction: "copy", reason: null }
  );

  const opusFix = selectFlvSafeEncoding({
    requestedMode: "copy",
    videoCodec: "avc1",
    audioCodec: "opus",
    audioSampleRate: 48000,
    hasAudio: true,
  });
  assert.equal(opusFix.videoAction, "copy");
  assert.equal(opusFix.audioAction, "transcode");
  assert.ok(opusFix.reason);

  const rateFix = selectFlvSafeEncoding({
    requestedMode: "copy",
    videoCodec: "h264",
    audioCodec: "aac",
    audioSampleRate: 48000,
    hasAudio: true,
  });
  assert.equal(rateFix.videoAction, "copy");
  assert.equal(rateFix.audioAction, "transcode");

  const vp9Fix = selectFlvSafeEncoding({
    requestedMode: "copy",
    videoCodec: "vp9",
    audioCodec: "opus",
    audioSampleRate: 48000,
    hasAudio: true,
  });
  assert.equal(vp9Fix.videoAction, "transcode");
  assert.equal(vp9Fix.audioAction, "transcode");

  const silentCopy = selectFlvSafeEncoding({
    requestedMode: "copy",
    videoCodec: "h264",
    audioCodec: null,
    hasAudio: false,
  });
  assert.equal(silentCopy.videoAction, "copy");
  assert.equal(silentCopy.audioAction, "silent");
});

test("buildLiveFfmpegArgs handles dual audio tracks, hybrid AAC 44.1kHz, proxy/reconnect, and silent anullsrc", () => {
  const dualArgs = buildLiveFfmpegArgs({
    input: "https://video.example.com/v.mp4",
    audioInput: "https://audio.example.com/a.m4a",
    rtmpDestination: "rtmp://a.rtmp.youtube.com/live2/secret-key",
    ffmpegMode: "copy",
    loopStream: true,
    videoAction: "copy",
    audioAction: "transcode",
    inputHeaders: "User-Agent: Test\r\n",
    audioHeaders: "User-Agent: Test\r\n",
    httpProxy: "http://proxy.example.com:8080",
    reconnectHttp: true,
  });

  assert.equal(dualArgs.filter((x) => x === "-stream_loop").length, 2);
  assert.equal(dualArgs.filter((x) => x === "-http_proxy").length, 2);
  assert.equal(dualArgs.filter((x) => x === "-reconnect").length, 2);
  assert.ok(dualArgs.includes("-map"));
  assert.ok(dualArgs.includes("1:a:0"));
  assert.ok(dualArgs.includes("-c:v"));
  assert.ok(dualArgs.includes("copy"));
  assert.ok(dualArgs.includes("aac"));
  assert.ok(dualArgs.includes("44100"));

  const silentArgs = buildLiveFfmpegArgs({
    input: "http://127.0.0.1:41234/stream/token",
    rtmpDestination: "rtmp://a.rtmp.youtube.com/live2/secret-key",
    ffmpegMode: "copy",
    loopStream: true,
    videoAction: "copy",
    audioAction: "silent",
    reconnectHttp: true,
  });

  // Loopback cloud range proxy should NOT get -http_proxy or -reconnect
  assert.equal(silentArgs.includes("-http_proxy"), false);
  assert.equal(silentArgs.includes("-reconnect"), false);
  assert.ok(silentArgs.includes("anullsrc=channel_layout=stereo:sample_rate=44100"));
  assert.ok(silentArgs.includes("-shortest"));
});

test("parsePlaylistItemsJson and normalizeLivePlaylistItems safely parse ordered playlists and fallbacks", () => {
  assert.deepEqual(parsePlaylistItemsJson(null), []);
  assert.deepEqual(parsePlaylistItemsJson("{invalid"), []);

  const parsed = parsePlaylistItemsJson(
    JSON.stringify([
      { id: "a", type: "cloud_job", jobId: 42, title: "Part 1" },
      { id: "bad", type: "cloud_job", jobId: -1 },
      { id: "b", type: "url", url: "https://cdn.example.com/2.mp4" },
    ])
  );
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].jobId, 42);
  assert.equal(parsed[1].url, "https://cdn.example.com/2.mp4");

  const fallbackJob = normalizeLivePlaylistItems({
    sourceMode: "cloud_job",
    sourceJobId: 9,
    playlistItems: [],
  });
  assert.equal(fallbackJob.length, 1);
  assert.equal(fallbackJob[0].type, "cloud_job");
  assert.equal(fallbackJob[0].jobId, 9);

  const externalEmpty = normalizeLivePlaylistItems({
    sourceMode: "external",
    sourceJobId: 9,
  });
  assert.deepEqual(externalEmpty, []);
});

test("buildThumbnailCaptureArgs extracts a 1280x720 MJPEG frame at bounded offset", () => {
  const args = buildThumbnailCaptureArgs({
    input: "https://cdn.example.com/video.mp4",
    offsetSecs: 30,
    headers: "User-Agent: N3XUS\r\n",
    httpProxy: "http://proxy.example.com:8080",
  });
  assert.ok(args.includes("-ss"));
  assert.equal(args[args.indexOf("-ss") + 1], "30");
  assert.ok(args.includes("-http_proxy"));
  assert.ok(args.includes("-headers"));
  assert.ok(args.includes("-frames:v"));
  assert.ok(args.includes("mjpeg"));
  assert.equal(args[args.length - 1], "pipe:1");

  const zeroArgs = buildThumbnailCaptureArgs({
    input: "http://127.0.0.1:41234/stream/tok",
    offsetSecs: 0,
    httpProxy: "http://proxy.example.com:8080",
  });
  assert.equal(zeroArgs.includes("-ss"), false);
  assert.equal(zeroArgs.includes("-http_proxy"), false);
});

test("buildPlaylistTrackMpegTsArgs and buildPlaylistBroadcasterArgs wire continuous MPEG-TS -> FLV RTMP", () => {
  const trackArgs = buildPlaylistTrackMpegTsArgs({
    input: "https://cdn.example.com/track1.mp4",
    hasAudio: false,
    reconnectHttp: true,
  });
  assert.ok(trackArgs.includes("-re"));
  assert.ok(trackArgs.includes("anullsrc=channel_layout=stereo:sample_rate=44100"));
  assert.ok(trackArgs.includes("mpegts"));
  assert.equal(trackArgs[trackArgs.length - 1], "pipe:1");

  const broadcasterArgs = buildPlaylistBroadcasterArgs("rtmp://a.rtmp.youtube.com/live2/secret");
  assert.ok(broadcasterArgs.includes("mpegts"));
  assert.ok(broadcasterArgs.includes("pipe:0"));
  assert.ok(broadcasterArgs.includes("aac_adtstoasc"));
  assert.equal(
    broadcasterArgs.slice(-3).join(" "),
    "-f flv rtmp://a.rtmp.youtube.com/live2/secret"
  );
});

test("world-clock-live normalizes config, validates timezones, formats cities, and builds low-RAM FFmpeg args", () => {
  assert.equal(isValidIanaTimeZone("Asia/Dhaka"), true);
  assert.equal(isValidIanaTimeZone("America/New_York"), true);
  assert.equal(isValidIanaTimeZone("Mars/Olympus_Mons"), false);

  const normalized = normalizeWorldClockConfig({
    theme: "emerald",
    timeFormat: "24h",
    audioMode: "url",
    audioUrl: "https://example.com/music/rain.mp3",
    cities: [
      { id: "1", label: "Dhaka", timeZone: "Asia/Dhaka" },
      { id: "bad", label: "Invalid", timeZone: "Not/A_Zone" },
      { id: "2", label: "Tokyo", timeZone: "Asia/Tokyo" },
    ],
  });
  assert.equal(normalized.theme, "emerald");
  assert.equal(normalized.timeFormat, "24h");
  assert.equal(normalized.cities.length, 2);
  assert.equal(normalized.cities[0].timeZone, "Asia/Dhaka");
  assert.equal(normalized.cities[1].timeZone, "Asia/Tokyo");
  assert.equal(normalized.audioUrl, "https://example.com/music/rain.mp3");

  // Private/loopback URLs must be stripped
  const stripped = normalizeWorldClockConfig({
    audioMode: "url",
    audioUrl: "http://127.0.0.1:8080/local.mp3",
  });
  assert.equal(stripped.audioUrl, null);

  const formatted = formatWorldClockLines(normalized, new Date("2026-12-01T12:30:45Z"));
  assert.match(formatted.heroTime, /18:30:45/); // Asia/Dhaka is UTC+6
  assert.match(formatted.utcTime, /12:30:45 UTC/);
  assert.equal(formatted.secondary.length, 1);
  assert.match(formatted.secondary[0].timeText, /21:30:45/); // Asia/Tokyo is UTC+9

  assert.equal(isDirectAudioStreamUrl("https://cdn.example.com/lofi.mp3"), true);
  assert.equal(isDirectAudioStreamUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), false);

  const ambientArgs = buildWorldClockFfmpegArgs({
    backdropPngPath: "/tmp/backdrop.png",
    liveFilterScriptPath: "/tmp/live.vf",
    rtmpDestination: "rtmp://a.rtmp.youtube.com/live2/secret-key",
    audio: {
      kind: "lavfi",
      lavfiInput: buildAmbientAudioFilter("warm_drone"),
      displayLabel: "Warm Analog Drone",
      isInfinite: true,
      httpProxy: null,
      audioHeaders: null,
    },
  });
  assert.ok(ambientArgs.includes("-tune"));
  assert.ok(ambientArgs.includes("stillimage"));
  assert.ok(ambientArgs.includes("-threads"));
  assert.ok(ambientArgs.includes("1"));
  assert.ok(ambientArgs.includes("300k"));
  assert.ok(ambientArgs.includes("-filter_script:v"));
  assert.equal(ambientArgs.slice(-3).join(" "), "-f flv rtmp://a.rtmp.youtube.com/live2/secret-key");

  const fileLoopArgs = buildWorldClockFfmpegArgs({
    backdropPngPath: "/tmp/backdrop.png",
    liveFilterScriptPath: "/tmp/live.vf",
    rtmpDestination: "rtmp://a.rtmp.youtube.com/live2/secret-key",
    audio: {
      kind: "file",
      filePath: "/tmp/audio.m4a",
      displayLabel: "Cached Audio",
      isInfinite: false,
      httpProxy: null,
      audioHeaders: null,
    },
  });
  assert.equal(fileLoopArgs.filter((x) => x === "-loop").length, 1);
  assert.equal(fileLoopArgs.filter((x) => x === "-stream_loop").length, 1);
});

test("pomodoro mode normalizes settings, cycles focus/short/long breaks, and rotates quotes", () => {
  const pomoCfg = normalizeWorldClockConfig({
    screenMode: "pomodoro",
    pomodoro: {
      focusMinutes: 25,
      breakMinutes: 5,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 2,
      quoteRotateSeconds: 30,
      quotes: ["Quote One", "Quote Two"],
      localTimeZone: "Asia/Dhaka",
      localCityLabel: "Dhaka",
    },
  });
  assert.equal(pomoCfg.screenMode, "pomodoro");
  assert.equal(pomoCfg.pomodoro.cyclesBeforeLongBreak, 2);
  assert.deepEqual(pomoCfg.pomodoro.quotes, ["Quote One", "Quote Two"]);

  const badPomo = normalizePomodoroConfig({
    focusMinutes: 999,
    localTimeZone: "Not/ATimezone",
    quotes: [],
  });
  assert.equal(badPomo.focusMinutes, 120);
  assert.equal(badPomo.localTimeZone, "Asia/Dhaka");
  assert.ok(badPomo.quotes.length >= 5);

  const startedAtMs = 1_700_000_000_000;
  // At 0s: Cycle 1 Focus
  const s0 = computePomodoroState(pomoCfg, { startedAtMs, nowMs: startedAtMs });
  assert.equal(s0.phase, "focus");
  assert.equal(s0.cycleNumber, 1);
  assert.equal(s0.remainingText, "25:00");
  assert.equal(s0.quoteIndex, 0);

  // At 25m + 10s: Cycle 1 Short Break
  const s1 = computePomodoroState(pomoCfg, {
    startedAtMs,
    nowMs: startedAtMs + (25 * 60 + 10) * 1000,
  });
  assert.equal(s1.phase, "short_break");
  assert.equal(s1.cycleNumber, 1);
  assert.equal(s1.remainingText, "04:50");

  // At 25+5+25 = 55m + 5s: Cycle 2 Long Break (since cyclesBeforeLongBreak=2)
  const s2 = computePomodoroState(pomoCfg, {
    startedAtMs,
    nowMs: startedAtMs + (55 * 60 + 5) * 1000,
  });
  assert.equal(s2.phase, "long_break");
  assert.equal(s2.cycleNumber, 2);
  assert.equal(s2.remainingText, "14:55");

  // Quote rotation wraps modulo quotes.length
  const q1 = computePomodoroState(pomoCfg, {
    startedAtMs,
    nowMs: startedAtMs + 35 * 1000,
  });
  assert.equal(q1.quoteIndex, 1);
  assert.equal(q1.quoteText, "Quote Two");

  const wrapped = wrapStudyQuoteLines("Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu", 22, 3);
  assert.equal(wrapped.length, 3);
  assert.ok(wrapped[0].length <= 22);
});

test("selectAutoResumeBroadcastCandidate skips complete/non-24x7 rows and returns newest eligible broadcast", () => {
  const picked = selectAutoResumeBroadcastCandidate([
    { id: 10, sourceMode: "external", autoResume: true, status: "ready" },
    { id: 11, sourceMode: "world_clock", autoResume: true, status: "complete" },
    { id: 12, sourceMode: "world_clock", autoResume: false, status: "live" },
    { id: 13, sourceMode: "world_clock", autoResume: true, status: "live" },
    { id: 14, sourceMode: "world_clock", autoResume: true, status: "ready" },
  ]);
  assert.equal(picked?.id, 13);

  const none = selectAutoResumeBroadcastCandidate([
    { id: 1, sourceMode: "world_clock", autoResume: true, status: "complete" },
    { id: 2, sourceMode: "cloud_job", autoResume: true, status: "ready" },
  ]);
  assert.equal(none, null);
});



