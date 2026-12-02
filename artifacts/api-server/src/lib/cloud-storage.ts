import { eq } from "drizzle-orm";
import { db, appConfigTable } from "@workspace/db";
import type { S3Client } from "@aws-sdk/client-s3";
import { createDriveClient, createJwtClient, createOAuth2Client } from "./google-clients";
import { isLowRamMode } from "./resource-guard";
import { createReadStream, createWriteStream, statSync } from "fs";
import { pipeline } from "stream/promises";
import { PassThrough, Readable } from "stream";
import * as net from "net";
import * as path from "path";
import { getConfig } from "./app-config";
import { logger } from "./logger";

let s3ModPromise: Promise<typeof import("@aws-sdk/client-s3")> | null = null;
let libStorageModPromise: Promise<typeof import("@aws-sdk/lib-storage")> | null = null;

function getS3Mod() {
  if (!s3ModPromise) {
    s3ModPromise = import("@aws-sdk/client-s3");
  }
  return s3ModPromise;
}

function getLibStorageMod() {
  if (!libStorageModPromise) {
    libStorageModPromise = import("@aws-sdk/lib-storage");
  }
  return libStorageModPromise;
}

export const CLOUD_STORAGE_CONFIG_KEY = "CLOUD_STORAGE_CONFIG";
export const CLOUD_STORAGE_GDRIVE_TOKENS_KEY = "CLOUD_STORAGE_GDRIVE_TOKENS";

export type CloudStorageProvider = "none" | "r2" | "s3" | "gdrive";
export type GDriveAuthMode = "oauth" | "service_account";

export interface CloudStorageConfig {
  provider: CloudStorageProvider;
  offloadAfterProcess: boolean;
  deleteAfterPublish: boolean;
  // Cloudflare R2 & S3-Compatible
  accountId: string;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  // Google Drive
  gdriveAuthMode: GDriveAuthMode;
  gdriveFolderId: string;
  gdriveServiceAccountJson: string;
  gdriveClientId: string;
  gdriveClientSecret: string;
  updatedAt?: string;
}

export interface GDriveOAuthTokens {
  accessToken: string;
  refreshToken: string | null;
  email: string | null;
  updatedAt: string;
}

export interface MaskedCloudStorageStatus {
  provider: CloudStorageProvider;
  label: string;
  configured: boolean;
  offloadAfterProcess: boolean;
  deleteAfterPublish: boolean;
  accountId: string;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  maskedAccessKeyId: string | null;
  hasSecretAccessKey: boolean;
  forcePathStyle: boolean;
  gdriveAuthMode: GDriveAuthMode;
  gdriveFolderId: string;
  hasServiceAccountJson: boolean;
  serviceAccountEmail: string | null;
  gdriveConnected: boolean;
  gdriveEmail: string | null;
  gdriveOAuthReady: boolean;
  hasCustomGDriveClient: boolean;
  updatedAt: string | null;
}

export interface CloudStorageInputPayload {
  provider?: string;
  offloadAfterProcess?: boolean;
  deleteAfterPublish?: boolean;
  accountId?: string;
  endpoint?: string;
  region?: string;
  bucket?: string;
  prefix?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
  gdriveAuthMode?: string;
  gdriveFolderId?: string;
  gdriveServiceAccountJson?: string;
  gdriveClientId?: string;
  gdriveClientSecret?: string;
}

export function defaultCloudStorageConfig(): CloudStorageConfig {
  return {
    provider: "none",
    offloadAfterProcess: true,
    deleteAfterPublish: true,
    accountId: "",
    endpoint: "",
    region: "auto",
    bucket: "",
    prefix: "n3xus-videos",
    accessKeyId: "",
    secretAccessKey: "",
    forcePathStyle: false,
    gdriveAuthMode: "oauth",
    gdriveFolderId: "",
    gdriveServiceAccountJson: "",
    gdriveClientId: "",
    gdriveClientSecret: "",
  };
}

export function getCloudProviderLabel(provider: CloudStorageProvider | string | null | undefined): string {
  switch (provider) {
    case "r2":
      return "Cloudflare R2";
    case "s3":
      return "S3-Compatible";
    case "gdrive":
      return "Google Drive";
    default:
      return "Local Only";
  }
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "::1" ||
    host === "::" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  ) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  if (net.isIPv6(host)) {
    if (host === "::1" || host === "::" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) {
      return true;
    }
  }
  return false;
}

export function validateCloudEndpointUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Endpoint URL is required." };
  let parsed: URL;
  try {
    parsed = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
  } catch {
    return { ok: false, error: "Invalid endpoint URL format." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Endpoint must use https:// or http://." };
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return { ok: false, error: "Private or loopback endpoint hosts are not allowed." };
  }
  return { ok: true, url: `${parsed.protocol}//${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, "")}` };
}

