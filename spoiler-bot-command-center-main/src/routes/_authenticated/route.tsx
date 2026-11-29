import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Activity,
  Crown,
  GitBranch,
  Home,
  Landmark,
  Layers,
  ListTree,
  LogOut,
  Wallet,
  Workflow,
  Menu,
  ChevronDown,
  Receipt,
  UserRound,
  ShieldCheck,
  Bot,
  Beaker,
  UsersRound,
  RefreshCw,
  Store,
  Headset,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { BrandLogo } from "@/components/brand-logo";
import { UserAvatar } from "@/components/user-avatar";
import { VerifiedBadge } from "@/components/verified-badge";
import { Onboarding } from "@/components/onboarding";
import { useProfile } from "@/hooks/use-profile";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { adminAccess } from "@/lib/admin.functions";
import { unregisterNativePushNotifications } from "@/lib/native-app";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session?.user) throw redirect({ to: "/auth" });
    return { user: data.session.user };
  },
  component: Layout,
});

type NavigationPath =
  | "/dashboard"
  | "/bot"
  | "/planos"
  | "/loja"
  | "/atendimento"
  | "/pixel"
  | "/funis"
  | "/sincronizacao"
  | "/comunidade"
  | "/ranking"
  | "/tax-bot"
  | "/testes"
  | "/conteudo"
  | "/logs"
  | "/gateways"
  | "/comprovantes"
  | "/financeiro"
  | "/perfil";
type NavigationItem = { to: NavigationPath; label: string; icon: LucideIcon };
type NavigationGroup = { label: string; items: readonly NavigationItem[] };

const navGroups: readonly NavigationGroup[] = [
  {
    label: "Principal",
    items: [
      { to: "/dashboard", label: "Início", icon: Home },
      { to: "/bot", label: "Bots", icon: Bot },
      { to: "/planos", label: "Planos", icon: Workflow },
      { to: "/loja", label: "Loja pública", icon: Store },
      { to: "/atendimento", label: "Atendimento", icon: Headset },
      { to: "/pixel", label: "Pixel", icon: Activity },
    ],
  },
  {
    label: "Crescimento",
    items: [
      { to: "/funis", label: "Lead Recovery", icon: GitBranch },
      { to: "/sincronizacao", label: "Sincronização", icon: RefreshCw },
      { to: "/comunidade", label: "Comunidade", icon: UsersRound },
      { to: "/ranking", label: "Ranking", icon: Crown },
    ],
  },
  {
    label: "Operação",
    items: [
      { to: "/tax-bot", label: "Bot-Taxa", icon: Bot },
      { to: "/testes", label: "Contas de teste", icon: Beaker },
      { to: "/conteudo", label: "Spoilers & Mídias", icon: Layers },
      { to: "/logs", label: "Logs", icon: ListTree },
    ],
  },
  {
    label: "Financeiro e conta",
    items: [
      { to: "/gateways", label: "Gateways", icon: Landmark },
      { to: "/comprovantes", label: "Comprovantes", icon: Receipt },
      { to: "/financeiro", label: "Saldo & Saques", icon: Wallet },
      { to: "/perfil", label: "Meu perfil", icon: UserRound },
    ],
  },
];
const mobileNav: readonly NavigationItem[] = [
  { to: "/dashboard", label: "Início", icon: Home },
  { to: "/bot", label: "Bots", icon: Bot },
  { to: "/gateways", label: "Gateway", icon: Landmark },
  { to: "/planos", label: "Planos", icon: Workflow },
];

