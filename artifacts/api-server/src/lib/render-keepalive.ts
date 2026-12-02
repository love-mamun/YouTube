import { eq } from "drizzle-orm";
import { db, appConfigTable } from "@workspace/db";
import { isPrivateOrLoopbackHost } from "./youtube-live";
import { getConfig } from "./app-config";
import { logger } from "./logger";

export const RENDER_KEEPALIVE_DB_KEY = "RENDER_KEEPALIVE_CONFIG";
export const RENDER_KEEPALIVE_INTERVAL_MINUTES = 10;
const KEEPALIVE_INTERVAL_MS = RENDER_KEEPALIVE_INTERVAL_MINUTES * 60 * 1000;

export interface KeepAliveConfigState {
  enabled: boolean;
  targetUrl: string | null;
  intervalMinutes: number;
  lastPingAt: string | null;
  lastStatus: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
}

export interface KeepAlivePublicStatus extends KeepAliveConfigState {
  autoDetectedUrl: string | null;
  effectiveTargetUrl: string | null;
  timerActive: boolean;
}

let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
let pingInFlight = false;
let cachedPublicOriginHint: string | null = null;

export function notePublicRequestOrigin(origin: string | null | undefined): void {
  if (!origin) return;
  const check = validateKeepAliveUrl(origin);
  if (check.ok) {
    cachedPublicOriginHint = check.normalizedUrl;
  }
}

export function getAutoDetectedKeepAliveUrl(dbAppUrl?: string | null): string | null {
  const candidates = [
    dbAppUrl,
    process.env.RENDER_EXTERNAL_URL,
    process.env.APP_URL,
    process.env.REPLIT_DOMAINS
      ? `https://${process.env.REPLIT_DOMAINS.split(",")[0]?.trim()}`
      : null,
    cachedPublicOriginHint,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const res = validateKeepAliveUrl(raw);
    if (res.ok) return res.normalizedUrl;
  }
  return null;
}

export function validateKeepAliveUrl(
  raw: string
): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Public app URL is required." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid URL format. Example: https://your-app.onrender.com" };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Only https:// or http:// URLs are allowed." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Embedded URL credentials are not allowed." };
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return {
      ok: false,
      error: "Render keep-alive requires your public URL (not localhost or private network IPs).",
    };
  }

  if (!parsed.pathname || parsed.pathname === "/") {
    parsed.pathname = "/api/healthz";
  }

  return { ok: true, normalizedUrl: parsed.toString() };
}

function defaultState(): KeepAliveConfigState {
  return {
    enabled: Boolean(process.env.RENDER_EXTERNAL_URL),
    targetUrl: null,
    intervalMinutes: RENDER_KEEPALIVE_INTERVAL_MINUTES,
    lastPingAt: null,
    lastStatus: null,
    lastLatencyMs: null,
    lastError: null,
  };
}

async function readStoredConfig(): Promise<KeepAliveConfigState> {
  try {
    const [row] = await db
      .select({ value: appConfigTable.value })
      .from(appConfigTable)
      .where(eq(appConfigTable.key, RENDER_KEEPALIVE_DB_KEY))
      .limit(1);

    if (!row?.value) return defaultState();
    const parsed = JSON.parse(row.value) as Partial<KeepAliveConfigState>;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : Boolean(process.env.RENDER_EXTERNAL_URL),
      targetUrl: typeof parsed.targetUrl === "string" && parsed.targetUrl.trim() ? parsed.targetUrl.trim() : null,
      intervalMinutes: RENDER_KEEPALIVE_INTERVAL_MINUTES,
      lastPingAt: typeof parsed.lastPingAt === "string" ? parsed.lastPingAt : null,
      lastStatus: typeof parsed.lastStatus === "number" ? parsed.lastStatus : null,
      lastLatencyMs: typeof parsed.lastLatencyMs === "number" ? parsed.lastLatencyMs : null,
      lastError: typeof parsed.lastError === "string" ? parsed.lastError : null,
    };
  } catch {
    return defaultState();
  }
}

async function writeStoredConfig(state: KeepAliveConfigState): Promise<void> {
  const payload = JSON.stringify({
    ...state,
    intervalMinutes: RENDER_KEEPALIVE_INTERVAL_MINUTES,
  });
  await db
    .insert(appConfigTable)
    .values({ key: RENDER_KEEPALIVE_DB_KEY, value: payload })
    .onConflictDoUpdate({
      target: appConfigTable.key,
      set: { value: payload, updatedAt: new Date() },
    });
}

function syncKeepAliveTimer(enabled: boolean): void {
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
  if (!enabled) return;

  keepAliveTimer = setInterval(() => {
    void executeScheduledKeepAlivePing();
  }, KEEPALIVE_INTERVAL_MS);
  keepAliveTimer.unref?.();
}

async function executeScheduledKeepAlivePing(): Promise<void> {
  const cfg = await readStoredConfig();
  if (!cfg.enabled) {
    syncKeepAliveTimer(false);
    return;
  }
  await pingKeepAliveTargetNow();
}

