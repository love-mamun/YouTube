import { useState, useEffect, useCallback } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Layout } from "@/components/layout";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Radio,
  Play,
  Square,
  FlaskConical,
  CheckCircle2,
  RefreshCw,
  Trash2,
  Eye,
  EyeOff,
  Copy,
  Check,
  ExternalLink,
  AlertTriangle,
  Loader2,
  Lock,
  Settings as SettingsIcon,
  Cloud,
  Tv,
  Globe,
  Camera,
  Plus,
  ArrowUp,
  ArrowDown,
  X,
  MessageSquare,
  Send,
  Users,
  ThumbsUp,
} from "lucide-react";
import {
  AuthLoadingState,
  LockedWorkspaceState,
  useAuthStatus,
} from "@/lib/use-auth-status";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

interface YouTubeChannelItem {
  id: number;
  channelId: string | null;
  channelName: string;
  isDefault: boolean;
  isActive: boolean;
}

interface LiveSourceJob {
  id: number;
  title: string;
  quality: string;
  duration: number | null;
  storageType: string;
  status: string;
}

interface LivePlaylistItem {
  id: string;
  type: "cloud_job" | "url";
  jobId?: number | null;
  url?: string | null;
  title?: string | null;
}

interface LiveFeederTelemetry {
  active: boolean;
  broadcastId: number | null;
  fps: number | null;
  bitrateKbps: number | null;
  timeText: string | null;
  loopCount: number;
  currentTrackIndex: number | null;
  totalTracks: number | null;
  currentTrackTitle: string | null;
  startedAt: string | null;
}

interface LiveBroadcastItem {
  id: number;
  channelId: number | null;
  youtubeBroadcastId: string | null;
  youtubeStreamId: string | null;
  title: string;
  description: string | null;
  privacyStatus: string;
  latencyPreference: string;
  enableDvr: boolean;
  madeForKids: boolean;
  scheduledStartAt: string | null;
  rtmpUrl: string | null;
  maskedStreamKey: string | null;
  hasStreamKey: boolean;
  sourceMode: "external" | "cloud_job" | "url" | "world_clock";
  sourceJobId: number | null;
  sourceUrl: string | null;
  playlistItems: LivePlaylistItem[];
  loopStream: boolean;
  ffmpegMode: "copy" | "transcode";
  autoThumbnail: boolean;
  thumbnailOffsetSecs: number;
  thumbnailStatus: "none" | "pending" | "uploaded" | "error";
  thumbnailDataUrl: string | null;
  status: "ready" | "testing" | "live" | "complete";
  feederStatus: "idle" | "starting" | "streaming" | "stopped" | "error";
  startedAt: string | null;
  endedAt: string | null;
  errorMessage: string | null;
  createdAt: string;
  watchUrl: string | null;
  telemetry: LiveFeederTelemetry | null;
}

interface LiveChatMessageItem {
  id: string;
  authorName: string;
  authorProfileImageUrl: string | null;
  isOwner: boolean;
  isModerator: boolean;
  messageText: string;
  publishedAt: string | null;
}

interface LiveMonitorSnapshot {
  broadcastId: number;
  youtubeBroadcastId: string | null;
  status: string;
  concurrentViewers: number | null;
  likeCount: number | null;
  activeLiveChatId: string | null;
  pollingIntervalMillis: number;
  chatMessages: LiveChatMessageItem[];
  chatSupported: boolean;
  note: string | null;
}

function getStatusAccent(status: LiveBroadcastItem["status"]) {
  switch (status) {
    case "live":
      return { label: "LIVE", textClass: "text-red-400" };
    case "testing":
      return { label: "TESTING", textClass: "text-amber-400" };
    case "complete":
      return { label: "COMPLETE", textClass: "text-muted-foreground" };
    default:
      return { label: "READY", textClass: "text-primary" };
  }
}

