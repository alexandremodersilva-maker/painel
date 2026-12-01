import {
  clearAdminLoginFailures,
  createAdminSessionCookie,
  getApprovedAccountSession,
  hasAdminSession,
  isAdminLoginBlocked,
  recordAdminLoginFailure,
  summarizeDashboard,
} from "./marketing-dashboard.server";

describe("marketing dashboard admin session", () => {
  const request = new Request("https://dashboard.example/api/admin/session");

  beforeEach(() => {
    vi.stubEnv("ADMIN_PASSWORD", "test-password");
    vi.stubEnv("ADMIN_SESSION_SECRET", "test-session-secret-with-at-least-32-chars");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    clearAdminLoginFailures(request);
  });

  it("issues a secure, HttpOnly cookie only for the configured admin credentials", () => {
    const cookie = createAdminSessionCookie("test-password", "admin", request);

    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Secure");
    expect(
      hasAdminSession(
        new Request("https://dashboard.example/api/admin/sales", {
          headers: { cookie: cookie?.split(";")[0] ?? "" },
        }),
      ),
    ).toBe(true);
    expect(createAdminSessionCookie("wrong-password", "admin", request)).toBeNull();
    expect(createAdminSessionCookie("test-password", "other", request)).toBeNull();
  });

  it("keeps the dashboard unavailable to signed-out accounts", async () => {
    await expect(getApprovedAccountSession(request)).resolves.toBeNull();
  });

  it("does not let an admin cookie override a present account cookie", async () => {
    const adminCookie = createAdminSessionCookie("test-password", "admin", request);
    const mixedSessionRequest = new Request("https://dashboard.example/api/dashboard", {
      headers: {
        cookie: `${adminCookie?.split(";")[0] ?? ""}; tigerbot_account=invalid`,
      },
    });

    await expect(getApprovedAccountSession(mixedSessionRequest)).resolves.toBeNull();
  });

  it("blocks repeated invalid logins and clears the limit after successful authentication", () => {
    for (let attempt = 0; attempt < 5; attempt += 1) recordAdminLoginFailure(request);
    expect(isAdminLoginBlocked(request)).toBe(true);

    clearAdminLoginFailures(request);
    expect(isAdminLoginBlocked(request)).toBe(false);
  });

  it("calculates regional conversion and profit from approved sales only", () => {
    const data = summarizeDashboard(
      7,
      "2026-11-25",
      [
        {
          id: "approved-br",
          account_id: "a1b2c3d4-e5f6-4789-a012-b3456789cdef",
          customer_name: "Privado",
          amount_cents: 2500,
          region: "br",
          gateway: "Pix",
          source: "Instagram",
          status: "approved",
          created_at: "2026-11-25T12:00:00.000Z",
        },
        {
          id: "approved-intl",
          account_id: null,
          customer_name: null,
          amount_cents: 1000,
          region: "international",
          gateway: "Pix",
          source: "Facebook",
          status: "approved",
          created_at: "2026-11-26T12:00:00.000Z",
        },
        {
          id: "pending-intl",
          account_id: null,
          customer_name: null,
          amount_cents: 5000,
          region: "international",
          gateway: "Pix",
          source: "Facebook",
          status: "pending",
          created_at: "2026-11-27T12:00:00.000Z",
        },
      ],
      [
        {
          account_id: null,
          day: "2026-11-25",
          investment_cents: 750,
        },
      ],
    );

    expect(data.metrics).toEqual({
      pixGenerated: 3,
      pixUnpaid: 1,
      pendingAmountCents: 5000,
      confirmedPayments: 2,
      investmentCents: 750,
      revenueCents: 3500,
      profitCents: 2750,
      pixConversion: (2 / 3) * 100,
      brConversion: 100,
      internationalConversion: 50,
    });
    expect(data.recentSales[0]?.customer_name).toBeNull();
    expect(data.recentSales[0]?.account_id).toBeNull();
  });

  it("returns every sale in the selected period for the scrollable recent-sales list", () => {
    const sales = Array.from({ length: 12 }, (_, index) => ({
      id: `pending-${index}`,
      account_id: null,
      customer_name: null,
      amount_cents: 500,
      region: "br" as const,
      gateway: "Pix",
      source: "Instagram",
      status: "pending" as const,
      created_at: `2026-11-${String(25 + (index % 5)).padStart(2, "0")}T12:00:00.000Z`,
    }));

    const data = summarizeDashboard(7, "2026-11-25", sales, []);

    expect(data.recentSales).toHaveLength(12);
  });

  it("only summarizes sales and investments belonging to the selected account", () => {
    const accountId = "a1b2c3d4-e5f6-4789-a012-b3456789cdef";
    const otherAccountId = "b1b2c3d4-e5f6-4789-a012-b3456789cdef";
    const sales = [
      {
        id: "own-sale",
        account_id: accountId,
        customer_name: null,
        amount_cents: 2500,
        region: "br" as const,
        gateway: "Pix",
        source: "Instagram",
        status: "approved" as const,
        created_at: "2026-11-25T12:00:00.000Z",
      },
      {
        id: "other-sale",
        account_id: otherAccountId,
        customer_name: null,
        amount_cents: 9900,
        region: "international" as const,
        gateway: "Pix",
        source: "Facebook",
        status: "approved" as const,
        created_at: "2026-11-25T12:00:00.000Z",
      },
    ];
    const dailyRows = [
      { account_id: accountId, day: "2026-11-25", investment_cents: 500 },
      { account_id: otherAccountId, day: "2026-11-25", investment_cents: 9000 },
    ];

    const data = summarizeDashboard(7, "2026-11-25", sales, dailyRows, accountId);

    expect(data.metrics.pixGenerated).toBe(1);
    expect(data.metrics.revenueCents).toBe(2500);
    expect(data.metrics.investmentCents).toBe(500);
    expect(data.recentSales.map((sale) => sale.id)).toEqual(["own-sale"]);
  });

  it("uses zero conversion when no Pix were generated", () => {
    const data = summarizeDashboard(7, "2026-11-25", [], []);

    expect(data.metrics.pixGenerated).toBe(0);
    expect(data.metrics.pixConversion).toBe(0);
    expect(data.metrics.brConversion).toBe(0);
    expect(data.metrics.internationalConversion).toBe(0);
  });
});