export function normalizeR2Endpoint(accountIdOrUrl: string): string {
  const trimmed = accountIdOrUrl.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) {
    const v = validateCloudEndpointUrl(trimmed);
    return v.ok ? v.url : "";
  }
  const cleanId = trimmed.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!cleanId) return "";
  return `https://${cleanId}.r2.cloudflarestorage.com`;
}

export function extractDriveFolderId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const urlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (urlMatch?.[1]) return urlMatch[1];
  const idParam = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParam?.[1]) return idParam[1];
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, "");
}

export function parseServiceAccountJson(
  raw: string
): { ok: true; clientEmail: string; privateKey: string; normalizedJson: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Service account JSON is empty." };
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "Invalid JSON — paste the complete Google Service Account .json key file." };
  }
  if (parsed.type !== "service_account") {
    return { ok: false, error: "JSON must be a Google Service Account key (type: \"service_account\")." };
  }
  const clientEmail = typeof parsed.client_email === "string" ? parsed.client_email.trim() : "";
  const privateKey = typeof parsed.private_key === "string" ? parsed.private_key : "";
  if (!clientEmail || !privateKey.includes("BEGIN PRIVATE KEY")) {
    return { ok: false, error: "Service account JSON is missing client_email or private_key." };
  }
  return {
    ok: true,
    clientEmail,
    privateKey,
    normalizedJson: JSON.stringify(parsed),
  };
}

export function maskSecretTail(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 6) return "••••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function buildCloudObjectKey(prefix: string, jobId: number, filename = "video.mp4"): string {
  const cleanPrefix = prefix
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/[^a-zA-Z0-9/_-]/g, "-");
  const safeName = path
    .basename(filename)
    .replace(/[^a-zA-Z0-9._-]/g, "-") || "video.mp4";
  const base = `job-${jobId}-${Date.now()}-${safeName}`;
  return cleanPrefix ? `${cleanPrefix}/${base}` : base;
}

export function validateAndMergeCloudStorageConfig(
  incoming: CloudStorageInputPayload,
  existing: CloudStorageConfig | null
): { ok: true; config: CloudStorageConfig } | { ok: false; error: string } {
  const base = existing ?? defaultCloudStorageConfig();
  const rawProvider = (incoming.provider ?? base.provider ?? "none").trim().toLowerCase();
  const provider: CloudStorageProvider =
    rawProvider === "r2" || rawProvider === "s3" || rawProvider === "gdrive" || rawProvider === "none"
      ? rawProvider
      : "none";

  const offloadAfterProcess =
    typeof incoming.offloadAfterProcess === "boolean"
      ? incoming.offloadAfterProcess
      : base.offloadAfterProcess;
  const deleteAfterPublish =
    typeof incoming.deleteAfterPublish === "boolean"
      ? incoming.deleteAfterPublish
      : base.deleteAfterPublish;

  const accountId =
    incoming.accountId !== undefined ? incoming.accountId.trim() : base.accountId;
  const bucket = incoming.bucket !== undefined ? incoming.bucket.trim() : base.bucket;
  const prefix =
    incoming.prefix !== undefined
      ? incoming.prefix.trim().replace(/^\/+|\/+$/g, "")
      : base.prefix;
  const accessKeyId =
    incoming.accessKeyId !== undefined ? incoming.accessKeyId.trim() : base.accessKeyId;
  const secretAccessKey =
    incoming.secretAccessKey !== undefined && incoming.secretAccessKey.trim() !== ""
      ? incoming.secretAccessKey.trim()
      : base.secretAccessKey;
  const forcePathStyle =
    typeof incoming.forcePathStyle === "boolean" ? incoming.forcePathStyle : base.forcePathStyle;

  let endpoint = incoming.endpoint !== undefined ? incoming.endpoint.trim() : base.endpoint;
  let region = incoming.region !== undefined ? incoming.region.trim() : base.region;

  if (provider === "r2") {
    if (!endpoint && accountId) {
      endpoint = normalizeR2Endpoint(accountId);
    } else if (endpoint) {
      endpoint = normalizeR2Endpoint(endpoint);
    }
    if (!region) region = "auto";
    if (!endpoint) {
      return { ok: false, error: "Cloudflare R2 requires either your Account ID or S3 endpoint URL." };
    }
    const epCheck = validateCloudEndpointUrl(endpoint);
    if (!epCheck.ok) return epCheck;
    endpoint = epCheck.url;
    if (!bucket) return { ok: false, error: "R2 Bucket name is required." };
    if (!accessKeyId || !secretAccessKey) {
      return { ok: false, error: "R2 Access Key ID and Secret Access Key are required." };
    }
  } else if (provider === "s3") {
    const epCheck = validateCloudEndpointUrl(endpoint);
    if (!epCheck.ok) return epCheck;
    endpoint = epCheck.url;
    if (!region) region = "us-east-1";
    if (!bucket) return { ok: false, error: "Bucket name is required." };
    if (!accessKeyId || !secretAccessKey) {
      return { ok: false, error: "S3 Access Key ID and Secret Access Key are required." };
    }
  }

  const gdriveAuthMode: GDriveAuthMode =
    incoming.gdriveAuthMode === "service_account" ||
    (incoming.gdriveAuthMode === undefined && base.gdriveAuthMode === "service_account")
      ? "service_account"
      : "oauth";
  const gdriveFolderId =
    incoming.gdriveFolderId !== undefined
      ? extractDriveFolderId(incoming.gdriveFolderId)
      : base.gdriveFolderId;
  let gdriveServiceAccountJson = base.gdriveServiceAccountJson;
  if (incoming.gdriveServiceAccountJson !== undefined && incoming.gdriveServiceAccountJson.trim() !== "") {
    const parsedSa = parseServiceAccountJson(incoming.gdriveServiceAccountJson);
    if (!parsedSa.ok) return parsedSa;
    gdriveServiceAccountJson = parsedSa.normalizedJson;
  }
  const gdriveClientId =
    incoming.gdriveClientId !== undefined ? incoming.gdriveClientId.trim() : base.gdriveClientId;
  const gdriveClientSecret =
    incoming.gdriveClientSecret !== undefined && incoming.gdriveClientSecret.trim() !== ""
      ? incoming.gdriveClientSecret.trim()
      : base.gdriveClientSecret;

  if (provider === "gdrive" && gdriveAuthMode === "service_account" && !gdriveServiceAccountJson) {
    return {
      ok: false,
      error: "Paste your Google Service Account JSON key (or switch Google Drive auth mode to OAuth).",
    };
  }

  return {
    ok: true,
    config: {
      provider,
      offloadAfterProcess,
      deleteAfterPublish,
      accountId,
      endpoint,
      region: region || (provider === "r2" ? "auto" : "us-east-1"),
      bucket,
      prefix: prefix || "n3xus-videos",
      accessKeyId,
      secretAccessKey,
      forcePathStyle,
      gdriveAuthMode,
      gdriveFolderId,
      gdriveServiceAccountJson,
      gdriveClientId,
      gdriveClientSecret,
      updatedAt: new Date().toISOString(),
    },
  };
}

