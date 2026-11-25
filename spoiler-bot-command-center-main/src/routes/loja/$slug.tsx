import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { User } from "@supabase/supabase-js";
import {
  Copy,
  CreditCard,
  ExternalLink,
  Globe,
  Heart,
  LogOut,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { StorefrontSupportWidget } from "@/components/storefront-support-widget";
import {
  createStoreCustomerProfile,
  createStorePurchase,
  getPublicStorefront,
  getStoreCustomerAccount,
  refreshStorePurchase,
} from "@/lib/storefront.functions";
import { unregisterNativePushNotifications } from "@/lib/native-app";
import { acceptedPrivacyMetadata } from "@/lib/privacy";
import { initializeMetaPixel, trackMetaPixelEvent } from "@/lib/meta-pixel-client";
import {
  isStoreLocale,
  storeIntlLocale,
  storeText,
  type StoreLocale,
  type StoreMessageKey,
} from "@/lib/storefront-i18n";

export const Route = createFileRoute("/loja/$slug")({
  ssr: true,
  loader: ({ params }) => getPublicStorefront({ data: { slug: params.slug } }),
  head: ({ loaderData }) => {
    const store = loaderData?.store;
    const title = store?.name ? `${store.name} | Loja` : "Loja — TigerBot";
    const description = store?.name
      ? `Acesse a loja de ${store.name} e confira os planos disponíveis.`
      : "Confira os planos disponíveis nesta loja.";
    const image = store?.backgroundImage ?? "https://tigerbot.info/tigerbot-banner.png";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:image", content: image },
        { property: "og:image:alt", content: `Capa da loja ${store?.name ?? ""}` },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
      ],
    };
  },
  component: PublicStore,
});

type CustomerAccount = Awaited<ReturnType<typeof getStoreCustomerAccount>>;
type Charge = {
  id: string;
  status: string;
  amountCents: number;
  pixCode: string | null;
  qrImage: string | null;
  checkoutUrl: string | null;
  paymentCurrency: string;
  providerAmountMinor: number | null;
  expiresAt: string | null;
};

const themes: Record<string, { page: string; accent: string }> = {
  tiger: {
    page: "from-emerald-50 via-green-50 to-white",
    accent: "bg-emerald-600 hover:bg-emerald-700",
  },
  rose: {
    page: "from-rose-50 via-pink-50 to-white",
    accent: "bg-rose-500 hover:bg-rose-600",
  },
  ocean: { page: "from-sky-50 via-cyan-50 to-white", accent: "bg-sky-700 hover:bg-sky-800" },
  violet: {
    page: "from-violet-50 via-fuchsia-50 to-white",
    accent: "bg-violet-700 hover:bg-violet-800",
  },
  emerald: {
    page: "from-emerald-50 via-teal-50 to-white",
    accent: "bg-emerald-700 hover:bg-emerald-800",
  },
};
const defaultTheme = {
  page: "from-emerald-50 via-green-50 to-white",
  accent: "bg-emerald-600 hover:bg-emerald-700",
};

const localeOptions: { value: StoreLocale; flag: string; short: string; label: StoreMessageKey }[] =
  [
    { value: "pt-BR", flag: "🇧🇷", short: "PT", label: "portuguese" },
    { value: "en", flag: "🇺🇸", short: "EN", label: "english" },
    { value: "es", flag: "🇪🇸", short: "ES", label: "spanish" },
  ];

function formatPrice(cents: number, locale: StoreLocale) {
  return (cents / 100).toLocaleString(storeIntlLocale(locale), {
    style: "currency",
    currency: "BRL",
  });
}

function formatCurrency(minor: number, currency: string, locale: StoreLocale) {
  return (minor / 100).toLocaleString(storeIntlLocale(locale), {
    style: "currency",
    currency,
  });
}

