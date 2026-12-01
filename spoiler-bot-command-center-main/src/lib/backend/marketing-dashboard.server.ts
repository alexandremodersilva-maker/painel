import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import type {
  AdminAccount,
  DashboardData,
  DashboardSale,
  DailyMetrics,
  SaleRegion,
  SaleStatus,
} from "@/lib/marketing-dashboard.types";

const SESSION_COOKIE = "tigerbot_admin";
const ACCOUNT_COOKIE = "tigerbot_account";
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const LOGIN_ATTEMPT_LIMIT = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const pageSize = 1000;
const loginFailures = new Map<string, { count: number; resetAt: number }>();
const accountLoginFailures = new Map<string, { count: number; resetAt: number }>();
const scryptAsync = promisify(scrypt);
const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  });

type SaleRow = DashboardSale;
type DailyRow = DailyMetrics;

async function database() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

function sessionSecret() {
  const secret = process.env["ADMIN_SESSION_SECRET"];
  if (!secret || secret.length < 32) {
    throw new Error("ADMIN_SESSION_SECRET must contain at least 32 characters.");
  }
  return secret;
}

function signature(value: string) {
  return createHmac("sha256", sessionSecret()).update(value).digest("base64url");
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function createAdminSessionCookie(password: string, username: string, request: Request) {
  const expectedPassword = process.env["ADMIN_PASSWORD"];
  if (!expectedPassword) throw new Error("ADMIN_PASSWORD is not configured.");
  if (username !== "admin" || !safeEqual(password, expectedPassword)) return null;

  const timestamp = String(Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS);
  const value = `${timestamp}.${signature(`admin:${timestamp}`)}`;
  const secure =
    process.env["NODE_ENV"] === "production" || new URL(request.url).protocol === "https:"
      ? "; Secure"
      : "";
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function clearAdminSessionCookie(request: Request) {
  const secure =
    process.env["NODE_ENV"] === "production" || new URL(request.url).protocol === "https:"
      ? "; Secure"
      : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

export function hasAdminSession(request: Request) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookie = cookieHeader
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${SESSION_COOKIE}=`));
  if (!cookie) return false;

  const [timestamp, suppliedSignature] = cookie.slice(SESSION_COOKIE.length + 1).split(".");
  if (!timestamp || !suppliedSignature || !/^\d{10}$/.test(timestamp)) return false;
  if (Number(timestamp) <= Math.floor(Date.now() / 1000)) return false;

  try {
    return safeEqual(suppliedSignature, signature(`admin:${timestamp}`));
  } catch {
    return false;
  }
}

export function isSameOriginMutation(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const requestUrl = new URL(request.url);
  const expectedHost = forwardedHost || request.headers.get("host") || requestUrl.host;
  const expectedProtocol = forwardedProtocol || requestUrl.protocol.slice(0, -1);
  return origin === `${expectedProtocol}://${expectedHost}`;
}

function loginClientKey(request: Request) {
  const directIp = request.headers.get("x-real-ip")?.trim();
  if (directIp) return directIp;
  const forwardedIps = request.headers.get("x-forwarded-for")?.split(",");
  return forwardedIps?.at(-1)?.trim() || "unknown";
}

function isLoginBlocked(
  failures: Map<string, { count: number; resetAt: number }>,
  request: Request,
) {
  const key = loginClientKey(request);
  const attempts = failures.get(key);
  if (!attempts) return false;
  if (attempts.resetAt <= Date.now()) {
    failures.delete(key);
    return false;
  }
  return attempts.count >= LOGIN_ATTEMPT_LIMIT;
}

function recordLoginFailure(
  failures: Map<string, { count: number; resetAt: number }>,
  request: Request,
) {
  const now = Date.now();
  const key = loginClientKey(request);
  const existing = failures.get(key);
  const next =
    existing && existing.resetAt > now
      ? { ...existing, count: existing.count + 1 }
      : { count: 1, resetAt: now + LOGIN_WINDOW_MS };
  failures.set(key, next);

  if (failures.size > 1000) {
    for (const [clientKey, attempts] of failures) {
      if (attempts.resetAt <= now) failures.delete(clientKey);
    }
  }
}

function clearLoginFailures(
  failures: Map<string, { count: number; resetAt: number }>,
  request: Request,
) {
  failures.delete(loginClientKey(request));
}

export function isAdminLoginBlocked(request: Request) {
  return isLoginBlocked(loginFailures, request);
}

export function recordAdminLoginFailure(request: Request) {
  recordLoginFailure(loginFailures, request);
}

export function clearAdminLoginFailures(request: Request) {
  clearLoginFailures(loginFailures, request);
}

export function isAccountLoginBlocked(request: Request) {
  return isLoginBlocked(accountLoginFailures, request);
}

export function recordAccountLoginFailure(request: Request) {
  recordLoginFailure(accountLoginFailures, request);
}

export function clearAccountLoginFailures(request: Request) {
  clearLoginFailures(accountLoginFailures, request);
}

const accountRegistrationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((email) => email.toLowerCase()),
  password: z.string().min(8).max(128),
});
const accountLoginSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((email) => email.toLowerCase()),
  password: z.string().min(1).max(128),
});

