import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Capacitor } from "@capacitor/core";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";
import { BrandLogo } from "@/components/brand-logo";
import { supabase } from "@/integrations/supabase/client";
import { initializeNativeApp, registerNativePushNotifications } from "@/lib/native-app";
import { ShieldAlert, Snowflake, Wrench } from "lucide-react";
import { publicSiteSettings } from "@/lib/admin.functions";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">A página que você procura não existe.</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Voltar ao painel
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Esta página não carregou
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">Algo deu errado. Tente novamente.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-accent"
          >
            Início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "oklch(0.64 0.27 344)" },
      { title: "TigerBot — Central de vendas no Telegram" },
      {
        name: "description",
        content:
          "Crie sua conta, conecte até 100 bots no Telegram e venda acesso VIP com Pix automático.",
      },
      { property: "og:title", content: "TigerBot — Central de vendas no Telegram" },
      {
        property: "og:description",
        content:
          "Crie sua conta, conecte até 100 bots no Telegram e venda acesso VIP com Pix automático.",
      },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "/tigerbot-banner.png" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "/tigerbot-banner.png" },
      { name: "robots", content: "noindex" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;600&display=swap",
      },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/tigerbot-logo.png?v=20261126", type: "image/png" },
      { rel: "apple-touch-icon", href: "/tigerbot-logo.png?v=20261126" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [maintenance, setMaintenance] = useState<{
    enabled: boolean;
    message: string;
    isAdmin: boolean;
  } | null>(null);
  const [showWebSplash, setShowWebSplash] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform() || !window.matchMedia("(max-width: 860px)").matches) return;
    document.documentElement.dataset["mobileWeb"] = "true";
    setShowWebSplash(true);
    const timer = window.setTimeout(() => setShowWebSplash(false), 950);
    return () => {
      window.clearTimeout(timer);
      delete document.documentElement.dataset["mobileWeb"];
    };
  }, []);

  useEffect(() => {
    void initializeNativeApp().catch((error: unknown) => {
      console.error("Could not initialize the native app shell", error);
    });

    let active = true;
    let maintenanceErrorReported = false;
    const refreshMaintenance = async () => {
      const { data, error } = await supabase.rpc("site_maintenance_status");
      if (error) throw error;
      const current = data?.[0];
      if (!current) throw new Error("The site maintenance status is unavailable.");
      if (active) {
        maintenanceErrorReported = false;
        setMaintenance({
          enabled: current.maintenance_enabled,
          message: current.maintenance_message,
          isAdmin: current.is_admin,
        });
      }
    };
    const refreshMaintenanceSafely = () => {
      void refreshMaintenance().catch((error: unknown) => {
        if (!maintenanceErrorReported) {
          console.error("Could not check the global maintenance status", error);
          maintenanceErrorReported = true;
        }
      });
    };
    refreshMaintenanceSafely();
    const maintenanceTimer = window.setInterval(refreshMaintenanceSafely, 15_000);

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === "SIGNED_IN" || event === "INITIAL_SESSION") && session?.user.id) {
        void registerNativePushNotifications(session.user.id).catch((error: unknown) => {
          console.error("Could not enable native Pix notifications", error);
        });
      }
      refreshMaintenanceSafely();

      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      router.invalidate();
      if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
    });
    return () => {
      active = false;
      window.clearInterval(maintenanceTimer);
      data.subscription.unsubscribe();
    };
  }, [router, queryClient]);

  const allowAdminLogin =
    typeof window !== "undefined" &&
    pathname === "/auth" &&
    new URLSearchParams(window.location.search).get("maintenance-admin") === "1";
  const showMaintenance = maintenance?.enabled && !maintenance.isAdmin && !allowAdminLogin;

  return (
    <QueryClientProvider client={queryClient}>
      <SiteBranding />
      {showMaintenance ? <MaintenanceScreen message={maintenance?.message ?? ""} /> : <Outlet />}
      {showWebSplash && (
        <div className="web-app-splash" aria-hidden="true">
          <BrandLogo className="web-app-splash__brand" />
        </div>
      )}
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}

