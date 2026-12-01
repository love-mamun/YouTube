import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFragmentedMp4PipeArgs,
  buildYouTubeDirectSnippet,
  computeStaggeredScheduleSlots,
  extractFilenameTitleFromUrl,
  validateDirectPublishUrl,
  validateThumbnailDataUrl,
} from "./direct-publisher";

test("validateDirectPublishUrl allows public HTTPS/HTTP video URLs and rejects private/loopback/invalid URLs", () => {
  assert.equal(validateDirectPublishUrl("https://cdn.example.com/videos/demo.mp4").ok, true);
  assert.equal(validateDirectPublishUrl("http://media.example.org/stream.m3u8").ok, true);

  assert.equal(validateDirectPublishUrl("").ok, false);
  assert.equal(validateDirectPublishUrl("ftp://cdn.example.com/demo.mp4").ok, false);
  assert.equal(validateDirectPublishUrl("http://localhost:3000/v.mp4").ok, false);
  assert.equal(validateDirectPublishUrl("http://127.0.0.1/v.mp4").ok, false);
  assert.equal(validateDirectPublishUrl("http://192.168.0.10/v.mp4").ok, false);
  assert.equal(validateDirectPublishUrl("https://user:pass@cdn.example.com/v.mp4").ok, false);
});

test("validateThumbnailDataUrl checks base64 image mime type and YouTube 2 MB limit", () => {
  assert.equal(validateThumbnailDataUrl(null).ok, true);

  const tinyValid = `data:image/jpeg;base64,${Buffer.alloc(512, 0xff).toString("base64")}`;
  const resValid = validateThumbnailDataUrl(tinyValid);
  assert.equal(resValid.ok, true);
  if (resValid.ok) {
    assert.equal(resValid.mimeType, "image/jpeg");
    assert.equal(resValid.bytes, 512);
  }

  const badMime = `data:image/svg+xml;base64,${Buffer.alloc(300, 0x41).toString("base64")}`;
  assert.equal(validateThumbnailDataUrl(badMime).ok, false);

  const tooBig = `data:image/png;base64,${Buffer.alloc(2 * 1024 * 1024 + 50, 0x11).toString("base64")}`;
  assert.equal(validateThumbnailDataUrl(tooBig).ok, false);
});

test("computeStaggeredScheduleSlots deduplicates URLs, filters invalid lines, and spaces slots evenly", () => {
  const slots = computeStaggeredScheduleSlots({
    urlsText: [
      "https://cdn.example.com/video-one.mp4",
      "http://localhost/evil.mp4",
      "https://cdn.example.com/video-one.mp4",
      "https://cdn.example.com/video-two.mp4",
    ].join("\n"),
    startAtIso: "2026-12-01T10:00:00.000Z",
    intervalMinutes: 120,
  });

  assert.equal(slots.length, 2);
  assert.equal(slots[0].url, "https://cdn.example.com/video-one.mp4");
  assert.equal(slots[0].scheduledAt, "2026-12-01T10:00:00.000Z");
  assert.equal(slots[1].url, "https://cdn.example.com/video-two.mp4");
  assert.equal(slots[1].scheduledAt, "2026-12-01T12:00:00.000Z");
});

test("extractFilenameTitleFromUrl and buildYouTubeDirectSnippet sanitize titles, tags, and privacy cleanly", () => {
  assert.equal(
    extractFilenameTitleFromUrl("https://cdn.example.com/clips/alpine-dawn-4k.mp4?token=123"),
    "Alpine Dawn 4k"
  );

  const snippet = buildYouTubeDirectSnippet({
    title: "  <Breaking> Sunset Drive 4K  ",
    description: "Scenic sunset route",
    tags: "4k, sunset, scenic drive",
    hashtags: "#sunset #4k",
    privacyStatus: "unlisted",
  });

  assert.equal(snippet.title, "Breaking Sunset Drive 4K");
  assert.equal(snippet.privacyStatus, "unlisted");
  assert.deepEqual(snippet.tags, ["4k", "sunset", "scenic drive"]);
  assert.match(snippet.description, /#sunset #4k/);
  assert.match(snippet.description, /Tags: 4k, sunset, scenic drive/);
});

test("buildFragmentedMp4PipeArgs wires dual streams, proxy, and zero-disk fragmented MP4 stdout pipe", () => {
  const args = buildFragmentedMp4PipeArgs({
    videoUrl: "https://cdn.example.com/v.mp4",
    audioUrl: "https://cdn.example.com/a.m4a",
    videoHeaders: "User-Agent: N3XUS\r\n",
    httpProxy: "http://proxy.example.com:8080",
  });

  assert.equal(args.filter((x) => x === "-http_proxy").length, 2);
  assert.ok(args.includes("-map"));
  assert.ok(args.includes("frag_keyframe+empty_moov+default_base_moof"));
  assert.equal(args.slice(-3).join(" "), "-f mp4 pipe:1");
});
