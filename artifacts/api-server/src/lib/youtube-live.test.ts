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
  buildAudioRelayTracksForConfig,
  buildWorldClockFfmpegArgs,
  computePomodoroState,
  formatWorldClockLines,
  isDirectAudioStreamUrl,
  isValidIanaTimeZone,
  normalizePomodoroConfig,
  normalizeWorldClockConfig,
  resolveLiveBackdropVideoUrl,
  resolveSceneBackdropFileName,
  shouldUseAudioPcmRelay,
  wrapStudyQuoteLines,
} from "./world-clock-live";
import {
  LIVE_CATEGORY_PRESETS,
  computeCategoryBroadcastState,
  getCategoryPreset,
  normalizeCategoryConfig,
  wrapTextLines,
} from "./live-categories";
import {
  finalizeQuizRound,
  formatQuizLeaderboardBanner,
  formatQuizVotesLine,
  getQuizLeaderboardSnapshot,
  parseChatQuizVote,
  recordQuizChatVote,
  resetQuizLeaderboard,
  syncQuizRoundState,
} from "./live-quiz-chat";
import { generateChimePcmBuffer, mixPcmStereo16Clamp } from "./live-audio-relay";
import {
  QURAN_SURAHS,
  SACRED_LIVE_VIDEO_FEEDS,
  buildSurahAudioUrls,
  computeSacredTimesSnapshot,
  formatHijriDate,
  getQuranSurah,
  parseSurahQuery,
  resolveSacredLiveFeed,
} from "./sacred-live";
import {
  closeLivePoll,
  formatSubGoalBarText,
  formatTickerOverlayText,
  getLiveInteractiveSnapshot,
  parseLiveChatCommand,
  processInteractiveChatMessage,
  resetLiveInteractiveState,
  startLivePoll,
} from "./live-chat-commands";
import { getCategoryAiStatus } from "./live-category-ai";
import { deleteConfig, getConfig, getConfigWithSource, setConfig } from "./app-config";
import { ALLOWED_CREDENTIAL_KEYS } from "../routes/settings";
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
  assert.ok(ambientArgs.includes("350k"));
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

test("LIVE_CATEGORY_PRESETS registers all 15 categories and maps productivity/quiz modes", () => {
  assert.equal(LIVE_CATEGORY_PRESETS.length, 15);
  const expectedIds = [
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
  ];
  assert.deepEqual(
    LIVE_CATEGORY_PRESETS.map((p) => p.id),
    expectedIds
  );

  for (const preset of LIVE_CATEGORY_PRESETS) {
    assert.ok(preset.starterCards.length >= 4, `${preset.id} must include starter cards`);
  }

  assert.equal(getCategoryPreset("quiz").screenMode, "quiz");
  assert.equal(getCategoryPreset("productivity").screenMode, "pomodoro");
  assert.equal(getCategoryPreset("space").screenMode, "category_cards");
  assert.equal(getCategoryPreset("unknown-category").id, "education");
});

test("normalizeWorldClockConfig and normalizeCategoryConfig sanitize category_cards and quiz decks", () => {
  const catCfg = normalizeWorldClockConfig({
    screenMode: "category_cards",
    theme: "violet_cosmos",
    category: {
      categoryId: "space",
      cardDurationSecs: 5, // clamped to min 8
      localTimeZone: "Invalid/Zone",
      cards: [
        {
          id: "c1",
          kicker: "ASTRO",
          headline: "  James Webb mirrors unfold gold-coated beryllium  ",
          body: "Infrared optics detect early galaxies.\nAcross deep fields.",
          takeaway: "Gold reflects infrared light cleanly.",
        },
      ],
    },
  });

  assert.equal(catCfg.screenMode, "category_cards");
  assert.equal(catCfg.theme, "violet_cosmos");
  assert.ok(catCfg.category);
  assert.equal(catCfg.category!.categoryId, "space");
  assert.equal(catCfg.category!.cardDurationSecs, 8);
  assert.equal(catCfg.category!.revealDurationSecs, 0);
  assert.equal(catCfg.category!.localTimeZone, "Asia/Dhaka");
  assert.equal(catCfg.category!.cards.length, 1);
  assert.equal(catCfg.category!.cards[0].headline, "James Webb mirrors unfold gold-coated beryllium");

  const quizCfg = normalizeWorldClockConfig({
    screenMode: "quiz",
    theme: "amber_archive",
    category: {
      categoryId: "quiz",
      cardDurationSecs: 20,
      revealDurationSecs: 99, // clamped to max 30
      cards: [
        {
          id: "q1",
          kicker: "TECH MCQ",
          headline: "Which port does HTTPS use by default?",
          body: "Recall encrypted web transport.",
          takeaway: "Port 443 is the standard TLS web port.",
          options: ["22", "80", "443", "8080"],
          correctIndex: 2,
        },
      ],
    },
  });

  assert.equal(quizCfg.screenMode, "quiz");
  assert.equal(quizCfg.theme, "amber_archive");
  assert.ok(quizCfg.category);
  assert.equal(quizCfg.category!.revealDurationSecs, 30);
  assert.deepEqual(quizCfg.category!.cards[0].options, ["22", "80", "443", "8080"]);
  assert.equal(quizCfg.category!.cards[0].correctIndex, 2);

  // Fallback starter cards are populated when cards array is empty
  const emptyCat = normalizeCategoryConfig({ categoryId: "finance", cards: [] });
  assert.ok(emptyCat.cards.length >= 5);
});