export default function LiveStream() {
  const { authed, isLoading: authChecking } = useAuthStatus();
  const [locked, setLocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [broadcasts, setBroadcasts] = useState<LiveBroadcastItem[]>([]);
  const [sources, setSources] = useState<LiveSourceJob[]>([]);
  const [channels, setChannels] = useState<YouTubeChannelItem[]>([]);

  // Form state
  const [channelId, setChannelId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [privacyStatus, setPrivacyStatus] = useState<"public" | "unlisted" | "private">("unlisted");
  const [latencyPreference, setLatencyPreference] = useState<"normal" | "low" | "ultraLow">("normal");
  const [enableDvr, setEnableDvr] = useState(true);
  const [madeForKids, setMadeForKids] = useState(false);
  const [scheduledStartAt, setScheduledStartAt] = useState("");
  const [sourceMode, setSourceMode] = useState<"external" | "cloud_job" | "url">("external");
  const [sourceJobId, setSourceJobId] = useState<string>("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [playlistQueue, setPlaylistQueue] = useState<LivePlaylistItem[]>([]);
  const [loopStream, setLoopStream] = useState(false);
  const [ffmpegMode, setFfmpegMode] = useState<"copy" | "transcode">("copy");
  const [autoStartFeeder, setAutoStartFeeder] = useState(true);
  const [autoThumbnail, setAutoThumbnail] = useState(true);
  const [thumbnailOffsetSecs, setThumbnailOffsetSecs] = useState(10);

  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [actionBusy, setActionBusy] = useState<Record<number, string>>({});
  const [rowError, setRowError] = useState<Record<number, { message: string; needsReconnect?: boolean }>>({});
  const [revealedKeys, setRevealedKeys] = useState<Record<number, string>>({});
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  // Live Monitor & Chat state
  const [expandedMonitorIds, setExpandedMonitorIds] = useState<Record<number, boolean>>({});
  const [monitorData, setMonitorData] = useState<Record<number, LiveMonitorSnapshot>>({});
  const [monitorLoading, setMonitorLoading] = useState<Record<number, boolean>>({});
  const [monitorError, setMonitorError] = useState<Record<number, string>>({});
  const [chatDrafts, setChatDrafts] = useState<Record<number, string>>({});
  const [chatSending, setChatSending] = useState<Record<number, boolean>>({});

  const loadWorkspace = useCallback(async () => {
    try {
      const [bRes, sRes, cRes] = await Promise.all([
        fetch(`${BASE}/api/live/broadcasts`, { credentials: "include" }),
        fetch(`${BASE}/api/live/sources`, { credentials: "include" }),
        fetch(`${BASE}/api/auth/youtube/channels`, { credentials: "include" }),
      ]);

      if (bRes.status === 401 || sRes.status === 401 || cRes.status === 401) {
        setLocked(true);
        setLoading(false);
        return;
      }

      setLocked(false);

      if (bRes.ok) {
        const bData = (await bRes.json()) as LiveBroadcastItem[];
        setBroadcasts(Array.isArray(bData) ? bData : []);
      }
      if (sRes.ok) {
        const sData = (await sRes.json()) as LiveSourceJob[];
        setSources(Array.isArray(sData) ? sData : []);
        if (Array.isArray(sData) && sData.length > 0) {
          setSourceJobId((prev) => prev || String(sData[0].id));
        }
      }
      if (cRes.ok) {
        const cData = (await cRes.json()) as YouTubeChannelItem[];
        setChannels(Array.isArray(cData) ? cData : []);
        if (Array.isArray(cData) && cData.length > 0) {
          const def = cData.find((c) => c.isDefault) ?? cData[0];
          if (def) setChannelId((prev) => prev || String(def.id));
        }
      }
    } catch {
      /* ignore transient fetch issues */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authed) return;
    void loadWorkspace();
  }, [authed, loadWorkspace]);

  useEffect(() => {
    if (!authed || locked) return;
    const hasActiveStream = broadcasts.some(
      (b) =>
        b.status === "live" ||
        b.status === "testing" ||
        b.feederStatus === "starting" ||
        b.feederStatus === "streaming"
    );
    const intervalMs = hasActiveStream ? 2500 : 10000;
    const timer = setInterval(() => {
      void loadWorkspace();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [authed, locked, broadcasts, loadWorkspace]);

  const fetchMonitorSnapshot = useCallback(async (broadcastId: number, silent = false) => {
    if (!silent) {
      setMonitorLoading((prev) => ({ ...prev, [broadcastId]: true }));
    }
    try {
      const res = await fetch(`${BASE}/api/live/broadcasts/${broadcastId}/monitor`, {
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as LiveMonitorSnapshot & {
        error?: string;
      };
      if (!res.ok) {
        setMonitorError((prev) => ({
          ...prev,
          [broadcastId]: data.error || `Monitor unavailable (${res.status})`,
        }));
        return;
      }
      setMonitorData((prev) => ({ ...prev, [broadcastId]: data }));
      setMonitorError((prev) => {
        const next = { ...prev };
        delete next[broadcastId];
        return next;
      });
    } catch {
      setMonitorError((prev) => ({
        ...prev,
        [broadcastId]: "Network error fetching live stats & chat.",
      }));
    } finally {
      if (!silent) {
        setMonitorLoading((prev) => ({ ...prev, [broadcastId]: false }));
      }
    }
  }, []);

  useEffect(() => {
    if (!authed || locked) return;
    const openIds = Object.entries(expandedMonitorIds)
      .filter(([, open]) => open)
      .map(([id]) => parseInt(id, 10))
      .filter((id) => !Number.isNaN(id));
    if (openIds.length === 0) return;

    const timer = setInterval(() => {
      for (const id of openIds) {
        void fetchMonitorSnapshot(id, true);
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [authed, locked, expandedMonitorIds, fetchMonitorSnapshot]);

  const handleToggleMonitor = (broadcastId: number) => {
    const nextOpen = !expandedMonitorIds[broadcastId];
    setExpandedMonitorIds((prev) => ({ ...prev, [broadcastId]: nextOpen }));
    if (nextOpen) {
      void fetchMonitorSnapshot(broadcastId, false);
    }
  };

  const handleSendChatReply = async (broadcastId: number, e: React.FormEvent) => {
    e.preventDefault();
    const message = (chatDrafts[broadcastId] ?? "").trim();
    if (!message || chatSending[broadcastId]) return;
    setChatSending((prev) => ({ ...prev, [broadcastId]: true }));
    try {
      const res = await fetch(`${BASE}/api/live/broadcasts/${broadcastId}/chat`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      const data = (await res.json().catch(() => ({}))) as LiveChatMessageItem & { error?: string };
      if (!res.ok) {
        setMonitorError((prev) => ({
          ...prev,
          [broadcastId]: data.error || `Failed to post message (${res.status})`,
        }));
        return;
      }
      setChatDrafts((prev) => ({ ...prev, [broadcastId]: "" }));
      setMonitorData((prev) => {
        const cur = prev[broadcastId];
        if (!cur) return prev;
        return {
          ...prev,
          [broadcastId]: {
            ...cur,
            chatMessages: [...cur.chatMessages.filter((m) => m.id !== data.id), data].slice(-60),
          },
        };
      });
    } finally {
      setChatSending((prev) => ({ ...prev, [broadcastId]: false }));
    }
  };

  const handleAddCloudToPlaylist = () => {
    const parsedId = parseInt(sourceJobId, 10);
    if (!parsedId) return;
    const match = sources.find((s) => s.id === parsedId);
    setPlaylistQueue((prev) => [
      ...prev,
      {
        id: `cloud-${parsedId}-${Date.now()}`,
        type: "cloud_job",
        jobId: parsedId,
        url: null,
        title: match ? `#${match.id} · ${match.title}` : `Mission #${parsedId}`,
      },
    ]);
  };

  const handleAddUrlToPlaylist = () => {
    const clean = sourceUrl.trim();
    if (!clean) return;
    setPlaylistQueue((prev) => [
      ...prev,
      {
        id: `url-${Date.now()}-${prev.length + 1}`,
        type: "url",
        jobId: null,
        url: clean,
        title: clean,
      },
    ]);
    setSourceUrl("");
  };

  const handleMovePlaylistItem = (index: number, delta: -1 | 1) => {
    setPlaylistQueue((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleRemovePlaylistItem = (id: string) => {
    setPlaylistQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleCreateBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || creating) return;
    setCreating(true);
    setFormError(null);
    setNeedsReconnect(false);

    const effectivePlaylist =
      sourceMode === "external"
        ? null
        : playlistQueue.length > 0
        ? playlistQueue
        : null;

    try {
      const res = await fetch(`${BASE}/api/live/broadcasts`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: channelId ? parseInt(channelId, 10) : null,
          title: title.trim(),
          description: description.trim() || null,
          privacyStatus,
          latencyPreference,
          enableDvr,
          madeForKids,
          scheduledStartAt: scheduledStartAt || null,
          sourceMode,
          sourceJobId: sourceMode === "cloud_job" && sourceJobId ? parseInt(sourceJobId, 10) : null,
          sourceUrl: sourceMode === "url" ? sourceUrl.trim() : null,
          playlistItems: effectivePlaylist,
          loopStream,
          ffmpegMode,
          autoStartFeeder: sourceMode !== "external" ? autoStartFeeder : false,
          autoThumbnail: sourceMode !== "external" ? autoThumbnail : false,
          thumbnailOffsetSecs,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        needsReconnect?: boolean;
      };
      if (!res.ok) {
        setFormError(data.error || `Failed to create live broadcast (${res.status})`);
        setNeedsReconnect(Boolean(data.needsReconnect));
        return;
      }
      setTitle("");
      setDescription("");
      setSourceUrl("");
      setPlaylistQueue([]);
      await loadWorkspace();
    } catch {
      setFormError("Network error while creating YouTube Live broadcast.");
    } finally {
      setCreating(false);
    }
  };

  const runBroadcastAction = async (
    id: number,
    actionKey: string,
    url: string,
    method: "POST" | "DELETE" = "POST",
    body?: Record<string, unknown>
  ) => {
    setActionBusy((prev) => ({ ...prev, [id]: actionKey }));
    setRowError((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });

    try {
      const res = await fetch(`${BASE}${url}`, {
        method,
        credentials: "include",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 204) {
        await loadWorkspace();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        needsReconnect?: boolean;
      };
      if (!res.ok) {
        setRowError((prev) => ({
          ...prev,
          [id]: {
            message: data.error || `Request failed (${res.status})`,
            needsReconnect: Boolean(data.needsReconnect),
          },
        }));
        return;
      }
      await loadWorkspace();
    } catch {
      setRowError((prev) => ({
        ...prev,
        [id]: { message: "Network error performing live action." },
      }));
    } finally {
      setActionBusy((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const handleToggleRevealKey = async (id: number) => {
    if (revealedKeys[id]) {
      setRevealedKeys((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }

    try {
      const res = await fetch(`${BASE}/api/live/broadcasts/${id}/reveal-key`, {
        method: "POST",
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as { streamKey?: string | null };
      if (res.ok && data.streamKey) {
        setRevealedKeys((prev) => ({ ...prev, [id]: data.streamKey! }));
      }
    } catch {
      /* ignore */
    }
  };

  const handleCopy = async (copyId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKeyId(copyId);
      setTimeout(() => setCopiedKeyId(null), 1800);
    } catch {
      /* ignore */
    }
  };

  if (authChecking) {
    return <AuthLoadingState />;
  }

  if (!authed || locked) {
    return (
      <LockedWorkspaceState
        title="Workspace Locked"
        description="Unlock N3XUS in Settings to create YouTube Live broadcasts and manage RTMP streams."
      />
    );
  }

  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="space-y-6"
      >
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-display font-bold tracking-tight text-foreground">
              YouTube Live Studio
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Create YouTube RTMP broadcasts and restream Cloud Storage videos or direct URLs in one workflow.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link href="/settings">
              <Button
                variant="outline"
                size="sm"
                className="min-h-[40px] gap-1.5 text-xs border-border bg-card hover:bg-muted whitespace-nowrap shrink-0"
              >
                <SettingsIcon className="w-3.5 h-3.5" />
                Channel Permissions
              </Button>
            </Link>
          </div>
        </div>

        {/* Workspace Grid: Left Create Form (1fr) · Right Active Broadcast Queue (1.25fr) */}
        <div className="grid grid-cols-1 xl:grid-cols-[440px_1fr] gap-6 items-start">
          {/* Broadcast Creator */}
          <Card className="p-5 border-border bg-card space-y-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-primary shrink-0" />
                <h2 className="text-base font-display font-semibold text-foreground">
                  Create Broadcast
                </h2>
              </div>
              <span className="text-xs font-mono text-muted-foreground">RTMP Ingest</span>
            </div>

            {channels.length === 0 && !loading ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/8 p-3.5 space-y-2.5 text-xs">
                <div className="flex items-start gap-2 text-amber-300">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    No YouTube channel is connected yet. Connect a channel in Settings first.
                  </span>
                </div>
                <Link href="/settings">
                  <Button size="sm" variant="outline" className="min-h-[36px] text-xs border-border whitespace-nowrap">
                    Connect Channel
                  </Button>
                </Link>
              </div>
            ) : (
              <form onSubmit={handleCreateBroadcast} className="space-y-4">
                {channels.length > 0 && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Target YouTube Channel
                    </Label>
                    <select
                      value={channelId}
                      onChange={(e) => setChannelId(e.target.value)}
                      className="w-full min-h-[42px] rounded-md border border-border bg-muted/40 px-3 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      {channels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.channelName}
                          {ch.isDefault ? " (Default)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Broadcast Title
                  </Label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={100}
                    placeholder="e.g. 24/7 Chill Beats · Live Stream"
                    className="min-h-[42px] bg-muted/40 border-border text-sm"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Description
                  </Label>
                  <Textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={3}
                    placeholder="Optional stream description..."
                    className="bg-muted/40 border-border text-sm resize-y"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Privacy
                    </Label>
                    <select
                      value={privacyStatus}
                      onChange={(e) =>
                        setPrivacyStatus(e.target.value as "public" | "unlisted" | "private")
                      }
                      className="w-full min-h-[42px] rounded-md border border-border bg-muted/40 px-2.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="unlisted">Unlisted</option>
                      <option value="public">Public</option>
                      <option value="private">Private</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-muted-foreground">
                      Latency
                    </Label>
                    <select
                      value={latencyPreference}
                      onChange={(e) =>
                        setLatencyPreference(e.target.value as "normal" | "low" | "ultraLow")
                      }
                      className="w-full min-h-[42px] rounded-md border border-border bg-muted/40 px-2.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="normal">Normal (Best quality)</option>
                      <option value="low">Low Latency</option>
                      <option value="ultraLow">Ultra-Low Latency</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Scheduled Start (Optional)
                  </Label>
                  <Input
                    type="datetime-local"
                    value={scheduledStartAt}
                    onChange={(e) => setScheduledStartAt(e.target.value)}
                    className="min-h-[42px] font-mono text-xs bg-muted/40 border-border"
                  />
                </div>

                {/* Source Mode Switcher */}
                <div className="pt-2 border-t border-border space-y-2.5">
                  <Label className="text-xs font-medium text-muted-foreground block">
                    Video Feed Source
                  </Label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: "external", label: "OBS / Keys", icon: Tv },
                        { id: "cloud_job", label: "Cloud Video", icon: Cloud },
                        { id: "url", label: "Direct URL", icon: Globe },
                      ] as const
                    ).map((m) => {
                      const Icon = m.icon;
                      const active = sourceMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSourceMode(m.id)}
                          className={`min-h-[42px] px-2.5 py-2 rounded-md border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? "border-primary bg-primary/12 text-primary"
                              : "border-border bg-muted/25 text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {sourceMode === "external" && (
                    <p className="text-xs text-muted-foreground pt-1 leading-relaxed">
                      Creates the YouTube Live room &amp; RTMP stream key only. Push video from OBS or an external encoder to go live.
                    </p>
                  )}

                  {sourceMode === "cloud_job" && (
                    <div className="space-y-2 pt-1">
                      <Label className="text-xs font-medium text-muted-foreground">
                        Cloud / Processed Mission
                      </Label>
                      {sources.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          No ready Cloud Storage or local mission videos found yet.
                        </p>
                      ) : (
                        <div className="flex items-center gap-2">
                          <select
                            value={sourceJobId}
                            onChange={(e) => setSourceJobId(e.target.value)}
                            className="flex-1 min-w-0 min-h-[42px] rounded-md border border-border bg-muted/40 px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          >
                            {sources.map((s) => (
                              <option key={s.id} value={s.id}>
                                #{s.id} · {s.title.slice(0, 36)} ({s.quality} · {s.storageType})
                              </option>
                            ))}
                          </select>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={handleAddCloudToPlaylist}
                            disabled={!sourceJobId}
                            className="min-h-[42px] px-3 text-xs gap-1 border-border whitespace-nowrap shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Queue
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  {sourceMode === "url" && (
                    <div className="space-y-2 pt-1">
                      <Label className="text-xs font-medium text-muted-foreground">
                        Video Page or Stream URL
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input
                          value={sourceUrl}
                          onChange={(e) => setSourceUrl(e.target.value)}
                          placeholder="https://youtube.com/watch?v=... or https://cdn.example.com/stream.mp4"
                          className="flex-1 min-w-0 min-h-[42px] font-mono text-xs bg-muted/40 border-border"
                          required={playlistQueue.length === 0}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={handleAddUrlToPlaylist}
                          disabled={!sourceUrl.trim()}
                          className="min-h-[42px] px-3 text-xs gap-1 border-border whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Queue
                        </Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Supports YouTube/Facebook links (resolved via yt-dlp) as well as direct .mp4 and .m3u8 HLS feeds. Click Queue to chain multiple videos into a 24/7 playlist.
                      </p>
                    </div>
                  )}

                  {sourceMode !== "external" && playlistQueue.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-border">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-foreground tabular-nums">
                          24/7 Playlist Queue ({playlistQueue.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setPlaylistQueue([])}
                          className="text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          Clear
                        </button>
                      </div>
                      <div className="divide-y divide-border rounded-md border border-border bg-muted/20 max-h-40 overflow-y-auto">
                        {playlistQueue.map((item, idx) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                          >
                            <span className="font-mono text-muted-foreground tabular-nums shrink-0">
                              {idx + 1}.
                            </span>
                            <span className="flex-1 min-w-0 truncate text-foreground">
                              {item.title || item.url || `Mission #${item.jobId}`}
                            </span>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleMovePlaylistItem(idx, -1)}
                                disabled={idx === 0}
                                aria-label="Move track up"
                                className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMovePlaylistItem(idx, 1)}
                                disabled={idx === playlistQueue.length - 1}
                                aria-label="Move track down"
                                className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemovePlaylistItem(item.id)}
                                aria-label="Remove track"
                                className="p-1 text-muted-foreground hover:text-destructive"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {sourceMode !== "external" && (
                    <div className="space-y-3 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-xs font-medium text-muted-foreground">
                            Encoding
                          </Label>
                          <select
                            value={ffmpegMode}
                            onChange={(e) =>
                              setFfmpegMode(e.target.value as "copy" | "transcode")
                            }
                            className="w-full min-h-[40px] rounded-md border border-border bg-muted/40 px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          >
                            <option value="copy">Smart Copy (Auto)</option>
                            <option value="transcode">Transcode (H.264)</option>
                          </select>
                        </div>

                        <div className="flex items-center justify-between pt-4 px-1">
                          <span className="text-xs text-foreground">Loop Video 24/7</span>
                          <Switch checked={loopStream} onCheckedChange={setLoopStream} />
                        </div>
                      </div>

                      <div className="flex items-center justify-between px-1">
                        <span className="text-xs text-muted-foreground">
                          Auto-start video stream right after creating
                        </span>
                        <Switch checked={autoStartFeeder} onCheckedChange={setAutoStartFeeder} />
                      </div>

                      <div className="flex items-center justify-between gap-3 px-1 pt-1 border-t border-border/60">
                        <div className="flex items-center gap-2 min-w-0">
                          <Switch checked={autoThumbnail} onCheckedChange={setAutoThumbnail} />
                          <span className="text-xs text-muted-foreground truncate">
                            Auto-capture thumbnail frame
                          </span>
                        </div>
                        {autoThumbnail && (
                          <select
                            value={thumbnailOffsetSecs}
                            onChange={(e) => setThumbnailOffsetSecs(parseInt(e.target.value, 10))}
                            aria-label="Thumbnail capture timestamp"
                            className="min-h-[34px] rounded-md border border-border bg-muted/40 px-2 text-xs text-foreground tabular-nums shrink-0"
                          >
                            <option value={5}>at 5s</option>
                            <option value={10}>at 10s</option>
                            <option value={30}>at 30s</option>
                            <option value={60}>at 60s</option>
                          </select>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* DVR & Kids flags */}
                <div className="flex items-center justify-between gap-4 pt-2 border-t border-border text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Switch checked={enableDvr} onCheckedChange={setEnableDvr} />
                    <span className="text-muted-foreground">Enable DVR</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Switch checked={madeForKids} onCheckedChange={setMadeForKids} />
                    <span className="text-muted-foreground">Made for Kids</span>
                  </label>
                </div>

                {formError && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 space-y-2 text-xs text-red-200">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <span className="break-words">{formError}</span>
                    </div>
                    {needsReconnect && (
                      <Link href="/settings">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-[36px] text-xs border-red-500/40 text-red-200 hover:bg-red-500/15 whitespace-nowrap"
                        >
                          Reconnect YouTube Channel in Settings
                        </Button>
                      </Link>
                    )}
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={creating || !title.trim() || channels.length === 0}
                  className="w-full min-h-[44px] bg-primary text-primary-foreground hover:bg-primary/90 font-medium text-sm gap-2 whitespace-nowrap"
                >
                  {creating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Creating YouTube Broadcast…
                    </>
                  ) : (
                    <>
                      <Radio className="w-4 h-4" />
                      Create Live Broadcast
                    </>
                  )}
                </Button>
              </form>
            )}
          </Card>

          {/* Broadcast Queue */}
          <Card className="p-5 border-border bg-card space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">
                  Live Broadcast Queue
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Copy RTMP ingest credentials for OBS or drive streams directly from N3XUS.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadWorkspace()}
                className="min-h-[38px] gap-1.5 text-xs border-border bg-muted/30 hover:bg-muted whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </Button>
            </div>

            {loading ? (
              <div className="py-12 flex items-center justify-center text-muted-foreground text-sm gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                Loading broadcasts…
              </div>
            ) : broadcasts.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <p className="text-sm font-medium text-foreground">No Live Broadcasts Yet</p>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  Create a broadcast on the left to generate a YouTube RTMP stream key or restream a video from Cloud Storage.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {broadcasts.map((b) => {
                  const accent = getStatusAccent(b.status);
                  const busy = actionBusy[b.id];
                  const revealed = revealedKeys[b.id];
                  const isFeederActive =
                    b.feederStatus === "starting" || b.feederStatus === "streaming";
                  const errInfo = rowError[b.id];

                  const isMonitorOpen = Boolean(expandedMonitorIds[b.id]);
                  const monitor = monitorData[b.id];
                  const isMonitorBusy = Boolean(monitorLoading[b.id]);
                  const monErr = monitorError[b.id];
                  const trackCount = b.playlistItems?.length ?? 0;

                  return (
                    <div key={b.id} className="py-4 first:pt-1 last:pb-1 space-y-3">
                      <div className="space-y-2.5">
                        <div className="flex items-start gap-3 min-w-0">
                          {b.sourceMode !== "external" && (
                            <div className="w-28 sm:w-32 aspect-video rounded-md overflow-hidden bg-muted/50 border border-border shrink-0 relative flex items-center justify-center">
                              {b.thumbnailDataUrl ? (
                                <img
                                  src={b.thumbnailDataUrl}
                                  alt={`${b.title} live thumbnail`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Camera className="w-4 h-4 text-muted-foreground/60" />
                              )}
                            </div>
                          )}

                          <div className="min-w-0 space-y-1 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span
                                className={`text-xs font-mono font-semibold tracking-wider shrink-0 ${accent.textClass}`}
                              >
                                {accent.label}
                              </span>
                              <span className="text-muted-foreground text-xs" aria-hidden="true">
                                ·
                              </span>
                              <h3 className="text-sm sm:text-base font-medium text-foreground truncate min-w-0">
                                {b.title}
                              </h3>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-muted-foreground tabular-nums">
                              <span>{b.privacyStatus}</span>
                              <span aria-hidden="true">·</span>
                              <span>{b.latencyPreference}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {b.sourceMode === "external"
                                  ? "OBS / External"
                                  : b.sourceMode === "world_clock"
                                  ? "24/7 World Clock"
                                  : trackCount > 1
                                  ? `Playlist (${trackCount} tracks)`
                                  : b.sourceMode === "cloud_job"
                                  ? `Mission #${b.sourceJobId}`
                                  : "Direct URL"}
                              </span>
                              {b.loopStream && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-primary">24/7 Loop</span>
                                </>
                              )}
                              {b.thumbnailStatus === "uploaded" && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-emerald-400">Thumb Uploaded</span>
                                </>
                              )}
                              {b.watchUrl && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <a
                                    href={b.watchUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-primary hover:underline"
                                  >
                                    Watch <ExternalLink className="w-3 h-3" />
                                  </a>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {b.status === "ready" && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={Boolean(busy)}
                              onClick={() =>
                                void runBroadcastAction(
                                  b.id,
                                  "test",
                                  `/api/live/broadcasts/${b.id}/transition`,
                                  "POST",
                                  { targetStatus: "testing" }
                                )
                              }
                              className="min-h-[36px] text-xs gap-1 border-border whitespace-nowrap shrink-0"
                            >
                              {busy === "test" ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <FlaskConical className="w-3.5 h-3.5 text-amber-400" />
                              )}
                              Test
                            </Button>
                          )}

                          {(b.status === "ready" || b.status === "testing") && (
                            <Button
                              size="sm"
                              disabled={Boolean(busy)}
                              onClick={() =>
                                void runBroadcastAction(
                                  b.id,
                                  "live",
                                  `/api/live/broadcasts/${b.id}/transition`,
                                  "POST",
                                  { targetStatus: "live" }
                                )
                              }
                              className="min-h-[36px] text-xs gap-1 bg-red-600 hover:bg-red-700 text-white whitespace-nowrap shrink-0"
                            >
                              {busy === "live" ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Radio className="w-3.5 h-3.5" />
                              )}
                              Go Live
                            </Button>
                          )}

                          {(b.status === "testing" || b.status === "live") && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={Boolean(busy)}
                              onClick={() =>
                                void runBroadcastAction(
                                  b.id,
                                  "complete",
                                  `/api/live/broadcasts/${b.id}/transition`,
                                  "POST",
                                  { targetStatus: "complete" }
                                )
                              }
                              className="min-h-[36px] text-xs gap-1 border-border whitespace-nowrap shrink-0"
                            >
                              {busy === "complete" ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                              )}
                              End
                            </Button>
                          )}

                          {b.sourceMode !== "external" && b.status !== "complete" && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={Boolean(busy)}
                              onClick={() =>
                                void runBroadcastAction(
                                  b.id,
                                  "thumb",
                                  `/api/live/broadcasts/${b.id}/capture-thumbnail`,
                                  "POST",
                                  { offsetSecs: b.thumbnailOffsetSecs ?? 10 }
                                )
                              }
                              className="min-h-[36px] text-xs gap-1 border-border whitespace-nowrap shrink-0"
                            >
                              {busy === "thumb" ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Camera className="w-3.5 h-3.5 text-primary" />
                              )}
                              Capture Frame
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant={isMonitorOpen ? "secondary" : "outline"}
                            onClick={() => handleToggleMonitor(b.id)}
                            className="min-h-[36px] text-xs gap-1 border-border whitespace-nowrap shrink-0"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            Monitor
                          </Button>

                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={Boolean(busy)}
                            onClick={() =>
                              void runBroadcastAction(
                                b.id,
                                "sync",
                                `/api/live/broadcasts/${b.id}/sync`,
                                "POST"
                              )
                            }
                            aria-label="Sync broadcast status"
                            className="min-h-[36px] px-2.5 text-xs text-muted-foreground hover:text-foreground shrink-0"
                          >
                            {busy === "sync" ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" />
                            )}
                          </Button>

                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={Boolean(busy)}
                            onClick={() =>
                              void runBroadcastAction(
                                b.id,
                                "delete",
                                `/api/live/broadcasts/${b.id}`,
                                "DELETE"
                              )
                            }
                            aria-label="Delete broadcast"
                            className="min-h-[36px] px-2.5 text-xs text-muted-foreground hover:text-destructive shrink-0"
                          >
                            {busy === "delete" ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>

                      {/* RTMP Ingest & Stream Key Row (flat hairline strip, no nested box) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono pt-1">
                        <div className="flex items-center justify-between gap-2 bg-muted/35 px-3 py-2 rounded-md">
                          <span className="text-muted-foreground truncate">
                            {b.rtmpUrl || "rtmp://a.rtmp.youtube.com/live2"}
                          </span>
                          {b.rtmpUrl && (
                            <button
                              type="button"
                              onClick={() => void handleCopy(`url-${b.id}`, b.rtmpUrl!)}
                              className="text-muted-foreground hover:text-foreground shrink-0 p-1"
                              aria-label="Copy RTMP URL"
                            >
                              {copiedKeyId === `url-${b.id}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 bg-muted/35 px-3 py-2 rounded-md">
                          <span className="text-foreground truncate">
                            {revealed ?? b.maskedStreamKey ?? "No stream key"}
                          </span>
                          {b.hasStreamKey && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleToggleRevealKey(b.id)}
                                className="text-muted-foreground hover:text-foreground p-1"
                                aria-label={revealed ? "Hide stream key" : "Reveal stream key"}
                              >
                                {revealed ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                              {revealed && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(`key-${b.id}`, revealed)}
                                  className="text-muted-foreground hover:text-foreground p-1"
                                  aria-label="Copy stream key"
                                >
                                  {copiedKeyId === `key-${b.id}` ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Built-In Feeder Controls for Cloud Job or Direct URL */}
                      {b.sourceMode !== "external" && b.status !== "complete" && (
                        <div className="space-y-2 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-muted-foreground tabular-nums">
                              <span>
                                Feeder:{" "}
                                <strong
                                  className={
                                    b.feederStatus === "streaming"
                                      ? "text-emerald-400"
                                      : b.feederStatus === "error"
                                      ? "text-red-400"
                                      : "text-foreground"
                                  }
                                >
                                  {b.feederStatus}
                                </strong>
                              </span>
                              {b.telemetry?.totalTracks && b.telemetry.totalTracks > 1 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-foreground">
                                    Track {b.telemetry.currentTrackIndex ?? 1}/{b.telemetry.totalTracks}
                                    {b.telemetry.currentTrackTitle
                                      ? ` (${b.telemetry.currentTrackTitle.slice(0, 28)})`
                                      : ""}
                                  </span>
                                </>
                              )}
                              {b.telemetry && b.telemetry.loopCount > 1 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Loop #{b.telemetry.loopCount}</span>
                                </>
                              )}
                              {b.telemetry?.bitrateKbps != null && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{b.telemetry.bitrateKbps} kbps</span>
                                </>
                              )}
                              {b.telemetry?.fps != null && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{b.telemetry.fps} fps</span>
                                </>
                              )}
                              {b.telemetry?.timeText && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{b.telemetry.timeText}</span>
                                </>
                              )}
                            </div>

                            {isFeederActive ? (
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  void runBroadcastAction(
                                    b.id,
                                    "stop-feeder",
                                    `/api/live/broadcasts/${b.id}/stop-feeder`,
                                    "POST"
                                  )
                                }
                                className="min-h-[36px] text-xs gap-1.5 whitespace-nowrap shrink-0"
                              >
                                <Square className="w-3 h-3 fill-current" />
                                Stop Stream
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  void runBroadcastAction(
                                    b.id,
                                    "start-feeder",
                                    `/api/live/broadcasts/${b.id}/start-feeder`,
                                    "POST"
                                  )
                                }
                                className="min-h-[36px] text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/10 whitespace-nowrap shrink-0"
                              >
                                {busy === "start-feeder" ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Play className="w-3.5 h-3.5" />
                                )}
                                Start Stream
                              </Button>
                            )}
                          </div>

                          {b.feederStatus === "idle" && b.status === "ready" && (
                            <p className="text-[11px] text-amber-300/90">
                              YouTube broadcast room is ready, but video stream is idle — click Start Stream (or click Go Live to start &amp; connect) so YouTube receives video.
                            </p>
                          )}
                        </div>
                      )}

                      {/* Live Viewers & Chat Monitor Drawer */}
                      {isMonitorOpen && (
                        <div className="pt-3 border-t border-border space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-muted-foreground">
                              <span className="inline-flex items-center gap-1.5 text-foreground">
                                <Users className="w-3.5 h-3.5 text-primary" />
                                {monitor?.concurrentViewers != null
                                  ? `${monitor.concurrentViewers.toLocaleString()} watching`
                                  : "0 watching"}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1.5 text-foreground">
                                <ThumbsUp className="w-3.5 h-3.5 text-emerald-400" />
                                {monitor?.likeCount != null
                                  ? `${monitor.likeCount.toLocaleString()} likes`
                                  : "0 likes"}
                              </span>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={isMonitorBusy}
                              onClick={() => void fetchMonitorSnapshot(b.id, false)}
                              className="min-h-[32px] text-xs gap-1 text-muted-foreground hover:text-foreground whitespace-nowrap shrink-0"
                            >
                              {isMonitorBusy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              Refresh Chat
                            </Button>
                          </div>

                          {monErr && (
                            <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-md px-3 py-2">
                              {monErr}
                            </p>
                          )}

                          {monitor?.note && !monErr && (
                            <p className="text-xs text-muted-foreground">{monitor.note}</p>
                          )}

                          <div className="rounded-md bg-muted/25 border border-border p-3 max-h-48 overflow-y-auto space-y-2">
                            {isMonitorBusy && !monitor ? (
                              <div className="flex items-center gap-2 text-xs text-muted-foreground py-3 justify-center">
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                                Loading live chat…
                              </div>
                            ) : !monitor || monitor.chatMessages.length === 0 ? (
                              <p className="text-xs text-muted-foreground text-center py-3">
                                No chat messages yet.
                              </p>
                            ) : (
                              monitor.chatMessages.map((msg) => (
                                <div key={msg.id} className="text-xs leading-relaxed">
                                  <span
                                    className={`font-semibold mr-1.5 ${
                                      msg.isOwner
                                        ? "text-primary"
                                        : msg.isModerator
                                        ? "text-amber-400"
                                        : "text-foreground"
                                    }`}
                                  >
                                    {msg.authorName}
                                    {msg.isOwner ? " (Host)" : ""}:
                                  </span>
                                  <span className="text-muted-foreground break-words">
                                    {msg.messageText}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>

                          {monitor?.activeLiveChatId && (
                            <form
                              onSubmit={(e) => void handleSendChatReply(b.id, e)}
                              className="flex items-center gap-2"
                            >
                              <Input
                                value={chatDrafts[b.id] ?? ""}
                                onChange={(e) =>
                                  setChatDrafts((prev) => ({ ...prev, [b.id]: e.target.value }))
                                }
                                placeholder="Send a message to live chat…"
                                maxLength={200}
                                className="flex-1 min-h-[38px] text-xs bg-muted/40 border-border"
                              />
                              <Button
                                type="submit"
                                size="sm"
                                disabled={
                                  Boolean(chatSending[b.id]) || !(chatDrafts[b.id] ?? "").trim()
                                }
                                className="min-h-[38px] px-3 text-xs gap-1.5 whitespace-nowrap shrink-0"
                              >
                                {chatSending[b.id] ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Send className="w-3.5 h-3.5" />
                                )}
                                Send
                              </Button>
                            </form>
                          )}
                        </div>
                      )}

                      {(errInfo?.message || b.errorMessage) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-md px-3 py-2">
                          <span className="break-words">
                            {errInfo?.message || b.errorMessage}
                          </span>
                          {errInfo?.needsReconnect && (
                            <Link href="/settings">
                              <Button
                                size="sm"
                                variant="outline"
                                className="min-h-[32px] text-xs border-red-500/40 text-red-200 whitespace-nowrap"
                              >
                                Reconnect in Settings
                              </Button>
                            </Link>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </motion.div>
    </Layout>
  );
}
