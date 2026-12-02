import { spawn, type ChildProcess } from "child_process";
import * as http from "http";
import type { AddressInfo } from "net";
import { logger } from "./logger";

export type LiveChimeKind =
  | "pomodoro_focus"
  | "pomodoro_break"
  | "quiz_reveal"
  | "makkah_chime"
  | "sub_milestone"
  | "applause_swell"
  | "soft_bell";

const SAMPLE_RATE = 44_100;
const CHANNELS = 2;
const BYTES_PER_SAMPLE = 2; // s16le
const BYTES_PER_SEC = SAMPLE_RATE * CHANNELS * BYTES_PER_SAMPLE; // 176,400 bytes/s
const TICK_MS = 50;
const CHUNK_BYTES = Math.floor((BYTES_PER_SEC * TICK_MS) / 1000); // 8,820 bytes (aligned to 4-byte frame: 2,205 frames * 4 = 8,820)

/**
 * Generates a smooth 44.1 kHz stereo signed 16-bit PCM bell chime buffer
 * with attack/decay envelopes to prevent clicks or clipping.
 */
export function generateChimePcmBuffer(
  kind: LiveChimeKind,
  amplitude = 0.24
): Buffer {
  const safeAmp = Math.max(0.05, Math.min(0.6, amplitude));

  const notes: Array<{ freq: number; startSec: number; durationSec: number; decay: number }> =
    kind === "pomodoro_focus"
      ? [
          { freq: 523.25, startSec: 0, durationSec: 0.55, decay: 5.5 }, // C5
          { freq: 659.25, startSec: 0.16, durationSec: 0.72, decay: 4.5 }, // E5
        ]
      : kind === "pomodoro_break"
        ? [
            { freq: 659.25, startSec: 0, durationSec: 0.55, decay: 5.0 }, // E5
            { freq: 440.0, startSec: 0.2, durationSec: 0.85, decay: 3.8 }, // A4 warm bell
          ]
        : kind === "makkah_chime"
          ? [
              { freq: 293.66, startSec: 0, durationSec: 0.9, decay: 3.2 }, // D4
              { freq: 369.99, startSec: 0.18, durationSec: 0.95, decay: 3.1 }, // F#4 Hijaz flavor
              { freq: 440.0, startSec: 0.36, durationSec: 1.1, decay: 2.8 }, // A4
              { freq: 587.33, startSec: 0.56, durationSec: 1.35, decay: 2.4 }, // D5
            ]
          : kind === "sub_milestone"
            ? [
                { freq: 523.25, startSec: 0, durationSec: 0.45, decay: 5.5 }, // C5
                { freq: 659.25, startSec: 0.1, durationSec: 0.5, decay: 5.0 }, // E5
                { freq: 783.99, startSec: 0.2, durationSec: 0.6, decay: 4.5 }, // G5
                { freq: 1046.5, startSec: 0.32, durationSec: 0.9, decay: 3.4 }, // C6
              ]
            : kind === "applause_swell"
              ? [
                  { freq: 392.0, startSec: 0, durationSec: 1.1, decay: 2.6 }, // G4
                  { freq: 523.25, startSec: 0.08, durationSec: 1.2, decay: 2.5 }, // C5
                  { freq: 659.25, startSec: 0.16, durationSec: 1.25, decay: 2.3 }, // E5
                ]
              : kind === "soft_bell"
                ? [
                    { freq: 528.0, startSec: 0, durationSec: 1.35, decay: 2.6 }, // 528Hz gentle bell
                    { freq: 792.0, startSec: 0.04, durationSec: 1.1, decay: 3.1 },
                  ]
                : [
                    { freq: 783.99, startSec: 0, durationSec: 0.38, decay: 7.5 }, // G5
                    { freq: 1046.5, startSec: 0.09, durationSec: 0.48, decay: 6.0 }, // C6 crisp trivia chime
                  ];

  const totalDuration = Math.max(...notes.map((n) => n.startSec + n.durationSec));
  const totalFrames = Math.ceil(totalDuration * SAMPLE_RATE);
  const alignedFrames = Math.ceil(totalFrames / (CHUNK_BYTES / 4)) * (CHUNK_BYTES / 4);
  const buf: Buffer = Buffer.alloc(alignedFrames * 4);

  // Deterministic pseudo-random shimmer for applause_swell airy texture
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647) * 2 - 1;
  };
  let lpPrev = 0;

  for (let frame = 0; frame < alignedFrames; frame++) {
    const t = frame / SAMPLE_RATE;
    let left = 0;
    let right = 0;

    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const dt = t - n.startSec;
      if (dt < 0 || dt > n.durationSec) continue;
      const attack = Math.min(1, dt / 0.015);
      const env = attack * Math.exp(-n.decay * dt);
      const fundamental = Math.sin(2 * Math.PI * n.freq * dt);
      const overtone = 0.22 * Math.sin(2 * Math.PI * n.freq * 2 * dt) * Math.exp(-n.decay * 1.4 * dt);
      const val = (fundamental + overtone) * env * safeAmp;
      const panL = i % 2 === 0 ? 1.0 : 0.88;
      const panR = i % 2 === 0 ? 0.88 : 1.0;
      left += val * panL;
      right += val * panR;
    }

    if (kind === "applause_swell" && t <= 1.25) {
      const swellEnv = Math.sin(Math.PI * Math.min(1, t / 1.25)) * 0.25 * safeAmp;
      lpPrev = lpPrev * 0.84 + nextRand() * 0.16;
      left += lpPrev * swellEnv;
      right += lpPrev * swellEnv * 0.92;
    }

    const sL = Math.max(-32767, Math.min(32767, Math.round(left * 32767)));
    const sR = Math.max(-32767, Math.min(32767, Math.round(right * 32767)));
    const byteOffset = frame * 4;
    buf.writeInt16LE(sL, byteOffset);
    buf.writeInt16LE(sR, byteOffset + 2);
  }

  return buf;
}