test("computeCategoryBroadcastState rotates cards and runs Quiz think -> reveal countdowns", async () => {
  const quizCat = normalizeCategoryConfig({
    categoryId: "quiz",
    cardDurationSecs: 20,
    revealDurationSecs: 7,
    showLocalClock: true,
    localTimeZone: "Asia/Dhaka",
    localCityLabel: "Dhaka",
    cards: [
      {
        id: "q1",
        kicker: "SCIENCE MCQ",
        headline: "What is the chemical symbol for Gold?",
        body: "Named after the Latin aurum.",
        takeaway: "Au stands for Aurum.",
        options: ["Ag", "Au", "Fe", "Gd"],
        correctIndex: 1,
      },
      {
        id: "q2",
        kicker: "MATH IQ",
        headline: "What is 12 x 12?",
        body: "One gross.",
        takeaway: "12 squared equals 144.",
        options: ["124", "132", "144", "156"],
        correctIndex: 2,
      },
    ],
  });

  const startedAtMs = 1_700_000_000_000;

  // t=5s -> Card 0, think phase, 15s left before reveal
  const sThink = computeCategoryBroadcastState(quizCat, {
    startedAtMs,
    nowMs: startedAtMs + 5_000,
    isQuiz: true,
  });
  assert.equal(sThink.cardIndex, 0);
  assert.equal(sThink.cardPhase, "think");
  assert.equal(sThink.remainingSecs, 15);
  assert.match(sThink.revealBannerText, /TYPE YOUR ANSWER/);
  assert.equal(sThink.options[1].formattedLine.startsWith("✓"), false);

  // t=22s -> Card 0, reveal phase (since think=20s, reveal=7s), 5s left
  const sReveal = computeCategoryBroadcastState(quizCat, {
    startedAtMs,
    nowMs: startedAtMs + 22_000,
    isQuiz: true,
  });
  assert.equal(sReveal.cardIndex, 0);
  assert.equal(sReveal.cardPhase, "reveal");
  assert.equal(sReveal.remainingSecs, 5);
  assert.match(sReveal.revealBannerText, /CORRECT: \[B\] Au/);
  assert.equal(sReveal.options[1].formattedLine.startsWith("✓ [B]"), true);

  // t=27s -> Card 1, think phase resets
  const sNext = computeCategoryBroadcastState(quizCat, {
    startedAtMs,
    nowMs: startedAtMs + 27_000,
    isQuiz: true,
  });
  assert.equal(sNext.cardIndex, 1);
  assert.equal(sNext.cardPhase, "think");
  assert.equal(sNext.remainingSecs, 20);

  // Category cards without reveal
  const eduCat = normalizeCategoryConfig({ categoryId: "education", cardDurationSecs: 15 });
  const sCard = computeCategoryBroadcastState(eduCat, {
    startedAtMs,
    nowMs: startedAtMs + 16_000,
    isQuiz: false,
  });
  assert.equal(sCard.cardIndex, 1);
  assert.equal(sCard.cardPhase, "present");
  assert.equal(sCard.remainingSecs, 14);

  const lines = wrapTextLines("One two three four five six seven eight nine ten", 14, 2);
  assert.equal(lines.length, 2);
  assert.ok(lines[0].length <= 14);

  const aiStatus = await getCategoryAiStatus();
  assert.equal(typeof aiStatus.geminiConfigured, "boolean");
  assert.equal(typeof aiStatus.nvidiaConfigured, "boolean");
});