export function isCloudStorageReady(
  cfg: CloudStorageConfig,
  gdriveOAuth: GDriveOAuthTokens | null
): boolean {
  if (cfg.provider === "r2" || cfg.provider === "s3") {
    return Boolean(cfg.endpoint && cfg.bucket && cfg.accessKeyId && cfg.secretAccessKey);
  }
  if (cfg.provider === "gdrive") {
    if (cfg.gdriveAuthMode === "service_account") {
      return Boolean(cfg.gdriveServiceAccountJson);
    }
    return Boolean(gdriveOAuth?.accessToken || gdriveOAuth?.refreshToken);
  }
  return false;
}

export function maskCloudStorageStatus(
  cfg: CloudStorageConfig,
  gdriveOAuth: GDriveOAuthTokens | null,
  hasYouTubeOAuthClient: boolean
): MaskedCloudStorageStatus {
  let serviceAccountEmail: string | null = null;
  if (cfg.gdriveServiceAccountJson) {
    const parsed = parseServiceAccountJson(cfg.gdriveServiceAccountJson);
    if (parsed.ok) serviceAccountEmail = parsed.clientEmail;
  }

  return {
    provider: cfg.provider,
    label: getCloudProviderLabel(cfg.provider),
    configured: isCloudStorageReady(cfg, gdriveOAuth),
    offloadAfterProcess: cfg.offloadAfterProcess,
    deleteAfterPublish: cfg.deleteAfterPublish,
    accountId: cfg.accountId,
    endpoint: cfg.endpoint,
    region: cfg.region,
    bucket: cfg.bucket,
    prefix: cfg.prefix,
    maskedAccessKeyId: maskSecretTail(cfg.accessKeyId),
    hasSecretAccessKey: Boolean(cfg.secretAccessKey),
    forcePathStyle: cfg.forcePathStyle,
    gdriveAuthMode: cfg.gdriveAuthMode,
    gdriveFolderId: cfg.gdriveFolderId,
    hasServiceAccountJson: Boolean(cfg.gdriveServiceAccountJson),
    serviceAccountEmail,
    gdriveConnected: Boolean(gdriveOAuth?.accessToken || gdriveOAuth?.refreshToken),
    gdriveEmail: gdriveOAuth?.email ?? null,
    gdriveOAuthReady: Boolean(
      (cfg.gdriveClientId && cfg.gdriveClientSecret) || hasYouTubeOAuthClient
    ),
    hasCustomGDriveClient: Boolean(cfg.gdriveClientId && cfg.gdriveClientSecret),
    updatedAt: cfg.updatedAt ?? null,
  };
}

// ── DB Persistence ───────────────────────────────────────────────────────────