export class AccountConflictError extends Error {
  constructor() {
    super("Já existe uma conta com este e-mail.");
    this.name = "AccountConflictError";
  }
}

export class AccountNotFoundError extends Error {
  constructor() {
    super("A conta selecionada não foi encontrada.");
    this.name = "AccountNotFoundError";
  }
}

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt.toString("base64url")}.${key.toString("base64url")}`;
}

async function verifyPassword(password: string, encodedHash: string) {
  const [encodedSalt, encodedKey] = encodedHash.split(".");
  if (!encodedSalt || !encodedKey) return false;
  const salt = Buffer.from(encodedSalt, "base64url");
  const expectedKey = Buffer.from(encodedKey, "base64url");
  if (salt.length !== 16 || expectedKey.length !== 64) return false;
  const actualKey = (await scryptAsync(password, salt, expectedKey.length)) as Buffer;
  return timingSafeEqual(actualKey, expectedKey);
}

function cookieValue(request: Request, name: string) {
  return (request.headers.get("cookie") ?? "")
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function secureCookieAttribute(request: Request) {
  return process.env["NODE_ENV"] === "production" || new URL(request.url).protocol === "https:"
    ? "; Secure"
    : "";
}

function createAccountSessionCookie(accountId: string, request: Request) {
  const timestamp = String(Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS);
  const tokenSignature = signature(`account:${accountId}:${timestamp}`);
  const secure = secureCookieAttribute(request);
  return `${ACCOUNT_COOKIE}=${accountId}.${timestamp}.${tokenSignature}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function clearAccountSessionCookie(request: Request) {
  return `${ACCOUNT_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secureCookieAttribute(request)}`;
}

export async function getApprovedAccountSession(request: Request) {
  const token = cookieValue(request, ACCOUNT_COOKIE);
  if (!token && hasAdminSession(request)) {
    return { id: "admin", name: "Admin", email: null, isAdmin: true };
  }

  const [accountId, timestamp, suppliedSignature] = token?.split(".") ?? [];
  if (
    !accountId ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(accountId) ||
    !timestamp ||
    !/^\d{10}$/.test(timestamp) ||
    !suppliedSignature ||
    Number(timestamp) <= Math.floor(Date.now() / 1000)
  ) {
    return null;
  }

  try {
    if (!safeEqual(suppliedSignature, signature(`account:${accountId}:${timestamp}`))) return null;
  } catch {
    return null;
  }

  const db = await database();
  const { data, error } = await db
    .from("marketing_accounts")
    .select("id,name,email,status")
    .eq("id", accountId)
    .eq("status", "approved")
    .maybeSingle();
  asError(error, "check account approval");
  return data ? { id: data.id, name: data.name, email: data.email, isAdmin: false } : null;
}

