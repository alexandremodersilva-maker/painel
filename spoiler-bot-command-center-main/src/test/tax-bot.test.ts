import { beforeEach, describe, expect, it, vi } from "vitest";

type QueryResult = { data: Record<string, unknown>[]; error: null };
type QueryBuilder = {
  then: <TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) => Promise<TResult1 | TResult2>;
  maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: null }>;
  select: () => QueryBuilder;
  eq: (column: string, value: unknown) => QueryBuilder;
  not: (column: string, operator: string, value: unknown) => QueryBuilder;
  is: (column: string, value: unknown) => QueryBuilder;
  in: (column: string, values: unknown[]) => QueryBuilder;
  order: (column: string, options?: unknown) => QueryBuilder;
  limit: (count: number) => QueryBuilder;
};

const mocks = vi.hoisted(() => ({
  tgWith: vi.fn(),
  createCharge: vi.fn(),
  syncCharge: vi.fn(),
  rows: {} as Record<string, Record<string, unknown>[]>,
}));

function query(table: string) {
  const filters: ((row: Record<string, unknown>) => boolean)[] = [];
  const rows = () =>
    (mocks.rows[table] ?? []).filter((row) => filters.every((filter) => filter(row)));
  const q: QueryBuilder = {
    then: (resolve, reject) => Promise.resolve({ data: rows(), error: null }).then(resolve, reject),
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    select: () => q,
    eq: (column, value) => {
      filters.push((row) => row[column] === value);
      return q;
    },
    not: (column, operator, value) => {
      if (operator === "is") filters.push((row) => row[column] !== value);
      return q;
    },
    is: (column, value) => {
      filters.push((row) => row[column] === value);
      return q;
    },
    in: (column, values) => {
      filters.push((row) => values.includes(row[column]));
      return q;
    },
    order: () => q,
    limit: () => q,
  };
  return q;
}

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => query(table),
    storage: { from: () => ({ createSignedUrl: vi.fn() }) },
  },
}));
vi.mock("@/lib/backend/telegram.server", () => ({
  esc: (value: string) => value,
  tgWith: mocks.tgWith,
  tgUploadFileWithToken: vi.fn(),
}));
vi.mock("@/lib/backend/payments.server", () => ({
  BOT_TAX_FEE_CENTS: 1300,
  LEGACY_BOT_TAX_FEE_CENTS: 3000,
  createCharge: mocks.createCharge,
  syncCharge: mocks.syncCharge,
}));

import { handleTaxBotUpdate } from "@/lib/backend/tax-bot.server";

beforeEach(() => {
  mocks.tgWith.mockReset().mockResolvedValue({});
  mocks.createCharge.mockReset();
  mocks.syncCharge.mockReset();
  mocks.rows = {
    owner_tax_bots: [
      {
        id: "tax-bot",
        owner_id: "owner-1",
        active: true,
        apply_to_all_bots: true,
        welcome_text: "Pedido confirmado",
      },
    ],
  };
});

describe("Bot-Taxa order verification", () => {
  it("does not charge a Telegram ID with no approved purchase", async () => {
    await handleTaxBotUpdate("tax-bot", "token", {
      update_id: 1,
      message: { chat: { id: 42, type: "private" }, from: { id: 42 }, text: "/start" },
    });

    expect(mocks.createCharge).not.toHaveBeenCalled();
    expect(mocks.tgWith).toHaveBeenCalledWith(
      "token",
      "sendMessage",
      expect.objectContaining({
        chat_id: 42,
        text: expect.stringContaining("Nenhuma taxa é devida"),
      }),
    );
  });

  it("never creates a real fee charge for a configured test account", async () => {
    mocks.rows["bot_test_accounts"] = [{ id: "test-id", owner_id: "owner-1", tg_user_id: 42 }];

    await handleTaxBotUpdate("tax-bot", "token", {
      update_id: 2,
      message: { chat: { id: 42, type: "private" }, from: { id: 42 }, text: "/start" },
    });

    expect(mocks.createCharge).not.toHaveBeenCalled();
    expect(mocks.tgWith).toHaveBeenCalledWith(
      "token",
      "sendMessage",
      expect.objectContaining({ text: expect.stringContaining("nenhuma taxa") }),
    );
  });

  it("creates a R$ 13 tax charge and discloses the correct order total", async () => {
    mocks.rows["transactions"] = [
      {
        id: "sale-1",
        owner_id: "owner-1",
        bot_id: "bot-1",
        plan_id: "plan-1",
        tg_user_id: 42,
        amount_cents: 900,
        status: "paid",
        tax_bot_notified_at: "2026-01-01T00:00:00Z",
        delivered_at: null,
        original_transaction_id: null,
        kind: "sale",
        tax_fee_applicable: true,
      },
    ];
    mocks.rows["plans"] = [{ id: "plan-1", name: "Plano", price_cents: 900 }];
    mocks.createCharge.mockResolvedValue({
      id: "tax-1",
      status: "pending",
      expires_at: null,
      amount_cents: 1300,
      qr_image: null,
      pix_code: "pix-code",
    });

    await handleTaxBotUpdate("tax-bot", "token", {
      update_id: 3,
      message: {
        chat: { id: 42, type: "private" },
        from: { id: 42 },
        text: "/start sale-1",
      },
    });

    expect(mocks.createCharge).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 1300 }));
    expect(mocks.tgWith).toHaveBeenCalledWith(
      "token",
      "sendMessage",
      expect.objectContaining({
        text: expect.stringMatching(/R\$\s*13,00/),
      }),
    );
    expect(mocks.tgWith).toHaveBeenCalledWith(
      "token",
      "sendMessage",
      expect.objectContaining({
        text: expect.stringMatching(/R\$\s*22,00/),
      }),
    );
  });

  it("keeps a previously created R$ 30 tax charge valid", async () => {
    mocks.rows["transactions"] = [
      {
        id: "sale-1",
        owner_id: "owner-1",
        bot_id: "bot-1",
        plan_id: "plan-1",
        tg_user_id: 42,
        amount_cents: 900,
        status: "paid",
        tax_bot_notified_at: "2026-01-01T00:00:00Z",
        delivered_at: null,
        original_transaction_id: null,
        kind: "sale",
        tax_fee_applicable: true,
      },
      {
        id: "tax-old",
        status: "pending",
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        amount_cents: 3000,
        qr_image: null,
        pix_code: "old-pix-code",
        original_transaction_id: "sale-1",
        kind: "tax",
      },
    ];
    mocks.rows["plans"] = [{ id: "plan-1", name: "Plano", price_cents: 900 }];

    await handleTaxBotUpdate("tax-bot", "token", {
      update_id: 4,
      message: {
        chat: { id: 42, type: "private" },
        from: { id: 42 },
        text: "/start sale-1",
      },
    });

    expect(mocks.createCharge).not.toHaveBeenCalled();
    expect(mocks.tgWith).toHaveBeenCalledWith(
      "token",
      "sendMessage",
      expect.objectContaining({ text: expect.stringMatching(/R\$\s*30,00/) }),
    );
    expect(mocks.tgWith).toHaveBeenCalledWith(
      "token",
      "sendMessage",
      expect.objectContaining({ text: expect.stringMatching(/R\$\s*39,00/) }),
    );
  });
});