export async function getCloudStorageConfig(): Promise<CloudStorageConfig> {
  try {
    const [row] = await db
      .select({ value: appConfigTable.value })
      .from(appConfigTable)
      .where(eq(appConfigTable.key, CLOUD_STORAGE_CONFIG_KEY))
      .limit(1);
    if (!row?.value) return defaultCloudStorageConfig();
    const parsed = JSON.parse(row.value) as Partial<CloudStorageConfig>;
    return { ...defaultCloudStorageConfig(), ...parsed };
  } catch {
    return defaultCloudStorageConfig();
  }
}

export async function saveCloudStorageConfig(cfg: CloudStorageConfig): Promise<void> {
  const payload = JSON.stringify({ ...cfg, updatedAt: new Date().toISOString() });
  await db
    .insert(appConfigTable)
    .values({ key: CLOUD_STORAGE_CONFIG_KEY, value: payload })
    .onConflictDoUpdate({
      target: appConfigTable.key,
      set: { value: payload, updatedAt: new Date() },
    });
}

export async function clearCloudStorageConfig(): Promise<void> {
  await db.delete(appConfigTable).where(eq(appConfigTable.key, CLOUD_STORAGE_CONFIG_KEY));
}

export async function getGDriveOAuthTokens(): Promise<GDriveOAuthTokens | null> {
  try {
    const [row] = await db
      .select({ value: appConfigTable.value })
      .from(appConfigTable)
      .where(eq(appConfigTable.key, CLOUD_STORAGE_GDRIVE_TOKENS_KEY))
      .limit(1);
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value) as GDriveOAuthTokens;
    if (!parsed?.accessToken && !parsed?.refreshToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveGDriveOAuthTokens(tokens: GDriveOAuthTokens): Promise<void> {
  const payload = JSON.stringify(tokens);
  await db
    .insert(appConfigTable)
    .values({ key: CLOUD_STORAGE_GDRIVE_TOKENS_KEY, value: payload })
    .onConflictDoUpdate({
      target: appConfigTable.key,
      set: { value: payload, updatedAt: new Date() },
    });
}

export async function clearGDriveOAuthTokens(): Promise<void> {
  await db.delete(appConfigTable).where(eq(appConfigTable.key, CLOUD_STORAGE_GDRIVE_TOKENS_KEY));
}

export async function getCloudStorageMaskedStatus(): Promise<MaskedCloudStorageStatus> {
  const [cfg, gdriveOAuth, ytClientId, ytClientSecret] = await Promise.all([
    getCloudStorageConfig(),
    getGDriveOAuthTokens(),
    getConfig("YOUTUBE_CLIENT_ID"),
    getConfig("YOUTUBE_CLIENT_SECRET"),
  ]);
  return maskCloudStorageStatus(cfg, gdriveOAuth, Boolean(ytClientId?.trim() && ytClientSecret?.trim()));
}

export async function getActiveCloudOffloadSummary(): Promise<{
  provider: CloudStorageProvider | null;
  label: string | null;
  offloadAfterProcess: boolean;
}> {
  const [cfg, gdriveOAuth] = await Promise.all([
    getCloudStorageConfig(),
    getGDriveOAuthTokens(),
  ]);
  if (cfg.provider === "none" || !isCloudStorageReady(cfg, gdriveOAuth)) {
    return { provider: null, label: null, offloadAfterProcess: false };
  }
  return {
    provider: cfg.provider,
    label: getCloudProviderLabel(cfg.provider),
    offloadAfterProcess: cfg.offloadAfterProcess,
  };
}

// ── Google Drive OAuth & Client Helpers ──────────────────────────────────────

async function resolveOriginFromRequest(req?: {
  protocol?: string;
  get: (name: string) => string | undefined;
}): Promise<string> {
  const configuredAppUrl = (await getConfig("APP_URL"))?.trim();
  const domains = process.env.REPLIT_DOMAINS?.split(",") ?? [];
  const primaryDomain = domains[0];
  let reqOrigin: string | null = null;
  if (req) {
    const host = req.get("x-forwarded-host") || req.get("host");
    if (host) {
      const proto = (req.get("x-forwarded-proto") || req.protocol || "https")
        .split(",")[0]
        .trim();
      reqOrigin = `${proto}://${host}`;
    }
  }
  const rawBase =
    configuredAppUrl ||
    process.env.RENDER_EXTERNAL_URL ||
    reqOrigin ||
    (primaryDomain ? `https://${primaryDomain}` : "http://localhost:3000");
  return rawBase.replace(/\/+$/, "");
}

async function resolveGDriveOAuthCredentials(cfg: CloudStorageConfig) {
  if (cfg.gdriveClientId && cfg.gdriveClientSecret) {
    return {
      clientId: cfg.gdriveClientId.trim(),
      clientSecret: cfg.gdriveClientSecret.trim(),
    };
  }
  const clientId = (await getConfig("YOUTUBE_CLIENT_ID"))?.trim();
  const clientSecret = (await getConfig("YOUTUBE_CLIENT_SECRET"))?.trim();
  if (!clientId || !clientSecret) {
    throw new Error(
      "Google OAuth Client ID and Secret are not configured. Save YouTube / Google Cloud OAuth credentials in Settings first."
    );
  }
  return { clientId, clientSecret };
}

export async function getGDriveOAuthUrl(req?: {
  protocol?: string;
  get: (name: string) => string | undefined;
}): Promise<string> {
  const cfg = await getCloudStorageConfig();
  const { clientId, clientSecret } = await resolveGDriveOAuthCredentials(cfg);
  const redirectBase = await resolveOriginFromRequest(req);
  const oauth2 = createOAuth2Client(
    clientId,
    clientSecret,
    `${redirectBase}/api/auth/gdrive/callback`
  );
  return oauth2.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: ["https://www.googleapis.com/auth/drive.file"],
  });
}