test("Settings DB secrets override or supplement environment variables cleanly", async () => {
  assert.ok(ALLOWED_CREDENTIAL_KEYS.includes("GEMINI_API_KEY"));
  assert.ok(ALLOWED_CREDENTIAL_KEYS.includes("NVIDIA_API_KEY"));
  assert.ok(ALLOWED_CREDENTIAL_KEYS.includes("NVIDIA_NIM_MODEL"));
  assert.ok(ALLOWED_CREDENTIAL_KEYS.includes("APP_URL"));

  const prevNvidia = process.env.NVIDIA_API_KEY;
  try {
    delete process.env.NVIDIA_API_KEY;
    await deleteConfig("NVIDIA_API_KEY");
    assert.equal((await getConfigWithSource("NVIDIA_API_KEY")).source, "none");

    await setConfig("NVIDIA_API_KEY", "nvapi-from-settings-db");
    const fromDb = await getConfigWithSource("NVIDIA_API_KEY");
    assert.equal(fromDb.source, "db");
    assert.equal(fromDb.value, "nvapi-from-settings-db");
    assert.equal((await getCategoryAiStatus()).nvidiaConfigured, true);

    // DB takes priority if an env fallback also exists
    process.env.NVIDIA_API_KEY = "nvapi-from-env";
    assert.equal(await getConfig("NVIDIA_API_KEY"), "nvapi-from-settings-db");

    // Removing from DB falls back cleanly to env
    await deleteConfig("NVIDIA_API_KEY");
    const fromEnv = await getConfigWithSource("NVIDIA_API_KEY");
    assert.equal(fromEnv.source, "env");
    assert.equal(fromEnv.value, "nvapi-from-env");
  } finally {
    await deleteConfig("NVIDIA_API_KEY");
    if (prevNvidia === undefined) {
      delete process.env.NVIDIA_API_KEY;
    } else {
      process.env.NVIDIA_API_KEY = prevNvidia;
    }
  }
});

test("chat quiz parser accepts A/B/C/D and 1-4 votes while ignoring casual chat", () => {
  assert.equal(parseChatQuizVote("A"), 0);
  assert.equal(parseChatQuizVote(" !b "), 1);
  assert.equal(parseChatQuizVote("[C]"), 2);
  assert.equal(parseChatQuizVote("option d"), 3);
  assert.equal(parseChatQuizVote("2"), 1);
  assert.equal(parseChatQuizVote("answer: D!"), 3);
  assert.equal(parseChatQuizVote("Hello everyone how is the stream going today?"), null);
  assert.equal(parseChatQuizVote("E"), null);
  assert.equal(parseChatQuizVote("nice music!"), null);
});