function SiteBranding() {
  const settingsFn = useServerFn(publicSiteSettings);
  const settings = useQuery({
    queryKey: ["public-site-settings"],
    queryFn: async () => {
      try {
        return await settingsFn();
      } catch (error) {
        console.error("Could not load the site branding settings", error);
        throw error;
      }
    },
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!settings.data) return;
    document.documentElement.style.setProperty("--site-primary", settings.data.brand_primary);
    document.documentElement.style.setProperty("--site-accent", settings.data.brand_accent);
    const primary = settings.data.brand_primary;
    if (!/^#[0-9A-Fa-f]{6}$/.test(primary)) throw new Error("The site primary color is invalid.");
    const linearChannel = (hex: string) => {
      const value = Number.parseInt(hex, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    const luminance =
      linearChannel(primary.slice(1, 3)) * 0.2126 +
      linearChannel(primary.slice(3, 5)) * 0.7152 +
      linearChannel(primary.slice(5, 7)) * 0.0722;
    document.documentElement.style.setProperty(
      "--site-primary-foreground",
      luminance > 0.45 ? "oklch(0.16 0.035 220)" : "oklch(0.98 0 0)",
    );
  }, [settings.data]);

  return settings.data?.christmas_decorations_enabled ? <ChristmasSnowfall /> : null;
}

function ChristmasSnowfall() {
  return (
    <div aria-hidden className="christmas-snowfall">
      {Array.from({ length: 36 }, (_, index) => (
        <span
          key={index}
          className="christmas-snowfall__flake"
          style={{
            left: `${(index * 47) % 100}%`,
            animationDelay: `${-((index * 13) % 17)}s`,
            animationDuration: `${9 + ((index * 7) % 9)}s`,
            opacity: 0.35 + ((index * 11) % 6) / 10,
            width: `${3 + ((index * 5) % 4)}px`,
            height: `${3 + ((index * 5) % 4)}px`,
          }}
        />
      ))}
      <Snowflake className="christmas-snowfall__glint" />
    </div>
  );
}

function MaintenanceScreen({ message }: { message: string }) {
  return (
    <main className="fixed inset-0 z-[100] flex min-h-screen items-center justify-center overflow-y-auto bg-gradient-cover px-5 py-10 text-foreground">
      <div className="w-full max-w-xl text-center">
        <div className="mx-auto mb-8 flex size-20 items-center justify-center rounded-3xl border border-border bg-card shadow-float">
          <img
            src="/tigerbot-logo.png"
            alt="TigerBot"
            className="size-14 rounded-2xl object-contain"
          />
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
          <Wrench className="size-3.5" />
          Manutenção programada
        </span>
        <h1 className="mt-6 text-3xl font-bold tracking-tight sm:text-5xl">
          Estamos preparando algo melhor
        </h1>
        <p className="mx-auto mt-5 max-w-lg text-sm leading-7 text-muted-foreground sm:text-base">
          {message}
        </p>
        <div className="mx-auto mt-8 flex max-w-md items-center justify-center gap-3 rounded-2xl border border-border bg-card p-4 text-left text-sm text-muted-foreground shadow-sm">
          <ShieldAlert className="size-5 shrink-0 text-primary" />
          Seus dados e pagamentos continuam protegidos durante a manutenção.
        </div>
        <a
          href="/auth?maintenance-admin=1"
          className="mt-8 inline-flex items-center justify-center rounded-xl border border-border bg-card px-5 py-3 text-sm font-medium text-muted-foreground transition hover:border-primary/40 hover:text-primary"
        >
          Acesso administrativo
        </a>
        <p className="mt-8 text-xs text-muted-foreground">TigerBot · Voltaremos em breve</p>
      </div>
    </main>
  );
}
