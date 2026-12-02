import { motion, AnimatePresence } from "framer-motion";
import {
  useListTokens,
  useDeleteToken,
  useListChannels,
  getListTokensQueryKey,
  getListChannelsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Layout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useState, useEffect, useRef } from "react";
import {
  Youtube,
  Facebook,
  Trash2,
  Loader2,
  CheckCircle2,
  ExternalLink,
  AlertTriangle,
  Users,
  Key,
  Save,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronUp,
  Plus,
  Star,
  RefreshCw,
  Cookie,
  Info,
  ImageIcon,
  Upload,
  Lock,
  LogOut,
  ShieldCheck,
  Globe,
  Activity,
  ListFilter,
  Copy,
  Check,
  Terminal,
  GitBranch,
  HardDrive,
  RotateCcw,
  Cloud,
  Clock,
  Gauge,
  Sparkles,
} from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  previewNetscapeCookiesClient,
  previewProxyListClient,
  type CookieValidationSummary,
} from "@/lib/ytdlp-diagnostics";
import { AUTH_STATUS_QUERY_KEY, useAuthStatus } from "@/lib/use-auth-status";

function formatDateSafe(
  val: string | null | undefined,
  mode: "date" | "datetime" = "date"
): string | null {
  if (!val) return null;
  try {
    const d = new Date(val);
    if (!Number.isFinite(d.getTime())) return null;
    return mode === "datetime" ? d.toLocaleString() : d.toLocaleDateString();
  } catch {
    return null;
  }
}

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

interface YouTubeChannel {
  id: number;
  channelId: string | null;
  channelName: string;
  thumbnailUrl: string | null;
  subscriberCount: number | null;
  tokenId: number | null;
  isDefault: boolean;
  isActive: boolean;
}

interface CredentialStatus {
  set: boolean;
  source?: "db" | "env" | "none";
  updatedAt: string | null;
}
type CredentialsMap = Record<string, CredentialStatus>;

const CREDENTIAL_FIELDS = [
  {
    key: "GEMINI_API_KEY",
    label: "Gemini API Key",
    hint: "Server-side Google Gemini key for Video SEO, AI Tools, and 24/7 Live 15-category decks",
    icon: <Sparkles className="w-4 h-4 text-primary" />,
    group: "ai",
    secret: true,
  },
  {
    key: "NVIDIA_API_KEY",
    label: "NVIDIA NIM API Key (Optional)",
    hint: "Optional secondary AI key from build.nvidia.com for 24/7 Live category decks",
    icon: <Sparkles className="w-4 h-4 text-emerald-400" />,
    group: "ai",
    secret: true,
  },
  {
    key: "NVIDIA_NIM_MODEL",
    label: "NVIDIA NIM Model (Optional)",
    hint: "Default: meta/llama-3.3-70b-instruct",
    icon: <Terminal className="w-4 h-4 text-muted-foreground" />,
    group: "ai",
  },
  {
    key: "YOUTUBE_CLIENT_ID",
    label: "YouTube Client ID",
    hint: "OAuth 2.0 Client ID from Google Cloud Console",
    icon: <Youtube className="w-4 h-4 text-red-500" />,
    group: "youtube",
  },
  {
    key: "YOUTUBE_CLIENT_SECRET",
    label: "YouTube Client Secret",
    hint: "OAuth 2.0 Client Secret from Google Cloud Console",
    icon: <Youtube className="w-4 h-4 text-red-500" />,
    group: "youtube",
    secret: true,
  },
  {
    key: "FACEBOOK_APP_ID",
    label: "Facebook App ID",
    hint: "App ID from Meta for Developers console",
    icon: <Facebook className="w-4 h-4 text-blue-500" />,
    group: "facebook",
  },
  {
    key: "FACEBOOK_APP_SECRET",
    label: "Facebook App Secret",
    hint: "App Secret from Meta for Developers console",
    icon: <Facebook className="w-4 h-4 text-blue-500" />,
    group: "facebook",
    secret: true,
  },
  {
    key: "APP_URL",
    label: "Public App URL Override (Optional)",
    hint: "Public https:// URL for OAuth callbacks & Keep-Alive (e.g. https://your-app.onrender.com). Leave blank to auto-detect.",
    icon: <Globe className="w-4 h-4 text-sky-400" />,
    group: "app",
  },
] as const;