test("chat quiz session locks first vote per round, awards points + streaks, and resets cleanly", () => {
  const bId = 90042;
  resetQuizLeaderboard(bId);
  syncQuizRoundState(bId, 0, "think");

  // Casual chatter returns accepted: false
  assert.equal(
    recordQuizChatVote({
      broadcastId: bId,
      messageId: "m1",
      playerKey: "user-1",
      displayName: "Alice",
      messageText: "Hi chat!",
      cardIndex: 0,
      phase: "think",
    }).accepted,
    false
  );

  // First valid vote B locks in; second attempt A in same round is ignored
  assert.deepEqual(
    recordQuizChatVote({
      broadcastId: bId,
      messageId: "m2",
      playerKey: "user-1",
      displayName: "Alice",
      messageText: "B",
      cardIndex: 0,
      phase: "think",
    }),
    { accepted: true, choice: 1 }
  );
  assert.equal(
    recordQuizChatVote({
      broadcastId: bId,
      messageId: "m3",
      playerKey: "user-1",
      displayName: "Alice",
      messageText: "A",
      cardIndex: 0,
      phase: "think",
    }).accepted,
    false
  );

  // Second viewer votes A (wrong)
  assert.deepEqual(
    recordQuizChatVote({
      broadcastId: bId,
      messageId: "m4",
      playerKey: "user-2",
      displayName: "Bob",
      messageText: "!a",
      cardIndex: 0,
      phase: "think",
    }),
    { accepted: true, choice: 0 }
  );

  // Duplicate message ID ignored
  assert.equal(
    recordQuizChatVote({
      broadcastId: bId,
      messageId: "m4",
      playerKey: "user-2",
      displayName: "Bob",
      messageText: "!c",
      cardIndex: 0,
      phase: "think",
    }).accepted,
    false
  );

  // Votes during reveal phase are rejected
  assert.equal(
    recordQuizChatVote({
      broadcastId: bId,
      messageId: "m5",
      playerKey: "user-3",
      displayName: "Cara",
      messageText: "B",
      cardIndex: 0,
      phase: "reveal",
    }).accepted,
    false
  );

  const preFinalize = getQuizLeaderboardSnapshot(bId, true);
  assert.deepEqual(preFinalize.optionCounts, [1, 1, 0, 0]);
  assert.equal(preFinalize.totalVotesThisRound, 2);

  // Score round 0 where B (index 1) is correct
  const res1 = finalizeQuizRound({
    broadcastId: bId,
    cardIndex: 0,
    correctIndex: 1,
    pointsPerCorrect: 10,
    streakBonus: 5,
  });
  assert.equal(res1.winnersThisRound.length, 1);
  assert.equal(res1.winnersThisRound[0].displayName, "Alice");
  assert.equal(res1.winnersThisRound[0].score, 10);
  assert.equal(res1.winnersThisRound[0].streak, 1);

  // Advance to round 1 -> Alice answers C correctly (gets 10 + 5 streak bonus = 25 total)
  syncQuizRoundState(bId, 1, "think");
  assert.deepEqual(
    recordQuizChatVote({
      broadcastId: bId,
      messageId: "m6",
      playerKey: "user-1",
      displayName: "Alice",
      messageText: "C",
      cardIndex: 1,
      phase: "think",
    }),
    { accepted: true, choice: 2 }
  );
  finalizeQuizRound({
    broadcastId: bId,
    cardIndex: 1,
    correctIndex: 2,
    pointsPerCorrect: 10,
    streakBonus: 5,
  });

  const snap = getQuizLeaderboardSnapshot(bId, true);
  assert.equal(snap.topPlayers[0].displayName, "Alice");
  assert.equal(snap.topPlayers[0].score, 25);
  assert.equal(snap.topPlayers[0].streak, 2);
  assert.match(formatQuizLeaderboardBanner(snap), /1\. Alice \(25 x2\)/);
  assert.match(formatQuizVotesLine(snap), /CHAT VOTES/);

  const cleared = resetQuizLeaderboard(bId);
  assert.equal(cleared.topPlayers.length, 0);
  assert.equal(cleared.totalVotesThisRound, 0);
});

test("chime generator and 16-bit PCM mixer clamp safely and match expected frame alignment", () => {
  const focusChime = generateChimePcmBuffer("pomodoro_focus");
  const breakChime = generateChimePcmBuffer("pomodoro_break");
  const quizChime = generateChimePcmBuffer("quiz_reveal");

  // 4 bytes per stereo 16-bit frame
  assert.equal(focusChime.length % 4, 0);
  assert.equal(breakChime.length % 4, 0);
  assert.equal(quizChime.length % 4, 0);
  assert.ok(focusChime.length > 44_100 * 4 * 0.5);

  // Verify non-zero audio energy inside chime
  let peak = 0;
  for (let i = 0; i < Math.min(focusChime.length, 40000); i += 2) {
    peak = Math.max(peak, Math.abs(focusChime.readInt16LE(i)));
  }
  assert.ok(peak > 100);

  // Verify clamping saturation prevents integer wraparound
  const base = Buffer.alloc(8);
  base.writeInt16LE(30000, 0);
  base.writeInt16LE(-30000, 2);
  const overlay = Buffer.alloc(8);
  overlay.writeInt16LE(15000, 0);
  overlay.writeInt16LE(-15000, 2);

  const mixed = mixPcmStereo16Clamp(base, overlay, 0, 1.0);
  assert.equal(mixed.readInt16LE(0), 32767);
  assert.equal(mixed.readInt16LE(2), -32767);
});