export async function getKeepAliveStatus(): Promise<KeepAlivePublicStatus> {
  const [cfg, dbAppUrl] = await Promise.all([readStoredConfig(), getConfig("APP_URL")]);
  const autoDetectedUrl = getAutoDetectedKeepAliveUrl(dbAppUrl);
  const effectiveTargetUrl = cfg.targetUrl ?? autoDetectedUrl;
  return {
    ...cfg,
    autoDetectedUrl,
    effectiveTargetUrl,
    timerActive: keepAliveTimer !== null,
  };
}

export async function updateKeepAliveConfig(input: {
  enabled: boolean;
  targetUrl?: string | null;
}): Promise<KeepAlivePublicStatus> {
  const current = await readStoredConfig();
  let nextTargetUrl: string | null = null;

  if (typeof input.targetUrl === "string" && input.targetUrl.trim().length > 0) {
    const check = validateKeepAliveUrl(input.targetUrl);
    if (!check.ok) throw new Error(check.error);
    nextTargetUrl = check.normalizedUrl;
  }

  const nextState: KeepAliveConfigState = {
    ...current,
    enabled: Boolean(input.enabled),
    targetUrl: nextTargetUrl,
    intervalMinutes: RENDER_KEEPALIVE_INTERVAL_MINUTES,
    ...(input.enabled ? {} : { lastError: null }),
  };

  await writeStoredConfig(nextState);
  syncKeepAliveTimer(nextState.enabled);

  return getKeepAliveStatus();
}

export async function pingKeepAliveTargetNow(): Promise<KeepAlivePublicStatus> {
  if (pingInFlight) {
    return getKeepAliveStatus();
  }

  pingInFlight = true;
  const started = Date.now();
  const [cfg, dbAppUrl] = await Promise.all([readStoredConfig(), getConfig("APP_URL")]);
  const autoDetected = getAutoDetectedKeepAliveUrl(dbAppUrl);
  const resolvedTarget = cfg.targetUrl ?? autoDetected;

  try {
    if (!resolvedTarget) {
      const nextState: KeepAliveConfigState = {
        ...cfg,
        lastPingAt: new Date().toISOString(),
        lastStatus: null,
        lastLatencyMs: null,
        lastError: "No public URL detected. Enter your Render https://... URL and Save.",
      };
      await writeStoredConfig(nextState);
      return getKeepAliveStatus();
    }

    const check = validateKeepAliveUrl(resolvedTarget);
    if (!check.ok) {
      const nextState: KeepAliveConfigState = {
        ...cfg,
        lastPingAt: new Date().toISOString(),
        lastStatus: null,
        lastLatencyMs: null,
        lastError: check.error,
      };
      await writeStoredConfig(nextState);
      return getKeepAliveStatus();
    }

    const res = await fetch(check.normalizedUrl, {
      method: "GET",
      headers: {
        "User-Agent": "N3XUS-KeepAlive/1.0",
        Accept: "application/json,text/plain,*/*",
      },
      signal: AbortSignal.timeout(15_000),
    });

    const latencyMs = Date.now() - started;
    const nextState: KeepAliveConfigState = {
      ...cfg,
      lastPingAt: new Date().toISOString(),
      lastStatus: res.status,
      lastLatencyMs: latencyMs,
      lastError: res.ok ? null : `Endpoint returned HTTP ${res.status}`,
    };
    await writeStoredConfig(nextState);

    if (!res.ok) {
      logger.warn({ url: check.normalizedUrl, status: res.status, latencyMs }, "Render keep-alive ping returned non-2xx");
    } else {
      logger.info({ url: check.normalizedUrl, status: res.status, latencyMs }, "Render keep-alive ping succeeded");
    }
    return getKeepAliveStatus();
  } catch (err) {
    const latencyMs = Date.now() - started;
    const errMsg = err instanceof Error ? err.message : "Ping request failed";
    const nextState: KeepAliveConfigState = {
      ...cfg,
      lastPingAt: new Date().toISOString(),
      lastStatus: null,
      lastLatencyMs: latencyMs,
      lastError: errMsg.slice(0, 240),
    };
    await writeStoredConfig(nextState);
    logger.warn({ url: resolvedTarget, err: errMsg }, "Render keep-alive ping failed");
    return getKeepAliveStatus();
  } finally {
    pingInFlight = false;
  }
}

export async function startRenderKeepAliveScheduler(): Promise<void> {
  const cfg = await readStoredConfig();
  syncKeepAliveTimer(cfg.enabled);
  if (cfg.enabled) {
    logger.info(
      { intervalMinutes: RENDER_KEEPALIVE_INTERVAL_MINUTES, target: cfg.targetUrl ?? getAutoDetectedKeepAliveUrl() },
      "Render 10-minute keep-alive scheduler started"
    );
  }
}