export async function registerAccount(input: unknown) {
  const account = accountRegistrationSchema.parse(input);
  const db = await database();
  const { data: existing, error: existingError } = await db
    .from("marketing_accounts")
    .select("id,status")
    .eq("email", account.email)
    .maybeSingle();
  asError(existingError, "check account registration");

  if (existing && existing.status !== "rejected") throw new AccountConflictError();

  const passwordHash = await hashPassword(account.password);
  if (existing) {
    const { error } = await db
      .from("marketing_accounts")
      .update({
        name: account.name,
        password_hash: passwordHash,
        status: "pending",
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
    asError(error, "resubmit account registration");
  } else {
    const { error } = await db.from("marketing_accounts").insert({
      name: account.name,
      email: account.email,
      password_hash: passwordHash,
    });
    asError(error, "register account");
  }
  return { status: "pending" as const };
}

export async function loginAccount(input: unknown, request: Request) {
  const credentials = accountLoginSchema.parse(input);
  const db = await database();
  const { data, error } = await db
    .from("marketing_accounts")
    .select("id,name,email,password_hash,status")
    .eq("email", credentials.email)
    .maybeSingle();
  asError(error, "load account");

  if (!data || !(await verifyPassword(credentials.password, data.password_hash))) {
    return { status: "invalid" as const };
  }
  if (data.status === "pending") return { status: "pending" as const };
  if (data.status === "rejected") return { status: "rejected" as const };

  return {
    status: "approved" as const,
    cookie: createAccountSessionCookie(data.id, request),
    account: { id: data.id, name: data.name, email: data.email },
  };
}

export async function listAdminAccounts(): Promise<AdminAccount[]> {
  const db = await database();
  const { data, error } = await db
    .from("marketing_accounts")
    .select("id,name,email,status,created_at")
    .order("created_at", { ascending: false })
    .limit(1000);
  asError(error, "load account requests");
  return data ?? [];
}

export async function getAdminAccount(id: string) {
  const accountId = z.string().uuid().parse(id);
  const db = await database();
  const { data, error } = await db
    .from("marketing_accounts")
    .select("id,name,email,status,created_at")
    .eq("id", accountId)
    .maybeSingle();
  asError(error, "load account");
  return data;
}

const accountUpdateSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(2).max(100).optional(),
    email: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((email) => email.toLowerCase())
      .optional(),
    status: z.enum(["pending", "approved", "rejected"]).optional(),
  })
  .refine(
    (account) =>
      account.name !== undefined || account.email !== undefined || account.status !== undefined,
    "Informe pelo menos um campo para atualizar.",
  );

export async function updateAdminAccount(input: unknown) {
  const account = accountUpdateSchema.parse(input);
  const db = await database();

  if (account.email) {
    const { data: existing, error: existingError } = await db
      .from("marketing_accounts")
      .select("id")
      .eq("email", account.email)
      .maybeSingle();
    asError(existingError, "check account email");
    if (existing && existing.id !== account.id) throw new AccountConflictError();
  }

  const updates: {
    name?: string;
    email?: string;
    status?: "pending" | "approved" | "rejected";
    updated_at: string;
  } = { updated_at: new Date().toISOString() };
  if (account.name !== undefined) updates.name = account.name;
  if (account.email !== undefined) updates.email = account.email;
  if (account.status !== undefined) updates.status = account.status;

  const { data, error } = await db
    .from("marketing_accounts")
    .update(updates)
    .eq("id", account.id)
    .select("id,name,email,status,created_at")
    .single();
  asError(error, "update account");
  return data;
}

export async function deleteAdminAccount(input: unknown) {
  const { id } = z.object({ id: z.string().uuid() }).parse(input);
  const db = await database();
  const { data, error } = await db
    .from("marketing_accounts")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();
  asError(error, "delete account");
  if (!data) throw new AccountNotFoundError();
}