test("normalizeWorldClockConfig preserves audioPlaylist, enableChimes, chatQuiz, autoRefresh and configures pcm_relay", () => {
  const cfg = normalizeWorldClockConfig({
    screenMode: "quiz",
    audioMode: "url",
    enableChimes: true,
    audioPlaylist: [
      { url: "https://cdn.example.com/track1.mp3", title: "Track One" },
      { url: "https://cdn.example.com/track2.mp3", title: "Track Two" },
    ],
    chatQuiz: {
      enabled: true,
      announceWinnersInChat: true,
      pointsPerCorrect: 15,
      streakBonus: 5,
    },
    autoRefresh: {
      enabled: true,
      intervalHours: 6,
      provider: "nvidia",
      language: "Bengali",
    },
  });

  assert.equal(cfg.audioPlaylist.length, 2);
  assert.equal(cfg.audioUrl, "https://cdn.example.com/track1.mp3");
  assert.equal(cfg.audioTitle, "Track One");
  assert.equal(cfg.enableChimes, true);
  assert.equal(cfg.chatQuiz.enabled, true);
  assert.equal(cfg.chatQuiz.announceWinnersInChat, true);
  assert.equal(cfg.chatQuiz.pointsPerCorrect, 15);
  assert.equal(cfg.autoRefresh.enabled, true);
  assert.equal(cfg.autoRefresh.intervalHours, 6);
  assert.equal(cfg.autoRefresh.provider, "nvidia");
  assert.equal(cfg.autoRefresh.language, "Bengali");
  assert.equal(shouldUseAudioPcmRelay(cfg), true);

  const relayArgs = buildWorldClockFfmpegArgs({
    backdropPngPath: "/tmp/backdrop.png",
    liveFilterScriptPath: "/tmp/live.vf",
    rtmpDestination: "rtmp://a.rtmp.youtube.com/live2/secret-key",
    audio: {
      kind: "pcm_relay",
      url: "http://127.0.0.1:45555/audio.pcm",
      displayLabel: "Track One",
      isInfinite: true,
      httpProxy: null,
      audioHeaders: null,
    },
  });
  assert.ok(relayArgs.includes("s16le"));
  assert.ok(relayArgs.includes("44100"));
  assert.ok(relayArgs.includes("http://127.0.0.1:45555/audio.pcm"));
  assert.equal(relayArgs.slice(-3).join(" "), "-f flv rtmp://a.rtmp.youtube.com/live2/secret-key");
});

test("sacred-live provides all 114 Surahs sequentially, parses queries, and computes prayer times & Hijri date", () => {
  assert.equal(QURAN_SURAHS.length, 114);
  assert.equal(getQuranSurah(1).name, "Al-Fatihah");
  assert.equal(getQuranSurah(36).name, "Ya-Sin");
  assert.equal(getQuranSurah(114).name, "An-Nas");

  assert.equal(parseSurahQuery("36"), 36);
  assert.equal(parseSurahQuery("yasin"), 36);
  assert.equal(parseSurahQuery("al-kahf"), 18);
  assert.equal(parseSurahQuery("999"), null);

  const surah36Urls = buildSurahAudioUrls("sudais", 36);
  assert.equal(surah36Urls.paddedNumber, "036");
  assert.match(surah36Urls.primaryUrl, /\/036\.mp3$/);
  assert.ok(surah36Urls.fallbackUrl);

  const makkahSnap = computeSacredTimesSnapshot({
    cityId: "makkah",
    date: new Date("2026-12-01T10:00:00Z"),
    timeFormat: "12h",
  });
  assert.equal(makkahSnap.prayers.length, 6);
  assert.equal(makkahSnap.prayers.filter((p) => p.isNext).length, 1);
  assert.match(makkahSnap.countdownText, /^\d{2}:\d{2}:\d{2}$/);
  assert.ok(formatHijriDate(new Date("2026-12-01T10:00:00Z")).length > 5);
});