export async function handleGDriveOAuthCallback(
  code: string,
  req?: { protocol?: string; get: (name: string) => string | undefined }
): Promise<{ email: string | null }> {
  const cfg = await getCloudStorageConfig();
  const { clientId, clientSecret } = await resolveGDriveOAuthCredentials(cfg);
  const redirectBase = await resolveOriginFromRequest(req);
  const oauth2 = createOAuth2Client(
    clientId,
    clientSecret,
    `${redirectBase}/api/auth/gdrive/callback`
  );
  const { tokens } = await oauth2.getToken(code);
  if (!tokens.access_token) {
    throw new Error("Google did not return an access token for Drive.");
  }
  oauth2.setCredentials(tokens);

  const drive = createDriveClient(oauth2);
  let email: string | null = null;
  try {
    const about = await drive.about.get({ fields: "user(emailAddress)" });
    email = about.data.user?.emailAddress ?? null;
  } catch {
    // Non-fatal
  }

  const existingTokens = await getGDriveOAuthTokens();
  await saveGDriveOAuthTokens({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? existingTokens?.refreshToken ?? null,
    email: email ?? existingTokens?.email ?? null,
    updatedAt: new Date().toISOString(),
  });

  if (cfg.provider === "none") {
    cfg.provider = "gdrive";
    cfg.gdriveAuthMode = "oauth";
    await saveCloudStorageConfig(cfg);
  }

  return { email };
}