const regionSchema = z.enum(["br", "international"]);
const statusSchema = z.enum(["approved", "pending"]);
const timestampSchema = z
  .string()
  .refine(
    (value) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
      !Number.isNaN(Date.parse(value)),
    "Informe uma data e horário válidos.",
  );
const saleInputSchema = z
  .object({
    accountId: z.string().uuid().nullable().optional(),
    customerName: z.string().trim().max(120).nullable().optional(),
    amount: z.number().finite().positive().max(10_000_000),
    region: regionSchema,
    gateway: z.string().trim().min(1).max(80).default("Pix"),
    source: z.string().trim().min(1).max(40),
    status: statusSchema,
    createdAt: timestampSchema.optional(),
    day: dateSchema.optional(),
  })
  .refine((sale) => sale.createdAt || sale.day, "Informe a data e o horário da venda.");
const saleUpdateSchema = z
  .object({
    id: z.string().uuid(),
    accountId: z.string().uuid().nullable().optional(),
    customerName: z.string().trim().max(120).nullable().optional(),
    amount: z.number().finite().positive().max(10_000_000).optional(),
    region: regionSchema.optional(),
    gateway: z.string().trim().min(1).max(80).optional(),
    source: z.string().trim().min(1).max(40).optional(),
    status: statusSchema.optional(),
    createdAt: timestampSchema.optional(),
  })
  .refine(
    (sale) =>
      [
        sale.accountId,
        sale.customerName,
        sale.amount,
        sale.region,
        sale.gateway,
        sale.source,
        sale.status,
        sale.createdAt,
      ].some((value) => value !== undefined),
    "Informe pelo menos um campo para atualizar.",
  );
const dailyInputSchema = z.object({
  day: dateSchema,
  accountId: z.string().uuid(),
  investment: z.number().finite().min(0).max(10_000_000),
});

function asError(error: { message: string } | null, operation: string): never | void {
  if (error) throw new Error(`Could not ${operation}: ${error.message}`);
}

async function readAllSales(since: string, accountId?: string) {
  const db = await database();
  const rows: SaleRow[] = [];

  for (let offset = 0; ; offset += pageSize) {
    let query = db
      .from("marketing_sales")
      .select("id,account_id,customer_name,amount_cents,region,gateway,source,status,created_at")
      .gte("created_at", since);
    if (accountId) query = query.eq("account_id", accountId);
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);
    asError(error, "load sales");
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  return rows;
}

async function readDailyMetrics(since: string, until: string, accountId?: string) {
  const db = await database();
  let query = db
    .from("marketing_daily_metrics")
    .select("account_id,day,investment_cents")
    .gte("day", since)
    .lte("day", until);
  if (accountId) query = query.eq("account_id", accountId);
  const { data, error } = await query.order("day", { ascending: true });
  asError(error, "load daily metrics");
  return data ?? [];
}

export async function getPublicDashboard(
  days: 7 | 30 | 90,
  accountId?: string,
): Promise<DashboardData> {
  const selectedAccountId = accountId ? z.string().uuid().parse(accountId) : undefined;
  const today = new Date();
  const until = today.toISOString().slice(0, 10);
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - days + 1);
  const since = start.toISOString().slice(0, 10);
  const [sales, dailyRows] = await Promise.all([
    readAllSales(`${since}T00:00:00.000Z`, selectedAccountId),
    readDailyMetrics(since, until, selectedAccountId),
  ]);

  return summarizeDashboard(days, since, sales, dailyRows, selectedAccountId);
}