test("live-chat-commands parses viewer commands, enforces scene vote threshold & polls cleanly", () => {
  assert.deepEqual(parseLiveChatCommand("!makkah"), {
    type: "scene",
    scene: "makkah",
    sceneVisual: "makkah_haram",
  });
  assert.deepEqual(parseLiveChatCommand("!madinah"), {
    type: "scene",
    scene: "madinah",
    sceneVisual: "madinah_nabawi",
  });
  assert.deepEqual(parseLiveChatCommand("!earth"), {
    type: "scene",
    scene: "earth",
    sceneVisual: "cosmos_earth",
  });
  assert.deepEqual(parseLiveChatCommand("!surah 36"), {
    type: "surah",
    query: "36",
    surahNumber: 36,
  });
  assert.deepEqual(parseLiveChatCommand("!poll 2"), {
    type: "poll",
    option: 2,
  });
  assert.equal(parseLiveChatCommand("hello everyone"), null);

  const bId = 88421;
  resetLiveInteractiveState(bId);
  startLivePoll(bId, "Next Backdrop?", "Makkah", "Madinah");

  const vote1 = processInteractiveChatMessage({
    broadcastId: bId,
    messageId: "c1",
    playerKey: "u1",
    displayName: "Zayd",
    messageText: "!poll 1",
    autoSwitchThreshold: 2,
  });
  assert.equal(vote1.matched, true);

  // Duplicate poll vote from same user does not double count
  processInteractiveChatMessage({
    broadcastId: bId,
    messageId: "c2",
    playerKey: "u1",
    displayName: "Zayd",
    messageText: "!poll 2",
    bypassCooldown: true,
    autoSwitchThreshold: 2,
  });

  // 2 votes for !madinah crosses threshold=2 -> triggers scene switch
  processInteractiveChatMessage({
    broadcastId: bId,
    messageId: "c3",
    playerKey: "u2",
    displayName: "Amina",
    messageText: "!madinah",
    autoSwitchThreshold: 2,
  });
  const sRes = processInteractiveChatMessage({
    broadcastId: bId,
    messageId: "c4",
    playerKey: "u3",
    displayName: "Bilal",
    messageText: "!madinah",
    autoSwitchThreshold: 2,
  });
  assert.equal(sRes.switchedSceneVisual, "madinah_nabawi");

  const snap = getLiveInteractiveSnapshot(bId);
  assert.equal(snap.poll.count1, 1);
  assert.equal(snap.poll.count2, 0);
  closeLivePoll(bId);
  assert.equal(getLiveInteractiveSnapshot(bId).poll.active, false);

  assert.match(formatSubGoalBarText(450, 1000), /450 \/ 1,000.*45%/);
  assert.match(formatTickerOverlayText(["Item A", "Item B"], "Breaking"), /LIVE ALERT: Breaking/);
});

test("quran_all builds 114 sequential tracks, new ambient filters validate, and FFmpeg complexFilterScript wires showfreqs", () => {
  const cfg = normalizeWorldClockConfig({
    screenMode: "makkah_madinah",
    audioMode: "quran_all",
    quranConfig: {
      reciterId: "sudais",
      startSurah: 18,
      autoContinue: true,
    },
  });
  assert.equal(cfg.screenMode, "makkah_madinah");
  assert.equal(shouldUseAudioPcmRelay(cfg), true);

  const tracks = buildAudioRelayTracksForConfig(cfg, "/tmp/test-aud");
  assert.equal(tracks.length, 114);
  assert.match(tracks[0].label, /^Surah 018/);
  assert.match(tracks[1].label, /^Surah 019/);
  assert.match(tracks[tracks.length - 1].label, /^Surah 017/);

  for (const preset of ["makkah_peace", "ocean_waves", "midnight_lofi", "rain_thunder"] as const) {
    const f = buildAmbientAudioFilter(preset);
    assert.match(f, /44100/);
  }
  // Ensure ocean_waves and rain_thunder keep tremolo frequency >= 0.1
  assert.match(buildAmbientAudioFilter("ocean_waves"), /tremolo=f=0\.14/);
  assert.match(buildAmbientAudioFilter("rain_thunder"), /tremolo=f=0\.11/);

  assert.equal(
    resolveSceneBackdropFileName(
      cfg.sceneVisual,
      cfg.screenMode,
      cfg.category?.categoryId,
      cfg.sacred.cityId
    ),
    "makkah-haram.jpg"
  );

  const complexArgs = buildWorldClockFfmpegArgs({
    backdropPngPath: "/tmp/backdrop.png",
    liveFilterScriptPath: "/tmp/live.vf",
    complexFilterScriptPath: "/tmp/complex.vf",
    rtmpDestination: "rtmp://a.rtmp.youtube.com/live2/secret-key",
    audio: {
      kind: "lavfi",
      lavfiInput: buildAmbientAudioFilter("makkah_peace"),
      displayLabel: "Haramain Sanctuary",
      isInfinite: true,
      httpProxy: null,
      audioHeaders: null,
    },
  });
  assert.ok(complexArgs.includes("-filter_complex_script"));
  assert.ok(complexArgs.includes("/tmp/complex.vf"));
  assert.ok(complexArgs.includes("[vout]"));
  assert.ok(complexArgs.includes("[aout]"));
  assert.equal(complexArgs.includes("-filter_script:v"), false);

  const makkahChime = generateChimePcmBuffer("makkah_chime");
  const subChime = generateChimePcmBuffer("sub_milestone");
  assert.ok(makkahChime.length > 44_100 * 4);
  assert.ok(subChime.length > 44_100 * 4);
});