const PREBUILT_CHIMES: Record<LiveChimeKind, Buffer> = {
  pomodoro_focus: generateChimePcmBuffer("pomodoro_focus"),
  pomodoro_break: generateChimePcmBuffer("pomodoro_break"),
  quiz_reveal: generateChimePcmBuffer("quiz_reveal"),
  makkah_chime: generateChimePcmBuffer("makkah_chime"),
  sub_milestone: generateChimePcmBuffer("sub_milestone"),
  applause_swell: generateChimePcmBuffer("applause_swell"),
  soft_bell: generateChimePcmBuffer("soft_bell"),
};

/**
 * Softly ducks underlying stereo 16-bit PCM music/ambient chunk while mixing a chime slice.
 */
export function mixPcmStereo16Clamp(
  baseChunk: Buffer,
  chimeSlice: Buffer,
  chimeOffset: number,
  duckGain = 0.72
): Buffer {
  const out = Buffer.from(baseChunk);
  const maxBytes = Math.min(out.length, chimeSlice.length - chimeOffset);
  for (let i = 0; i + 1 < maxBytes; i += 2) {
    const baseSample = out.readInt16LE(i);
    const chimeSample = chimeSlice.readInt16LE(chimeOffset + i);
    const mixed = Math.round(baseSample * duckGain + chimeSample);
    out.writeInt16LE(Math.max(-32767, Math.min(32767, mixed)), i);
  }
  return out;
}

export interface AudioRelayTrack {
  id: string;
  label: string;
  resolveInput: (signal: AbortSignal) => Promise<{
    kind: "lavfi" | "file" | "url";
    input: string;
    httpProxy?: string | null;
    audioHeaders?: string | null;
    loopInput?: boolean;
    cleanup?: () => Promise<void> | void;
  }>;
}

export interface LiveAudioRelayHandle {
  streamUrl: string;
  triggerChime: (kind: LiveChimeKind) => void;
  jumpToTrack: (indexZeroBased: number) => void;
  getAudioEnergyLevel: () => number;
  stop: () => Promise<void>;
}

/**
 * Starts a local loopback HTTP PCM (`s16le`, 44.1 kHz stereo) audio mixer/relay.
 * Decodes tracks sequentially without ever dropping the main FFmpeg RTMP output,
 * dynamically updates Now Playing text when tracks switch, and mixes soundboard chimes cleanly.
 */