export function summarizeDashboard(
  days: 7 | 30 | 90,
  since: string,
  sales: SaleRow[],
  dailyRows: DailyRow[],
  accountId?: string,
): DashboardData {
  const scopedSales = accountId ? sales.filter((sale) => sale.account_id === accountId) : sales;
  const scopedDailyRows = accountId
    ? dailyRows.filter((row) => row.account_id === accountId)
    : dailyRows;
  const start = new Date(`${since}T00:00:00.000Z`);
  const approvedSales = scopedSales.filter((sale) => sale.status === "approved");
  const pendingSales = scopedSales.filter((sale) => sale.status === "pending");
  const generatedBr = scopedSales.filter((sale) => sale.region === "br").length;
  const generatedInternational = scopedSales.filter(
    (sale) => sale.region === "international",
  ).length;
  const revenueCents = approvedSales.reduce((total, sale) => total + sale.amount_cents, 0);
  const pendingAmountCents = pendingSales.reduce((total, sale) => total + sale.amount_cents, 0);
  const investmentCents = scopedDailyRows.reduce((total, row) => total + row.investment_cents, 0);
  const confirmedBr = approvedSales.filter((sale) => sale.region === "br").length;
  const confirmedInternational = approvedSales.filter(
    (sale) => sale.region === "international",
  ).length;
  const pixByDate = new Map<
    string,
    { generated: number; confirmed: number; revenueCents: number }
  >();
  const sources = new Map<string, { payments: number; revenueCents: number }>();

  for (const sale of scopedSales) {
    const day = sale.created_at.slice(0, 10);
    const currentDay = pixByDate.get(day) ?? { generated: 0, confirmed: 0, revenueCents: 0 };
    currentDay.generated += 1;
    if (sale.status === "approved") {
      currentDay.confirmed += 1;
      currentDay.revenueCents += sale.amount_cents;

      const currentSource = sources.get(sale.source) ?? { payments: 0, revenueCents: 0 };
      currentSource.payments += 1;
      currentSource.revenueCents += sale.amount_cents;
      sources.set(sale.source, currentSource);
    }
    pixByDate.set(day, currentDay);
  }

  const chart = Array.from({ length: days }, (_, index) => {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + index);
    const key = day.toISOString().slice(0, 10);
    const pixData = pixByDate.get(key);
    return {
      day: key,
      pixGenerated: pixData?.generated ?? 0,
      confirmedPayments: pixData?.confirmed ?? 0,
      revenueCents: pixData?.revenueCents ?? 0,
    };
  });

  return {
    metrics: {
      pixGenerated: scopedSales.length,
      pixUnpaid: pendingSales.length,
      pendingAmountCents,
      confirmedPayments: approvedSales.length,
      investmentCents,
      revenueCents,
      profitCents: revenueCents - investmentCents,
      pixConversion: scopedSales.length ? (approvedSales.length / scopedSales.length) * 100 : 0,
      brConversion: generatedBr ? (confirmedBr / generatedBr) * 100 : 0,
      internationalConversion: generatedInternational
        ? (confirmedInternational / generatedInternational) * 100
        : 0,
    },
    chart,
    sources: [...sources.entries()]
      .map(([name, value]) => ({ name, ...value }))
      .sort((left, right) => right.payments - left.payments),
    recentSales: scopedSales.map((sale) => ({ ...sale, account_id: null, customer_name: null })),
  };
}