function Layout() {
  const { user } = Route.useRouteContext();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const adminAccessFn = useServerFn(adminAccess);
  const { data: isAdmin } = useQuery({
    queryKey: ["admin-access", user.id],
    queryFn: () => adminAccessFn(),
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<string[]>(["Principal"]);
  const { data: profile, isLoading, error } = useProfile(user.id);
  // decided once per visit, so the wizard can finish its last step after the @ is saved
  const [onboarding, setOnboarding] = useState<boolean | null>(null);
  useEffect(() => {
    if (profile && onboarding === null) setOnboarding(!profile.username);
  }, [profile, onboarding]);

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await unregisterNativePushNotifications();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  if (isLoading || (profile && onboarding === null))
    return (
      <div className="app-startup-screen flex min-h-screen items-center justify-center">
        <BrandLogo className="app-startup-screen__brand h-20 animate-float" />
      </div>
    );
  if (error || !profile)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-sm text-muted-foreground">Não conseguimos carregar seu perfil.</p>
        <Button variant="outline" onClick={signOut}>
          Sair
        </Button>
      </div>
    );
  if (onboarding) return <Onboarding profile={profile} onDone={() => setOnboarding(false)} />;

  return (
    <div className="app-shell flex min-h-screen bg-background text-foreground">
      <aside
        className="group/sidebar sticky top-0 z-40 hidden h-dvh w-16 shrink-0 overflow-visible lg:block"
        aria-label="Menu lateral; passe o mouse para expandir"
      >
        <div className="absolute inset-y-0 left-0 z-50 flex h-dvh w-16 flex-col border-r border-sidebar-border bg-sidebar px-2 py-5 transition-[width,box-shadow] duration-300 ease-out group-hover/sidebar:w-56 group-hover/sidebar:shadow-xl group-focus-within/sidebar:w-56 group-focus-within/sidebar:shadow-xl">
          <div className="mb-5 flex h-11 items-center justify-center overflow-hidden group-hover/sidebar:justify-start group-hover/sidebar:px-2 group-focus-within/sidebar:justify-start group-focus-within/sidebar:px-2">
            <BrandLogo
              markOnly
              className="size-9 group-hover/sidebar:hidden group-focus-within/sidebar:hidden"
            />
            <BrandLogo className="hidden group-hover/sidebar:inline-flex group-focus-within/sidebar:inline-flex" />
          </div>
          <nav
            aria-label="Navegação principal"
            className="sidebar-nav min-h-0 flex-1 space-y-4 overflow-y-auto pr-1"
          >
            {navGroups.map((group, index) => (
              <section
                key={group.label}
                className={index ? "border-t border-sidebar-border pt-3" : undefined}
              >
                <p className="mb-0 h-0 overflow-hidden px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground opacity-0 transition-[height,margin,opacity] duration-200 group-hover/sidebar:mb-1.5 group-hover/sidebar:h-4 group-hover/sidebar:opacity-100 group-focus-within/sidebar:mb-1.5 group-focus-within/sidebar:h-4 group-focus-within/sidebar:opacity-100">
                  {group.label}
                </p>
                {group.items.map((n) => (
                  <Link
                    key={n.to}
                    to={n.to}
                    title={n.label}
                    className="flex items-center justify-center gap-3 rounded-xl border border-transparent px-0 py-2.5 text-[13px] font-medium text-sidebar-foreground transition-[padding,background-color,color] duration-200 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground group-hover/sidebar:justify-start group-hover/sidebar:px-3 group-focus-within/sidebar:justify-start group-focus-within/sidebar:px-3"
                    activeProps={{
                      className: "border-primary/15 bg-primary/10 text-primary shadow-sm",
                    }}
                  >
                    <n.icon className="size-[17px] shrink-0" />
                    <span className="invisible max-w-0 translate-x-1 overflow-hidden truncate opacity-0 transition-[max-width,opacity,transform] duration-200 group-hover/sidebar:visible group-hover/sidebar:max-w-[10rem] group-hover/sidebar:translate-x-0 group-hover/sidebar:opacity-100 group-focus-within/sidebar:visible group-focus-within/sidebar:max-w-[10rem] group-focus-within/sidebar:translate-x-0 group-focus-within/sidebar:opacity-100">
                      {n.label}
                    </span>
                  </Link>
                ))}
              </section>
            ))}
            {isAdmin && (
              <Link
                to="/admin"
                title="Administração"
                className="mt-3 flex items-center justify-center gap-3 rounded-xl border border-transparent px-0 py-2.5 text-[13px] font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground group-hover/sidebar:justify-start group-hover/sidebar:px-3 group-focus-within/sidebar:justify-start group-focus-within/sidebar:px-3"
                activeProps={{
                  className: "border-primary/15 bg-primary/10 text-primary shadow-sm",
                }}
              >
                <ShieldCheck className="size-[17px] shrink-0" />
                <span className="invisible max-w-0 translate-x-1 overflow-hidden opacity-0 transition-[max-width,opacity,transform] duration-200 group-hover/sidebar:visible group-hover/sidebar:max-w-[10rem] group-hover/sidebar:translate-x-0 group-hover/sidebar:opacity-100 group-focus-within/sidebar:visible group-focus-within/sidebar:max-w-[10rem] group-focus-within/sidebar:translate-x-0 group-focus-within/sidebar:opacity-100">
                  Administração
                </span>
              </Link>
            )}
          </nav>

          <div className="mt-4 shrink-0 border-t border-sidebar-border pt-3">
            <Link
              to="/perfil"
              title="Meu perfil"
              className="flex items-center justify-center gap-3 rounded-xl p-1 transition-colors hover:bg-sidebar-accent group-hover/sidebar:justify-start group-hover/sidebar:p-2 group-focus-within/sidebar:justify-start group-focus-within/sidebar:p-2"
            >
              <UserAvatar profile={profile} ring className="size-9 shrink-0" />
              <span className="invisible max-w-0 flex-1 overflow-hidden truncate text-sm font-medium text-sidebar-foreground opacity-0 transition-[max-width,opacity] duration-200 group-hover/sidebar:visible group-hover/sidebar:max-w-[10rem] group-hover/sidebar:opacity-100 group-focus-within/sidebar:visible group-focus-within/sidebar:max-w-[10rem] group-focus-within/sidebar:opacity-100">
                {profile.username ? `@${profile.username}` : "Minha conta"}
              </span>
              <UserRound className="hidden size-4 shrink-0 text-muted-foreground group-hover/sidebar:block group-focus-within/sidebar:block" />
            </Link>
            <button
              onClick={signOut}
              title="Sair da conta"
              className="mt-1 flex w-full items-center justify-center gap-3 rounded-xl px-2 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-destructive/8 hover:text-destructive group-hover/sidebar:justify-start group-hover/sidebar:px-3 group-focus-within/sidebar:justify-start group-focus-within/sidebar:px-3"
            >
              <LogOut className="size-4 shrink-0" />
              <span className="invisible max-w-0 translate-x-1 overflow-hidden opacity-0 transition-[max-width,opacity,transform] duration-200 group-hover/sidebar:visible group-hover/sidebar:max-w-[10rem] group-hover/sidebar:translate-x-0 group-hover/sidebar:opacity-100 group-focus-within/sidebar:visible group-focus-within/sidebar:max-w-[10rem] group-focus-within/sidebar:translate-x-0 group-focus-within/sidebar:opacity-100">
                Sair da conta
              </span>
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-transparent bg-transparent">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <img
                src="/tigerbot-brand-horizontal.png"
                alt="TigerBot"
                className="h-12 w-auto max-w-[15rem] object-contain object-left"
              />
            </div>

            <div className="flex items-center gap-2 text-muted-foreground">
              <Link
                to="/perfil"
                className="inline-flex items-center justify-center rounded-xl border border-border bg-card p-1 shadow-sm transition-colors hover:border-primary/30 hover:text-primary"
                aria-label="Meu perfil"
              >
                <UserAvatar profile={profile} ring className="size-9" />
              </Link>
            </div>
          </div>
        </header>

        <main
          className={`mx-auto w-full max-w-[1600px] flex-1 overflow-y-auto px-3 sm:px-5 lg:px-7 ${
            pathname.startsWith("/admin")
              ? "h-[calc(100dvh-3.5rem)] min-h-0 pb-20 pt-3 lg:pb-10 lg:pt-4"
              : "pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 lg:pb-8 lg:pt-6"
          }`}
        >
          <div key={pathname} className="route-transition">
            <Outlet />
          </div>
        </main>
      </div>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent
          side="right"
          className="mobile-menu-drawer w-[min(82vw,22rem)] max-w-none border-l border-primary/20 bg-background/95 p-4 text-foreground backdrop-blur-xl sm:max-w-none lg:hidden"
        >
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex items-center justify-between border-b border-border/70 pb-3 pr-12 text-left">
              <img
                src="/tigerbot-brand-horizontal.png"
                alt="TigerBot"
                className="h-10 w-auto max-w-[11rem] object-contain object-left"
              />
              <SheetTitle className="text-[10px] font-bold tracking-[0.2em] text-muted-foreground">
                MENU
              </SheetTitle>
              <SheetDescription className="sr-only">
                Navegue pelas funções disponíveis na sua conta TigerBot.
              </SheetDescription>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {navGroups.map((group) => {
                const isOpen = openGroups.includes(group.label);
                const groupId = `mobile-nav-${group.label.toLowerCase().replaceAll(" ", "-")}`;
                return (
                  <section key={group.label} className="border-b border-border/60 py-1.5">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={groupId}
                      onClick={() =>
                        setOpenGroups((groups) =>
                          isOpen
                            ? groups.filter((label) => label !== group.label)
                            : [...groups, group.label],
                        )
                      }
                      className="flex min-h-9 w-full items-center justify-between gap-3 px-2 text-left text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="truncate">{group.label}</span>
                        <span className="rounded-full border border-border/80 px-1.5 py-0.5 text-[10px] font-medium tracking-normal">
                          {group.items.length}
                        </span>
                      </span>
                      <ChevronDown
                        className={`size-4 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`}
                      />
                    </button>
                    {isOpen && (
                      <nav id={groupId} aria-label={group.label} className="space-y-1 pb-1">
                        {group.items.map((item) => (
                          <Link
                            key={item.to}
                            to={item.to}
                            onClick={() => setMenuOpen(false)}
                            className="flex min-h-11 items-center gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-[13px] text-foreground/90 transition-colors hover:border-primary/20 hover:bg-primary/[0.07]"
                            activeProps={{
                              className: "border-primary/25 bg-primary/[0.12] text-foreground",
                            }}
                          >
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/[0.1] text-primary">
                              <item.icon className="size-4" />
                            </span>
                            <span className="min-w-0 truncate font-medium">{item.label}</span>
                          </Link>
                        ))}
                      </nav>
                    )}
                  </section>
                );
              })}
              {isAdmin && (
                <Link
                  to="/admin"
                  onClick={() => setMenuOpen(false)}
                  className="mt-2 flex min-h-11 items-center gap-2.5 rounded-xl border border-white/[0.06] px-2.5 py-2 text-[13px] text-foreground/90 hover:border-primary/20 hover:bg-primary/[0.07]"
                  activeProps={{ className: "border-primary/25 bg-primary/[0.12] text-primary" }}
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/[0.1] text-primary">
                    <ShieldCheck className="size-4" />
                  </span>
                  Administração
                </Link>
              )}
            </div>
            <div className="space-y-2 border-t border-border/70 pt-3">
              <Link
                to="/perfil"
                onClick={() => setMenuOpen(false)}
                className="flex min-h-11 items-center gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.025] px-2.5 py-1.5"
              >
                <UserAvatar profile={profile} ring className="size-8 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {profile.username
                    ? `@${profile.username}`
                    : profile.display_name || "Minha conta"}
                </span>
                <UserRound className="size-4 shrink-0 text-muted-foreground" />
              </Link>
              <button
                onClick={signOut}
                className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-destructive/15 bg-destructive/[0.08] px-3 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/[0.14]"
              >
                <LogOut className="size-4" /> Sair da conta
              </button>
            </div>
          </div>
        </SheetContent>
        <nav
          aria-label="Navegação principal"
          className="glass fixed inset-x-3 bottom-[max(env(safe-area-inset-bottom),0.65rem)] z-50 grid grid-cols-5 rounded-2xl border border-border/80 bg-background/90 p-1.5 shadow-xl lg:hidden"
        >
          {mobileNav.map((n) => {
            const isGateway = n.to === "/gateways";
            return (
              <Link
                key={n.to}
                to={n.to}
                onClick={() => setMenuOpen(false)}
                className={`flex min-w-0 flex-col items-center rounded-lg py-1.5 text-[10px] text-muted-foreground transition-all duration-300 ${
                  isGateway ? "-mt-5 gap-1 text-primary" : "gap-1"
                }`}
                activeProps={{ className: "bg-primary/10 !text-primary" }}
              >
                {n.to === "/dashboard" ? (
                  <BrandLogo markOnly className="size-6" />
                ) : isGateway ? (
                  <span className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/35 ring-4 ring-background/90">
                    <n.icon className="size-5" />
                  </span>
                ) : (
                  <n.icon className="size-5" />
                )}
                {n.label}
              </Link>
            );
          })}
          <SheetTrigger asChild>
            <button
              type="button"
              aria-label="Abrir menu"
              className={`flex flex-col items-center gap-1 rounded-lg py-1.5 text-[10px] ${menuOpen ? "bg-primary/10 text-primary" : "text-muted-foreground"}`}
            >
              <Menu className="size-5" /> Menu
            </button>
          </SheetTrigger>
        </nav>
      </Sheet>
    </div>
  );
}