async function getDriveClient(cfg: CloudStorageConfig) {
  if (cfg.gdriveAuthMode === "service_account") {
    const parsed = parseServiceAccountJson(cfg.gdriveServiceAccountJson);
    if (!parsed.ok) throw new Error(parsed.error);
    const jwt = createJwtClient({
      email: parsed.clientEmail,
      key: parsed.privateKey,
      scopes: ["https://www.googleapis.com/auth/drive"],
    });
    return createDriveClient(jwt);
  }

  const stored = await getGDriveOAuthTokens();
  if (!stored) {
    throw new Error("Google Drive is not connected. Click 'Connect Google Drive' in Settings.");
  }
  const { clientId, clientSecret } = await resolveGDriveOAuthCredentials(cfg);
  const oauth2 = createOAuth2Client(clientId, clientSecret);
  oauth2.setCredentials({
    access_token: stored.accessToken,
    refresh_token: stored.refreshToken ?? undefined,
  });
  oauth2.on("tokens", async (refreshed) => {
    if (refreshed.access_token) {
      await saveGDriveOAuthTokens({
        accessToken: refreshed.access_token,
        refreshToken: refreshed.refresh_token ?? stored.refreshToken,
        email: stored.email,
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
    }
  });
  return createDriveClient(oauth2);
}

async function buildS3Client(cfg: CloudStorageConfig): Promise<S3Client> {
  const { S3Client: S3ClientCtor } = await getS3Mod();
  return new S3ClientCtor({
    region: cfg.region || (cfg.provider === "r2" ? "auto" : "us-east-1"),
    endpoint: cfg.endpoint,
    forcePathStyle: cfg.provider === "s3" ? cfg.forcePathStyle : false,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
}

// ── Connection Test ──────────────────────────────────────────────────────────

export interface CloudStorageTestResult {
  ok: boolean;
  provider: CloudStorageProvider;
  label: string;
  latencyMs: number;
  message: string;
  details?: string;
}

export async function testCloudStorageConnection(
  overridePayload?: CloudStorageInputPayload
): Promise<CloudStorageTestResult> {
  const existing = await getCloudStorageConfig();
  let cfg = existing;
  if (overridePayload) {
    const merged = validateAndMergeCloudStorageConfig(overridePayload, existing);
    if (!merged.ok) {
      throw new Error(merged.error);
    }
    cfg = merged.config;
  }

  if (cfg.provider === "none") {
    throw new Error("Select Cloudflare R2, S3-Compatible, or Google Drive before testing.");
  }

  const startedAt = Date.now();

  if (cfg.provider === "r2" || cfg.provider === "s3") {
    const { HeadBucketCommand, PutObjectCommand, DeleteObjectCommand } = await getS3Mod();
    const client = await buildS3Client(cfg);
    await client.send(new HeadBucketCommand({ Bucket: cfg.bucket }));
    const probeKey = `${cfg.prefix ? `${cfg.prefix.replace(/\/+$/, "")}/` : ""}_n3xus_probe_${Date.now()}.txt`;
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucket,
        Key: probeKey,
        Body: "ok",
        ContentType: "text/plain",
      })
    );
    await client.send(
      new DeleteObjectCommand({
        Bucket: cfg.bucket,
        Key: probeKey,
      })
    );
    const latencyMs = Date.now() - startedAt;
    return {
      ok: true,
      provider: cfg.provider,
      label: getCloudProviderLabel(cfg.provider),
      latencyMs,
      message: `Bucket "${cfg.bucket}" reachable with read/write/delete permissions (${latencyMs} ms).`,
      details: cfg.endpoint,
    };
  }

  // Google Drive
  const drive = await getDriveClient(cfg);
  const aboutRes = await drive.about.get({
    fields: "user(emailAddress,displayName),storageQuota(limit,usage)",
  });
  const email = aboutRes.data.user?.emailAddress ?? "Connected Drive";
  const limitBytes = Number(aboutRes.data.storageQuota?.limit ?? 0);
  const usageBytes = Number(aboutRes.data.storageQuota?.usage ?? 0);
  let quotaSummary = "Unlimited / Shared Drive";
  if (limitBytes > 0) {
    const freeGB = Math.max(0, (limitBytes - usageBytes) / (1024 ** 3));
    const totalGB = limitBytes / (1024 ** 3);
    quotaSummary = `${freeGB.toFixed(2)} GB free of ${totalGB.toFixed(1)} GB`;
  }

  if (cfg.gdriveFolderId) {
    const folder = await drive.files.get({
      fileId: cfg.gdriveFolderId,
      supportsAllDrives: true,
      fields: "id,name,mimeType",
    });
    if (folder.data.mimeType !== "application/vnd.google-apps.folder") {
      throw new Error(`Target ID "${cfg.gdriveFolderId}" is not a Google Drive folder.`);
    }
  }

  const latencyMs = Date.now() - startedAt;
  return {
    ok: true,
    provider: "gdrive",
    label: "Google Drive",
    latencyMs,
    message: `Connected to Google Drive (${email}) — ${quotaSummary}.`,
    details: cfg.gdriveFolderId ? `Folder ID: ${cfg.gdriveFolderId}` : "Root / App folder",
  };
}

// ── Streaming Upload, Read Stream, Temp Download & Delete ────────────────────

export interface CloudUploadResult {
  provider: Exclude<CloudStorageProvider, "none">;
  key: string;
  url: string | null;
  bytes: number;
}

export async function uploadLocalFileToCloudStorage(
  jobId: number,
  filePath: string,
  opts?: { signal?: AbortSignal }
): Promise<CloudUploadResult> {
  const cfg = await getCloudStorageConfig();
  if (cfg.provider === "none") {
    throw new Error("Cloud storage provider is set to Local Only.");
  }

  const bytes = statSync(filePath).size;
  const filename = path.basename(filePath);

  if (cfg.provider === "r2" || cfg.provider === "s3") {
    const { Upload } = await getLibStorageMod();
    const client = await buildS3Client(cfg);
    const key = buildCloudObjectKey(cfg.prefix, jobId, filename);
    const s3PartSize = isLowRamMode() ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
    const upload = new Upload({
      client,
      params: {
        Bucket: cfg.bucket,
        Key: key,
        Body: createReadStream(filePath),
        ContentType: "video/mp4",
      },
      // Low-RAM bounds: 5 MB parts in low-RAM mode, 1 concurrent part at a time
      partSize: s3PartSize,
      queueSize: 1,
      leavePartsOnError: false,
    });

    if (opts?.signal) {
      if (opts.signal.aborted) {
        throw new Error("[CANCELLED] Stopped by user");
      }
      const onAbort = () => {
        void upload.abort().catch(() => {});
      };
      opts.signal.addEventListener("abort", onAbort, { once: true });
      try {
        await upload.done();
      } finally {
        opts.signal.removeEventListener("abort", onAbort);
      }
    } else {
      await upload.done();
    }

    const endpointClean = cfg.endpoint.replace(/\/+$/, "");
    const url = `${endpointClean}/${cfg.bucket}/${key}`;
    logger.info({ jobId, provider: cfg.provider, key, bytes }, "Uploaded video to S3/R2 cloud storage");
    return { provider: cfg.provider, key, url, bytes };
  }

  // Google Drive streaming upload
  const drive = await getDriveClient(cfg);
  const res = await drive.files.create(
    {
      requestBody: {
        name: `n3xus-job-${jobId}-${filename}`,
        ...(cfg.gdriveFolderId ? { parents: [cfg.gdriveFolderId] } : {}),
      },
      media: {
        mimeType: "video/mp4",
        body: createReadStream(filePath),
      },
      supportsAllDrives: true,
      fields: "id, name, size, webViewLink",
    },
    opts?.signal ? { signal: opts.signal } : undefined
  );

  const fileId = res.data.id;
  if (!fileId) {
    throw new Error("Google Drive upload succeeded without returning a file ID.");
  }
  const webUrl = res.data.webViewLink ?? `https://drive.google.com/file/d/${fileId}/view`;
  logger.info({ jobId, provider: "gdrive", fileId, bytes }, "Uploaded video to Google Drive");
  return { provider: "gdrive", key: fileId, url: webUrl, bytes };
}

export async function openCloudVideoReadableStream(
  provider: string,
  key: string,
  signal?: AbortSignal
): Promise<{ stream: Readable; contentLength: number | null; contentType: string }> {
  const cfg = await getCloudStorageConfig();

  if (provider === "r2" || provider === "s3") {
    const { GetObjectCommand } = await getS3Mod();
    const client = await buildS3Client({
      ...cfg,
      provider: provider as "r2" | "s3",
    });
    const obj = await client.send(
      new GetObjectCommand({ Bucket: cfg.bucket, Key: key }),
      signal ? { abortSignal: signal } : undefined
    );
    if (!obj.Body) {
      throw new Error(`Cloud storage object "${key}" has empty body.`);
    }
    const stream =
      obj.Body instanceof Readable
        ? obj.Body
        : Readable.from(obj.Body as AsyncIterable<Uint8Array>);
    return {
      stream,
      contentLength: typeof obj.ContentLength === "number" ? obj.ContentLength : null,
      contentType: obj.ContentType || "video/mp4",
    };
  }

  if (provider === "gdrive") {
    const drive = await getDriveClient(cfg);
    const metaRes = await drive.files
      .get({ fileId: key, supportsAllDrives: true, fields: "size,mimeType" })
      .catch(() => null);
    const rawSize = metaRes?.data?.size ? Number(metaRes.data.size) : NaN;

    const mediaRes = await drive.files.get(
      { fileId: key, alt: "media", supportsAllDrives: true },
      { responseType: "stream", ...(signal ? { signal } : {}) }
    );
    return {
      stream: mediaRes.data as unknown as Readable,
      contentLength: !Number.isNaN(rawSize) && rawSize > 0 ? rawSize : null,
      contentType: metaRes?.data?.mimeType || "video/mp4",
    };
  }

  throw new Error(`Unsupported cloud storage provider: ${provider}`);
}

export async function downloadCloudVideoToTempFile(
  provider: string,
  key: string,
  destPath: string,
  signal?: AbortSignal
): Promise<string> {
  const { stream } = await openCloudVideoReadableStream(provider, key, signal);
  const out = createWriteStream(destPath);
  await pipeline(stream, out, signal ? { signal } : undefined);
  return destPath;
}

export async function deleteCloudVideoObject(provider: string, key: string): Promise<void> {
  const cfg = await getCloudStorageConfig();
  if (provider === "r2" || provider === "s3") {
    if (!cfg.endpoint || !cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) return;
    const { DeleteObjectCommand } = await getS3Mod();
    const client = await buildS3Client({ ...cfg, provider: provider as "r2" | "s3" });
    await client.send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key }));
    return;
  }
  if (provider === "gdrive") {
    const drive = await getDriveClient(cfg);
    await drive.files.delete({ fileId: key, supportsAllDrives: true });
  }
}