export async function listAdminSales(accountId?: string): Promise<DashboardSale[]> {
  const selectedAccountId = accountId ? z.string().uuid().parse(accountId) : undefined;
  const db = await database();
  const rows: DashboardSale[] = [];

  for (let offset = 0; ; offset += pageSize) {
    let query = db
      .from("marketing_sales")
      .select("id,account_id,customer_name,amount_cents,region,gateway,source,status,created_at")
      .order("created_at", { ascending: false });
    if (selectedAccountId) query = query.eq("account_id", selectedAccountId);
    const { data, error } = await query.range(offset, offset + pageSize - 1);
    asError(error, "load admin sales");
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  return rows;
}

export async function addSale(input: unknown) {
  const sale = saleInputSchema.parse(input);
  const db = await database();
  if (sale.accountId) {
    const { data: account, error: accountError } = await db
      .from("marketing_accounts")
      .select("id")
      .eq("id", sale.accountId)
      .maybeSingle();
    asError(accountError, "validate sale account");
    if (!account) throw new AccountNotFoundError();
  }
  const { data, error } = await db
    .from("marketing_sales")
    .insert({
      account_id: sale.accountId ?? null,
      customer_name: sale.customerName || null,
      amount_cents: Math.round(sale.amount * 100),
      region: sale.region as SaleRegion,
      gateway: sale.gateway,
      source: sale.source,
      status: sale.status as SaleStatus,
      created_at: sale.createdAt
        ? new Date(sale.createdAt).toISOString()
        : new Date(`${sale.day}T12:00:00.000Z`).toISOString(),
    })
    .select("id,account_id,customer_name,amount_cents,region,gateway,source,status,created_at")
    .single();
  asError(error, "add sale");
  return data;
}

export async function updateSale(input: unknown) {
  const parsed = saleUpdateSchema.parse(input);
  const db = await database();
  if (parsed.accountId) {
    const { data: account, error: accountError } = await db
      .from("marketing_accounts")
      .select("id")
      .eq("id", parsed.accountId)
      .maybeSingle();
    asError(accountError, "validate sale account");
    if (!account) throw new AccountNotFoundError();
  }

  const updates: {
    account_id?: string | null;
    customer_name?: string | null;
    amount_cents?: number;
    region?: SaleRegion;
    gateway?: string;
    source?: string;
    status?: SaleStatus;
    created_at?: string;
  } = {};
  if (parsed.accountId !== undefined) updates.account_id = parsed.accountId;
  if (parsed.customerName !== undefined) updates.customer_name = parsed.customerName || null;
  if (parsed.amount !== undefined) updates.amount_cents = Math.round(parsed.amount * 100);
  if (parsed.region !== undefined) updates.region = parsed.region as SaleRegion;
  if (parsed.gateway !== undefined) updates.gateway = parsed.gateway;
  if (parsed.source !== undefined) updates.source = parsed.source;
  if (parsed.status !== undefined) updates.status = parsed.status as SaleStatus;
  if (parsed.createdAt !== undefined) updates.created_at = new Date(parsed.createdAt).toISOString();

  const { data, error } = await db
    .from("marketing_sales")
    .update(updates)
    .eq("id", parsed.id)
    .select("id,account_id,customer_name,amount_cents,region,gateway,source,status,created_at")
    .single();
  asError(error, "update sale");
  return data;
}

export async function deleteSale(input: unknown) {
  const { id } = z.object({ id: z.string().uuid() }).parse(input);
  const db = await database();
  const { error } = await db.from("marketing_sales").delete().eq("id", id);
  asError(error, "delete sale");
}

export async function getDailyMetrics(day: string, accountId: string) {
  const validDay = dateSchema.parse(day);
  const selectedAccountId = z.string().uuid().parse(accountId);
  const db = await database();
  const { data, error } = await db
    .from("marketing_daily_metrics")
    .select("account_id,day,investment_cents")
    .eq("account_id", selectedAccountId)
    .eq("day", validDay)
    .maybeSingle();
  asError(error, "load daily metrics");
  return (
    data ?? {
      account_id: selectedAccountId,
      day: validDay,
      investment_cents: 0,
    }
  );
}

export async function saveDailyMetrics(input: unknown) {
  const metrics = dailyInputSchema.parse(input);
  const db = await database();
  const { data, error } = await db
    .from("marketing_daily_metrics")
    .upsert(
      {
        account_id: metrics.accountId,
        day: metrics.day,
        investment_cents: Math.round(metrics.investment * 100),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "account_id,day" },
    )
    .select("account_id,day,investment_cents")
    .single();
  asError(error, "save daily metrics");
  return data;
}