function CredentialInput({
  field,
  status,
  value,
  onChange,
}: {
  field: (typeof CREDENTIAL_FIELDS)[number];
  status: CredentialStatus | undefined;
  value: string;
  onChange: (v: string) => void;
}) {
  const [show, setShow] = useState(false);
  const isSecret = "secret" in field && field.secret;
  const sourceLabel =
    status?.source === "env" ? "Env" : status?.source === "db" ? "Settings DB" : null;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
          {field.icon}
          {field.label}
        </Label>
        {status?.set && (
          <span className="text-xs font-mono text-emerald-400 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {status.source === "env" ? "Active" : "Saved"}
            {sourceLabel && (
              <span className="text-muted-foreground">· {sourceLabel}</span>
            )}
            {status.updatedAt && formatDateSafe(status.updatedAt) && (
              <span className="text-muted-foreground tabular-nums">
                · {formatDateSafe(status.updatedAt)}
              </span>
            )}
          </span>
        )}
      </div>
      <div className="relative">
        <Input
          type={isSecret && !show ? "password" : "text"}
          placeholder={
            status?.set ? "•••••••••••••••• (enter new value to replace)" : `Enter ${field.label}`
          }
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="font-mono text-xs pr-10 bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
        />
        {isSecret && (
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide secret" : "Show secret"}
            className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
          >
            {show ? (
              <EyeOff className="w-4 h-4" />
            ) : (
              <Eye className="w-4 h-4" />
            )}
          </button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{field.hint}</p>
    </div>
  );
}

function AccountRow({
  ch,
  platform,
  onSetDefault,
  onDisconnect,
  isSettingDefault,
  isDisconnecting,
}: {
  ch: YouTubeChannel;
  platform: "youtube" | "facebook";
  onSetDefault: () => void;
  onDisconnect: () => void;
  isSettingDefault: boolean;
  isDisconnecting: boolean;
}) {
  const isYt = platform === "youtube";
  return (
    <div className="py-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3 flex-1 min-w-0">
        {ch.thumbnailUrl ? (
          <img
            src={ch.thumbnailUrl}
            alt={ch.channelName}
            className="w-10 h-10 rounded-full object-cover border border-border shrink-0"
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center shrink-0">
            {isYt ? (
              <Youtube className="w-5 h-5 text-red-500" />
            ) : (
              <Facebook className="w-5 h-5 text-blue-500" />
            )}
          </div>
        )}

        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium text-foreground truncate">
              {ch.channelName}
            </span>
            {ch.isDefault && (
              <span className="text-xs font-mono text-primary">· Default</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground font-mono mt-0.5">
            {ch.subscriberCount !== null && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Users className="w-3 h-3" />
                {ch.subscriberCount.toLocaleString()}{" "}
                {isYt ? "subscribers" : "followers"}
              </span>
            )}
            {ch.channelId && (
              <a
                href={
                  isYt
                    ? `https://www.youtube.com/channel/${ch.channelId}`
                    : `https://www.facebook.com/${ch.channelId}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline inline-flex items-center gap-1"
              >
                Open {isYt ? "channel" : "page"}
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {!ch.isDefault && (
          <Button
            size="sm"
            variant="outline"
            onClick={onSetDefault}
            disabled={isSettingDefault}
            className="text-xs font-medium gap-1.5 min-h-[40px] border-border bg-muted/40 hover:bg-muted"
          >
            {isSettingDefault ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Star className="w-3.5 h-3.5" />
            )}
            Set Default
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={onDisconnect}
          disabled={isDisconnecting}
          className="text-xs font-medium gap-1.5 min-h-[40px] text-destructive hover:text-destructive hover:bg-destructive/10"
        >
          {isDisconnecting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Trash2 className="w-3.5 h-3.5" />
          )}
          Remove
        </Button>
      </div>
    </div>
  );
}

export default function Settings() {
  const { authed, isLoading: authChecking, invalidateAuth } = useAuthStatus();
  const { data: tokens } = useListTokens({
    query: { queryKey: getListTokensQueryKey(), enabled: authed },
  });
  useListChannels({
    query: { queryKey: getListChannelsQueryKey(), enabled: authed },
  });
  const safeTokens = Array.isArray(tokens) ? tokens : [];

  const [ytChannels, setYtChannels] = useState<YouTubeChannel[]>([]);
  const [ytLoading, setYtLoading] = useState(true);
  const [fbPages, setFbPages] = useState<YouTubeChannel[]>([]);
  const [fbLoading, setFbLoading] = useState(true);
  const [fbOauthMsg, setFbOauthMsg] = useState<{
    type: "success" | "error" | "no_pages";
    text: string;
  } | null>(null);
  const [settingDefault, setSettingDefault] = useState<number | null>(null);
  const [settingFbDefault, setSettingFbDefault] = useState<number | null>(null);
  const [disconnecting, setDisconnecting] = useState<number | null>(null);
  const [disconnectingFb, setDisconnectingFb] = useState<number | null>(null);
  const [credStatus, setCredStatus] = useState<CredentialsMap>({});
  const [credValues, setCredValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showYtSetup, setShowYtSetup] = useState(false);
  const [showFbSetup, setShowFbSetup] = useState(false);
  const [showFbManual, setShowFbManual] = useState(false);
  const [fbManualToken, setFbManualToken] = useState("");
  const [fbManualPageId, setFbManualPageId] = useState("");
  const [fbManualPageName, setFbManualPageName] = useState("");
  const [fbManualSaving, setFbManualSaving] = useState(false);
  const [fbManualError, setFbManualError] = useState<string | null>(null);
  const [fbManualOk, setFbManualOk] = useState(false);
  const [deletingCredKey, setDeletingCredKey] = useState<string | null>(null);
  const [deleteCredError, setDeleteCredError] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);

  // YouTube cookies state
  const [cookiesStatus, setCookiesStatus] = useState<{
    set: boolean;
    updatedAt: string | null;
    validation: CookieValidationSummary | null;
  }>({ set: false, updatedAt: null, validation: null });
  const [cookiesText, setCookiesText] = useState("");
  const [cookiesSaving, setCookiesSaving] = useState(false);
  const [cookiesSavedOk, setCookiesSavedOk] = useState(false);
  const [cookiesError, setCookiesError] = useState<string | null>(null);
  const [showCookiesGuide, setShowCookiesGuide] = useState(false);
  const cookiesPreview = previewNetscapeCookiesClient(cookiesText);

  // Download proxy state
  const [proxyStatus, setProxyStatus] = useState<{
    set: boolean;
    count: number;
    maskedHost: string | null;
    maskedProxies: string[];
    autoPrune: boolean;
    updatedAt: string | null;
  }>({
    set: false,
    count: 0,
    maskedHost: null,
    maskedProxies: [],
    autoPrune: false,
    updatedAt: null,
  });
  const [proxyInput, setProxyInput] = useState("");
  const [maskProxyInput, setMaskProxyInput] = useState(false);
  const [proxySaving, setProxySaving] = useState(false);
  const [proxySavedOk, setProxySavedOk] = useState(false);
  const [proxyError, setProxyError] = useState<string | null>(null);
  const [proxyPruning, setProxyPruning] = useState(false);
  const [autoPruneSaving, setAutoPruneSaving] = useState(false);
  const [deletingProxyIdx, setDeletingProxyIdx] = useState<number | null>(null);
  const [pruneResult, setPruneResult] = useState<{
    total: number;
    workingCount: number;
    removedCount: number;
    saved: boolean;
    mixedSchemeNote?: boolean;
    results: Array<{
      maskedHost: string;
      templateEntry: string | null;
      ok: boolean;
      latencyMs: number | null;
      error: string | null;
    }>;
  } | null>(null);
  const proxyPreview = previewProxyListClient(proxyInput);

  // GitHub Auto-Scraper & API Trigger state
  interface ScraperBuiltinFeed {
    id: string;
    label: string;
    protocol: "http" | "socks4" | "socks5";
    url: string;
    defaultEnabled: boolean;
  }
  interface ScraperRunReport {
    ok: boolean;
    triggeredBy: "api_token" | "settings_ui";
    ranAt: string;
    durationMs: number;
    poolReplaced: boolean;
    scrapedTotal: number;
    testedCount: number;
    workingFound: number;
    savedCount: number;
    fastestMs: number | null;
    topProxies: Array<{ maskedHost: string; latencyMs: number | null }>;
    sources: Array<{
      id: string;
      label: string;
      protocol: string;
      ok: boolean;
      parsedCount: number;
      error: string | null;
    }>;
    message: string;
  }
  const [scraperFeeds, setScraperFeeds] = useState<ScraperBuiltinFeed[]>([]);
  const [scraperEnabledIds, setScraperEnabledIds] = useState<string[]>([]);
  const [scraperCustomText, setScraperCustomText] = useState("");
  const [scraperTokenConfigured, setScraperTokenConfigured] = useState(false);
  const [scraperTokenUpdatedAt, setScraperTokenUpdatedAt] = useState<string | null>(null);
  const [revealedTriggerToken, setRevealedTriggerToken] = useState<string | null>(null);
  const [copiedTriggerType, setCopiedTriggerType] = useState<"url" | "curl" | null>(null);
  const [scraperLastRun, setScraperLastRun] = useState<ScraperRunReport | null>(null);
  const [scraperSyncing, setScraperSyncing] = useState(false);
  const [scraperSavingCfg, setScraperSavingCfg] = useState(false);
  const [scraperCfgSavedOk, setScraperCfgSavedOk] = useState(false);
  const [scraperTokenBusy, setScraperTokenBusy] = useState(false);
  const [scraperError, setScraperError] = useState<string | null>(null);
  const [showScraperSources, setShowScraperSources] = useState(false);

  // Downloader storage state
  interface StorageCandidate {
    label: string;
    path: string;
    writable: boolean;
    exists: boolean;
    totalMB: number | null;
    availableMB: number | null;
    active: boolean;
  }
  interface StorageStatusData {
    active: {
      path: string;
      persistentConfigured: boolean;
      source: "custom_db" | "env" | "default_tmp";
      totalMB: number | null;
      availableMB: number | null;
      usedMB: number | null;
    };
    envDir: string | null;
    customDbDir: string | null;
    candidates: StorageCandidate[];
  }
  const [storageInfo, setStorageInfo] = useState<StorageStatusData | null>(null);
  const [storageInput, setStorageInput] = useState("");
  const [storageSaving, setStorageSaving] = useState(false);
  const [storageSavedOk, setStorageSavedOk] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);

  // Cloud storage offload state (Cloudflare R2 · S3 · Google Drive)
  type CloudProviderType = "none" | "r2" | "s3" | "gdrive";
  interface CloudStorageStatusData {
    provider: CloudProviderType;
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
    gdriveAuthMode: "oauth" | "service_account";
    gdriveFolderId: string;
    hasServiceAccountJson: boolean;
    serviceAccountEmail: string | null;
    gdriveConnected: boolean;
    gdriveEmail: string | null;
    gdriveOAuthReady: boolean;
    hasCustomGDriveClient: boolean;
    updatedAt: string | null;
  }
  const [cloudStatus, setCloudStatus] = useState<CloudStorageStatusData | null>(null);
  const [cloudProvider, setCloudProvider] = useState<CloudProviderType>("none");
  const [cloudOffloadAfterProcess, setCloudOffloadAfterProcess] = useState(true);
  const [cloudDeleteAfterPublish, setCloudDeleteAfterPublish] = useState(true);
  const [cloudAccountId, setCloudAccountId] = useState("");
  const [cloudEndpoint, setCloudEndpoint] = useState("");
  const [cloudRegion, setCloudRegion] = useState("auto");
  const [cloudBucket, setCloudBucket] = useState("");
  const [cloudPrefix, setCloudPrefix] = useState("n3xus-videos");
  const [cloudAccessKeyId, setCloudAccessKeyId] = useState("");
  const [cloudSecretAccessKey, setCloudSecretAccessKey] = useState("");
  const [showCloudSecret, setShowCloudSecret] = useState(false);
  const [cloudForcePathStyle, setCloudForcePathStyle] = useState(false);
  const [gdriveAuthMode, setGdriveAuthMode] = useState<"oauth" | "service_account">("oauth");
  const [gdriveFolderId, setGdriveFolderId] = useState("");
  const [gdriveServiceAccountJson, setGdriveServiceAccountJson] = useState("");
  const [cloudSaving, setCloudSaving] = useState(false);
  const [cloudSavedOk, setCloudSavedOk] = useState(false);
  const [cloudTesting, setCloudTesting] = useState(false);
  const [cloudTestResult, setCloudTestResult] = useState<{
    ok: boolean;
    message: string;
    details?: string;
  } | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);

  // Diagnostics probe state
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [diagResult, setDiagResult] = useState<{
    ytDlp: { ok: boolean; version: string | null; error: string | null };
    potServer: { ok: boolean; mode: string; endpoint: string | null };
    proxy: {
      configured: boolean;
      count?: number;
      reachableCount?: number;
      maskedHost: string | null;
      proxies?: Array<{
        maskedHost: string;
        ok: boolean;
        latencyMs?: number | null;
        error: string | null;
      }>;
      ok: boolean | null;
      error: string | null;
    };
    storage?: {
      path: string;
      persistentConfigured: boolean;
      totalMB: number | null;
      availableMB: number | null;
      usedMB: number | null;
    };
    cookies: { set: boolean; validation: CookieValidationSummary | null };
    probe: {
      attempted: boolean;
      ok: boolean | null;
      maxHeight: number | null;
      has4k: boolean | null;
      clientUsed: string | null;
      errorCode: string | null;
      message: string | null;
    };
  } | null>(null);

  // Watermark logo state
  const [logoSet, setLogoSet] = useState(false);
  const [logoVersion, setLogoVersion] = useState(0);
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoOk, setLogoOk] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);

  // Render keep-alive (10-min self-ping) state
  const [keepAliveStatus, setKeepAliveStatus] = useState<{
    enabled: boolean;
    targetUrl: string | null;
    intervalMinutes: number;
    lastPingAt: string | null;
    lastStatus: number | null;
    lastLatencyMs: number | null;
    lastError: string | null;
    autoDetectedUrl: string | null;
    effectiveTargetUrl: string | null;
    timerActive: boolean;
  } | null>(null);
  const [keepAliveEnabled, setKeepAliveEnabled] = useState(false);
  const [keepAliveUrlInput, setKeepAliveUrlInput] = useState("");
  const [keepAliveSaving, setKeepAliveSaving] = useState(false);
  const [keepAlivePinging, setKeepAlivePinging] = useState(false);
  const [keepAliveSavedOk, setKeepAliveSavedOk] = useState(false);
  const [keepAliveError, setKeepAliveError] = useState<string | null>(null);

  // Live Server RAM Monitor & Auto-Cleanup state
  interface RuntimeCleanupSnapshot {
    memory: {
      containerLimitMB: number;
      containerUsedMB: number;
      usagePct: number;
      pressureLevel: "nominal" | "elevated" | "critical";
      processRssMB: number;
      heapUsedMB: number;
      source: "cgroup" | "process_rss";
    };
    disk: {
      availableMB: number | null;
      totalMB: number | null;
      usedMB: number | null;
      persistentConfigured: boolean;
    };
    policy: {
      enabled: boolean;
      ramThresholdPct: number;
      intervalMinutes: number;
    };
    lastReport: {
      trigger: string;
      ranAt: string;
      deletedFiles: number;
      deletedDirs: number;
      reclaimedMB: number;
      availableDiskMB: number | null;
    } | null;
    locks: {
      activeJobId: number | null;
      queuedCount: number;
      activeLiveBroadcastId: number | null;
      activeLiveTitle: string | null;
    };
  }
  const [runtimeCleanup, setRuntimeCleanup] = useState<RuntimeCleanupSnapshot | null>(null);
  const [autoCleanupEnabled, setAutoCleanupEnabled] = useState(true);
  const [autoCleanupRamPct, setAutoCleanupRamPct] = useState(82);
  const [autoCleanupIntervalMins, setAutoCleanupIntervalMins] = useState(15);
  const [cleanupPolicySaving, setCleanupPolicySaving] = useState(false);
  const [cleanupPolicySavedOk, setCleanupPolicySavedOk] = useState(false);
  const [cleanupRunningNow, setCleanupRunningNow] = useState(false);
  const [cleanupActionResult, setCleanupActionResult] = useState<string | null>(null);
  const [cleanupActionError, setCleanupActionError] = useState<string | null>(null);

  const queryClient = useQueryClient();

  // Auth gate
  const [authPassword, setAuthPassword] = useState("");
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const authInputRef = useRef<HTMLInputElement>(null);

  // Settings access password change state
  const [currentUnlockPw, setCurrentUnlockPw] = useState("");
  const [newUnlockPw, setNewUnlockPw] = useState("");
  const [confirmUnlockPw, setConfirmUnlockPw] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwSavedOk, setPwSavedOk] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError(null);
    try {
      const res = await fetch(`${BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ password: authPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || data.error) {
        setLoginError(data.error ?? "Incorrect password.");
        return;
      }
      queryClient.setQueryData(AUTH_STATUS_QUERY_KEY, { authed: true });
      await invalidateAuth();
      setAuthPassword("");
    } catch {
      setLoginError("Network error — try again.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    await fetch(`${BASE}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
    });
    queryClient.setQueryData(AUTH_STATUS_QUERY_KEY, { authed: false });
    await invalidateAuth();
  };

  const deleteToken = useDeleteToken({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTokensQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListChannelsQueryKey() });
      },
    },
  });

  const fetchYtChannels = async () => {
    setYtLoading(true);
    try {
      const res = await fetch(`${BASE}/api/auth/youtube/channels`, {
        credentials: "include",
      });
      if (res.ok) setYtChannels((await res.json()) as YouTubeChannel[]);
    } catch {
      /* ignore */
    } finally {
      setYtLoading(false);
    }
  };

  const fetchFbPages = async () => {
    setFbLoading(true);
    try {
      const res = await fetch(`${BASE}/api/auth/facebook/pages`, {
        credentials: "include",
      });
      if (res.ok) setFbPages((await res.json()) as YouTubeChannel[]);
    } catch {
      /* ignore */
    } finally {
      setFbLoading(false);
    }
  };

  const fetchCredStatus = async () => {
    try {
      const res = await fetch(`${BASE}/api/settings/credentials`, {
        credentials: "include",
      });
      if (res.ok) setCredStatus((await res.json()) as CredentialsMap);
    } catch {
      /* ignore */
    }
  };

  const fetchCookiesStatus = async () => {
    try {
      const res = await fetch(`${BASE}/api/settings/yt-cookies`, {
        credentials: "include",
      });
      if (res.ok) {
        setCookiesStatus(
          (await res.json()) as {
            set: boolean;
            updatedAt: string | null;
            validation: CookieValidationSummary | null;
          }
        );
      }
    } catch {
      /* ignore */
    }
  };

  const fetchProxyStatus = async () => {
    try {
      const res = await fetch(`${BASE}/api/settings/yt-proxy`, {
        credentials: "include",
      });
      if (res.ok) {
        const data = (await res.json()) as {
          set: boolean;
          count?: number;
          maskedHost: string | null;
          maskedProxies?: string[];
          autoPrune?: boolean;
          updatedAt: string | null;
        };
        setProxyStatus({
          set: Boolean(data.set),
          count: data.count ?? (data.set ? 1 : 0),
          maskedHost: data.maskedHost ?? null,
          maskedProxies: Array.isArray(data.maskedProxies)
            ? data.maskedProxies
            : data.maskedHost
            ? [data.maskedHost]
            : [],
          autoPrune: Boolean(data.autoPrune),
          updatedAt: data.updatedAt ?? null,
        });
      }
    } catch {
      /* ignore */
    }
  };

  const fetchLogoStatus = async () => {
    try {
      const res = await fetch(`${BASE}/api/settings/watermark-logo`, {
        credentials: "include",
      });
      if (res.ok) {
        const isSet = Boolean(((await res.json()) as { set: boolean }).set);
        setLogoSet(isSet);
        if (isSet) setLogoVersion((v) => v + 1);
      }
    } catch {
      /* ignore */
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoUploading(true);
    setLogoError(null);
    setLogoOk(false);
    try {
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await fetch(`${BASE}/api/settings/watermark-logo`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: dataUrl }),
      });
      if (!res.ok) {
        setLogoError(`Upload failed (${res.status})`);
        return;
      }
      setLogoOk(true);
      setLogoSet(true);
      setLogoVersion((v) => v + 1);
      setTimeout(() => setLogoOk(false), 4000);
    } catch {
      setLogoError("Network error.");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleLogoDelete = async () => {
    try {
      await fetch(`${BASE}/api/settings/watermark-logo`, {
        method: "DELETE",
        credentials: "include",
      });
      setLogoSet(false);
    } catch {
      /* ignore */
    }
  };

  const handleSaveCookies = async () => {
    if (!cookiesText.trim()) return;
    setCookiesSaving(true);
    setCookiesError(null);
    setCookiesSavedOk(false);
    try {
      const res = await fetch(`${BASE}/api/settings/yt-cookies`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookies: cookiesText }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setCookiesError(data.error ?? `Server error ${res.status}`);
        return;
      }
      setCookiesText("");
      setCookiesSavedOk(true);
      setTimeout(() => setCookiesSavedOk(false), 4000);
      await fetchCookiesStatus();
    } catch {
      setCookiesError("Network error.");
    } finally {
      setCookiesSaving(false);
    }
  };

  const handleDeleteCookies = async () => {
    try {
      await fetch(`${BASE}/api/settings/yt-cookies`, {
        method: "DELETE",
        credentials: "include",
      });
      await fetchCookiesStatus();
    } catch {
      /* ignore */
    }
  };

  const handleSaveProxy = async () => {
    if (!proxyInput.trim()) return;
    setProxySaving(true);
    setProxyError(null);
    setProxySavedOk(false);
    try {
      const res = await fetch(`${BASE}/api/settings/yt-proxy`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proxyUrl: proxyInput }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setProxyError(data.error ?? `Server error ${res.status}`);
        return;
      }
      setProxyInput("");
      setPruneResult(null);
      setProxySavedOk(true);
      setTimeout(() => setProxySavedOk(false), 4000);
      await fetchProxyStatus();
    } catch {
      setProxyError("Network error.");
    } finally {
      setProxySaving(false);
    }
  };

  const handlePruneProxies = async (mode: "editor" | "saved") => {
    if (mode === "editor" && !proxyInput.trim()) return;
    setProxyPruning(true);
    setProxyError(null);
    setPruneResult(null);
    try {
      const res = await fetch(`${BASE}/api/settings/yt-proxy/prune`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proxyUrl: mode === "editor" ? proxyInput : undefined,
          saveWorkingOnly: mode === "saved",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        total?: number;
        workingCount?: number;
        removedCount?: number;
        saved?: boolean;
        results?: Array<{
          maskedHost: string;
          templateEntry: string | null;
          ok: boolean;
          latencyMs: number | null;
          error: string | null;
        }>;
      };
      if (!res.ok) {
        setProxyError(data.error ?? `Proxy prune check failed (${res.status})`);
        return;
      }

      const results = Array.isArray(data.results) ? data.results : [];
      let mixedSchemeNote = false;

      if (mode === "editor") {
        const workingResults = results.filter((r) => r.ok);
        const templateEntries = workingResults
          .map((r) => r.templateEntry)
          .filter((v): v is string => Boolean(v));
        if (workingResults.length === 0) {
          setProxyInput("");
        } else if (templateEntries.length === workingResults.length) {
          setProxyInput(templateEntries.join(",\n"));
        } else {
          // Mixed or credential-bearing proxies: keep authenticated entries safely untouched
          mixedSchemeNote = true;
        }
      }

      setPruneResult({
        total: data.total ?? results.length,
        workingCount: data.workingCount ?? 0,
        removedCount: data.removedCount ?? 0,
        saved: Boolean(data.saved),
        mixedSchemeNote,
        results,
      });

      if (mode === "saved") {
        await fetchProxyStatus();
      }
    } catch {
      setProxyError("Network error checking proxies.");
    } finally {
      setProxyPruning(false);
    }
  };

  const handleToggleAutoPrune = async (enabled: boolean) => {
    const prev = proxyStatus.autoPrune;
    setProxyStatus((s) => ({ ...s, autoPrune: enabled }));
    setAutoPruneSaving(true);
    setProxyError(null);
    try {
      const res = await fetch(`${BASE}/api/settings/yt-proxy/autoprune`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) {
        setProxyStatus((s) => ({ ...s, autoPrune: prev }));
        setProxyError("Failed to update auto-prune preference.");
      }
    } catch {
      setProxyStatus((s) => ({ ...s, autoPrune: prev }));
      setProxyError("Network error updating auto-prune.");
    } finally {
      setAutoPruneSaving(false);
    }
  };

  const handleDeleteProxyEntry = async (idx: number, maskedHost: string) => {
    setDeletingProxyIdx(idx);
    setProxyError(null);
    try {
      const res = await fetch(`${BASE}/api/settings/yt-proxy/entry`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ index: idx, maskedHost }),
      });
      if (res.ok) {
        await fetchProxyStatus();
      }
    } catch {
      setProxyError("Failed to remove proxy entry.");
    } finally {
      setDeletingProxyIdx(null);
    }
  };

  const handleDeleteProxy = async () => {
    setProxyError(null);
    setPruneResult(null);
    try {
      await fetch(`${BASE}/api/settings/yt-proxy`, {
        method: "DELETE",
        credentials: "include",
      });
      await fetchProxyStatus();
    } catch {
      /* ignore */
    }
  };

  const handleRunDiagnostics = async (overrideProxy?: string) => {
    setDiagRunning(true);
    setDiagError(null);
    try {
      const res = await fetch(`${BASE}/api/settings/yt-diagnostics/test`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proxyUrl: overrideProxy?.trim() || undefined,
          runLiveProbe: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDiagError(
          (data as { error?: string }).error ??
            `Diagnostic check failed (${res.status})`
        );
        return;
      }
      setDiagResult(data);
    } catch {
      setDiagError("Network error running diagnostics.");
    } finally {
      setDiagRunning(false);
    }
  };

  const fetchScraperConfig = async () => {
    try {
      const res = await fetch(`${BASE}/api/settings/proxy-scraper`, {
        credentials: "include",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        builtinFeeds?: ScraperBuiltinFeed[];
        enabledFeedIds?: string[];
        customUrls?: string[];
        tokenConfigured?: boolean;
        tokenUpdatedAt?: string | null;
        lastRun?: ScraperRunReport | null;
      };
      if (Array.isArray(data.builtinFeeds)) setScraperFeeds(data.builtinFeeds);
      if (Array.isArray(data.enabledFeedIds)) setScraperEnabledIds(data.enabledFeedIds);
      if (Array.isArray(data.customUrls)) setScraperCustomText(data.customUrls.join("\n"));
      setScraperTokenConfigured(Boolean(data.tokenConfigured));
      setScraperTokenUpdatedAt(data.tokenUpdatedAt ?? null);
      setScraperLastRun(data.lastRun ?? null);
    } catch {
      /* ignore */
    }
  };

  const handleSyncGithubProxies = async () => {
    setScraperSyncing(true);
    setScraperError(null);
    try {
      const res = await fetch(`${BASE}/api/proxy-scraper/run`, {
        method: "POST",
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as ScraperRunReport & {
        error?: string;
      };
      if (!res.ok) {
        setScraperError(data.error ?? `GitHub proxy sync failed (${res.status})`);
        return;
      }
      setScraperLastRun(data);
      setPruneResult(null);
      await fetchProxyStatus();
    } catch {
      setScraperError("Network error while scraping GitHub proxy lists.");
    } finally {
      setScraperSyncing(false);
    }
  };

  const handleSaveScraperSources = async () => {
    setScraperSavingCfg(true);
    setScraperError(null);
    setScraperCfgSavedOk(false);
    try {
      const customUrls = scraperCustomText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const res = await fetch(`${BASE}/api/settings/proxy-scraper`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabledFeedIds: scraperEnabledIds,
          customUrls,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setScraperError(data.error ?? `Failed to save sources (${res.status})`);
        return;
      }
      setScraperCfgSavedOk(true);
      setTimeout(() => setScraperCfgSavedOk(false), 3500);
      await fetchScraperConfig();
    } catch {
      setScraperError("Network error saving scraper sources.");
    } finally {
      setScraperSavingCfg(false);
    }
  };

  const handleRotateScraperToken = async () => {
    setScraperTokenBusy(true);
    setScraperError(null);
    try {
      const res = await fetch(`${BASE}/api/settings/proxy-scraper/token/rotate`, {
        method: "POST",
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        updatedAt?: string;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setScraperError(data.error ?? "Failed to generate API trigger token.");
        return;
      }
      setRevealedTriggerToken(data.token);
      setScraperTokenConfigured(true);
      setScraperTokenUpdatedAt(data.updatedAt ?? new Date().toISOString());
    } catch {
      setScraperError("Network error generating API trigger token.");
    } finally {
      setScraperTokenBusy(false);
    }
  };

  const handleRevokeScraperToken = async () => {
    setScraperTokenBusy(true);
    setScraperError(null);
    try {
      const res = await fetch(`${BASE}/api/settings/proxy-scraper/token`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        setRevealedTriggerToken(null);
        setScraperTokenConfigured(false);
        setScraperTokenUpdatedAt(null);
      }
    } catch {
      setScraperError("Network error revoking API trigger token.");
    } finally {
      setScraperTokenBusy(false);
    }
  };

  const handleCopyTriggerSnippet = async (kind: "url" | "curl") => {
    if (!revealedTriggerToken || typeof window === "undefined") return;
    const baseEndpoint = `${window.location.origin}${BASE}/api/proxy-scraper/run`;
    const payload =
      kind === "url"
        ? `${baseEndpoint}?token=${encodeURIComponent(revealedTriggerToken)}`
        : `curl -X POST -H "Authorization: Bearer ${revealedTriggerToken}" "${baseEndpoint}"`;
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedTriggerType(kind);
      setTimeout(() => setCopiedTriggerType(null), 2500);
    } catch {
      setScraperError("Clipboard write blocked by browser — copy manually from the field.");
    }
  };

  const fetchStorageStatus = async () => {
    try {
      const res = await fetch(`${BASE}/api/settings/storage`, {
        credentials: "include",
      });
      if (!res.ok) return;
      const data = (await res.json()) as StorageStatusData;
      setStorageInfo(data);
      setStorageInput(data.active.path);
    } catch {
      /* ignore */
    }
  };

  const handleSaveStorage = async (overridePath?: string) => {
    const target = (overridePath ?? storageInput).trim();
    if (!target) return;
    setStorageSaving(true);
    setStorageError(null);
    setStorageSavedOk(false);
    try {
      const res = await fetch(`${BASE}/api/settings/storage`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dir: target }),
      });
      const data = (await res.json().catch(() => ({}))) as StorageStatusData & {
        error?: string;
      };
      if (!res.ok) {
        setStorageError(data.error ?? `Failed to save storage path (${res.status})`);
        return;
      }
      setStorageInfo(data);
      setStorageInput(data.active.path);
      setStorageSavedOk(true);
      setTimeout(() => setStorageSavedOk(false), 3500);
    } catch {
      setStorageError("Network error updating storage directory.");
    } finally {
      setStorageSaving(false);
    }
  };

  const handleResetStorage = async () => {
    setStorageSaving(true);
    setStorageError(null);
    setStorageSavedOk(false);
    try {
      const res = await fetch(`${BASE}/api/settings/storage`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        const data = (await res.json()) as StorageStatusData;
        setStorageInfo(data);
        setStorageInput(data.active.path);
        setStorageSavedOk(true);
        setTimeout(() => setStorageSavedOk(false), 3500);
      }
    } catch {
      setStorageError("Network error resetting storage directory.");
    } finally {
      setStorageSaving(false);
    }
  };

  const fetchCloudStorageStatus = async () => {
    try {
      const res = await fetch(`${BASE}/api/settings/cloud-storage`, {
        credentials: "include",
      });
      if (!res.ok) return;
      const data = (await res.json()) as CloudStorageStatusData;
      setCloudStatus(data);
      setCloudProvider(data.provider);
      setCloudOffloadAfterProcess(data.offloadAfterProcess);
      setCloudDeleteAfterPublish(data.deleteAfterPublish);
      setCloudAccountId(data.accountId || "");
      setCloudEndpoint(data.endpoint || "");
      setCloudRegion(data.region || (data.provider === "r2" ? "auto" : "us-east-1"));
      setCloudBucket(data.bucket || "");
      setCloudPrefix(data.prefix || "n3xus-videos");
      setCloudForcePathStyle(Boolean(data.forcePathStyle));
      setGdriveAuthMode(data.gdriveAuthMode || "oauth");
      setGdriveFolderId(data.gdriveFolderId || "");
      setCloudAccessKeyId("");
      setCloudSecretAccessKey("");
      setGdriveServiceAccountJson("");
    } catch {
      /* ignore */
    }
  };

  const buildCloudPayload = () => ({
    provider: cloudProvider,
    offloadAfterProcess: cloudOffloadAfterProcess,
    deleteAfterPublish: cloudDeleteAfterPublish,
    accountId: cloudAccountId,
    endpoint: cloudEndpoint,
    region: cloudRegion,
    bucket: cloudBucket,
    prefix: cloudPrefix,
    ...(cloudAccessKeyId.trim() ? { accessKeyId: cloudAccessKeyId.trim() } : {}),
    ...(cloudSecretAccessKey.trim() ? { secretAccessKey: cloudSecretAccessKey.trim() } : {}),
    forcePathStyle: cloudForcePathStyle,
    gdriveAuthMode,
    gdriveFolderId,
    ...(gdriveServiceAccountJson.trim()
      ? { gdriveServiceAccountJson: gdriveServiceAccountJson.trim() }
      : {}),
  });

  const handleSaveCloudStorage = async () => {
    setCloudSaving(true);
    setCloudError(null);
    setCloudSavedOk(false);
    setCloudTestResult(null);
    try {
      const res = await fetch(`${BASE}/api/settings/cloud-storage`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildCloudPayload()),
      });
      const data = (await res.json().catch(() => ({}))) as CloudStorageStatusData & {
        error?: string;
      };
      if (!res.ok) {
        setCloudError(data.error ?? `Failed to save cloud storage (${res.status})`);
        return;
      }
      setCloudStatus(data);
      setCloudAccessKeyId("");
      setCloudSecretAccessKey("");
      setGdriveServiceAccountJson("");
      setCloudSavedOk(true);
      setTimeout(() => setCloudSavedOk(false), 4000);
    } catch {
      setCloudError("Network error saving cloud storage.");
    } finally {
      setCloudSaving(false);
    }
  };

  const handleTestCloudStorage = async () => {
    setCloudTesting(true);
    setCloudError(null);
    setCloudTestResult(null);
    try {
      const res = await fetch(`${BASE}/api/settings/cloud-storage/test`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildCloudPayload()),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        details?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setCloudTestResult({
          ok: false,
          message: data.error ?? `Cloud storage test failed (${res.status})`,
        });
        return;
      }
      setCloudTestResult({
        ok: true,
        message: data.message ?? "Connection successful.",
        details: data.details,
      });
    } catch {
      setCloudTestResult({ ok: false, message: "Network error testing cloud storage." });
    } finally {
      setCloudTesting(false);
    }
  };

  const handleDisableCloudStorage = async () => {
    setCloudSaving(true);
    setCloudError(null);
    setCloudTestResult(null);
    try {
      const res = await fetch(`${BASE}/api/settings/cloud-storage`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        await fetchCloudStorageStatus();
      }
    } catch {
      setCloudError("Network error disabling cloud storage.");
    } finally {
      setCloudSaving(false);
    }
  };

  const handleDisconnectGDrive = async () => {
    setCloudSaving(true);
    setCloudError(null);
    try {
      await fetch(`${BASE}/api/auth/gdrive`, {
        method: "DELETE",
        credentials: "include",
      });
      await fetchCloudStorageStatus();
    } catch {
      setCloudError("Failed to disconnect Google Drive.");
    } finally {
      setCloudSaving(false);
    }
  };

  const fetchKeepAliveStatus = async () => {
    try {
      const res = await fetch(`${BASE}/api/settings/keepalive`, {
        credentials: "include",
      });
      if (res.ok) {
        const data = (await res.json()) as NonNullable<typeof keepAliveStatus>;
        setKeepAliveStatus(data);
        setKeepAliveEnabled(Boolean(data.enabled));
        setKeepAliveUrlInput(data.targetUrl ?? "");
      }
    } catch {
      /* ignore */
    }
  };

  const saveKeepAlive = async (enabled: boolean, targetUrl: string) => {
    setKeepAliveSaving(true);
    setKeepAliveError(null);
    setKeepAliveSavedOk(false);
    try {
      const res = await fetch(`${BASE}/api/settings/keepalive`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled,
          targetUrl: targetUrl.trim() ? targetUrl.trim() : null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as NonNullable<typeof keepAliveStatus> & {
        error?: string;
      };
      if (!res.ok) {
        setKeepAliveError(data.error ?? `Failed to save keep-alive (${res.status})`);
        return;
      }
      setKeepAliveStatus(data);
      setKeepAliveEnabled(Boolean(data.enabled));
      setKeepAliveUrlInput(data.targetUrl ?? "");
      setKeepAliveSavedOk(true);
      setTimeout(() => setKeepAliveSavedOk(false), 3500);
    } catch {
      setKeepAliveError("Network error saving Render keep-alive configuration.");
    } finally {
      setKeepAliveSaving(false);
    }
  };

  const handleToggleKeepAlive = async (next: boolean) => {
    setKeepAliveEnabled(next);
    await saveKeepAlive(next, keepAliveUrlInput);
  };

  const handlePingKeepAliveNow = async () => {
    setKeepAlivePinging(true);
    setKeepAliveError(null);
    try {
      const res = await fetch(`${BASE}/api/settings/keepalive/ping`, {
        method: "POST",
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as NonNullable<typeof keepAliveStatus> & {
        error?: string;
      };
      if (!res.ok) {
        setKeepAliveError(data.error ?? `Ping failed (${res.status})`);
        return;
      }
      setKeepAliveStatus(data);
    } catch {
      setKeepAliveError("Network error running self-ping.");
    } finally {
      setKeepAlivePinging(false);
    }
  };

  const fetchRuntimeCleanupStatus = async (syncInputs = false) => {
    try {
      const res = await fetch(`${BASE}/api/settings/runtime-cleanup`, {
        credentials: "include",
      });
      if (!res.ok) return;
      const data = (await res.json()) as RuntimeCleanupSnapshot;
      setRuntimeCleanup(data);
      if (syncInputs && data.policy) {
        setAutoCleanupEnabled(Boolean(data.policy.enabled));
        setAutoCleanupRamPct(data.policy.ramThresholdPct);
        setAutoCleanupIntervalMins(data.policy.intervalMinutes);
      }
    } catch {
      /* ignore */
    }
  };

  const handleSaveAutoCleanupPolicy = async (overrideEnabled?: boolean) => {
    const nextEnabled = typeof overrideEnabled === "boolean" ? overrideEnabled : autoCleanupEnabled;
    if (typeof overrideEnabled === "boolean") setAutoCleanupEnabled(overrideEnabled);
    setCleanupPolicySaving(true);
    setCleanupActionError(null);
    setCleanupPolicySavedOk(false);
    try {
      const res = await fetch(`${BASE}/api/settings/runtime-cleanup`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: nextEnabled,
          ramThresholdPct: autoCleanupRamPct,
          intervalMinutes: autoCleanupIntervalMins,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as RuntimeCleanupSnapshot & { error?: string };
      if (!res.ok) {
        setCleanupActionError(data.error ?? `Failed to save auto-cleanup policy (${res.status})`);
        return;
      }
      setRuntimeCleanup(data);
      setCleanupPolicySavedOk(true);
      setTimeout(() => setCleanupPolicySavedOk(false), 3500);
    } catch {
      setCleanupActionError("Network error saving auto-cleanup policy.");
    } finally {
      setCleanupPolicySaving(false);
    }
  };

  const handleRunCleanupNow = async (evictCachedVideos: boolean) => {
    setCleanupRunningNow(true);
    setCleanupActionError(null);
    setCleanupActionResult(null);
    try {
      const res = await fetch(`${BASE}/api/settings/cleanup-now`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ evictCachedVideos }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        report?: RuntimeCleanupSnapshot["lastReport"];
        snapshot?: RuntimeCleanupSnapshot;
      };
      if (!res.ok) {
        setCleanupActionError(data.error ?? `Cleanup failed (${res.status})`);
        return;
      }
      if (data.snapshot) setRuntimeCleanup(data.snapshot);
      if (data.report) {
        const items = (data.report.deletedFiles ?? 0) + (data.report.deletedDirs ?? 0);
        setCleanupActionResult(
          items > 0
            ? `Removed ${items} orphan/cached items · Freed ${data.report.reclaimedMB} MB.`
            : "Temp workspace already clean · V8/container stats refreshed."
        );
      }
      await queryClient.invalidateQueries({ queryKey: ["jobs-runtime"] });
    } catch {
      setCleanupActionError("Network error while executing server cleanup.");
    } finally {
      setCleanupRunningNow(false);
    }
  };

  useEffect(() => {
    if (!authed) return;
    fetchYtChannels();
    fetchFbPages();
    fetchCredStatus();
    fetchCookiesStatus();
    fetchProxyStatus();
    fetchScraperConfig();
    fetchStorageStatus();
    fetchCloudStorageStatus();
    fetchLogoStatus();
    fetchKeepAliveStatus();
    fetchRuntimeCleanupStatus(true);
  }, [authed]);

  useEffect(() => {
    if (!authed) return;
    const timer = setInterval(() => {
      void fetchRuntimeCleanupStatus(false);
    }, 5000);
    return () => clearInterval(timer);
  }, [authed]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauth = params.get("oauth");
    if (oauth === "youtube_connected") {
      window.history.replaceState({}, "", window.location.pathname);
      if (authed) fetchYtChannels();
      queryClient.invalidateQueries({ queryKey: getListTokensQueryKey() });
      queryClient.invalidateQueries({ queryKey: getListChannelsQueryKey() });
    } else if (oauth === "youtube_error") {
      const reason = params.get("reason");
      window.history.replaceState({}, "", window.location.pathname);
      setOauthError(
        reason
          ? `YouTube connection failed: ${reason}`
          : "YouTube connection failed. Check your Client ID and Secret are correct and the redirect URI is configured in Google Cloud Console."
      );
    } else if (oauth === "gdrive_connected") {
      window.history.replaceState({}, "", window.location.pathname);
      setCloudTestResult({
        ok: true,
        message: "Google Drive connected via OAuth. Videos can now offload directly to your 15 GB Drive.",
      });
      if (authed) fetchCloudStorageStatus();
    } else if (oauth === "gdrive_error") {
      const reason = params.get("reason");
      window.history.replaceState({}, "", window.location.pathname);
      setCloudError(
        reason
          ? `Google Drive connection failed: ${reason}`
          : "Google Drive connection failed. Make sure Drive redirect URI is added to Google Cloud Console."
      );
    } else if (oauth === "facebook_connected") {
      const pages = params.get("pages");
      window.history.replaceState({}, "", window.location.pathname);
      setFbOauthMsg({
        type: "success",
        text: `Facebook connected — ${pages ?? "1"} page${pages === "1" ? "" : "s"} imported.`,
      });
      if (authed) fetchFbPages();
      queryClient.invalidateQueries({ queryKey: getListTokensQueryKey() });
      queryClient.invalidateQueries({ queryKey: getListChannelsQueryKey() });
    } else if (oauth === "facebook_error") {
      window.history.replaceState({}, "", window.location.pathname);
      setFbOauthMsg({
        type: "error",
        text: "Facebook connection failed. Check your App ID and Secret are correct and the redirect URI is configured in Meta for Developers.",
      });
    } else if (oauth === "facebook_no_pages") {
      window.history.replaceState({}, "", window.location.pathname);
      setFbOauthMsg({
        type: "no_pages",
        text: "Logged in to Facebook but no managed Pages were found. Make sure you are an admin of at least one Facebook Page.",
      });
    }
  }, [queryClient, authed]);

  const handleSaveCredentials = async () => {
    const nonEmpty = Object.fromEntries(
      Object.entries(credValues).filter(([, v]) => v.trim() !== "")
    );
    if (Object.keys(nonEmpty).length === 0) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`${BASE}/api/settings/credentials`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credentials: nonEmpty }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setSaveError(errData.error || `Server error ${res.status}`);
        return;
      }
      setCredValues({});
      setSavedOk(true);
      setTimeout(() => setSavedOk(false), 4000);
      await fetchCredStatus();
      await fetchYtChannels();
    } catch {
      setSaveError("Network error.");
    } finally {
      setSaving(false);
    }
  };

  const handleChangeUnlockPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSavedOk(false);
    if (newUnlockPw.length < 8) {
      setPwError("New password must be at least 8 characters.");
      return;
    }
    if (newUnlockPw !== confirmUnlockPw) {
      setPwError("New password and confirmation do not match.");
      return;
    }
    setPwSaving(true);
    try {
      const res = await fetch(`${BASE}/api/auth/change-password`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: currentUnlockPw,
          newPassword: newUnlockPw,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || data.error) {
        setPwError(data.error || `Failed (${res.status})`);
        return;
      }
      setCurrentUnlockPw("");
      setNewUnlockPw("");
      setConfirmUnlockPw("");
      setPwSavedOk(true);
      setTimeout(() => setPwSavedOk(false), 4000);
    } catch {
      setPwError("Network error updating password.");
    } finally {
      setPwSaving(false);
    }
  };

  const handleDeleteCredential = async (key: string) => {
    setDeletingCredKey(key);
    setDeleteCredError(null);
    try {
      const res = await fetch(`${BASE}/api/settings/credentials/${key}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        setDeleteCredError(`Failed to remove ${key}`);
        return;
      }
      await fetchCredStatus();
      await fetchYtChannels();
    } catch {
      setDeleteCredError(`Network error removing ${key}`);
    } finally {
      setDeletingCredKey(null);
    }
  };

  const handleSetDefault = async (id: number) => {
    setSettingDefault(id);
    try {
      await fetch(`${BASE}/api/auth/youtube/channels/${id}/default`, {
        method: "POST",
        credentials: "include",
      });
      await fetchYtChannels();
    } finally {
      setSettingDefault(null);
    }
  };

  const handleDisconnect = async (id: number) => {
    setDisconnecting(id);
    try {
      await fetch(`${BASE}/api/auth/youtube/channels/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      await fetchYtChannels();
      queryClient.invalidateQueries({ queryKey: getListTokensQueryKey() });
      queryClient.invalidateQueries({ queryKey: getListChannelsQueryKey() });
    } finally {
      setDisconnecting(null);
    }
  };

  const handleFbSetDefault = async (id: number) => {
    setSettingFbDefault(id);
    try {
      await fetch(`${BASE}/api/auth/facebook/pages/${id}/default`, {
        method: "POST",
        credentials: "include",
      });
      await fetchFbPages();
    } finally {
      setSettingFbDefault(null);
    }
  };

  const handleFbDisconnect = async (id: number) => {
    setDisconnectingFb(id);
    try {
      await fetch(`${BASE}/api/auth/facebook/pages/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      await fetchFbPages();
      queryClient.invalidateQueries({ queryKey: getListTokensQueryKey() });
      queryClient.invalidateQueries({ queryKey: getListChannelsQueryKey() });
    } finally {
      setDisconnectingFb(null);
    }
  };

  const handleFbManualSave = async () => {
    if (
      !fbManualToken.trim() ||
      !fbManualPageId.trim() ||
      !fbManualPageName.trim()
    )
      return;
    setFbManualSaving(true);
    setFbManualError(null);
    setFbManualOk(false);
    try {
      const res = await fetch(`${BASE}/api/auth/facebook/manual-page`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pageToken: fbManualToken,
          pageId: fbManualPageId,
          pageName: fbManualPageName,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || data.error) {
        setFbManualError(data.error ?? `Server error ${res.status}`);
        return;
      }
      setFbManualToken("");
      setFbManualPageId("");
      setFbManualPageName("");
      setFbManualOk(true);
      setTimeout(() => setFbManualOk(false), 4000);
      setShowFbManual(false);
      await fetchFbPages();
      queryClient.invalidateQueries({ queryKey: getListTokensQueryKey() });
      queryClient.invalidateQueries({ queryKey: getListChannelsQueryKey() });
    } catch {
      setFbManualError("Network error.");
    } finally {
      setFbManualSaving(false);
    }
  };

  const ytCredsSet =
    credStatus["YOUTUBE_CLIENT_ID"]?.set &&
    credStatus["YOUTUBE_CLIENT_SECRET"]?.set;
  const fbCredsSet =
    credStatus["FACEBOOK_APP_ID"]?.set &&
    credStatus["FACEBOOK_APP_SECRET"]?.set;
  const hasUnsavedChanges = Object.values(credValues).some(
    (v) => v.trim() !== ""
  );

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (authChecking) {
    return (
      <Layout>
        <div className="flex items-center justify-center min-h-[60vh]">
          <Loader2 className="w-8 h-8 animate-spin text-primary opacity-60" />
        </div>
      </Layout>
    );
  }

  if (!authed) {
    return (
      <Layout>
        <div className="flex items-center justify-center min-h-[70vh]">
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="w-full max-w-sm"
          >
            <Card className="p-6 sm:p-8 border-border bg-card space-y-6">
              <div className="flex flex-col items-center gap-3 text-center">
                <div className="w-12 h-12 rounded-xl bg-primary/12 border border-primary/25 flex items-center justify-center">
                  <Lock className="w-6 h-6 text-primary" />
                </div>
                <div>
                  <h1 className="text-xl font-display font-semibold text-foreground">
                    Settings Access
                  </h1>
                  <p className="text-xs text-muted-foreground mt-1">
                    Enter your studio password to manage credentials and diagnostics.
                  </p>
                </div>
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Password
                  </Label>
                  <div className="relative">
                    <Input
                      ref={authInputRef}
                      type={showAuthPassword ? "text" : "password"}
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      placeholder="••••••••"
                      autoFocus
                      className="font-mono text-sm pr-11 bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAuthPassword((s) => !s)}
                      aria-label={
                        showAuthPassword ? "Hide password" : "Show password"
                      }
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {showAuthPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {loginError && (
                  <p className="text-xs text-red-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />{" "}
                    {loginError}
                  </p>
                )}

                <Button
                  type="submit"
                  className="w-full gap-2 font-medium min-h-[44px] h-11 bg-primary text-primary-foreground hover:bg-primary/90"
                  disabled={loginLoading || !authPassword}
                >
                  {loginLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  {loginLoading ? "Verifying…" : "Unlock Settings"}
                </Button>
              </form>
            </Card>
          </motion.div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="max-w-3xl space-y-6"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-display font-semibold tracking-tight text-foreground">
              Settings
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Manage download diagnostics, YouTube cookies, residential proxies, and connected publishing channels.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={handleLogout}
            className="text-xs font-medium gap-1.5 min-h-[40px] border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" /> Lock
          </Button>
        </div>

        {/* Section Jump Navigation */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {[
            { id: "section-cookies", label: "Diagnostics & Cookies" },
            { id: "section-storage", label: "Storage" },
            { id: "section-ram-cleanup", label: "RAM & Auto-Cleanup" },
            { id: "section-keepalive", label: "Render Keep-Alive" },
            { id: "section-cloud-storage", label: "Cloud Offload" },
            { id: "section-proxy", label: "Proxy" },
            { id: "section-channels", label: "Channels & Pages" },
            { id: "section-credentials", label: "API Keys & Brand" },
          ].map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => scrollToSection(sec.id)}
              className="px-3.5 min-h-[38px] rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors whitespace-nowrap shrink-0"
            >
              {sec.label}
            </button>
          ))}
        </div>

        {/* ── Diagnostics & YouTube Download Cookies ─────────────────────── */}
        <Card
          id="section-cookies"
          className="p-4 sm:p-6 border-border bg-card space-y-5 scroll-mt-20"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/12 flex items-center justify-center shrink-0 mt-0.5">
                <Cookie className="w-4 h-4 text-primary" />
              </div>
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  Download Diagnostics & YouTube Cookies
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Verify yt-dlp extraction capabilities and keep Netscape cookies fresh to clear YouTube bot verification.
                </p>
              </div>
            </div>

            {cookiesStatus.set &&
              (() => {
                const st = cookiesStatus.validation?.status;
                const isHealthy = st === "valid" || !st;
                const isWarn = st === "expiring_soon";
                return (
                  <span
                    className={`text-xs font-mono flex items-center gap-1 shrink-0 ${
                      isHealthy
                        ? "text-emerald-400"
                        : isWarn
                        ? "text-amber-400"
                        : "text-red-400"
                    }`}
                  >
                    {isHealthy ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    )}
                    {st === "valid"
                      ? "Valid"
                      : st === "expiring_soon"
                      ? "Expiring Soon"
                      : st === "expired"
                      ? "Expired"
                      : st === "missing_auth"
                      ? "Missing Auth"
                      : "Active"}
                  </span>
                );
              })()}
          </div>

          {/* Saved Cookie Health Summary */}
          {cookiesStatus.set && (
            <div
              className={`p-3.5 rounded-lg border space-y-1.5 ${
                cookiesStatus.validation?.status === "expired" ||
                cookiesStatus.validation?.status === "missing_auth"
                  ? "bg-red-500/8 border-red-500/30"
                  : cookiesStatus.validation?.status === "expiring_soon"
                  ? "bg-amber-500/8 border-amber-500/30"
                  : "bg-emerald-500/8 border-emerald-500/25"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-mono text-foreground flex-wrap">
                  {cookiesStatus.validation?.valid !== false ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                  )}
                  <span>
                    {cookiesStatus.validation
                      ? `${cookiesStatus.validation.ytCookieCount ?? 0} YouTube/Google cookies (${(cookiesStatus.validation.foundAuthCookies ?? []).length} auth keys)`
                      : "Cookie file saved"}
                  </span>
                  {cookiesStatus.updatedAt && formatDateSafe(cookiesStatus.updatedAt) && (
                    <span className="text-muted-foreground tabular-nums">
                      · Updated{" "}
                      {formatDateSafe(cookiesStatus.updatedAt)}
                    </span>
                  )}
                </div>

                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleDeleteCookies}
                  className="text-xs font-medium gap-1 min-h-[36px] text-destructive hover:text-destructive hover:bg-destructive/10 px-2.5 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </Button>
              </div>

              {cookiesStatus.validation?.earliestExpiry &&
                formatDateSafe(cookiesStatus.validation.earliestExpiry) && (
                <p className="text-xs font-mono text-muted-foreground tabular-nums">
                  Earliest auth expiry:{" "}
                  {formatDateSafe(cookiesStatus.validation.earliestExpiry)}
                  {(cookiesStatus.validation.foundAuthCookies ?? []).length >
                    0 && (
                    <>
                      {" "}
                      · Keys:{" "}
                      {(cookiesStatus.validation.foundAuthCookies ?? [])
                        .slice(0, 5)
                        .join(", ")}
                    </>
                  )}
                </p>
              )}

              {(cookiesStatus.validation?.warnings ?? []).map((w, idx) => (
                <p key={idx} className="text-xs font-mono text-amber-400">
                  {w}
                </p>
              ))}
            </div>
          )}

          {/* Cookie Paste Input */}
          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">
              Paste Netscape-format cookies (youtube.com)
            </Label>
            <Textarea
              placeholder={
                "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t...\n..."
              }
              value={cookiesText}
              onChange={(e) => setCookiesText(e.target.value)}
              className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[108px] resize-y"
              rows={4}
            />
            {cookiesPreview && (
              <div
                className={`text-xs font-mono px-3 py-2 rounded-lg border ${
                  cookiesPreview.valid
                    ? "bg-emerald-500/8 border-emerald-500/25 text-emerald-300"
                    : "bg-red-500/8 border-red-500/25 text-red-300"
                }`}
              >
                {cookiesPreview.valid ? (
                  <span>
                    Valid Netscape format: {cookiesPreview.cookieCount} rows (
                    {cookiesPreview.ytCookieCount} YouTube/Google · auth keys:{" "}
                    {cookiesPreview.foundAuthCookies.join(", ")})
                  </span>
                ) : (
                  <span>
                    {cookiesPreview.warnings[0] ??
                      "Invalid Netscape cookie text."}
                  </span>
                )}
              </div>
            )}
          </div>

          {cookiesError && (
            <div className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{cookiesError}</span>
            </div>
          )}

          {cookiesSavedOk && (
            <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg p-3">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Cookies validated and saved.</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <Button
              onClick={handleSaveCookies}
              disabled={!cookiesText.trim() || cookiesSaving}
              className="flex-1 font-medium text-sm gap-2 min-h-[44px] h-11 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {cookiesSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : cookiesSavedOk ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {cookiesSavedOk
                ? "Cookies Saved"
                : cookiesSaving
                ? "Validating & Saving…"
                : "Save Cookies"}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => handleRunDiagnostics()}
              disabled={diagRunning}
              className="font-medium text-sm gap-2 min-h-[44px] h-11 border-border bg-muted/40 hover:bg-muted"
            >
              {diagRunning ? (
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
              ) : (
                <Activity className="w-4 h-4 text-primary" />
              )}
              {diagRunning ? "Testing Setup…" : "Test Download Setup"}
            </Button>
          </div>

          {diagError && (
            <div className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{diagError}</span>
            </div>
          )}

          {/* Download Capabilities Matrix */}
          {diagResult && (
            <div className="rounded-lg border border-border bg-muted/25 overflow-hidden">
              <div className="divide-y divide-border text-xs font-mono">
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-muted-foreground">yt-dlp Engine</span>
                  <span
                    className={`tabular-nums ${
                      diagResult.ytDlp.ok ? "text-emerald-400" : "text-red-400"
                    }`}
                  >
                    {diagResult.ytDlp.ok ? diagResult.ytDlp.version : "Missing"}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-muted-foreground">PO Token Server</span>
                  <span
                    className={
                      diagResult.potServer.ok
                        ? "text-emerald-400"
                        : "text-amber-400"
                    }
                  >
                    {diagResult.potServer.ok
                      ? `Active (${diagResult.potServer.mode})`
                      : "Not running"}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-muted-foreground">Cookies</span>
                  <span
                    className={
                      diagResult.cookies.validation?.valid
                        ? "text-emerald-400"
                        : "text-amber-400"
                    }
                  >
                    {diagResult.cookies.set
                      ? diagResult.cookies.validation?.status ?? "Saved"
                      : "None"}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-muted-foreground">Proxy Pool</span>
                  <span
                    className={`tabular-nums ${
                      !diagResult.proxy.configured
                        ? "text-muted-foreground"
                        : diagResult.proxy.ok
                        ? "text-emerald-400"
                        : "text-red-400"
                    }`}
                  >
                    {!diagResult.proxy.configured
                      ? "Direct IP"
                      : typeof diagResult.proxy.count === "number" &&
                        diagResult.proxy.count > 1
                      ? `${diagResult.proxy.reachableCount ?? 0}/${diagResult.proxy.count} reachable`
                      : diagResult.proxy.ok
                      ? "Reachable"
                      : "Unreachable"}
                  </span>
                </div>
                {diagResult.storage && (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span className="text-muted-foreground truncate">
                      Temp Video Storage (
                      {diagResult.storage.persistentConfigured
                        ? "Persistent Disk"
                        : "Ephemeral /tmp"}
                      )
                    </span>
                    <span
                      className={`tabular-nums shrink-0 ${
                        diagResult.storage.availableMB !== null &&
                        diagResult.storage.availableMB >= 4096
                          ? "text-emerald-400"
                          : diagResult.storage.availableMB !== null &&
                            diagResult.storage.availableMB >= 1500
                          ? "text-amber-400"
                          : "text-red-400"
                      }`}
                    >
                      {diagResult.storage.availableMB !== null
                        ? `${(diagResult.storage.availableMB / 1024).toFixed(2)} GB free`
                        : "Unknown"}
                    </span>
                  </div>
                )}
              </div>

              {(diagResult.proxy.error ||
                (diagResult.proxy.proxies && diagResult.proxy.proxies.length > 0) ||
                (diagResult.probe.attempted && diagResult.probe.message)) && (
                <div className="border-t border-border p-3 space-y-2 text-xs">
                  {diagResult.proxy.proxies && diagResult.proxy.proxies.length > 0 && (
                    <div className="rounded-md border border-border bg-card/60 divide-y divide-border font-mono">
                      {diagResult.proxy.proxies.slice(0, 8).map((item, idx) => (
                        <div
                          key={`${item.maskedHost}-${idx}`}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                        >
                          <span className="text-foreground truncate">{item.maskedHost}</span>
                          <span
                            className={`shrink-0 tabular-nums ${
                              item.ok ? "text-emerald-400" : "text-red-400"
                            }`}
                          >
                            {item.ok
                              ? item.latencyMs
                                ? `OK · ${item.latencyMs} ms`
                                : "Reachable"
                              : item.error ?? "Failed"}
                          </span>
                        </div>
                      ))}
                      {diagResult.proxy.proxies.length > 8 && (
                        <div className="px-2.5 py-1 text-muted-foreground tabular-nums">
                          +{diagResult.proxy.proxies.length - 8} more proxies checked
                        </div>
                      )}
                    </div>
                  )}
                  {diagResult.proxy.error && (
                    <p className="text-red-300 font-mono">
                      Proxy error: {diagResult.proxy.error}
                    </p>
                  )}
                  {diagResult.probe.attempted && diagResult.probe.message && (
                    <div
                      className={`p-2.5 rounded-md font-mono break-words ${
                        diagResult.probe.ok
                          ? "bg-emerald-500/10 text-emerald-300"
                          : "bg-red-500/10 text-red-300"
                      }`}
                    >
                      {diagResult.probe.message}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Export Cookies Guide */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowCookiesGuide((s) => !s)}
              className="w-full flex items-center justify-between text-xs text-muted-foreground hover:text-foreground transition-colors bg-muted/40 rounded-lg px-3.5 min-h-[44px]"
            >
              <span className="font-medium text-foreground flex items-center gap-2">
                <Info className="w-4 h-4 text-primary" /> How to export YouTube
                cookies
              </span>
              {showCookiesGuide ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
            <AnimatePresence>
              {showCookiesGuide && (
                <motion.ol
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden space-y-2 text-xs text-muted-foreground pt-3 pl-1 list-decimal list-inside"
                >
                  {[
                    <>
                      Install the{" "}
                      <strong className="text-foreground">
                        "Get cookies.txt LOCALLY"
                      </strong>{" "}
                      Chrome/Firefox extension
                    </>,
                    <>
                      Open{" "}
                      <a
                        href="https://www.youtube.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline"
                      >
                        youtube.com
                      </a>{" "}
                      and make sure you are signed in to your Google account
                    </>,
                    "Click the extension icon → Export cookies for youtube.com",
                    "Select Netscape format (default)",
                    "Open the downloaded .txt file and copy all contents",
                    "Paste everything into the text area above and click Save Cookies",
                  ].map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </motion.ol>
              )}
            </AnimatePresence>
          </div>
        </Card>

        {/* ── Downloader Storage Location ─────────────────────────────────── */}
        <Card
          id="section-storage"
          className="p-4 sm:p-6 border-border bg-card space-y-4 scroll-mt-20"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/12 flex items-center justify-center shrink-0 mt-0.5">
                <HardDrive className="w-4 h-4 text-primary" />
              </div>
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  Downloader Storage Directory
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Choose where yt-dlp downloads and FFmpeg temporary renders are stored. Point this to a mounted volume or larger partition (e.g. <span className="font-mono text-foreground">/var/data/n3xus-video-store</span>) for 4K / multi-GB videos.
                </p>
              </div>
            </div>

            {storageInfo && (
              <span
                className={`text-xs font-mono tabular-nums shrink-0 ${
                  storageInfo.active.availableMB !== null &&
                  storageInfo.active.availableMB >= 4096
                    ? "text-emerald-400"
                    : "text-amber-400"
                }`}
              >
                {storageInfo.active.availableMB !== null
                  ? `${(storageInfo.active.availableMB / 1024).toFixed(2)} GB free`
                  : "Unknown"}
              </span>
            )}
          </div>

          {storageInfo && (
            <div className="divide-y divide-border border-t border-b border-border text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="text-muted-foreground">Active Directory</span>
                <span className="font-mono text-foreground break-all">
                  {storageInfo.active.path}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="text-muted-foreground">Source &amp; Capacity</span>
                <span className="font-mono tabular-nums text-foreground">
                  {storageInfo.active.source === "custom_db"
                    ? "Custom Settings Path"
                    : storageInfo.active.source === "env"
                    ? "ENV (VIDEO_STORE_DIR)"
                    : "Default Temp (/tmp)"}
                  {typeof storageInfo.active.totalMB === "number" &&
                  typeof storageInfo.active.availableMB === "number"
                    ? ` · ${(storageInfo.active.availableMB / 1024).toFixed(2)} / ${(storageInfo.active.totalMB / 1024).toFixed(1)} GB free`
                    : ""}
                </span>
              </div>
            </div>
          )}

          {storageInfo && storageInfo.candidates.length > 0 && (
            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">
                Detected Locations (click to select)
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {storageInfo.candidates.map((cand) => {
                  const freeLabel =
                    cand.availableMB !== null
                      ? `${(cand.availableMB / 1024).toFixed(2)} GB free`
                      : "Unavailable";
                  return (
                    <button
                      type="button"
                      key={cand.path}
                      onClick={() => setStorageInput(cand.path)}
                      disabled={!cand.writable}
                      className={`text-left p-3 rounded-lg border transition-colors min-h-[56px] ${
                        cand.active
                          ? "border-primary bg-primary/10"
                          : cand.writable
                          ? "border-border bg-muted/20 hover:border-muted-foreground/40 hover:bg-muted/40"
                          : "border-border/60 bg-muted/10 opacity-50 cursor-not-allowed"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-foreground truncate">
                          {cand.label}
                        </span>
                        <span
                          className={`text-[11px] font-mono tabular-nums shrink-0 ${
                            cand.writable ? "text-emerald-400" : "text-muted-foreground"
                          }`}
                        >
                          {cand.writable ? freeLabel : "Read-only"}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-muted-foreground truncate mt-0.5">
                        {cand.path}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">
              Custom Storage Path (absolute path)
            </Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                value={storageInput}
                onChange={(e) => setStorageInput(e.target.value)}
                placeholder="/var/data/n3xus-video-store"
                className="flex-1 font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
              />
              <Button
                type="button"
                onClick={() => handleSaveStorage()}
                disabled={storageSaving || !storageInput.trim()}
                className="font-medium text-xs gap-1.5 min-h-[44px] h-11 bg-primary text-primary-foreground hover:bg-primary/90 whitespace-nowrap shrink-0"
              >
                {storageSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : storageSavedOk ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                {storageSavedOk ? "Storage Saved" : "Save Storage Path"}
              </Button>
              {storageInfo?.customDbDir && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleResetStorage}
                  disabled={storageSaving}
                  className="font-medium text-xs gap-1.5 min-h-[44px] h-11 border-border bg-muted/40 hover:bg-muted whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Default
                </Button>
              )}
            </div>
          </div>

          {storageError && (
            <div className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{storageError}</span>
            </div>
          )}

          {storageSavedOk && (
            <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg p-3">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Downloader storage updated to <span className="font-mono">{storageInfo?.active.path}</span>. All new downloads will write here.
              </span>
            </div>
          )}
        </Card>

        {/* ── Live Server RAM Monitor & Auto-Cleanup Controls ─────────────── */}
        <Card
          id="section-ram-cleanup"
          className="p-4 sm:p-6 border-border bg-card space-y-5 scroll-mt-20"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/12 flex items-center justify-center shrink-0 mt-0.5">
                <Gauge className="w-4 h-4 text-primary" />
              </div>
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  Server Memory &amp; Auto-Cleanup
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Live container RAM telemetry, active 24/7 stream / job protection, and automatic orphan workspace cleanup before 512 MB pressure hits.
                </p>
              </div>
            </div>

            {runtimeCleanup && (
              <span
                className={`text-xs font-mono tabular-nums shrink-0 ${
                  runtimeCleanup.memory.pressureLevel === "critical"
                    ? "text-destructive font-semibold"
                    : runtimeCleanup.memory.pressureLevel === "elevated"
                      ? "text-amber-400 font-medium"
                      : "text-emerald-400 font-medium"
                }`}
              >
                {runtimeCleanup.memory.containerUsedMB} / {runtimeCleanup.memory.containerLimitMB} MB ·{" "}
                {runtimeCleanup.memory.usagePct}%
              </span>
            )}
          </div>

          {runtimeCleanup && (
            <div className="space-y-3">
              <div className="w-full h-2.5 rounded-sm bg-muted overflow-hidden border border-border">
                <div
                  className={`h-full transition-all duration-300 ${
                    runtimeCleanup.memory.pressureLevel === "critical"
                      ? "bg-destructive"
                      : runtimeCleanup.memory.pressureLevel === "elevated"
                        ? "bg-amber-400"
                        : "bg-emerald-400"
                  }`}
                  style={{ width: `${Math.min(100, Math.max(2, runtimeCleanup.memory.usagePct))}%` }}
                />
              </div>

              <div className="divide-y divide-border border-t border-b border-border text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="text-muted-foreground">Container Pressure &amp; Process Breakdown</span>
                  <span className="font-mono tabular-nums text-foreground">
                    {runtimeCleanup.memory.pressureLevel === "critical"
                      ? "Critical"
                      : runtimeCleanup.memory.pressureLevel === "elevated"
                        ? "Elevated"
                        : "Nominal"}{" "}
                    · Node RSS {runtimeCleanup.memory.processRssMB} MB · V8 Heap{" "}
                    {runtimeCleanup.memory.heapUsedMB} MB
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="text-muted-foreground">Active Protection Locks</span>
                  <span className="font-mono tabular-nums text-foreground">
                    {runtimeCleanup.locks.activeJobId != null
                      ? `Job #${runtimeCleanup.locks.activeJobId}`
                      : "No active video job"}
                    {runtimeCleanup.locks.activeLiveBroadcastId != null
                      ? ` · 24/7 Live #${runtimeCleanup.locks.activeLiveBroadcastId} shielded`
                      : " · 24/7 feeder idle"}
                  </span>
                </div>
                {runtimeCleanup.lastReport && (
                  <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span className="text-muted-foreground">Last Sweep ({runtimeCleanup.lastReport.trigger})</span>
                    <span className="font-mono tabular-nums text-foreground">
                      {formatDateSafe(runtimeCleanup.lastReport.ranAt, "datetime") ?? runtimeCleanup.lastReport.ranAt} ·{" "}
                      {runtimeCleanup.lastReport.reclaimedMB} MB freed
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleRunCleanupNow(false)}
              disabled={cleanupRunningNow}
              className="text-xs font-medium gap-1.5 min-h-[40px] border-border bg-muted/40 hover:bg-muted"
            >
              {cleanupRunningNow ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-primary" />
              )}
              Clean Orphan Temps Now
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleRunCleanupNow(true)}
              disabled={cleanupRunningNow}
              className="text-xs font-medium gap-1.5 min-h-[40px] border-border bg-muted/40 hover:bg-muted"
            >
              <Trash2 className="w-3.5 h-3.5 text-amber-400" />
              Purge Cached Ready Videos
            </Button>
          </div>

          <div className="border-t border-border pt-4 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-foreground">
                  Automatic RAM-Pressure &amp; Orphan Cleanup
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Automatically sweeps stale temp renders and expired 24/7 folders whenever container RAM crosses your threshold or on schedule.
                </p>
              </div>
              <Switch
                checked={autoCleanupEnabled}
                onCheckedChange={(v) => void handleSaveAutoCleanupPolicy(v)}
                disabled={cleanupPolicySaving}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="cleanup-ram-pct" className="text-xs text-muted-foreground">
                  RAM Trigger Threshold (%)
                </Label>
                <Input
                  id="cleanup-ram-pct"
                  type="number"
                  min={50}
                  max={95}
                  value={autoCleanupRamPct}
                  onChange={(e) => setAutoCleanupRamPct(Number(e.target.value) || 82)}
                  className="font-mono text-xs bg-muted/50 border-border min-h-[42px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cleanup-interval-mins" className="text-xs text-muted-foreground">
                  Background Sweep Interval (minutes)
                </Label>
                <Input
                  id="cleanup-interval-mins"
                  type="number"
                  min={5}
                  max={180}
                  value={autoCleanupIntervalMins}
                  onChange={(e) => setAutoCleanupIntervalMins(Number(e.target.value) || 15)}
                  className="font-mono text-xs bg-muted/50 border-border min-h-[42px]"
                />
              </div>
            </div>

            <Button
              type="button"
              onClick={() => void handleSaveAutoCleanupPolicy()}
              disabled={cleanupPolicySaving}
              className="font-medium text-xs gap-1.5 min-h-[42px] bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {cleanupPolicySaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : cleanupPolicySavedOk ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {cleanupPolicySavedOk ? "Auto-Cleanup Saved" : "Save Auto-Cleanup Policy"}
            </Button>
          </div>

          {cleanupActionError && (
            <div className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{cleanupActionError}</span>
            </div>
          )}

          {cleanupActionResult && (
            <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg p-3">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{cleanupActionResult}</span>
            </div>
          )}
        </Card>

        {/* ── Render Keep-Alive (10-Minute Self-Ping) ────────────────────── */}
        <Card
          id="section-keepalive"
          className="p-4 sm:p-6 border-border bg-card space-y-5 scroll-mt-20"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/12 flex items-center justify-center shrink-0 mt-0.5">
                <Clock className="w-4 h-4 text-primary" />
              </div>
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  Render Keep-Alive{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    · 10-Min Self-Ping
                  </span>
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Pings your public <span className="font-mono text-foreground">/api/healthz</span> URL every{" "}
                  <span className="font-mono tabular-nums">{keepAliveStatus?.intervalMinutes ?? 10}</span> minutes so free Render web services stay awake during live streams and scheduled uploads.
                </p>
              </div>
            </div>

            {keepAliveStatus?.enabled && keepAliveStatus?.timerActive ? (
              <span className="text-xs font-mono text-emerald-400 flex items-center gap-1 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" /> Active
              </span>
            ) : (
              <span className="text-xs font-mono text-muted-foreground shrink-0">
                Paused
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
            <div>
              <p className="text-sm font-medium text-foreground">
                Auto-Ping Every 10 Minutes
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Automatically runs background health checks without external cron monitors.
              </p>
            </div>
            <Switch
              checked={keepAliveEnabled}
              onCheckedChange={handleToggleKeepAlive}
              disabled={keepAliveSaving}
              aria-label="Auto-Ping Every 10 Minutes"
            />
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs font-medium text-muted-foreground">
                Public App URL (optional override)
              </Label>
              {keepAliveStatus?.autoDetectedUrl && (
                <span className="text-[11px] font-mono text-muted-foreground truncate max-w-[300px]">
                  Auto: {keepAliveStatus.autoDetectedUrl}
                </span>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                value={keepAliveUrlInput}
                onChange={(e) => setKeepAliveUrlInput(e.target.value)}
                placeholder={
                  keepAliveStatus?.autoDetectedUrl ||
                  "https://your-service.onrender.com/api/healthz"
                }
                className="flex-1 font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
              />
              <Button
                type="button"
                onClick={() => saveKeepAlive(keepAliveEnabled, keepAliveUrlInput)}
                disabled={keepAliveSaving}
                className="font-medium text-xs gap-1.5 min-h-[44px] h-11 bg-primary text-primary-foreground hover:bg-primary/90 whitespace-nowrap shrink-0"
              >
                {keepAliveSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : keepAliveSavedOk ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                {keepAliveSavedOk ? "Saved" : "Save URL"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handlePingKeepAliveNow}
                disabled={keepAlivePinging}
                className="font-medium text-xs gap-1.5 min-h-[44px] h-11 border-border bg-muted/40 hover:bg-muted whitespace-nowrap shrink-0"
              >
                {keepAlivePinging ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Ping Now
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-border pt-4 text-xs">
            <div>
              <p className="text-muted-foreground">Last Ping</p>
              <p className="font-mono text-foreground mt-0.5 tabular-nums">
                {formatDateSafe(keepAliveStatus?.lastPingAt, "datetime") ?? "Never"}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Last Status</p>
              <p
                className={`font-mono mt-0.5 tabular-nums ${
                  keepAliveStatus?.lastStatus && keepAliveStatus.lastStatus < 400
                    ? "text-emerald-400"
                    : keepAliveStatus?.lastStatus
                    ? "text-red-400"
                    : "text-foreground"
                }`}
              >
                {keepAliveStatus?.lastStatus ? `HTTP ${keepAliveStatus.lastStatus}` : "—"}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Latency</p>
              <p className="font-mono text-foreground mt-0.5 tabular-nums">
                {keepAliveStatus?.lastLatencyMs !== null &&
                keepAliveStatus?.lastLatencyMs !== undefined
                  ? `${keepAliveStatus.lastLatencyMs} ms`
                  : "—"}
              </p>
            </div>
          </div>

          {(keepAliveError || keepAliveStatus?.lastError) && (
            <div className="flex items-start gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{keepAliveError ?? keepAliveStatus?.lastError}</span>
            </div>
          )}

          {keepAliveSavedOk && (
            <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg p-3">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Render Keep-Alive settings saved{keepAliveEnabled ? " and 10-minute scheduler is active" : " (paused)"}.
              </span>
            </div>
          )}
        </Card>

        {/* ── External Cloud Storage Offload (R2 · S3 · Google Drive) ────── */}
        <Card
          id="section-cloud-storage"
          className="p-4 sm:p-6 border-border bg-card space-y-5 scroll-mt-20"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/12 flex items-center justify-center shrink-0 mt-0.5">
                <Cloud className="w-4 h-4 text-primary" />
              </div>
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  Cloud Storage Offload{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    · R2 · S3 · Google Drive
                  </span>
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Automatically upload finished videos to external cloud storage (e.g. Cloudflare R2 10 GB free or Google Drive 15 GB free), wipe local <span className="font-mono text-foreground">/tmp</span> right away, and stream directly to YouTube on publish.
                </p>
              </div>
            </div>

            {cloudStatus?.configured && (
              <span className="text-xs font-mono text-emerald-400 flex items-center gap-1 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" /> {cloudStatus.label}
              </span>
            )}
          </div>

          {/* Provider Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: "none", label: "Local Only", sub: "Use /tmp or disk" },
                { id: "r2", label: "Cloudflare R2", sub: "10 GB Free · $0 Egress" },
                { id: "s3", label: "S3 / Backblaze", sub: "S3-Compatible Bucket" },
                { id: "gdrive", label: "Google Drive", sub: "15 GB Free Drive" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setCloudProvider(opt.id);
                  if (opt.id === "r2" && (!cloudRegion || cloudRegion === "us-east-1")) {
                    setCloudRegion("auto");
                  } else if (opt.id === "s3" && cloudRegion === "auto") {
                    setCloudRegion("us-east-1");
                  }
                  setCloudTestResult(null);
                  setCloudError(null);
                }}
                className={`text-left p-3 rounded-lg border transition-colors min-h-[60px] ${
                  cloudProvider === opt.id
                    ? "border-primary bg-primary/10"
                    : "border-border bg-muted/20 hover:border-muted-foreground/40 hover:bg-muted/40"
                }`}
              >
                <p className="text-xs font-semibold text-foreground">{opt.label}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">{opt.sub}</p>
              </button>
            ))}
          </div>

          {/* Cloudflare R2 / S3 Fields */}
          {(cloudProvider === "r2" || cloudProvider === "s3") && (
            <div className="space-y-4 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {cloudProvider === "r2" ? (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Cloudflare Account ID
                    </Label>
                    <Input
                      value={cloudAccountId}
                      onChange={(e) => setCloudAccountId(e.target.value)}
                      placeholder="32-char Cloudflare Account ID"
                      className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Auto-builds <span className="font-mono">https://&lt;id&gt;.r2.cloudflarestorage.com</span>
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-muted-foreground">
                      S3 Endpoint URL
                    </Label>
                    <Input
                      value={cloudEndpoint}
                      onChange={(e) => setCloudEndpoint(e.target.value)}
                      placeholder="https://s3.us-west-004.backblazeb2.com"
                      className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Bucket Name
                  </Label>
                  <Input
                    value={cloudBucket}
                    onChange={(e) => setCloudBucket(e.target.value)}
                    placeholder="n3xus-videos"
                    className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Access Key ID
                    </Label>
                    {cloudStatus?.maskedAccessKeyId && (
                      <span className="text-[11px] font-mono text-emerald-400">
                        Saved: {cloudStatus.maskedAccessKeyId}
                      </span>
                    )}
                  </div>
                  <Input
                    value={cloudAccessKeyId}
                    onChange={(e) => setCloudAccessKeyId(e.target.value)}
                    placeholder={
                      cloudStatus?.maskedAccessKeyId
                        ? "Leave blank to keep existing key"
                        : "Enter Access Key ID"
                    }
                    className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Secret Access Key
                    </Label>
                    {cloudStatus?.hasSecretAccessKey && (
                      <span className="text-[11px] font-mono text-emerald-400">
                        Saved
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      type={showCloudSecret ? "text" : "password"}
                      value={cloudSecretAccessKey}
                      onChange={(e) => setCloudSecretAccessKey(e.target.value)}
                      placeholder={
                        cloudStatus?.hasSecretAccessKey
                          ? "•••••••••••••••• (keep existing)"
                          : "Enter Secret Access Key"
                      }
                      className="font-mono text-xs pr-10 bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCloudSecret((s) => !s)}
                      aria-label={showCloudSecret ? "Hide secret" : "Show secret"}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {showCloudSecret ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Region
                  </Label>
                  <Input
                    value={cloudRegion}
                    onChange={(e) => setCloudRegion(e.target.value)}
                    placeholder={cloudProvider === "r2" ? "auto" : "us-east-1"}
                    className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Folder Prefix (optional)
                  </Label>
                  <Input
                    value={cloudPrefix}
                    onChange={(e) => setCloudPrefix(e.target.value)}
                    placeholder="n3xus-videos"
                    className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                  />
                </div>
              </div>

              {cloudProvider === "s3" && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3.5 py-2.5">
                  <div>
                    <p className="text-xs font-medium text-foreground">
                      Force Path-Style S3 URLs
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Enable for MinIO, Wasabi custom hosts, or older S3-compatible gateways.
                    </p>
                  </div>
                  <Switch
                    checked={cloudForcePathStyle}
                    onCheckedChange={setCloudForcePathStyle}
                  />
                </div>
              )}
            </div>
          )}

          {/* Google Drive Fields */}
          {cloudProvider === "gdrive" && (
            <div className="space-y-4 pt-1">
              <div className="inline-flex rounded-lg border border-border bg-muted/35 p-0.5">
                {(
                  [
                    { id: "oauth", label: "Google OAuth (15 GB Personal Drive)" },
                    { id: "service_account", label: "Service Account JSON (Shared Drive)" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setGdriveAuthMode(m.id)}
                    className={`px-3 min-h-[36px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      gdriveAuthMode === m.id
                        ? "bg-card text-foreground shadow-sm border border-border/80"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {gdriveAuthMode === "oauth" ? (
                <div className="rounded-lg border border-border bg-muted/25 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-xs font-medium text-foreground">
                        {cloudStatus?.gdriveConnected
                          ? `Connected: ${cloudStatus.gdriveEmail ?? "Google Drive"}`
                          : "Connect your Google Account for 15 GB Free Storage"}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Uses your Google Cloud OAuth credentials. Add{" "}
                        <span className="font-mono text-foreground">
                          {typeof window !== "undefined"
                            ? `${window.location.origin}${BASE}/api/auth/gdrive/callback`
                            : "/api/auth/gdrive/callback"}
                        </span>{" "}
                        as an authorized redirect URI in Google Cloud Console.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          window.location.href = `${BASE}/api/auth/gdrive`;
                        }}
                        disabled={!cloudStatus?.gdriveOAuthReady}
                        className="text-xs font-medium min-h-[38px] bg-primary text-primary-foreground hover:bg-primary/90 gap-1.5"
                      >
                        <Cloud className="w-3.5 h-3.5" />
                        {cloudStatus?.gdriveConnected
                          ? "Reconnect Drive"
                          : "Connect Google Drive"}
                      </Button>
                      {cloudStatus?.gdriveConnected && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={handleDisconnectGDrive}
                          disabled={cloudSaving}
                          className="text-xs min-h-[38px] text-destructive hover:text-destructive hover:bg-destructive/10"
                        >
                          Disconnect
                        </Button>
                      )}
                    </div>
                  </div>
                  {!cloudStatus?.gdriveOAuthReady && (
                    <p className="text-[11px] text-amber-300 font-mono">
                      Save your Google Client ID &amp; Client Secret in API Keys below first.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Google Service Account Key (.json)
                    </Label>
                    {cloudStatus?.hasServiceAccountJson && (
                      <span className="text-[11px] font-mono text-emerald-400">
                        Saved: {cloudStatus.serviceAccountEmail ?? "Service Account"}
                      </span>
                    )}
                  </div>
                  <Textarea
                    rows={4}
                    value={gdriveServiceAccountJson}
                    onChange={(e) => setGdriveServiceAccountJson(e.target.value)}
                    placeholder={
                      cloudStatus?.hasServiceAccountJson
                        ? "Paste new JSON only if replacing existing Service Account key..."
                        : '{"type":"service_account","project_id":"...","private_key":"...","client_email":"..."}'
                    }
                    spellCheck={false}
                    className="font-mono text-xs bg-muted/50 border-border focus:border-primary resize-y"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Note: Service Accounts require a Google Workspace Shared Drive folder (personal Gmail drives only grant quota to OAuth).
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">
                  Target Drive Folder ID or URL (optional)
                </Label>
                <Input
                  value={gdriveFolderId}
                  onChange={(e) => setGdriveFolderId(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/... or folder ID"
                  className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                />
              </div>
            </div>
          )}

          {/* Behavior Toggles */}
          {cloudProvider !== "none" && (
            <div className="divide-y divide-border border border-border rounded-lg overflow-hidden bg-muted/15">
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-medium text-foreground">
                    Offload videos to cloud right after download / FFmpeg
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Streams to cloud in 10 MB chunks and immediately frees local <span className="font-mono">/tmp</span> disk space.
                  </p>
                </div>
                <Switch
                  checked={cloudOffloadAfterProcess}
                  onCheckedChange={setCloudOffloadAfterProcess}
                />
              </div>
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-medium text-foreground">
                    Auto-delete cloud file after publish completes
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Keeps your 10 GB R2 / 15 GB Google Drive free tier clean automatically.
                  </p>
                </div>
                <Switch
                  checked={cloudDeleteAfterPublish}
                  onCheckedChange={setCloudDeleteAfterPublish}
                />
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {cloudProvider !== "none" && (
              <Button
                type="button"
                variant="outline"
                onClick={handleTestCloudStorage}
                disabled={cloudTesting || cloudSaving}
                className="font-medium text-xs gap-1.5 min-h-[44px] h-11 border-border bg-muted/40 hover:bg-muted whitespace-nowrap"
              >
                {cloudTesting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                ) : (
                  <Activity className="w-3.5 h-3.5 text-primary" />
                )}
                {cloudTesting ? "Testing…" : "Test Connection"}
              </Button>
            )}

            <Button
              type="button"
              onClick={handleSaveCloudStorage}
              disabled={cloudSaving || cloudTesting}
              className="font-medium text-xs gap-1.5 min-h-[44px] h-11 bg-primary text-primary-foreground hover:bg-primary/90 whitespace-nowrap"
            >
              {cloudSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : cloudSavedOk ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {cloudSavedOk ? "Cloud Storage Saved" : "Save Cloud Storage"}
            </Button>

            {cloudStatus && cloudStatus.provider !== "none" && (
              <Button
                type="button"
                variant="ghost"
                onClick={handleDisableCloudStorage}
                disabled={cloudSaving}
                className="font-medium text-xs gap-1.5 min-h-[44px] h-11 text-destructive hover:text-destructive hover:bg-destructive/10 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Disable Offload
              </Button>
            )}
          </div>

          {cloudError && (
            <div className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{cloudError}</span>
            </div>
          )}

          {cloudTestResult && (
            <div
              className={`flex items-start gap-2 text-xs rounded-lg p-3 border ${
                cloudTestResult.ok
                  ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/25"
                  : "text-red-300 bg-red-500/10 border-red-500/25"
              }`}
            >
              {cloudTestResult.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5 min-w-0">
                <p>{cloudTestResult.message}</p>
                {cloudTestResult.details && (
                  <p className="text-[11px] font-mono opacity-80 break-all">
                    {cloudTestResult.details}
                  </p>
                )}
              </div>
            </div>
          )}
        </Card>

        {/* ── Download Multi-Proxy Pool ──────────────────────────────────── */}
        <Card
          id="section-proxy"
          className="p-4 sm:p-6 border-border bg-card space-y-4 scroll-mt-20"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/12 flex items-center justify-center shrink-0 mt-0.5">
                <Globe className="w-4 h-4 text-primary" />
              </div>
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  Download Multi-Proxy Pool{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    · Optional
                  </span>
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Paste one or more free <span className="font-mono text-foreground">ip:port</span> proxies or full HTTP/SOCKS5 URLs. Dead proxies are skipped automatically and working ones rotate on failure.
                </p>
              </div>
            </div>

            {proxyStatus.set && (
              <span className="text-xs font-mono tabular-nums text-emerald-400 flex items-center gap-1 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />{" "}
                {proxyStatus.count > 1
                  ? `${proxyStatus.count} proxies`
                  : "Configured"}
              </span>
            )}
          </div>

          {proxyStatus.set && (
            <div className="rounded-lg bg-muted/35 border border-border overflow-hidden">
              <div className="flex flex-wrap items-center justify-between px-3.5 py-2.5 gap-2">
                <div className="text-xs font-mono text-foreground truncate tabular-nums">
                  {proxyStatus.count > 1
                    ? `Active pool (${proxyStatus.count} proxies)`
                    : "Active proxy"}{" "}
                  {proxyStatus.updatedAt && formatDateSafe(proxyStatus.updatedAt) && (
                    <span className="text-muted-foreground">
                      · Updated{" "}
                      {formatDateSafe(proxyStatus.updatedAt)}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handlePruneProxies("saved")}
                    disabled={proxyPruning}
                    className="text-xs font-medium gap-1.5 min-h-[36px] border-border bg-card hover:bg-muted px-2.5 whitespace-nowrap"
                  >
                    {proxyPruning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                    ) : (
                      <ListFilter className="w-3.5 h-3.5 text-primary" />
                    )}
                    Prune Dead
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={handleDeleteProxy}
                    className="text-xs font-medium gap-1 min-h-[36px] text-destructive hover:text-destructive hover:bg-destructive/10 px-2.5 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />{" "}
                    {proxyStatus.count > 1 ? "Remove All" : "Remove"}
                  </Button>
                </div>
              </div>
              {proxyStatus.maskedProxies.length > 0 && (
                <div className="border-t border-border divide-y divide-border max-h-48 overflow-y-auto">
                  {proxyStatus.maskedProxies.map((host, idx) => (
                    <div
                      key={`${host}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3.5 py-1.5 text-xs font-mono"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-muted-foreground tabular-nums shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="text-primary truncate">{host}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteProxyEntry(idx, host)}
                        disabled={deletingProxyIdx === idx}
                        aria-label={`Remove ${host}`}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0"
                      >
                        {deletingProxyIdx === idx ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs font-medium text-muted-foreground">
                Proxy List (template: ip:port, ip:port)
              </Label>
              <button
                type="button"
                onClick={() => setMaskProxyInput((m) => !m)}
                className="text-xs font-mono text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors"
              >
                {maskProxyInput ? (
                  <>
                    <Eye className="w-3.5 h-3.5" /> Show text
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" /> Mask input
                  </>
                )}
              </button>
            </div>

            <Textarea
              placeholder={"ip:port,\nip:port"}
              value={proxyInput}
              onChange={(e) => setProxyInput(e.target.value)}
              rows={4}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              className={`font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[104px] resize-y ${
                maskProxyInput ? "[-webkit-text-security:disc]" : ""
              }`}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Bare <span className="font-mono text-foreground">ip:port</span> entries automatically use{" "}
                <span className="font-mono text-foreground">http://</span> (comma or newline separated).
              </span>
              <span className="font-mono text-[11px] text-muted-foreground">
                Template: ip:port, ip:port
              </span>
            </div>

            {proxyPreview && (
              <div
                className={`text-xs font-mono px-3 py-2 rounded-lg border ${
                  proxyPreview.invalidCount === 0
                    ? "bg-emerald-500/8 border-emerald-500/25 text-emerald-300"
                    : "bg-red-500/8 border-red-500/25 text-red-300"
                }`}
              >
                {proxyPreview.invalidCount === 0 ? (
                  <span className="tabular-nums">
                    {proxyPreview.validCount}{" "}
                    {proxyPreview.validCount === 1 ? "proxy" : "proxies"} ready to save (
                    {proxyPreview.entries
                      .slice(0, 3)
                      .map((e) => e.raw)
                      .join(", ")}
                    {proxyPreview.validCount > 3
                      ? `, +${proxyPreview.validCount - 3} more`
                      : ""}
                    )
                  </span>
                ) : (
                  <span>
                    {proxyPreview.firstError ??
                      "One or more proxy entries look invalid."}
                  </span>
                )}
              </div>
            )}
          </div>

          {proxyError && (
            <div className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{proxyError}</span>
            </div>
          )}

          {proxySavedOk && (
            <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg p-3">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Proxy pool validated and saved.</span>
            </div>
          )}

          {pruneResult && (
            <div className="rounded-lg border border-border bg-muted/25 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-mono">
                <span className="tabular-nums text-foreground">
                  <strong className="text-emerald-400">
                    {pruneResult.workingCount} working
                  </strong>{" "}
                  ·{" "}
                  <span className="text-muted-foreground">
                    {pruneResult.removedCount} dead{" "}
                    {pruneResult.saved ? "pruned from pool" : "filtered"}
                  </span>
                </span>
                {pruneResult.saved && (
                  <span className="text-emerald-400">Pool updated</span>
                )}
              </div>
              {pruneResult.mixedSchemeNote && (
                <p className="px-3.5 pb-2 text-xs text-amber-300">
                  Credentialed or SOCKS proxies were tested safely and kept intact in your editor.
                </p>
              )}
              {pruneResult.results.length > 0 && (
                <div className="border-t border-border divide-y divide-border max-h-44 overflow-y-auto text-xs font-mono">
                  {pruneResult.results.slice(0, 20).map((item, idx) => (
                    <div
                      key={`${item.maskedHost}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3.5 py-1.5"
                    >
                      <span className="text-foreground truncate">
                        {item.maskedHost}
                      </span>
                      <span
                        className={`shrink-0 tabular-nums ${
                          item.ok
                            ? item.latencyMs && item.latencyMs > 1800
                              ? "text-amber-400"
                              : "text-emerald-400"
                            : "text-red-400"
                        }`}
                      >
                        {item.ok
                          ? item.latencyMs
                            ? `${item.latencyMs} ms`
                            : "OK"
                          : item.error ?? "Failed"}
                      </span>
                    </div>
                  ))}
                  {pruneResult.results.length > 20 && (
                    <div className="px-3.5 py-1.5 text-muted-foreground tabular-nums">
                      +{pruneResult.results.length - 20} more tested
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row flex-wrap gap-2.5">
            <Button
              onClick={handleSaveProxy}
              disabled={
                !proxyInput.trim() ||
                proxySaving ||
                (proxyPreview !== null &&
                  (proxyPreview.invalidCount > 0 || proxyPreview.validCount === 0))
              }
              className="flex-1 font-medium text-sm gap-2 min-h-[44px] h-11 bg-primary text-primary-foreground hover:bg-primary/90 whitespace-nowrap"
            >
              {proxySaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : proxySavedOk ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {proxySavedOk
                ? "Proxy Pool Saved"
                : proxySaving
                ? "Saving…"
                : proxyPreview && proxyPreview.validCount > 1
                ? `Save ${proxyPreview.validCount} Proxies`
                : "Save Proxy Pool"}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => handlePruneProxies("editor")}
              disabled={
                !proxyInput.trim() ||
                proxyPruning ||
                (proxyPreview !== null &&
                  (proxyPreview.invalidCount > 0 || proxyPreview.validCount === 0))
              }
              className="font-medium text-sm gap-2 min-h-[44px] h-11 border-border bg-muted/40 hover:bg-muted whitespace-nowrap shrink-0"
            >
              {proxyPruning ? (
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
              ) : (
                <ListFilter className="w-4 h-4 text-primary" />
              )}
              Filter Working Only
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => handleRunDiagnostics(proxyInput || undefined)}
              disabled={diagRunning || (!proxyInput.trim() && !proxyStatus.set)}
              className="font-medium text-sm gap-2 min-h-[44px] h-11 border-border bg-muted/40 hover:bg-muted whitespace-nowrap shrink-0"
            >
              {diagRunning ? (
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
              ) : (
                <Activity className="w-4 h-4 text-primary" />
              )}
              Test Proxy Pool
            </Button>
          </div>

          <div className="flex items-center justify-between gap-4 pt-3 border-t border-border">
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground">
                Auto-prune failing proxies during downloads
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Automatically removes dead or repeatedly timed-out proxies from your saved pool.
              </p>
            </div>
            <Switch
              checked={proxyStatus.autoPrune}
              disabled={autoPruneSaving}
              onCheckedChange={handleToggleAutoPrune}
              aria-label="Auto-prune failing proxies"
            />
          </div>

          {/* ── Automated GitHub Proxy Scraper & One-Call API Trigger ────── */}
          <div className="pt-4 border-t border-border space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-primary/12 flex items-center justify-center shrink-0 mt-0.5">
                  <GitBranch className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <h3 className="text-sm font-display font-semibold text-foreground">
                    GitHub Proxy Auto-Scraper &amp; API Trigger
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Scrapes public GitHub proxy feeds, tests live tunnel reachability, and replaces your pool with the top 30 fastest working proxies in one call.
                  </p>
                </div>
              </div>

              <Button
                type="button"
                onClick={handleSyncGithubProxies}
                disabled={scraperSyncing}
                className="font-medium text-xs gap-1.5 min-h-[40px] h-10 bg-primary text-primary-foreground hover:bg-primary/90 whitespace-nowrap shrink-0"
              >
                {scraperSyncing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                {scraperSyncing ? "Scraping & Testing…" : "Sync from GitHub Now"}
              </Button>
            </div>

            {scraperError && (
              <div className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{scraperError}</span>
              </div>
            )}

            {scraperLastRun && (
              <div className="rounded-lg border border-border bg-muted/25 p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`font-medium ${
                      scraperLastRun.ok ? "text-emerald-400" : "text-amber-400"
                    }`}
                  >
                    {scraperLastRun.message}
                  </span>
                  {formatDateSafe(scraperLastRun.ranAt, "datetime") && (
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {formatDateSafe(scraperLastRun.ranAt, "datetime")}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground font-mono tabular-nums">
                  <span>Scraped: {scraperLastRun.scrapedTotal.toLocaleString()}</span>
                  <span aria-hidden="true">·</span>
                  <span>Tested: {scraperLastRun.testedCount}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400">
                    Saved: {scraperLastRun.savedCount} / 30
                  </span>
                  {scraperLastRun.fastestMs !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Fastest: {scraperLastRun.fastestMs} ms</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>
                    Trigger:{" "}
                    {scraperLastRun.triggeredBy === "api_token"
                      ? "API Token"
                      : "Settings UI"}
                  </span>
                </div>

                {scraperLastRun.sources.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-muted-foreground pt-1 border-t border-border/70 tabular-nums">
                    {scraperLastRun.sources.map((src) => (
                      <span key={src.id}>
                        {src.label}:{" "}
                        <span className={src.ok ? "text-foreground" : "text-red-400"}>
                          {src.ok ? `${src.parsedCount}` : src.error ?? "Failed"}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* One-Call API Trigger Endpoint & Secret Token */}
            <div className="rounded-lg border border-border bg-muted/25 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-primary" />
                    One-Call API Trigger Endpoint
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5 font-mono truncate tabular-nums">
                    GET / POST{" "}
                    {typeof window !== "undefined"
                      ? `${window.location.origin}${BASE}/api/proxy-scraper/run`
                      : "/api/proxy-scraper/run"}
                    {scraperTokenConfigured && scraperTokenUpdatedAt && formatDateSafe(scraperTokenUpdatedAt)
                      ? ` · Token active (updated ${formatDateSafe(scraperTokenUpdatedAt)})`
                      : scraperTokenConfigured
                      ? " · Token active"
                      : " · No API token generated"}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleRotateScraperToken}
                    disabled={scraperTokenBusy}
                    className="text-xs font-medium gap-1.5 min-h-[36px] border-border bg-card hover:bg-muted whitespace-nowrap"
                  >
                    {scraperTokenBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                    ) : (
                      <Key className="w-3.5 h-3.5 text-primary" />
                    )}
                    {scraperTokenConfigured ? "Rotate Token" : "Generate API Token"}
                  </Button>
                  {scraperTokenConfigured && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={handleRevokeScraperToken}
                      disabled={scraperTokenBusy}
                      className="text-xs font-medium min-h-[36px] text-destructive hover:text-destructive hover:bg-destructive/10 whitespace-nowrap"
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              </div>

              {revealedTriggerToken && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <p className="text-xs text-amber-300">
                    Copy your trigger URL or cURL command now — the raw token is never stored in plain text and will hide when you leave this page.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      readOnly
                      value={
                        typeof window !== "undefined"
                          ? `${window.location.origin}${BASE}/api/proxy-scraper/run?token=${revealedTriggerToken}`
                          : `/api/proxy-scraper/run?token=${revealedTriggerToken}`
                      }
                      className="font-mono text-xs bg-card border-border h-9"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleCopyTriggerSnippet("url")}
                        className="text-xs gap-1.5 min-h-[36px] border-border bg-card hover:bg-muted whitespace-nowrap"
                      >
                        {copiedTriggerType === "url" ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedTriggerType === "url" ? "Copied URL" : "Copy API URL"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleCopyTriggerSnippet("curl")}
                        className="text-xs gap-1.5 min-h-[36px] border-border bg-card hover:bg-muted whitespace-nowrap"
                      >
                        {copiedTriggerType === "curl" ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Terminal className="w-3.5 h-3.5" />
                        )}
                        {copiedTriggerType === "curl" ? "Copied cURL" : "Copy cURL"}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible GitHub Feed Sources & Custom Raw URLs */}
            <div>
              <button
                type="button"
                onClick={() => setShowScraperSources((s) => !s)}
                className="w-full flex items-center justify-between text-xs text-muted-foreground hover:text-foreground transition-colors bg-muted/40 rounded-lg px-3.5 min-h-[42px]"
              >
                <span className="font-medium text-foreground tabular-nums">
                  GitHub Proxy Sources ({scraperEnabledIds.length} built-in
                  {scraperCustomText.trim()
                    ? ` · ${scraperCustomText.split(/\r?\n/).filter((l) => l.trim()).length} custom`
                    : ""}
                  )
                </span>
                {showScraperSources ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>

              {showScraperSources && (
                <div className="pt-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {scraperFeeds.map((feed) => {
                      const active = scraperEnabledIds.includes(feed.id);
                      return (
                        <button
                          key={feed.id}
                          type="button"
                          onClick={() =>
                            setScraperEnabledIds((prev) =>
                              prev.includes(feed.id)
                                ? prev.filter((id) => id !== feed.id)
                                : [...prev, feed.id]
                            )
                          }
                          className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-left text-xs transition-colors ${
                            active
                              ? "border-primary/50 bg-primary/10 text-foreground"
                              : "border-border bg-muted/20 text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <span className="font-medium truncate">{feed.label}</span>
                          <span className="font-mono text-[11px] uppercase shrink-0">
                            {active ? "Active" : "Off"}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Custom GitHub Raw Proxy URLs (one https://raw.githubusercontent.com/... URL per line)
                    </Label>
                    <Textarea
                      placeholder="https://raw.githubusercontent.com/owner/repo/main/proxies.txt"
                      value={scraperCustomText}
                      onChange={(e) => setScraperCustomText(e.target.value)}
                      rows={3}
                      spellCheck={false}
                      className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[84px]"
                    />
                  </div>

                  <div className="flex items-center gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleSaveScraperSources}
                      disabled={scraperSavingCfg}
                      className="text-xs font-medium gap-1.5 min-h-[40px] border-border bg-muted/40 hover:bg-muted whitespace-nowrap"
                    >
                      {scraperSavingCfg ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                      ) : scraperCfgSavedOk ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Save className="w-3.5 h-3.5 text-primary" />
                      )}
                      {scraperCfgSavedOk ? "Sources Saved" : "Save Scraper Sources"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Card>

        {/* ── Connected Channels & Pages ─────────────────────────────────── */}
        <div id="section-channels" className="space-y-5 scroll-mt-20">
          {/* YouTube Channels */}
          <Card className="p-4 sm:p-6 border-border bg-card space-y-4">
            {oauthError && (
              <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/25 rounded-lg p-3 text-xs text-red-300">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span className="flex-1">{oauthError}</span>
                <button
                  type="button"
                  onClick={() => setOauthError(null)}
                  className="text-red-300/70 hover:text-red-200 px-1"
                >
                  ×
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-red-600/15 flex items-center justify-center shrink-0">
                  <Youtube className="w-4 h-4 text-red-500" />
                </div>
                <div>
                  <h2 className="text-base font-display font-semibold text-foreground">
                    YouTube Channels
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Connect channels and pick a default destination.
                  </p>
                </div>
              </div>

              <div className="shrink-0">
                {ytLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                ) : ytChannels.length > 0 ? (
                  <span className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />{" "}
                    {ytChannels.length} connected
                  </span>
                ) : (
                  <span className="text-xs font-mono text-muted-foreground">
                    None connected
                  </span>
                )}
              </div>
            </div>

            {!ytCredsSet && (
              <div className="bg-amber-500/8 border border-amber-500/25 rounded-lg p-3 text-xs text-amber-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Save your <strong>YouTube Client ID</strong> and{" "}
                  <strong>Client Secret</strong> below before connecting.
                </span>
              </div>
            )}

            {ytChannels.length > 0 && (
              <div className="divide-y divide-border border-t border-b border-border">
                {ytChannels.map((ch) => (
                  <AccountRow
                    key={ch.id}
                    ch={ch}
                    platform="youtube"
                    onSetDefault={() => handleSetDefault(ch.id)}
                    onDisconnect={() => handleDisconnect(ch.id)}
                    isSettingDefault={settingDefault === ch.id}
                    isDisconnecting={disconnecting === ch.id}
                  />
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <Button
                onClick={() => {
                  window.location.href = `${BASE}/api/auth/youtube`;
                }}
                disabled={!ytCredsSet}
                className="flex-1 gap-2 font-medium text-sm min-h-[44px] h-11 bg-red-600 hover:bg-red-700 text-white"
              >
                <Plus className="w-4 h-4" />
                {ytChannels.length === 0
                  ? "Connect YouTube Channel"
                  : "Connect Another Channel"}
              </Button>
              {ytChannels.length > 0 && (
                <Button
                  variant="outline"
                  onClick={fetchYtChannels}
                  className="gap-1.5 font-medium text-sm min-h-[44px] h-11 border-border bg-muted/40 hover:bg-muted"
                >
                  <RefreshCw className="w-4 h-4" /> Refresh
                </Button>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              Includes YouTube Upload and <strong className="text-foreground">Live Studio</strong> broadcast permissions. If an older channel cannot create live streams, click Connect Another Channel to refresh scopes.
            </p>

            {ytChannels.length === 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowYtSetup((s) => !s)}
                  className="w-full flex items-center justify-between text-xs text-muted-foreground hover:text-foreground transition-colors bg-muted/40 rounded-lg px-3.5 min-h-[44px]"
                >
                  <span className="font-medium text-foreground">
                    How to set up YouTube OAuth credentials
                  </span>
                  {showYtSetup ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
                <AnimatePresence>
                  {showYtSetup && (
                    <motion.ol
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden space-y-2 text-xs text-muted-foreground pt-3 pl-1 list-decimal list-inside"
                    >
                      {[
                        <>
                          Go to{" "}
                          <a
                            href="https://console.cloud.google.com"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline"
                          >
                            console.cloud.google.com
                          </a>{" "}
                          and create a project
                        </>,
                        "Enable the YouTube Data API v3",
                        'Create OAuth 2.0 credentials (type: "Web application")',
                        `Add redirect URI: ${window.location.origin}/api/auth/youtube/callback`,
                        "Copy Client ID and Secret into API Credentials below and save",
                        "Click Connect YouTube Channel",
                      ].map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </motion.ol>
                  )}
                </AnimatePresence>
              </div>
            )}
          </Card>

          {/* Facebook Pages */}
          <Card className="p-4 sm:p-6 border-border bg-card space-y-4">
            {fbOauthMsg && (
              <div
                className={`flex items-start gap-2 rounded-lg p-3 text-xs border ${
                  fbOauthMsg.type === "success"
                    ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
                    : "bg-red-500/10 border-red-500/25 text-red-300"
                }`}
              >
                {fbOauthMsg.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                )}
                <span className="flex-1">{fbOauthMsg.text}</span>
                <button
                  type="button"
                  onClick={() => setFbOauthMsg(null)}
                  className="opacity-70 hover:opacity-100 px-1"
                >
                  ×
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-blue-600/15 flex items-center justify-center shrink-0">
                  <Facebook className="w-4 h-4 text-blue-500" />
                </div>
                <div>
                  <h2 className="text-base font-display font-semibold text-foreground">
                    Facebook Pages
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Connect Pages to publish videos via the Graph API.
                  </p>
                </div>
              </div>

              <div className="shrink-0">
                {fbLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                ) : fbPages.length > 0 ? (
                  <span className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {fbPages.length}{" "}
                    connected
                  </span>
                ) : (
                  <span className="text-xs font-mono text-muted-foreground">
                    None connected
                  </span>
                )}
              </div>
            </div>

            {!fbCredsSet && (
              <div className="bg-amber-500/8 border border-amber-500/25 rounded-lg p-3 text-xs text-amber-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Save your <strong>Facebook App ID</strong> and{" "}
                  <strong>App Secret</strong> below before connecting via OAuth.
                </span>
              </div>
            )}

            {fbPages.length > 0 && (
              <div className="divide-y divide-border border-t border-b border-border">
                {fbPages.map((page) => (
                  <AccountRow
                    key={page.id}
                    ch={page}
                    platform="facebook"
                    onSetDefault={() => handleFbSetDefault(page.id)}
                    onDisconnect={() => handleFbDisconnect(page.id)}
                    isSettingDefault={settingFbDefault === page.id}
                    isDisconnecting={disconnectingFb === page.id}
                  />
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <Button
                onClick={() => {
                  window.location.href = `${BASE}/api/auth/facebook`;
                }}
                disabled={!fbCredsSet}
                className="flex-1 gap-2 font-medium text-sm min-h-[44px] h-11 bg-blue-600 hover:bg-blue-700 text-white"
              >
                <Plus className="w-4 h-4" />
                {fbPages.length === 0
                  ? "Connect via OAuth"
                  : "Connect Another Page"}
              </Button>
              {fbPages.length > 0 && (
                <Button
                  variant="outline"
                  onClick={fetchFbPages}
                  className="gap-1.5 font-medium text-sm min-h-[44px] h-11 border-border bg-muted/40 hover:bg-muted"
                >
                  <RefreshCw className="w-4 h-4" /> Refresh
                </Button>
              )}
            </div>

            {/* Manual Page Token */}
            <div>
              <button
                type="button"
                onClick={() => {
                  setShowFbManual((s) => !s);
                  setFbManualError(null);
                }}
                className="w-full flex items-center justify-between text-xs hover:text-foreground transition-colors bg-muted/40 rounded-lg px-3.5 min-h-[44px] text-muted-foreground"
              >
                <span className="font-medium text-foreground flex items-center gap-2">
                  <Key className="w-4 h-4 text-blue-400" /> Add Page manually
                  (paste token)
                </span>
                {showFbManual ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
              <AnimatePresence>
                {showFbManual && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="pt-3 space-y-3">
                      <div className="bg-muted/40 rounded-lg p-3.5 text-xs text-muted-foreground space-y-1.5">
                        <p className="font-medium text-foreground">
                          Generate a Page Access Token from Graph API Explorer:
                        </p>
                        <ol className="list-decimal list-inside space-y-1">
                          <li>
                            Go to{" "}
                            <a
                              href="https://developers.facebook.com/tools/explorer"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary hover:underline"
                            >
                              developers.facebook.com/tools/explorer
                            </a>
                          </li>
                          <li>
                            Select your App from the top-right dropdown
                          </li>
                          <li>
                            Click{" "}
                            <strong className="text-foreground">
                              Generate Access Token
                            </strong>{" "}
                            and grant permissions
                          </li>
                          <li>
                            Switch the token dropdown to your{" "}
                            <strong className="text-foreground">Page</strong>{" "}
                            and copy the token &amp; Page ID
                          </li>
                        </ol>
                      </div>

                      <div className="space-y-3">
                        <div className="space-y-1">
                          <Label className="text-xs font-medium text-muted-foreground">
                            Page Access Token
                          </Label>
                          <Input
                            type="password"
                            placeholder="EAANre0M..."
                            value={fbManualToken}
                            onChange={(e) => setFbManualToken(e.target.value)}
                            className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <Label className="text-xs font-medium text-muted-foreground">
                              Page ID
                            </Label>
                            <Input
                              placeholder="123456789"
                              value={fbManualPageId}
                              onChange={(e) =>
                                setFbManualPageId(e.target.value)
                              }
                              className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs font-medium text-muted-foreground">
                              Page Name
                            </Label>
                            <Input
                              placeholder="My Business Page"
                              value={fbManualPageName}
                              onChange={(e) =>
                                setFbManualPageName(e.target.value)
                              }
                              className="font-mono text-xs bg-muted/50 border-border focus:border-primary min-h-[44px] h-11"
                            />
                          </div>
                        </div>
                      </div>

                      {fbManualError && (
                        <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/25 rounded-lg p-3 text-xs text-red-300">
                          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                          <span>{fbManualError}</span>
                        </div>
                      )}
                      {fbManualOk && (
                        <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/25 rounded-lg p-3 text-xs text-emerald-300">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />{" "}
                          Page connected successfully.
                        </div>
                      )}

                      <Button
                        onClick={handleFbManualSave}
                        disabled={
                          !fbManualToken.trim() ||
                          !fbManualPageId.trim() ||
                          !fbManualPageName.trim() ||
                          fbManualSaving
                        }
                        className="w-full font-medium text-sm gap-2 min-h-[44px] h-11 bg-blue-600 hover:bg-blue-700 text-white"
                      >
                        {fbManualSaving ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Save className="w-4 h-4" />
                        )}
                        {fbManualSaving
                          ? "Verifying & saving…"
                          : "Save Page Token"}
                      </Button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {fbPages.length === 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowFbSetup((s) => !s)}
                  className="w-full flex items-center justify-between text-xs text-muted-foreground hover:text-foreground transition-colors bg-muted/40 rounded-lg px-3.5 min-h-[44px]"
                >
                  <span className="font-medium text-foreground flex items-center gap-2">
                    <Info className="w-4 h-4 text-blue-400" /> How to set up
                    Facebook OAuth
                  </span>
                  {showFbSetup ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
                <AnimatePresence>
                  {showFbSetup && (
                    <motion.ol
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden space-y-2 text-xs text-muted-foreground pt-3 pl-1 list-decimal list-inside"
                    >
                      {[
                        <>
                          Go to{" "}
                          <a
                            href="https://developers.facebook.com/apps"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline"
                          >
                            developers.facebook.com/apps
                          </a>{" "}
                          and create an app (type: Business)
                        </>,
                        'Add the "Facebook Login" product and enable "Web OAuth Login"',
                        `Add OAuth redirect URI: ${window.location.origin}/api/auth/facebook/callback`,
                        "Copy your App ID and App Secret into API Credentials below and save",
                        "Click Connect via OAuth and grant permissions",
                        "Managed Facebook Pages will be imported automatically",
                      ].map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </motion.ol>
                  )}
                </AnimatePresence>
              </div>
            )}
          </Card>
        </div>

        {/* ── API Credentials & Brand Watermark ──────────────────────────── */}
        <div id="section-credentials" className="space-y-5 scroll-mt-20">
          {/* API Credentials */}
          <Card className="p-4 sm:p-6 border-border bg-card space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-primary/12 flex items-center justify-center shrink-0">
                  <Key className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <h2 className="text-base font-display font-semibold text-foreground">
                    API Keys & Secrets
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Configure all AI, OAuth, and app credentials in Settings (stored in Postgres — only{" "}
                    <span className="font-mono text-foreground">DATABASE_URL</span> is required in environment).
                  </p>
                </div>
              </div>
              {Object.values(credStatus).some((s) => s.set) && (
                <span className="text-xs font-mono tabular-nums text-emerald-400 flex items-center gap-1 shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {Object.values(credStatus).filter((s) => s.set).length} /{" "}
                  {CREDENTIAL_FIELDS.length} configured
                </span>
              )}
            </div>

            <div className="space-y-5">
              {(["ai", "youtube", "facebook", "app"] as const).map((group) => (
                <div key={group} className="space-y-3.5">
                  <p className="text-xs font-medium text-muted-foreground border-b border-border pb-1.5">
                    {group === "ai"
                      ? "AI Providers (Gemini & NVIDIA NIM)"
                      : group === "youtube"
                      ? "YouTube / Google Cloud"
                      : group === "facebook"
                      ? "Facebook / Meta"
                      : "App & OAuth Domain"}
                  </p>
                  {CREDENTIAL_FIELDS.filter((f) => f.group === group).map(
                    (field) => (
                      <div key={field.key} className="flex gap-2 items-end">
                        <div className="flex-1 min-w-0">
                          <CredentialInput
                            field={field}
                            status={credStatus[field.key]}
                            value={credValues[field.key] ?? ""}
                            onChange={(v) =>
                              setCredValues((prev) => ({
                                ...prev,
                                [field.key]: v,
                              }))
                            }
                          />
                        </div>
                        {credStatus[field.key]?.source === "db" && (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Delete ${field.label}`}
                            className="w-11 h-11 mb-5 text-muted-foreground hover:text-destructive shrink-0"
                            onClick={() => handleDeleteCredential(field.key)}
                            disabled={deletingCredKey === field.key}
                          >
                            {deletingCredKey === field.key ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
                          </Button>
                        )}
                      </div>
                    )
                  )}
                </div>
              ))}
            </div>

            {deleteCredError && (
              <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/25 rounded-lg p-3 text-xs text-red-300">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{deleteCredError}</span>
              </div>
            )}

            <Button
              onClick={handleSaveCredentials}
              disabled={!hasUnsavedChanges || saving}
              className="w-full font-medium text-sm gap-2 min-h-[44px] h-11 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : savedOk ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {savedOk
                ? "Credentials Saved"
                : saving
                ? "Saving…"
                : "Save Credentials"}
            </Button>

            {saveError && (
              <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/25 rounded-lg p-3 text-xs text-red-300">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{saveError}</span>
              </div>
            )}
            {savedOk && (
              <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/25 rounded-lg p-3 text-xs text-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Credentials saved to Postgres. AI features and OAuth connections can use them right away.
                </span>
              </div>
            )}
          </Card>

          {/* Settings Access Password */}
          <Card className="p-4 sm:p-6 border-border bg-card space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/12 flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4 text-primary" />
              </div>
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  Settings Access Password
                </h2>
                <p className="text-xs text-muted-foreground">
                  Change your dashboard unlock password inside Postgres without setting{" "}
                  <span className="font-mono text-foreground">SETTINGS_PASSWORD</span> in environment.
                </p>
              </div>
            </div>

            <form onSubmit={handleChangeUnlockPassword} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Current Password</Label>
                  <Input
                    type="password"
                    value={currentUnlockPw}
                    onChange={(e) => setCurrentUnlockPw(e.target.value)}
                    placeholder="Current password"
                    autoComplete="current-password"
                    className="h-10 font-mono text-xs bg-muted/50"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">New Password (8+ chars)</Label>
                  <Input
                    type="password"
                    value={newUnlockPw}
                    onChange={(e) => setNewUnlockPw(e.target.value)}
                    placeholder="Minimum 8 characters"
                    autoComplete="new-password"
                    className="h-10 font-mono text-xs bg-muted/50"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Confirm New Password</Label>
                  <Input
                    type="password"
                    value={confirmUnlockPw}
                    onChange={(e) => setConfirmUnlockPw(e.target.value)}
                    placeholder="Repeat new password"
                    autoComplete="new-password"
                    className="h-10 font-mono text-xs bg-muted/50"
                  />
                </div>
              </div>

              {pwError && (
                <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/25 rounded-lg p-3 text-xs text-red-300">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{pwError}</span>
                </div>
              )}
              {pwSavedOk && (
                <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/25 rounded-lg p-3 text-xs text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Settings unlock password updated in database.</span>
                </div>
              )}

              <Button
                type="submit"
                variant="outline"
                disabled={!currentUnlockPw || !newUnlockPw || !confirmUnlockPw || pwSaving}
                className="gap-2 min-h-[40px]"
              >
                {pwSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {pwSaving ? "Updating…" : "Update Access Password"}
              </Button>
            </form>
          </Card>

          {/* Watermark Logo */}
          <Card className="p-4 sm:p-6 border-border bg-card space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-primary/12 flex items-center justify-center shrink-0">
                  <ImageIcon className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <h2 className="text-base font-display font-semibold text-foreground">
                    Watermark Logo{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      · 2-Corner Overlay
                    </span>
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Placed top-right and bottom-left on 4K Studio videos with black backgrounds keyed out automatically.
                  </p>
                </div>
              </div>
              {logoSet && (
                <span className="text-xs font-mono text-emerald-400 flex items-center gap-1 shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Active
                </span>
              )}
            </div>

            {logoSet && (
              <div className="flex items-center gap-3 p-3.5 rounded-lg bg-muted/40 border border-border">
                <img
                  src={`${BASE}/api/assets/watermark-logo.png?v=${logoVersion}`}
                  alt="Watermark logo"
                  onError={() => setLogoSet(false)}
                  className="w-14 h-14 object-contain rounded-md bg-black/50 p-1 shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-mono text-foreground font-semibold">
                    Custom Brand Watermark
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Applied to all 4K Studio renders
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleLogoDelete}
                  className="text-xs font-medium gap-1 min-h-[40px] text-destructive hover:text-destructive hover:bg-destructive/10 px-3 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </Button>
              </div>
            )}

            {logoError && (
              <div className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                {logoError}
              </div>
            )}
            {logoOk && (
              <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg p-3">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                Logo saved for future 4K Studio renders.
              </div>
            )}

            <label className="flex flex-col items-center justify-center gap-2 border border-dashed border-border rounded-lg p-5 cursor-pointer hover:border-primary/50 hover:bg-primary/5 transition-colors min-h-[100px]">
              {logoUploading ? (
                <Loader2 className="w-5 h-5 animate-spin text-primary" />
              ) : (
                <Upload className="w-5 h-5 text-muted-foreground" />
              )}
              <span className="text-xs font-medium text-muted-foreground text-center">
                {logoUploading
                  ? "Processing…"
                  : logoSet
                  ? "Upload new logo to replace (PNG or JPG)"
                  : "Upload your watermark logo (PNG or JPG)"}
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/jpg"
                className="hidden"
                onChange={handleLogoUpload}
                disabled={logoUploading}
              />
            </label>
          </Card>

          {/* Active Tokens */}
          {safeTokens.length > 0 && (
            <Card className="p-4 sm:p-6 border-border bg-card space-y-3">
              <h2 className="text-base font-display font-semibold text-foreground">
                Active OAuth Tokens
              </h2>
              <div className="divide-y divide-border border-t border-border">
                {safeTokens
                  .filter((t) => t.isActive)
                  .map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between py-3 gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {t.platform === "youtube" ? (
                          <Youtube className="w-4 h-4 text-red-500 shrink-0" />
                        ) : (
                          <Facebook className="w-4 h-4 text-blue-500 shrink-0" />
                        )}
                        <span className="text-sm font-medium text-foreground truncate">
                          {t.label ?? t.platform}
                        </span>
                        <span className="text-xs font-mono text-muted-foreground capitalize">
                          · {t.platform}
                        </span>
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Remove token ${t.label ?? t.id}`}
                        className="w-10 h-10 text-muted-foreground hover:text-destructive shrink-0"
                        onClick={() => deleteToken.mutate({ id: t.id })}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
              </div>
            </Card>
          )}
        </div>
      </motion.div>
    </Layout>
  );
}