export async function uploadStreamToCloudStorage(
  jobId: number,
  inputStream: Readable,
  opts?: {
    filename?: string;
    contentType?: string;
    signal?: AbortSignal;
    onBytes?: (totalBytes: number) => void;
  }
): Promise<CloudUploadResult> {
  const cfg = await getCloudStorageConfig();
  if (cfg.provider === "none") {
    throw new Error("Cloud storage provider is set to Local Only.");
  }

  const filename = opts?.filename || `job-${jobId}.mp4`;
  const contentType = opts?.contentType || "video/mp4";

  let totalBytes = 0;
  let lastReported = 0;
  const meter = new PassThrough();
  inputStream.on("data", (chunk: Buffer) => {
    totalBytes += chunk.length;
    if (opts?.onBytes && totalBytes - lastReported >= 1024 * 1024) {
      lastReported = totalBytes;
      opts.onBytes(totalBytes);
    }
  });
  inputStream.on("error", (err) => {
    if (!meter.destroyed) meter.destroy(err);
  });
  inputStream.pipe(meter);

  if (cfg.provider === "r2" || cfg.provider === "s3") {
    const { Upload } = await getLibStorageMod();
    const client = await buildS3Client(cfg);
    const key = buildCloudObjectKey(cfg.prefix, jobId, filename);
    const s3PartSize = isLowRamMode() ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
    const upload = new Upload({
      client,
      params: {
        Bucket: cfg.bucket,
        Key: key,
        Body: meter,
        ContentType: contentType,
      },
      // Low-RAM streaming bounds: 5 MB parts in low-RAM mode, 1 concurrent part
      partSize: s3PartSize,
      queueSize: 1,
      leavePartsOnError: false,
    });

    if (opts?.signal) {
      if (opts.signal.aborted) {
        meter.destroy(new Error("[CANCELLED] Stopped by user"));
        throw new Error("[CANCELLED] Stopped by user");
      }
      const onAbort = () => {
        meter.destroy(new Error("[CANCELLED] Stopped by user"));
        void upload.abort().catch(() => {});
      };
      opts.signal.addEventListener("abort", onAbort, { once: true });
      try {
        await upload.done();
      } finally {
        opts.signal.removeEventListener("abort", onAbort);
      }
    } else {
      await upload.done();
    }

    opts?.onBytes?.(totalBytes);
    const endpointClean = cfg.endpoint.replace(/\/+$/, "");
    const url = `${endpointClean}/${cfg.bucket}/${key}`;
    logger.info({ jobId, provider: cfg.provider, key, bytes: totalBytes }, "Streamed video directly to S3/R2 cloud storage");
    return { provider: cfg.provider, key, url, bytes: totalBytes };
  }

  // Google Drive direct stream upload (zero local disk)
  const drive = await getDriveClient(cfg);
  const res = await drive.files.create(
    {
      requestBody: {
        name: `n3xus-job-${jobId}-${filename}`,
        ...(cfg.gdriveFolderId ? { parents: [cfg.gdriveFolderId] } : {}),
      },
      media: {
        mimeType: contentType,
        body: meter,
      },
      supportsAllDrives: true,
      fields: "id, name, size, webViewLink",
    },
    opts?.signal ? { signal: opts.signal } : undefined
  );

  const fileId = res.data.id;
  if (!fileId) {
    throw new Error("Google Drive direct stream upload succeeded without returning a file ID.");
  }
  const reportedSize = res.data.size ? Number(res.data.size) : totalBytes;
  const finalBytes = !Number.isNaN(reportedSize) && reportedSize > 0 ? reportedSize : totalBytes;
  opts?.onBytes?.(finalBytes);
  const webUrl = res.data.webViewLink ?? `https://drive.google.com/file/d/${fileId}/view`;
  logger.info({ jobId, provider: "gdrive", fileId, bytes: finalBytes }, "Streamed video directly to Google Drive");
  return { provider: "gdrive", key: fileId, url: webUrl, bytes: finalBytes };
}

