import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { KeyRound, Loader2, Lock } from "lucide-react";
import { Layout } from "@/components/layout";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

export const AUTH_STATUS_QUERY_KEY = ["auth-status"] as const;

export interface AuthStatusResponse {
  authed: boolean;
}

export function useAuthStatus() {
  const queryClient = useQueryClient();
  const query = useQuery<AuthStatusResponse>({
    queryKey: AUTH_STATUS_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch(`${BASE}/api/auth/status`, {
        credentials: "include",
      });
      if (!res.ok) {
        return { authed: false };
      }
      return (await res.json()) as AuthStatusResponse;
    },
    staleTime: 15_000,
    retry: false,
  });

  const invalidateAuth = () =>
    queryClient.invalidateQueries({ queryKey: AUTH_STATUS_QUERY_KEY });

  return {
    authed: query.data?.authed === true,
    isLoading: query.isLoading,
    invalidateAuth,
  };
}

export function LockedWorkspaceState({
  title = "Workspace Locked",
  description = "Sign in on the Settings page to unlock missions, channels, and studio tools.",
  withLayout = true,
}: {
  title?: string;
  description?: string;
  withLayout?: boolean;
}) {
  const content = (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-xl border border-border bg-card p-6 text-center space-y-4">
        <div className="mx-auto w-11 h-11 rounded-lg border border-primary/30 bg-primary/10 flex items-center justify-center text-primary">
          <Lock className="w-5 h-5" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base font-display font-semibold text-foreground">{title}</h2>
          <p className="text-xs font-mono text-muted-foreground leading-relaxed">
            {description}
          </p>
        </div>
        <Link
          href="/settings"
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-mono font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <KeyRound className="w-3.5 h-3.5" />
          Go to Settings to Unlock
        </Link>
      </div>
    </div>
  );

  return withLayout ? <Layout>{content}</Layout> : content;
}

export function AuthLoadingState({ withLayout = true }: { withLayout?: boolean }) {
  const content = (
    <div className="min-h-[60vh] flex items-center justify-center">
      <Loader2 className="w-6 h-6 animate-spin text-primary" />
    </div>
  );
  return withLayout ? <Layout>{content}</Layout> : content;
}