function PublicStore() {
  const { slug } = Route.useParams();
  const store = Route.useLoaderData();
  const profileFn = useServerFn(createStoreCustomerProfile);
  const purchaseFn = useServerFn(createStorePurchase);
  const accountFn = useServerFn(getStoreCustomerAccount);
  const refreshFn = useServerFn(refreshStorePurchase);
  const [locale, setLocale] = useState<StoreLocale | null>(null);
  const [languageIntroOpen, setLanguageIntroOpen] = useState(false);
  const [sessionUser, setSessionUser] = useState<User | null>(null);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [authOpen, setAuthOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState<CustomerAccount | null>(null);
  const [charge, setCharge] = useState<Charge | null>(null);
  const [paymentStatus, setPaymentStatus] = useState("");
  const [paymentOptionsOpen, setPaymentOptionsOpen] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutPlanName, setCheckoutPlanName] = useState("");
  const [completedPurchase, setCompletedPurchase] = useState<{
    token: string;
    transactionId: string;
  } | null>(null);
  const trackedPurchaseEvents = useRef(new Set<string>());
  const activeLocale =
    locale ?? (isStoreLocale(store?.store.locale) ? store.store.locale : "pt-BR");
  const t = useCallback((key: StoreMessageKey) => storeText(activeLocale, key), [activeLocale]);

  useEffect(() => {
    let active = true;
    const storeLocale = isStoreLocale(store.store.locale) ? store.store.locale : "pt-BR";
    try {
      const preferred = window.localStorage.getItem(`tigerbot-store-locale:${slug}`);
      setLocale(isStoreLocale(preferred) ? preferred : storeLocale);
      setLanguageIntroOpen(
        window.sessionStorage.getItem(`tigerbot-language-intro:${slug}`) !== "done",
      );
    } catch {
      setLocale(storeLocale);
      setLanguageIntroOpen(true);
    }
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSessionUser(data.session?.user ?? null);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setSessionUser(session?.user ?? null);
        if (!session) setAccount(null);
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [slug, store.store.locale]);

  useEffect(() => {
    if (store.store.pixelId) initializeMetaPixel(store.store.pixelId);
  }, [store.store.pixelId, slug]);

  const theme = themes[store?.store.theme ?? "tiger"] ?? defaultTheme;
  const pixCode = charge?.pixCode;
  const localizedPlans = (store?.plans ?? []).map((plan) => ({
    ...plan,
    name:
      (activeLocale === "en" ? plan.name_en : activeLocale === "es" ? plan.name_es : null) ||
      plan.name,
    description:
      (activeLocale === "en"
        ? plan.description_en
        : activeLocale === "es"
          ? plan.description_es
          : null) || plan.description,
    benefits: (activeLocale === "en"
      ? plan.benefits_en
      : activeLocale === "es"
        ? plan.benefits_es
        : null
    )?.length
      ? activeLocale === "en"
        ? plan.benefits_en
        : plan.benefits_es
      : plan.benefits,
    content_included:
      (activeLocale === "en"
        ? plan.content_included_en
        : activeLocale === "es"
          ? plan.content_included_es
          : null) || plan.content_included,
  }));
  const selectedPlan = localizedPlans.find((plan) => plan.id === selectedPlanId) ?? null;
  const visiblePurchases =
    account?.purchases.filter((purchase) => purchase.status !== "pending") ?? [];
  const money = useMemo(
    () =>
      new Intl.NumberFormat(storeIntlLocale(activeLocale), { style: "currency", currency: "BRL" }),
    [activeLocale],
  );

  function chooseLocale(nextLocale: StoreLocale) {
    setLocale(nextLocale);
    try {
      window.localStorage.setItem(`tigerbot-store-locale:${slug}`, nextLocale);
    } catch {
      // The selected language still applies for this visit if storage is unavailable.
    }
  }

  function finishLanguageIntro() {
    try {
      window.sessionStorage.setItem(`tigerbot-language-intro:${slug}`, "done");
    } catch {
      // The dialog can still close for this visit if session storage is unavailable.
    }
    setLanguageIntroOpen(false);
  }

  const reloadAccount = useCallback(
    async (name?: string) => {
      const profile = await profileFn({ data: { slug, displayName: name } });
      const result = await accountFn({ data: { slug, displayName: name } });
      setAccount(result);
      return profile;
    },
    [profileFn, accountFn, slug],
  );

  useEffect(() => {
    if (!sessionUser?.id) return;
    let active = true;
    void (async () => {
      try {
        await profileFn({ data: { slug } });
        const result = await accountFn({ data: { slug } });
        if (active) setAccount(result);
      } catch (error) {
        if (active) toast.error(t("accountFailure"));
      }
    })();
    return () => {
      active = false;
    };
  }, [sessionUser?.id, slug, profileFn, accountFn, t]);

  async function authenticate(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      if (mode === "signup") {
        if (!store?.store.enabled) throw new Error(t("closedSignup"));
        if (password.length < 8) throw new Error(t("passwordMin"));
        if (!privacyAccepted) throw new Error("Aceite a política de privacidade para continuar.");
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              display_name: displayName.trim(),
              ...acceptedPrivacyMetadata(),
            },
          },
        });
        if (error) throw error;
        if (!data.session) {
          toast.success(t("signupNeedsConfirmation"));
          setMode("login");
          return;
        }
        await reloadAccount(displayName);
        toast.success(t("signupComplete"));
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        await reloadAccount();
        toast.success(t("loginComplete"));
      }
      setPassword("");
      setAuthOpen(false);
      if (selectedPlanId) setPaymentOptionsOpen(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("loginFailure"));
    } finally {
      setBusy(false);
    }
  }

  async function recoverPassword() {
    if (!email.trim()) {
      toast.error(t("forgotEmailFirst"));
      return;
    }
    const redirectTo = `${window.location.origin}/reset-password?store=${encodeURIComponent(slug)}`;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    if (error) toast.error(t("accountFailure"));
    else toast.success(t("recoverySent"));
  }

  function startCheckout(planId: string) {
    setSelectedPlanId(planId);
    const plan = localizedPlans.find((item) => item.id === planId);
    if (plan && store.store.pixelId) {
      const eventData = {
        content_ids: [plan.id],
        content_name: plan.name,
        content_type: "product",
        currency: "BRL",
        value: plan.price_cents / 100,
      };
      trackMetaPixelEvent(store.store.pixelId, "ViewContent", eventData);
      trackMetaPixelEvent(store.store.pixelId, "InitiateCheckout", eventData);
    }
    if (!sessionUser) {
      setMode("login");
      setAuthOpen(true);
      return;
    }
    setPaymentOptionsOpen(true);
  }

  async function buy(paymentMethod: "pix" | "lustify" | "fanvue", currency?: "USD" | "EUR") {
    if (!selectedPlan) return;
    setBusy(true);
    try {
      const result = await purchaseFn({
        data: {
          slug,
          planId: selectedPlan.id,
          displayName,
          locale: activeLocale,
          paymentMethod,
          currency,
        },
      });
      setCompletedPurchase(null);
      setCharge(result);
      setPaymentStatus(result.status);
      setCheckoutPlanName(selectedPlan.name);
      setPaymentOptionsOpen(false);
      setCheckoutOpen(true);
      toast.success(result.checkoutUrl ? t("checkoutCreated") : t("pixCreated"));
      await reloadAccount(displayName);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("purchaseFailure"));
    } finally {
      setBusy(false);
    }
  }

  const checkPayment = useCallback(
    async (id: string) => {
      try {
        const result = await refreshFn({ data: { slug, transactionId: id } });
        setPaymentStatus(result.status);
        if (
          result.status === "paid" &&
          store.store.pixelId &&
          !trackedPurchaseEvents.current.has(id)
        ) {
          trackedPurchaseEvents.current.add(id);
          const currency = result.paymentCurrency ?? "BRL";
          const amountMinor =
            currency === "BRL"
              ? result.amountCents
              : (result.providerAmountMinor ?? result.amountCents);
          trackMetaPixelEvent(
            store.store.pixelId,
            "Purchase",
            {
              content_ids: [result.planId ?? id],
              content_name: result.planName ?? checkoutPlanName,
              content_type: "product",
              currency,
              value: amountMinor / 100,
            },
            id,
          );
        }
        if (result.status === "paid" && result.token) {
          await reloadAccount();
          setCompletedPurchase({ token: result.token, transactionId: id });
          setCharge(null);
          setCheckoutOpen(true);
          toast.success(t("paymentConfirmedToast"));
        }
      } catch (error) {
        setPaymentStatus(t("accountFailure"));
      }
    },
    [refreshFn, slug, reloadAccount, t, checkoutPlanName, store.store.pixelId],
  );

  useEffect(() => {
    if (!charge || charge.status !== "pending") return;
    const timer = window.setInterval(() => {
      void checkPayment(charge.id);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [charge, checkPayment]);

  async function copy(value: string) {
    await navigator.clipboard.writeText(value);
    toast.success(t("copySuccess"));
  }

  const hearts = Array.from({ length: 14 }, (_, index) => index);
  const pageStyle = store.store.backgroundImage
    ? {
        backgroundImage: `linear-gradient(180deg, rgba(255,244,249,.28), rgba(255,249,252,.48)), url("${store.store.backgroundImage}")`,
        backgroundPosition: "center",
        backgroundSize: "cover",
        backgroundAttachment: "fixed" as const,
      }
    : undefined;

  return (
    <main
      className={`storefront-page relative min-h-screen overflow-hidden bg-gradient-to-br ${theme.page} text-slate-950`}
      style={pageStyle}
    >
      <div className="storefront-hearts" aria-hidden="true">
        {hearts.map((heart) => (
          <Heart
            key={heart}
            className="storefront-heart"
            style={{
              left: `${(heart * 37 + 8) % 100}%`,
              animationDelay: `${(heart % 7) * -2.1}s`,
              animationDuration: `${13 + (heart % 6) * 2}s`,
              width: `${12 + (heart % 4) * 4}px`,
            }}
            fill="currentColor"
          />
        ))}
      </div>
      <div className="relative z-10 mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <header className="flex flex-wrap items-center justify-between gap-3 px-1 py-3 sm:px-2">
          <h1 className="truncate text-xl font-bold drop-shadow-sm sm:text-2xl">
            {store.store.name}
          </h1>
          <div
            className="inline-flex shrink-0 items-center rounded-full border border-slate-200/70 bg-white/55 p-1 backdrop-blur"
            role="group"
            aria-label={t("language")}
          >
            {localeOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-label={t(option.label)}
                aria-pressed={activeLocale === option.value}
                title={t(option.label)}
                onClick={() => chooseLocale(option.value)}
                className={`inline-flex h-8 min-w-10 items-center justify-center gap-1 rounded-full px-2 text-xs font-semibold transition-colors ${
                  activeLocale === option.value
                    ? "bg-white text-slate-950 shadow-sm"
                    : "text-slate-700/65 hover:bg-white/60"
                }`}
              >
                <span aria-hidden="true">{option.flag}</span>
                <span>{option.short}</span>
              </button>
            ))}
          </div>
          {sessionUser ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                className="border-slate-200/70 bg-white/55 backdrop-blur"
                onClick={() => {
                  void reloadAccount();
                  document.getElementById("minha-conta")?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                <ShoppingBag className="size-4" /> {t("myAccount")}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("signOut")}
                onClick={async () => {
                  await unregisterNativePushNotifications();
                  await supabase.auth.signOut();
                }}
              >
                <LogOut className="size-4" />
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="border-slate-200/70 bg-white/55 backdrop-blur"
                onClick={() => {
                  setMode("login");
                  setAuthOpen(true);
                }}
              >
                {t("enter")}
              </Button>
              <Button
                className={`${theme.accent} text-white`}
                onClick={() => {
                  setMode("signup");
                  setAuthOpen(true);
                }}
              >
                {t("createAccount")}
              </Button>
            </div>
          )}
          {charge && !checkoutOpen && (
            <Button
              variant="outline"
              className="border-slate-200 bg-white/80 text-slate-800"
              onClick={() => setCheckoutOpen(true)}
            >
              {t("continuePayment")}
            </Button>
          )}
        </header>

        {!store.store.enabled && (
          <p className="mx-auto mt-8 max-w-3xl rounded-2xl border border-emerald-200 bg-white/85 p-4 text-center text-emerald-900 shadow-sm">
            {t("closedNotice")}
          </p>
        )}

        {store.store.previewVideo && (
          <section className="mx-auto mt-2 max-w-xl">
            <h2 className="mb-2 text-center text-sm font-semibold tracking-wide text-slate-700">
              {t("previewTitle")}
            </h2>
            <video
              src={store.store.previewVideo}
              controls
              playsInline
              preload="metadata"
              className="mx-auto aspect-video w-full rounded-xl bg-black object-contain shadow-md"
            />
          </section>
        )}

        <header className="mx-auto mt-6 max-w-3xl text-center sm:mt-8">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-emerald-700/70">
            {t("exclusiveContent")}
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-5xl">{t("choosePlan")}</h2>
        </header>
        <p className="mx-auto mt-3 max-w-3xl text-center text-xs text-slate-700/65">
          {t("priceCurrencyNotice")}
        </p>

        <section className="mx-auto mt-8 grid max-w-6xl grid-cols-1 items-start gap-5 sm:grid-cols-2 lg:mt-10 lg:grid-cols-3 lg:gap-6">
          {localizedPlans.map((plan, index) => (
            <article
              key={plan.id}
              style={{ animationDelay: `${index * 90}ms` }}
              className={`group relative min-w-0 animate-rise overflow-hidden rounded-3xl border border-white/60 bg-white/20 shadow-xl shadow-slate-950/10 backdrop-blur-sm transition duration-500 hover:-translate-y-1 hover:border-white/90 hover:shadow-2xl hover:shadow-slate-950/15 ${index === 1 ? "lg:-translate-y-1" : ""}`}
            >
              <div className="relative aspect-[4/5] overflow-hidden bg-emerald-100/25">
                {plan.image_url ? (
                  <img
                    src={plan.image_url}
                    alt={plan.name}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.025]"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center bg-gradient-to-br from-emerald-200/55 via-green-100/60 to-white/25">
                    <Heart className="size-16 text-emerald-500/80" fill="currentColor" />
                  </div>
                )}
                {index === store.plans.length - 1 && store.plans.length > 1 && (
                  <span className="absolute right-3 top-3 rounded-full bg-emerald-600/95 px-3 py-1 text-xs font-bold text-white shadow-lg">
                    {t("mostComplete")}
                  </span>
                )}
              </div>
              <div className="border-t border-white/80 bg-white/90 p-4 text-center shadow-[0_-8px_24px_rgba(70,20,40,0.08)] backdrop-blur-md sm:p-5">
                <h3 className="truncate text-lg font-bold text-slate-950 sm:text-xl">
                  {plan.name}
                </h3>
                {plan.description && (
                  <p className="mt-1 line-clamp-2 text-sm text-slate-700">{plan.description}</p>
                )}
                {!!plan.benefits?.length && (
                  <ul className="mt-2 space-y-1 text-left text-xs text-slate-700">
                    {plan.benefits.slice(0, 3).map((benefit) => (
                      <li key={benefit} className="truncate">
                        <span className="mr-1.5 text-emerald-700">✓</span>
                        {benefit}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">
                  {money.format(Number(plan.price_cents) / 100)}
                </p>
                <p className="text-xs font-medium text-slate-600">BRL</p>
                {(plan.lustify_price_cents ||
                  (store.store.lustifyEurEnabled && plan.lustify_price_eur_cents) ||
                  plan.fanvue_price_cents) && (
                  <div className="mt-2 space-y-0.5 text-xs font-semibold text-slate-700">
                    {plan.lustify_price_cents ? (
                      <p>
                        Lustify · USD{" "}
                        {formatCurrency(Number(plan.lustify_price_cents), "USD", activeLocale)}
                      </p>
                    ) : null}
                    {store.store.lustifyEurEnabled && plan.lustify_price_eur_cents ? (
                      <p>
                        Lustify · EUR{" "}
                        {formatCurrency(Number(plan.lustify_price_eur_cents), "EUR", activeLocale)}
                      </p>
                    ) : null}
                    {plan.fanvue_price_cents ? (
                      <p>
                        Fanvue · USD{" "}
                        {formatCurrency(Number(plan.fanvue_price_cents), "USD", activeLocale)}
                      </p>
                    ) : null}
                  </div>
                )}
                <Button
                  className={`mt-3 h-11 w-full rounded-xl text-sm font-bold tracking-wide text-white shadow-md transition duration-300 hover:scale-[1.01] ${theme.accent}`}
                  disabled={busy || !store.store.enabled}
                  onClick={() => {
                    startCheckout(plan.id);
                  }}
                >
                  {t("buyThis")}
                </Button>
              </div>
            </article>
          ))}
          {!store.plans.length && (
            <div className="rounded-3xl border border-dashed border-white/80 bg-white/75 p-10 text-center text-slate-800">
              {t("noPlans")}
            </div>
          )}
        </section>
        {store.store.fanvueEnabled && store.plans.length === 0 && (
          <p className="mx-auto mt-8 max-w-3xl rounded-2xl border border-emerald-200 bg-white/85 p-4 text-center text-emerald-900 shadow-sm">
            {t("fanvuePricesMissing")}
          </p>
        )}

        {sessionUser && account && (
          <section
            id="minha-conta"
            className="mt-10 rounded-3xl border border-white/70 bg-white/95 p-6 shadow-sm"
          >
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold">{t("myAccount")}</h2>
                <p className="mt-1 text-sm text-slate-600">
                  {account.customer.displayName} · {account.customer.email}
                </p>
              </div>
              <Button variant="outline" onClick={() => void reloadAccount()}>
                <RefreshCw className="size-4" />
                {t("refresh")}
              </Button>
            </div>
            <div className="mt-5 space-y-3">
              {visiblePurchases.map((purchase) => (
                <article key={purchase.id} className="rounded-2xl border p-4">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <p className="font-semibold">{purchase.planName}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {t("purchase")}:{" "}
                        {new Date(purchase.created_at).toLocaleString(
                          storeIntlLocale(activeLocale),
                        )}{" "}
                        ·{" "}
                        {(purchase.payment_currency === "USD" ||
                          purchase.payment_currency === "EUR") &&
                        purchase.provider_amount_minor
                          ? formatCurrency(
                              purchase.provider_amount_minor,
                              purchase.payment_currency,
                              activeLocale,
                            )
                          : formatPrice(Number(purchase.amount_cents), activeLocale)}
                      </p>
                    </div>
                    <span
                      className={`h-fit rounded-full px-3 py-1 text-xs font-semibold ${purchase.status === "paid" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}
                    >
                      {purchase.status === "paid"
                        ? t("paymentConfirmed")
                        : purchase.status === "expired"
                          ? t("paymentExpired")
                          : t("paymentFailed")}
                    </span>
                  </div>
                  {purchase.accessToken && (
                    <div className="mt-4 rounded-xl bg-slate-50 p-4">
                      <p className="text-sm font-semibold">{t("accessToken")}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <code className="rounded-lg border bg-white px-3 py-2 font-mono text-sm">
                          {purchase.accessToken}
                        </code>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => purchase.accessToken && void copy(purchase.accessToken)}
                        >
                          <Copy className="size-4" />
                          {t("copyToken")}
                        </Button>
                      </div>
                      <p className="mt-3 text-sm font-medium">{t("paymentSuccess")}</p>
                      <Button asChild className={`mt-3 ${theme.accent} text-white`}>
                        <a
                          href={store.store.telegramContact ?? "https://t.me/"}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {t("contactTelegram")}
                        </a>
                      </Button>
                      <p className="mt-3 text-xs text-slate-500">
                        {t("delivery")}:{" "}
                        {purchase.tokenStatus === "redeemed"
                          ? purchase.redeemedAt
                            ? `${t("deliveryConfirmedAt")} ${new Date(purchase.redeemedAt).toLocaleString(storeIntlLocale(activeLocale))}`
                            : t("deliveryConfirmed")
                          : purchase.accessExpiresAt &&
                              Date.parse(purchase.accessExpiresAt) <= Date.now()
                            ? t("tokenExpired")
                            : t("waitingDelivery")}
                        {purchase.accessExpiresAt
                          ? ` · ${t("accessUntil")} ${new Date(purchase.accessExpiresAt).toLocaleDateString(storeIntlLocale(activeLocale))}`
                          : ` · ${t("lifetimeAccess")}`}
                      </p>
                    </div>
                  )}
                  {purchase.contentIncluded && (
                    <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
                      {purchase.contentIncluded}
                    </p>
                  )}
                  {!!purchase.benefits?.length && (
                    <ul className="mt-3 space-y-1 text-sm text-slate-600">
                      {purchase.benefits.map((benefit: string) => (
                        <li key={benefit}>• {benefit}</li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
              {!visiblePurchases.length && (
                <p className="rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-600">
                  {t("noPurchases")}
                </p>
              )}
            </div>
          </section>
        )}

        <footer className="mx-auto mt-12 flex max-w-6xl items-center justify-center gap-2 pb-6 text-xs text-slate-600">
          <span>{t("secureCheckout")}</span>
          <span aria-hidden="true">·</span>
          <span>{store.store.name}</span>
        </footer>

        <Dialog
          open={languageIntroOpen}
          onOpenChange={(open) => {
            if (!open) finishLanguageIntro();
          }}
        >
          <DialogContent className="overflow-hidden border-emerald-100 bg-white p-0 shadow-2xl sm:rounded-2xl">
            <div className="relative overflow-hidden bg-gradient-to-br from-emerald-700 via-green-600 to-lime-500 px-6 py-7 text-white">
              <Globe className="absolute -right-4 -top-5 size-32 rotate-12 text-white/10" />
              <div className="relative flex items-center gap-3">
                <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/15">
                  <Globe className="size-6" />
                </span>
                <div>
                  <DialogTitle className="text-xl font-bold text-white">
                    {t("introTitle")}
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-sm text-white/85">
                    {t("introDescription")}
                  </DialogDescription>
                </div>
              </div>
            </div>
            <div className="space-y-4 p-5 sm:p-6">
              <div className="grid grid-cols-3 gap-2">
                {localeOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-label={t(option.label)}
                    aria-pressed={activeLocale === option.value}
                    onClick={() => chooseLocale(option.value)}
                    className={`flex min-w-0 flex-col items-center gap-2 rounded-xl border px-2 py-3 text-center transition-colors ${
                      activeLocale === option.value
                        ? "border-emerald-600 bg-emerald-50 text-emerald-950 shadow-sm"
                        : "border-border bg-background text-muted-foreground hover:bg-accent"
                    }`}
                  >
                    <span className="text-2xl" aria-hidden="true">
                      {option.flag}
                    </span>
                    <span className="truncate text-xs font-semibold">{t(option.label)}</span>
                  </button>
                ))}
              </div>
              <Button
                className={`w-full font-semibold text-white ${theme.accent}`}
                onClick={finishLanguageIntro}
              >
                {t("introConfirm")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={paymentOptionsOpen} onOpenChange={setPaymentOptionsOpen}>
          <DialogContent className="max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1rem)] overflow-y-auto rounded-3xl border-slate-200 bg-white p-5 text-slate-950 shadow-2xl sm:max-w-md sm:p-6">
            <DialogHeader>
              <DialogTitle className="text-center text-xl font-bold tracking-tight text-slate-950">
                {t("choosePayment")}
              </DialogTitle>
              <DialogDescription className="text-center text-slate-500">
                {selectedPlan?.name} · {t("paymentMethodDescription")}
              </DialogDescription>
            </DialogHeader>
            {selectedPlan && (
              <div className="space-y-2">
                {store.store.pixEnabled && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void buy("pix")}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-emerald-500 hover:bg-emerald-50/60 hover:shadow-md disabled:opacity-60"
                  >
                    <span className="font-semibold text-slate-800">{t("pixMethod")}</span>
                    <span className="shrink-0 font-bold text-slate-950">
                      {money.format(Number(selectedPlan.price_cents) / 100)}
                    </span>
                  </button>
                )}
                {store.store.lustifyEnabled && selectedPlan.lustify_price_cents && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void buy("lustify", "USD")}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-indigo-500 hover:bg-indigo-50/60 hover:shadow-md disabled:opacity-60"
                  >
                    <span className="font-semibold text-slate-800">{t("lustifyUsdMethod")}</span>
                    <span className="shrink-0 font-bold text-slate-950">
                      {formatCurrency(
                        Number(selectedPlan.lustify_price_cents),
                        "USD",
                        activeLocale,
                      )}
                    </span>
                  </button>
                )}
                {store.store.lustifyEnabled &&
                  store.store.lustifyEurEnabled &&
                  selectedPlan.lustify_price_eur_cents && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void buy("lustify", "EUR")}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-indigo-500 hover:bg-indigo-50/60 hover:shadow-md disabled:opacity-60"
                    >
                      <span className="font-semibold text-slate-800">{t("lustifyEurMethod")}</span>
                      <span className="shrink-0 font-bold text-slate-950">
                        {formatCurrency(
                          Number(selectedPlan.lustify_price_eur_cents),
                          "EUR",
                          activeLocale,
                        )}
                      </span>
                    </button>
                  )}
                {store.store.fanvueEnabled && selectedPlan.fanvue_price_cents && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void buy("fanvue", "USD")}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-indigo-500 hover:bg-indigo-50/60 hover:shadow-md disabled:opacity-60"
                  >
                    <span className="font-semibold text-slate-800">{t("fanvueMethod")}</span>
                    <span className="shrink-0 font-bold text-slate-950">
                      {formatCurrency(Number(selectedPlan.fanvue_price_cents), "USD", activeLocale)}
                    </span>
                  </button>
                )}
                {!store.store.pixEnabled &&
                  !(
                    store.store.lustifyEnabled &&
                    (selectedPlan.lustify_price_cents ||
                      (store.store.lustifyEurEnabled && selectedPlan.lustify_price_eur_cents))
                  ) &&
                  !(store.store.fanvueEnabled && selectedPlan.fanvue_price_cents) && (
                    <p className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center text-sm text-slate-600">
                      {t("noPaymentMethods")}
                    </p>
                  )}
              </div>
            )}
          </DialogContent>
        </Dialog>

        <Dialog
          open={checkoutOpen && Boolean(charge || completedPurchase)}
          onOpenChange={setCheckoutOpen}
        >
          <DialogContent className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] overflow-y-auto rounded-3xl border-slate-200 bg-white p-4 text-slate-950 shadow-2xl sm:max-w-2xl sm:p-6">
            <DialogHeader className="pr-7">
              <DialogTitle className="flex items-center justify-center gap-2 text-center text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
                {!completedPurchase && <CreditCard className="size-5 text-indigo-600" />}
                {completedPurchase ? t("purchaseConfirmedTitle") : checkoutPlanName}
              </DialogTitle>
              <DialogDescription className="mx-auto max-w-xl text-center text-slate-500">
                {completedPurchase
                  ? t("tokenAvailable")
                  : charge?.checkoutUrl
                    ? t("embeddedCheckoutInstructions")
                    : t("pixInstructions")}
              </DialogDescription>
            </DialogHeader>

            {completedPurchase ? (
              <div className="space-y-4 text-center">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("accessToken")}
                  </p>
                  <code className="mt-2 block break-all font-mono text-lg font-bold tracking-wider text-slate-950">
                    {completedPurchase.token}
                  </code>
                  <Button
                    variant="outline"
                    className="mt-3 w-full border-slate-200 bg-white text-slate-800"
                    onClick={() => void copy(completedPurchase.token)}
                  >
                    <Copy className="size-4" /> {t("copyToken")}
                  </Button>
                </div>
                <Button asChild className={`w-full font-bold text-white ${theme.accent}`}>
                  <a
                    href={store.store.telegramContact ?? "https://t.me/"}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("contactTelegram")}
                  </a>
                </Button>
              </div>
            ) : charge ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="grid size-10 place-items-center rounded-xl bg-white text-indigo-700 shadow-sm">
                      <ShieldCheck className="size-5" />
                    </span>
                    <div>
                      <p className="text-xs font-medium text-slate-500">{t("secureCheckout")}</p>
                      <p className="font-semibold text-slate-950">{checkoutPlanName}</p>
                    </div>
                  </div>
                  <p className="text-2xl font-black tracking-tight text-slate-950">
                    {charge.checkoutUrl && charge.providerAmountMinor
                      ? formatCurrency(
                          charge.providerAmountMinor,
                          charge.paymentCurrency,
                          activeLocale,
                        )
                      : formatPrice(charge.amountCents, activeLocale)}
                  </p>
                </div>
                {charge.checkoutUrl ? (
                  <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center">
                    <p className="text-sm leading-relaxed text-slate-600">
                      {t("embeddedCheckoutInstructions")}
                    </p>
                    <Button
                      asChild
                      className="w-full bg-indigo-600 font-semibold text-white shadow-sm hover:bg-indigo-700"
                    >
                      <a href={charge.checkoutUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="size-4" />
                        {t("openExternalCheckout")}
                      </a>
                    </Button>
                  </div>
                ) : charge.qrImage ? (
                  <div className="mx-auto grid size-56 max-w-full place-items-center rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                    <img
                      src={charge.qrImage}
                      alt={t("pixQrAlt")}
                      className="size-full object-contain"
                    />
                  </div>
                ) : (
                  <p className="rounded-xl bg-slate-50 p-3 text-center text-sm text-slate-600">
                    {pixCode ? t("usePixCode") : t("pixUnavailable")}
                  </p>
                )}
                {pixCode && (
                  <div className="space-y-2">
                    <Label htmlFor="pix-code" className="sr-only">
                      {t("pixCodeLabel")}
                    </Label>
                    <Input
                      id="pix-code"
                      readOnly
                      value={pixCode}
                      className="min-w-0 border-slate-200 bg-slate-50 text-xs"
                      aria-label={t("pixCodeLabel")}
                    />
                    <Button
                      variant="outline"
                      className="w-full border-slate-200 bg-white text-slate-800"
                      onClick={() => void copy(pixCode)}
                    >
                      <Copy className="size-4" /> {t("copyPixCode")}
                    </Button>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                  <p className="min-w-0 text-xs text-slate-500">
                    {paymentStatus === "pending"
                      ? t("waitingPayment")
                      : paymentStatus === "paid"
                        ? t("paymentConfirmed")
                        : paymentStatus === "expired"
                          ? t("paymentExpired")
                          : paymentStatus === "failed"
                            ? t("paymentFailed")
                            : paymentStatus}
                    {charge.expiresAt &&
                      ` · ${new Date(charge.expiresAt).toLocaleTimeString(storeIntlLocale(activeLocale), { hour: "2-digit", minute: "2-digit" })}`}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0 text-slate-700"
                    onClick={() => void checkPayment(charge.id)}
                  >
                    <RefreshCw className="size-4" /> {t("verifyPayment")}
                  </Button>
                </div>
              </div>
            ) : null}
          </DialogContent>
        </Dialog>

        {authOpen && !sessionUser && (
          <div
            className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-sm"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setAuthOpen(false);
            }}
          >
            <section className="relative my-auto w-full max-w-md rounded-3xl border border-white/80 bg-white p-6 shadow-2xl">
              <Button
                variant="ghost"
                size="icon"
                className="absolute right-3 top-3"
                aria-label={t("close")}
                onClick={() => setAuthOpen(false)}
              >
                <X className="size-4" />
              </Button>
              <h2 className="pr-10 text-xl font-bold">
                {mode === "login" ? t("enter") : t("createAccount")}
              </h2>
              <p className="mt-2 text-sm text-slate-600">{t("authDescription")}</p>
              <form className="mt-5 space-y-4" onSubmit={(event) => void authenticate(event)}>
                {mode === "signup" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="buyer-name">{t("name")}</Label>
                    <Input
                      id="buyer-name"
                      required
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      autoComplete="name"
                    />
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="buyer-email">{t("email")}</Label>
                  <Input
                    id="buyer-email"
                    type="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="email"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="buyer-password">{t("password")}</Label>
                  <Input
                    id="buyer-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                  />
                </div>
                {mode === "signup" && (
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-slate-600">
                    <input
                      type="checkbox"
                      required
                      checked={privacyAccepted}
                      onChange={(event) => setPrivacyAccepted(event.target.checked)}
                      className="mt-1 size-4 shrink-0 accent-indigo-600"
                    />
                    <span>
                      Li e aceito a{" "}
                      <Link
                        to="/privacidade"
                        target="_blank"
                        className="font-medium text-indigo-700 underline-offset-4 hover:underline"
                      >
                        Política de Privacidade
                      </Link>
                      .
                    </span>
                  </label>
                )}
                <Button
                  type="submit"
                  className={`w-full ${theme.accent} text-white`}
                  disabled={busy || (mode === "signup" && !privacyAccepted)}
                >
                  {busy ? t("wait") : mode === "login" ? t("enter") : t("createAccount")}
                </Button>
              </form>
              <div className="mt-4 flex flex-wrap justify-between gap-3 text-sm">
                <button
                  className="underline underline-offset-4"
                  onClick={() => {
                    setMode(mode === "login" ? "signup" : "login");
                    setPrivacyAccepted(false);
                  }}
                >
                  {mode === "login" ? t("createAccount") : t("alreadyHaveAccount")}
                </button>
                {mode === "login" && (
                  <button
                    className="text-slate-600 underline underline-offset-4"
                    onClick={() => void recoverPassword()}
                  >
                    {t("forgotPassword")}
                  </button>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
      <StorefrontSupportWidget
        slug={slug}
        locale={activeLocale}
        accentClass={theme.accent}
        enabled={store?.store.enabled ?? false}
      />
    </main>
  );
}
