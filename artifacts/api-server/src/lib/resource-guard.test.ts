import test from "node:test";
import assert from "node:assert/strict";
import {
  acquireDirectUploadSlot,
  acquireProcessingSlot,
  appendBoundedTail,
  classifyMemoryPressure,
  getDirectPassThroughHighWaterMark,
  getFacebookChunkSizeBytes,
  getFacebookResumableThresholdBytes,
  getLiveMemoryStats,
  getMainServerOldSpaceLimitMB,
  getMaxConcurrentDirectUploads,
  getProcessingQueueInfo,
  getYtDlpChildNodeHeapLimitMB,
  getYtDlpLowRamArgs,
  parseCgroupMemoryValue,
} from "./resource-guard";
import { isMissingYtDlpBinaryError } from "./ytdlp-downloader";

test("low-RAM bounds shrink chunk & buffer sizes for 512 MB containers", () => {
  assert.equal(getFacebookChunkSizeBytes(true), 4 * 1024 * 1024);
  assert.equal(getFacebookChunkSizeBytes(false), 16 * 1024 * 1024);

  // Even a 5 MB video uses chunked resumable upload instead of single-shot readFile() + Blob copy
  assert.equal(getFacebookResumableThresholdBytes(true), 4 * 1024 * 1024);
  assert.ok(5 * 1024 * 1024 >= getFacebookResumableThresholdBytes(true));

  assert.equal(getDirectPassThroughHighWaterMark(true), 512 * 1024);
  assert.equal(getMaxConcurrentDirectUploads(true), 1);
  assert.equal(getMaxConcurrentDirectUploads(false), 2);
});

test("container heap caps keep main API & child Node EJS processes within 512 MB", () => {
  assert.equal(getMainServerOldSpaceLimitMB(512), 160);
  assert.equal(getMainServerOldSpaceLimitMB(1024), 256);
  assert.equal(getMainServerOldSpaceLimitMB(4096), 512);

  assert.equal(getYtDlpChildNodeHeapLimitMB(512), 160);
  assert.equal(getYtDlpChildNodeHeapLimitMB(4096), 256);
});

test("getYtDlpLowRamArgs enforces single-fragment bounded buffering in low-RAM mode", () => {
  assert.deepEqual(getYtDlpLowRamArgs(true, false), [
    "--concurrent-fragments",
    "1",
    "--buffer-size",
    "16K",
    "--http-chunk-size",
    "4M",
  ]);
  assert.deepEqual(getYtDlpLowRamArgs(false, true), ["--concurrent-fragments", "1"]);
  assert.deepEqual(getYtDlpLowRamArgs(false, false), ["--concurrent-fragments", "2"]);
});

test("appendBoundedTail prevents unbounded stdout/stderr accumulation", () => {
  let acc = "";
  for (let i = 0; i < 100; i++) {
    acc = appendBoundedTail(acc, `line-${i.toString().padStart(4, "0")}\n`, 128);
    assert.ok(acc.length <= 128);
  }
  assert.ok(acc.includes("line-0099"));
  assert.equal(appendBoundedTail("abc", "defghijk", 4), "hijk");
  assert.equal(appendBoundedTail("abc", "def", 0), "");
});

test("acquireDirectUploadSlot serializes with acquireProcessingSlot in low-RAM mode", async () => {
  const events: string[] = [];
  const releaseJob = await acquireProcessingSlot(701);
  events.push("job-acquired");

  let directResolved = false;
  const directPromise = acquireDirectUploadSlot(88, undefined, true).then((rel) => {
    directResolved = true;
    events.push("direct-acquired");
    return rel;
  });

  await new Promise((r) => setTimeout(r, 20));
  assert.equal(directResolved, false);
  assert.equal(getProcessingQueueInfo().activeJobId, 701);
  assert.deepEqual(getProcessingQueueInfo().queuedJobIds, []);

  releaseJob();
  const releaseDirect = await directPromise;
  assert.equal(directResolved, true);
  assert.equal(getProcessingQueueInfo().activeJobId, null);
  assert.deepEqual(events, ["job-acquired", "direct-acquired"]);
  releaseDirect();
});

test("isMissingYtDlpBinaryError detects missing python module or binary without blaming proxies", () => {
  assert.equal(isMissingYtDlpBinaryError("/usr/bin/python3: No module named yt_dlp"), true);
  assert.equal(isMissingYtDlpBinaryError("spawn yt-dlp ENOENT"), true);
  assert.equal(isMissingYtDlpBinaryError("ERROR: [youtube] Sign in to confirm you're not a bot"), false);
});

test("parseCgroupMemoryValue and classifyMemoryPressure handle cgroup limits and pressure bands", () => {
  assert.equal(parseCgroupMemoryValue("536870912\n"), 512);
  assert.equal(parseCgroupMemoryValue("max\n"), null);
  assert.equal(parseCgroupMemoryValue(""), null);
  assert.equal(parseCgroupMemoryValue("0"), null);
  assert.equal(parseCgroupMemoryValue(String(64 * 1024 * 1024 * 1024)), null);

  assert.equal(classifyMemoryPressure(0), "nominal");
  assert.equal(classifyMemoryPressure(64), "nominal");
  assert.equal(classifyMemoryPressure(65), "elevated");
  assert.equal(classifyMemoryPressure(81), "elevated");
  assert.equal(classifyMemoryPressure(82), "critical");
  assert.equal(classifyMemoryPressure(100), "critical");

  const stats = getLiveMemoryStats();
  assert.ok(stats.containerLimitMB >= 1);
  assert.ok(stats.containerUsedMB >= stats.processRssMB);
  assert.ok(stats.usagePct >= 0 && stats.usagePct <= 100);
  assert.ok(["nominal", "elevated", "critical"].includes(stats.pressureLevel));
  assert.ok(["cgroup", "process_rss"].includes(stats.source));
});