export async function startLiveAudioPcmRelay(opts: {
  tracks: AudioRelayTrack[];
  fallbackLavfi: string;
  signal: AbortSignal;
  onTrackPlaying?: (label: string, index: number, total: number) => void;
}): Promise<LiveAudioRelayHandle> {
  const queueChunks: Buffer[] = [];
  let queuedBytes = 0;
  const MAX_QUEUE_BYTES = CHUNK_BYTES * 28; // ~1.4s cushion, < 250 KB RAM

  let activeChime: { buf: Buffer; offset: number } | null = null;
  let currentDecoder: ChildProcess | null = null;
  let stopped = false;
  let clientRes: http.ServerResponse | null = null;
  let pendingJumpIndex: number | null = null;
  let latestEnergyLevel = 0;

  const pushPcmBytes = (data: Buffer) => {
    let offset = 0;
    while (offset < data.length) {
      const remaining = data.length - offset;
      const take = Math.min(CHUNK_BYTES, remaining);
      const slice = data.subarray(offset, offset + take);
      queueChunks.push(slice);
      queuedBytes += slice.length;
      offset += take;
    }
    while (queuedBytes > MAX_QUEUE_BYTES && queueChunks.length > 0) {
      const dropped = queueChunks.shift()!;
      queuedBytes -= dropped.length;
    }
  };

  const popNextFrame = (): Buffer => {
    let frame: Buffer = Buffer.alloc(CHUNK_BYTES); // silence fallback if buffer temporarily dry
    let filled = 0;

    while (filled < CHUNK_BYTES && queueChunks.length > 0) {
      const head = queueChunks[0];
      const need = CHUNK_BYTES - filled;
      if (head.length <= need) {
        head.copy(frame, filled);
        filled += head.length;
        queuedBytes -= head.length;
        queueChunks.shift();
      } else {
        head.copy(frame, filled, 0, need);
        queueChunks[0] = head.subarray(need);
        queuedBytes -= need;
        filled += need;
      }
    }

    if (activeChime) {
      frame = mixPcmStereo16Clamp(frame, activeChime.buf, activeChime.offset);
      activeChime.offset += CHUNK_BYTES;
      if (activeChime.offset >= activeChime.buf.length) {
        activeChime = null;
      }
    }

    // Compute fast RMS energy level (0..1) sampled across the outgoing PCM frame
    let sumSq = 0;
    let samples = 0;
    for (let i = 0; i + 1 < frame.length; i += 64) {
      const s = frame.readInt16LE(i) / 32768;
      sumSq += s * s;
      samples += 1;
    }
    latestEnergyLevel = samples > 0 ? Math.min(1, Math.sqrt(sumSq / samples) * 3.2) : 0;

    return frame;
  };

  const server = http.createServer((req, res) => {
    if (req.url !== "/audio.pcm") {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    clientRes = res;
    res.on("close", () => {
      if (clientRes === res) clientRes = null;
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const streamUrl = `http://127.0.0.1:${addr.port}/audio.pcm`;

  // Real-time 50ms PCM pacer -> keeps constant 176.4 KB/s delivery even across track transitions
  let nextTickAt = Date.now() + TICK_MS;
  const paceTimer = setInterval(() => {
    if (stopped || opts.signal.aborted) return;
    const now = Date.now();
    // Send at most 2 catchup ticks per wake to avoid bursts
    let sent = 0;
    while (now >= nextTickAt - 5 && sent < 2) {
      nextTickAt += TICK_MS;
      sent += 1;
      const chunk = popNextFrame();
      if (clientRes && !clientRes.destroyed && !clientRes.writableEnded) {
        clientRes.write(chunk);
      }
    }
    if (now - nextTickAt > 500) {
      nextTickAt = now + TICK_MS;
    }
  }, 20);

  const runDecoderForSpec = (spec: {
    kind: "lavfi" | "file" | "url";
    input: string;
    httpProxy?: string | null;
    audioHeaders?: string | null;
    loopInput?: boolean;
  }): Promise<void> => {
    return new Promise<void>((resolve, reject) => {
      if (stopped || opts.signal.aborted) {
        resolve();
        return;
      }

      const args: string[] = ["-hide_banner", "-loglevel", "error", "-nostdin", "-re"];
      if (spec.kind === "lavfi") {
        args.push("-f", "lavfi", "-i", spec.input);
      } else if (spec.kind === "file") {
        if (spec.loopInput) args.push("-stream_loop", "-1");
        args.push("-i", spec.input);
      } else {
        if (spec.loopInput && !/\.m3u8(\?|$)/i.test(spec.input)) {
          args.push("-stream_loop", "-1");
        }
        if (spec.httpProxy && /^https?:\/\//i.test(spec.httpProxy)) {
          args.push("-http_proxy", spec.httpProxy);
        }
        if (!/\.m3u8(\?|$)/i.test(spec.input)) {
          args.push("-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5");
        }
        if (spec.audioHeaders) {
          args.push("-headers", spec.audioHeaders);
        }
        args.push("-i", spec.input);
      }

      args.push(
        "-vn",
        "-acodec",
        "pcm_s16le",
        "-ar",
        String(SAMPLE_RATE),
        "-ac",
        String(CHANNELS),
        "-f",
        "s16le",
        "pipe:1"
      );

      const proc = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
      currentDecoder = proc;
      let errTail = "";
      let gotBytes = false;

      const onAbort = () => {
        try {
          proc.kill("SIGTERM");
        } catch {
          /* noop */
        }
      };
      opts.signal.addEventListener("abort", onAbort, { once: true });

      proc.stdout?.on("data", (chunk: Buffer) => {
        gotBytes = true;
        pushPcmBytes(chunk);
        // Backpressure guard if decoder outpaces `-re`
        if (queuedBytes > MAX_QUEUE_BYTES * 0.85 && !proc.stdout?.isPaused()) {
          proc.stdout?.pause();
          setTimeout(() => {
            if (!stopped && proc.stdout && proc.stdout.isPaused()) {
              proc.stdout.resume();
            }
          }, 120);
        }
      });

      proc.stderr?.on("data", (d: Buffer) => {
        errTail = (errTail + d.toString("utf8")).slice(-300);
      });

      proc.on("error", (err) => {
        opts.signal.removeEventListener("abort", onAbort);
        if (currentDecoder === proc) currentDecoder = null;
        reject(err);
      });

      proc.on("close", (code) => {
        opts.signal.removeEventListener("abort", onAbort);
        if (currentDecoder === proc) currentDecoder = null;
        if (stopped || opts.signal.aborted || code === 0 || gotBytes) {
          resolve();
        } else {
          reject(new Error(errTail || `Audio decoder exited with code ${code}`));
        }
      });
    });
  };

  // Sequential endless playlist loop
  const trackList = opts.tracks;
  void (async () => {
    let consecutiveFailures = 0;
    let idx = 0;
    while (!stopped && !opts.signal.aborted) {
      if (trackList.length === 0) {
        opts.onTrackPlaying?.("Built-in Ambient Soundscape", 1, 1);
        await runDecoderForSpec({ kind: "lavfi", input: opts.fallbackLavfi }).catch(() => {});
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }

      if (pendingJumpIndex !== null) {
        idx = ((pendingJumpIndex % trackList.length) + trackList.length) % trackList.length;
        pendingJumpIndex = null;
      }

      const trackIdx = idx % trackList.length;
      const track = trackList[trackIdx];
      idx += 1;

      let cleanupFn: (() => Promise<void> | void) | undefined;
      try {
        opts.onTrackPlaying?.(track.label, trackIdx + 1, trackList.length);
        const resolved = await track.resolveInput(opts.signal);
        cleanupFn = resolved.cleanup;
        if (pendingJumpIndex !== null) {
          continue;
        }
        // Loop indefinitely only when there's a single track (otherwise advance sequentially)
        const singleTrackLoop = trackList.length === 1 && resolved.kind !== "lavfi";
        await runDecoderForSpec({
          ...resolved,
          loopInput: resolved.loopInput ?? singleTrackLoop,
        });
        consecutiveFailures = 0;
      } catch (err) {
        if (stopped || opts.signal.aborted) break;
        consecutiveFailures += 1;
        logger.warn(
          { track: track.label, trackIndex: trackIdx + 1, consecutiveFailures, err },
          "24/7 audio playlist track failed — advancing or using ambient fallback"
        );
        if (consecutiveFailures >= Math.max(3, trackList.length)) {
          // Temporary fallback so 24/7 RTMP stream never stalls or drops audio
          opts.onTrackPlaying?.("Ambient Fallback (Retrying Playlist)", 1, trackList.length);
          const fallbackTimer = setTimeout(() => {
            try {
              currentDecoder?.kill("SIGTERM");
            } catch {
              /* noop */
            }
          }, 25_000);
          await runDecoderForSpec({ kind: "lavfi", input: opts.fallbackLavfi }).catch(() => {});
          clearTimeout(fallbackTimer);
          consecutiveFailures = 0;
        }
      } finally {
        if (cleanupFn) {
          await Promise.resolve(cleanupFn()).catch(() => {});
        }
      }

      if (!stopped && !opts.signal.aborted) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  })();

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    clearInterval(paceTimer);
    if (currentDecoder) {
      try {
        currentDecoder.kill("SIGTERM");
      } catch {
        /* noop */
      }
      currentDecoder = null;
    }
    try {
      clientRes?.end();
    } catch {
      /* noop */
    }
    clientRes = null;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  };

  opts.signal.addEventListener(
    "abort",
    () => {
      void stop();
    },
    { once: true }
  );

  return {
    streamUrl,
    triggerChime: (kind: LiveChimeKind) => {
      activeChime = { buf: PREBUILT_CHIMES[kind], offset: 0 };
    },
    jumpToTrack: (indexZeroBased: number) => {
      if (stopped || trackList.length === 0) return;
      const safeIdx = ((Math.round(indexZeroBased) % trackList.length) + trackList.length) % trackList.length;
      pendingJumpIndex = safeIdx;
      // Drain buffered audio down to a ~100ms cushion so switch happens smoothly and fast
      while (queueChunks.length > 2) {
        const dropped = queueChunks.pop()!;
        queuedBytes -= dropped.length;
      }
      if (currentDecoder) {
        try {
          currentDecoder.kill("SIGTERM");
        } catch {
          /* noop */
        }
      }
    },
    getAudioEnergyLevel: () => latestEnergyLevel,
    stop,
  };
}