test("live Haramain video feeds resolve safely and FFmpeg args composite HLS video under HUD", () => {
  assert.match(SACRED_LIVE_VIDEO_FEEDS.makkah_haram.hlsUrl, /^https:\/\/cdn-globecast\.akamaized\.net\/.+\.m3u8$/);
  assert.match(SACRED_LIVE_VIDEO_FEEDS.madinah_nabawi.hlsUrl, /^https:\/\/cdn-globecast\.akamaized\.net\/.+\.m3u8$/);

  assert.equal(resolveSacredLiveFeed("makkah_haram", "makkah", "makkah_madinah")?.id, "makkah_haram");
  assert.equal(resolveSacredLiveFeed("auto", "madinah", "makkah_madinah")?.id, "madinah_nabawi");
  assert.equal(resolveSacredLiveFeed("cosmos_earth", "makkah", "world_clock"), null);

  const defaultMakkah = normalizeWorldClockConfig({ screenMode: "makkah_madinah" });
  assert.equal(defaultMakkah.sacred.useLiveVideo, true);
  assert.equal(resolveLiveBackdropVideoUrl(defaultMakkah), SACRED_LIVE_VIDEO_FEEDS.makkah_haram.hlsUrl);

  const disabledMakkah = normalizeWorldClockConfig({
    screenMode: "makkah_madinah",
    sacred: { useLiveVideo: false },
  });
  assert.equal(resolveLiveBackdropVideoUrl(disabledMakkah), null);

  const customImgOverride = normalizeWorldClockConfig({
    screenMode: "makkah_madinah",
    backgroundImageUrl: "https://example.com/custom.jpg",
  });
  assert.equal(resolveLiveBackdropVideoUrl(customImgOverride), null);

  const customVideo = normalizeWorldClockConfig({
    screenMode: "makkah_madinah",
    sceneVisual: "custom_video",
    backgroundVideoUrl: "https://example.com/loop.mp4",
  });
  assert.equal(resolveLiveBackdropVideoUrl(customVideo), "https://example.com/loop.mp4");

  const liveArgs = buildWorldClockFfmpegArgs({
    backdropPngPath: "/tmp/backdrop.png",
    liveFilterScriptPath: "/tmp/live.vf",
    complexFilterScriptPath: "/tmp/complex.vf",
    liveVideoUrl: SACRED_LIVE_VIDEO_FEEDS.makkah_haram.hlsUrl,
    hudOverlayPngPath: "/tmp/hud-overlay.png",
    liveVideoComplexFilterScriptPath: "/tmp/live.video.complex.vf",
    rtmpDestination: "rtmp://a.rtmp.youtube.com/live2/secret-key",
    audio: {
      kind: "pcm_relay",
      url: "http://127.0.0.1:49999/pcm",
      displayLabel: "Surah 001",
      isInfinite: true,
      httpProxy: null,
      audioHeaders: null,
    },
  });
  assert.ok(liveArgs.includes(SACRED_LIVE_VIDEO_FEEDS.makkah_haram.hlsUrl));
  assert.ok(liveArgs.includes("/tmp/hud-overlay.png"));
  assert.ok(liveArgs.includes("/tmp/live.video.complex.vf"));
  assert.ok(liveArgs.includes("zerolatency"));
  assert.equal(liveArgs.includes("-loop"), false);
  assert.equal(liveArgs.includes("-reconnect"), false);
});