export async function getCloudVideoSize(
  provider: string,
  key: string
): Promise<number | null> {
  const cfg = await getCloudStorageConfig();

  if (provider === "r2" || provider === "s3") {
    const { HeadObjectCommand } = await getS3Mod();
    const client = await buildS3Client({ ...cfg, provider: provider as "r2" | "s3" });
    const head = await client.send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }));
    return typeof head.ContentLength === "number" && head.ContentLength > 0
      ? head.ContentLength
      : null;
  }

  if (provider === "gdrive") {
    const drive = await getDriveClient(cfg);
    const meta = await drive.files.get({
      fileId: key,
      supportsAllDrives: true,
      fields: "size",
    });
    const sz = meta.data.size ? Number(meta.data.size) : NaN;
    return !Number.isNaN(sz) && sz > 0 ? sz : null;
  }

  return null;
}

export async function readCloudVideoRange(
  provider: string,
  key: string,
  start: number,
  endInclusive: number,
  signal?: AbortSignal
): Promise<Buffer> {
  const cfg = await getCloudStorageConfig();
  const rangeHeader = `bytes=${start}-${endInclusive}`;

  if (provider === "r2" || provider === "s3") {
    const { GetObjectCommand } = await getS3Mod();
    const client = await buildS3Client({ ...cfg, provider: provider as "r2" | "s3" });
    const obj = await client.send(
      new GetObjectCommand({ Bucket: cfg.bucket, Key: key, Range: rangeHeader }),
      signal ? { abortSignal: signal } : undefined
    );
    if (!obj.Body) {
      throw new Error(`Empty range response from cloud object "${key}"`);
    }
    const stream =
      obj.Body instanceof Readable
        ? obj.Body
        : Readable.from(obj.Body as AsyncIterable<Uint8Array>);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  if (provider === "gdrive") {
    const drive = await getDriveClient(cfg);
    const res = await drive.files.get(
      { fileId: key, alt: "media", supportsAllDrives: true },
      {
        responseType: "arraybuffer",
        headers: { Range: rangeHeader },
        ...(signal ? { signal } : {}),
      }
    );
    return Buffer.from(res.data as ArrayBuffer);
  }

  throw new Error(`Unsupported cloud storage provider: ${provider}`);
}
