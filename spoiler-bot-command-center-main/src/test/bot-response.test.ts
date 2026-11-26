import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  upsert: vi.fn(),
  insert: vi.fn(),
  createCharge: vi.fn(),
  createFanvueCharge: vi.fn(),
  createLustifyCheckout: vi.fn(),
  pixBuyerDataRequirement: vi.fn(),
  fanvueSalesEnabled: vi.fn(),
  fetchTelegramUserPhoto: vi.fn(),
  botRow: {} as Record<string, any>,
  rows: {} as Record<string, any[]>,
}));

// chainable query builder: every filter returns itself, awaiting it yields the table's rows
function query(table: string) {
  const q: any = {
    upsert: (...a: any[]) => mocks.upsert(...a),
    insert: (...a: any[]) => mocks.insert(...a),
    update: () => q,
    then: (res: any, rej: any) =>
      Promise.resolve({
        data:
          table === "plans"
            ? (mocks.rows[table] ?? []).map((row) =>
                Array.isArray(row.bot_ids) ? row : { ...row, all_bots: false, bot_ids: ["bot-a"] },
              )
            : (mocks.rows[table] ?? []),
        error: null,
      }).then(res, rej),
  };
  for (const m of ["select", "eq", "or", "order", "in", "limit", "is"]) q[m] = () => q;
  q.maybeSingle = () =>
    Promise.resolve({ data: (mocks.rows[table] ?? [])[0] ?? null, error: null });
  return q;
}

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (t: string) => query(t),
    storage: {
      from: () => ({
        createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://files/${p}` } }),
      }),
    },
  },
}));
vi.mock("@/lib/backend/telegram.server", () => ({
  currentBot: () => ({
    id: "bot-a",
    row: mocks.botRow,
  }),
  esc: (s: string) => s,
  tg: mocks.send,
  fetchTelegramUserPhoto: mocks.fetchTelegramUserPhoto,
  tgUpload: vi.fn(),
  tgUploadFile: vi.fn(),
}));
vi.mock("@/lib/backend/payments.server", () => ({
  createCharge: mocks.createCharge,
  createFanvueCharge: mocks.createFanvueCharge,
  createLustifyCheckout: mocks.createLustifyCheckout,
  pixBuyerDataRequirement: mocks.pixBuyerDataRequirement,
  syncCharge: vi.fn(),
}));
vi.mock("@/lib/backend/fanvue.server", () => ({
  fanvueSalesEnabled: mocks.fanvueSalesEnabled,
}));

import { handleUpdate } from "@/lib/backend/bot.server";
import { sendConfiguredBotMessage, sendSpoiler } from "@/lib/backend/media.server";

const start = {
  message: {
    chat: { id: 42, type: "private" },
    from: { id: 42, first_name: "Ana", username: "ana_teste" },
    text: "/start",
  },
};
const chooseLanguage = (locale = "pt") =>
  handleUpdate({
    callback_query: {
      id: `language-${locale}`,
      data: `language:${locale}`,
      from: { id: 42 },
      message: { message_id: 1, chat: { id: 42 } },
    },
  });

beforeEach(() => {
  mocks.send.mockReset().mockResolvedValue({});
  mocks.upsert.mockReset().mockResolvedValue({ error: null });
  mocks.insert.mockReset().mockResolvedValue({ error: null });
  mocks.createCharge.mockReset();
  mocks.createFanvueCharge.mockReset();
  mocks.createLustifyCheckout.mockReset();
  mocks.pixBuyerDataRequirement.mockReset().mockResolvedValue(null);
  mocks.fanvueSalesEnabled.mockReset().mockResolvedValue(false);
  mocks.fetchTelegramUserPhoto.mockReset().mockResolvedValue(null);
  mocks.botRow = {
    welcome_text: "Olá",
    cta_text: "Escolha",
    owner_id: "owner-1",
    group_photos: true,
    group_videos: true,
  };
  mocks.rows = {};
});

describe("Bot response latency", () => {
  it("sends a reply while lead persistence is pending, and awaits persistence before finishing", async () => {
    let finishSave: (value: unknown) => void = () => {};
    mocks.upsert.mockReturnValue(
      new Promise((resolve) => {
        finishSave = resolve;
      }),
    );
    let completed = false;
    const work = handleUpdate({
      message: { chat: { id: 42, type: "private" }, from: { id: 42 }, text: "Olá" },
    }).then(() => {
      completed = true;
    });
    await vi.waitFor(() =>
      expect(mocks.send).toHaveBeenCalledWith(
        "sendMessage",
        expect.objectContaining({ chat_id: 42 }),
      ),
    );
    expect(completed).toBe(false);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "bot-a", tg_user_id: 42 }),
      { onConflict: "bot_id,tg_user_id" },
    );
    finishSave({ error: null });
    await work;
    expect(completed).toBe(true);
  });
});

describe("bot start event ordering", () => {
  it("persists the lead before recording the /start event", async () => {
    let finishSave: (value: { error: null }) => void = () => {};
    mocks.upsert.mockReturnValue(
      new Promise((resolve) => {
        finishSave = resolve;
      }),
    );

    const work = handleUpdate(start);
    await vi.waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const startEventCall = () =>
      mocks.insert.mock.calls.find(
        ([event]) => event?.owner_id === "owner-1" && event?.tg_user_id === 42,
      );
    expect(startEventCall()).toBeUndefined();

    finishSave({ error: null });
    await work;
    expect(startEventCall()).toBeDefined();
  });
});

describe("/start sales layout", () => {
  it("sends each photo and video with the Telegram file ID saved for the active bot", async () => {
    await sendSpoiler(42, {
      id: "spoiler-photo",
      media_type: "photo",
      bot_id: null,
      file_id: "legacy-id-from-another-bot",
      tg_file_ids: { "bot-a": "photo-for-bot-a", "bot-b": "photo-for-bot-b" },
    });
    await sendSpoiler(42, {
      id: "spoiler-video",
      media_type: "video",
      bot_id: null,
      file_id: "legacy-id-from-another-bot",
      tg_file_ids: { "bot-a": "video-for-bot-a", "bot-b": "video-for-bot-b" },
    });

    expect(mocks.send).toHaveBeenNthCalledWith(
      1,
      "sendPhoto",
      expect.objectContaining({ photo: "photo-for-bot-a" }),
    );
    expect(mocks.send).toHaveBeenNthCalledWith(
      2,
      "sendVideo",
      expect.objectContaining({ video: "video-for-bot-a" }),
    );
  });

  it("sends secondary audio previews through Telegram audio messages", async () => {
    await sendSpoiler(42, {
      id: "spoiler-audio",
      media_type: "audio",
      tg_file_ids: { "bot-a": "audio-for-bot-a" },
    });

    expect(mocks.send).toHaveBeenCalledWith(
      "sendAudio",
      expect.objectContaining({ audio: "audio-for-bot-a" }),
    );
  });

  it("does not send a legacy Telegram file ID belonging to a different bot", async () => {
    await expect(
      sendSpoiler(42, {
        id: "spoiler-from-bot-b",
        media_type: "video",
        bot_id: "bot-b",
        file_id: "video-for-bot-b",
        tg_file_ids: {},
      }),
    ).rejects.toThrow("Mídia sem cópia sincronizada para este bot.");

    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("keeps secondary preview media out of /start and sends it after the preview button", async () => {
    mocks.rows = {
      owner_tax_bots: [{ active: true, apply_to_all_bots: true }],
      spoilers: [
        { id: "s1", media_type: "photo", tg_file_ids: { "bot-a": "F1" } },
        { id: "s2", media_type: "photo", tg_file_ids: { "bot-a": "F2" } },
      ],
      telegram_chats: [{ chat_id: -100 }],
      plans: [
        { id: "p1", name: "Mensal", price_cents: 1990, duration_days: 30 },
        { id: "p2", name: "Trimestral", price_cents: 4990, duration_days: 90 },
      ],
    };
    mocks.send.mockImplementation(async (method: string) =>
      method === "sendMediaGroup"
        ? [{ message_id: 501 }, { message_id: 502 }]
        : { message_id: 500 },
    );
    mocks.fetchTelegramUserPhoto.mockResolvedValue("data:image/jpeg;base64,photo");
    await handleUpdate(start);
    expect(mocks.send).toHaveBeenCalledWith(
      "sendMessage",
      expect.objectContaining({
        text: "🌐 🇧🇷 Português · 🇺🇸 English · 🇪🇸 Español",
        reply_markup: expect.objectContaining({
          inline_keyboard: [
            [
              expect.objectContaining({ text: "PT", callback_data: "language:pt" }),
              expect.objectContaining({ text: "EN", callback_data: "language:en" }),
              expect.objectContaining({ text: "ES", callback_data: "language:es" }),
            ],
          ],
        }),
      }),
    );
    expect(mocks.send).not.toHaveBeenCalledWith("sendMediaGroup", expect.anything());
    await chooseLanguage("pt");
    expect(mocks.fetchTelegramUserPhoto).toHaveBeenCalledWith(42);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ tg_user_id: 42, photo_data: "data:image/jpeg;base64,photo" }),
      { onConflict: "bot_id,tg_user_id" },
    );
    const calls = mocks.send.mock.calls;
    expect(calls.some((call) => call[0] === "sendMediaGroup")).toBe(false);
    const offer = calls.find(
      (call) =>
        call[0] === "sendMessage" &&
        call[1].reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === "menu:plans:pt",
    )![1];
    expect(offer.text).not.toContain("taxa fixa adicional");
    expect(offer.text).not.toContain("R$ 30,00");
    expect(offer.reply_markup.inline_keyboard).toHaveLength(1);
    expect(offer.reply_markup.inline_keyboard[0]).toEqual([
      expect.objectContaining({
        text: "🔓 Liberar acesso",
        callback_data: "menu:plans:pt",
        style: "primary",
      }),
      expect.objectContaining({
        text: "🔥 Prévia grátis 🔥",
        callback_data: "menu:preview:pt",
        style: "danger",
      }),
    ]);
    expect(offer.text).not.toContain("Você está no NEXUS BOT");

    vi.useFakeTimers();
    try {
      await handleUpdate({
        callback_query: {
          id: "preview",
          data: "menu:preview:pt",
          from: { id: 42 },
          message: { message_id: 10, chat: { id: 42 } },
        },
      });
      const album = mocks.send.mock.calls.find((call) => call[0] === "sendMediaGroup")![1];
      expect(album.media.map((m: any) => m.media)).toEqual(["F1", "F2"]);
      expect(mocks.send).toHaveBeenCalledWith(
        "sendMessage",
        expect.objectContaining({
          text: "🔓 Assinar",
          reply_markup: {
            inline_keyboard: [[{ text: "🔓 Assinar", callback_data: "menu:plans:pt" }]],
          },
        }),
      );
      await vi.advanceTimersByTimeAsync(10_000);
      expect(mocks.send).toHaveBeenCalledWith(
        "deleteMessage",
        expect.objectContaining({ chat_id: 42, message_id: 501 }),
      );
      expect(mocks.send).toHaveBeenCalledWith(
        "deleteMessage",
        expect.objectContaining({ chat_id: 42, message_id: 502 }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  describe("configured bot message media", () => {
    it("keeps follow-up text in plain text mode when it includes HTML-like characters", async () => {
      mocks.rows = {
        bot_message_media: [{ media_type: "photo", media_url: "owner/follow-up.jpg" }],
      };

      await sendConfiguredBotMessage(42, "follow_up_1", "A <oferta> & você", undefined, undefined);

      expect(mocks.send).toHaveBeenCalledWith(
        "sendPhoto",
        expect.objectContaining({
          photo: "https://files/owner/follow-up.jpg",
          caption: "A <oferta> & você",
        }),
      );
      expect(mocks.send.mock.calls[0]![1].parse_mode).toBeUndefined();
    });

    it("sends every configured start image, video, and audio in order", async () => {
      mocks.rows = {
        bot_message_media: [
          { id: "image", position: 0, media_type: "photo", media_url: "owner/start.jpg" },
          { id: "video", position: 1, media_type: "video", media_url: "owner/start.mp4" },
          { id: "audio", position: 2, media_type: "audio", media_url: "owner/start.mp3" },
        ],
      };

      await sendConfiguredBotMessage(
        42,
        "start",
        "Boas-vindas",
        { inline_keyboard: [[{ text: "Abrir prévia" }]] },
        "HTML",
      );

      expect(mocks.send.mock.calls.map(([method]) => method)).toEqual([
        "sendPhoto",
        "sendVideo",
        "sendAudio",
        "sendMessage",
      ]);
      expect(mocks.send.mock.calls[0]![1]).toEqual(
        expect.objectContaining({
          photo: "https://files/owner/start.jpg",
        }),
      );
      expect(mocks.send.mock.calls[0]![1].caption).toBeUndefined();
      expect(mocks.send.mock.calls[1]![1]).toEqual(
        expect.objectContaining({ video: "https://files/owner/start.mp4" }),
      );
      expect(mocks.send.mock.calls[2]![1]).toEqual(
        expect.objectContaining({ audio: "https://files/owner/start.mp3" }),
      );
      expect(mocks.send.mock.calls[3]![1]).toEqual(
        expect.objectContaining({
          text: "Boas-vindas",
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: [[{ text: "Abrir prévia" }]] },
        }),
      );
    });
  });

  it("schedules the first step of every funnel assigned to the bot", async () => {
    mocks.rows = {
      telegram_chats: [],
      spoilers: [],
      recovery_funnel_bots: [{ funnel_id: "funnel-a" }, { funnel_id: "funnel-b" }],
      recovery_funnel_steps: [
        { funnel_id: "funnel-a", position: 1, delay_minutes: 45 },
        { funnel_id: "funnel-b", position: 1, delay_minutes: 120 },
      ],
    };
    await handleUpdate(start);
    const queued = mocks.upsert.mock.calls.find((call) => Array.isArray(call[0]))?.[0];
    expect(queued).toHaveLength(2);
    expect(queued).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          funnel_id: "funnel-a",
          bot_id: "bot-a",
          tg_user_id: 42,
          step_position: 1,
        }),
        expect.objectContaining({
          funnel_id: "funnel-b",
          bot_id: "bot-a",
          tg_user_id: 42,
          step_position: 1,
        }),
      ]),
    );
    const first = queued.find((run: any) => run.funnel_id === "funnel-a");
    const second = queued.find((run: any) => run.funnel_id === "funnel-b");
    expect(new Date(first.next_at).getTime()).toBeGreaterThan(Date.now() + 44 * 60_000);
    expect(new Date(first.next_at).getTime()).toBeLessThan(Date.now() + 46 * 60_000);
    expect(new Date(second.next_at).getTime()).toBeGreaterThan(Date.now() + 119 * 60_000);
    expect(new Date(second.next_at).getTime()).toBeLessThan(Date.now() + 121 * 60_000);
  });

  it("records each /start click as a separate event for analytics", async () => {
    mocks.rows = { telegram_chats: [], spoilers: [] };
    await handleUpdate(start);
    expect(mocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        owner_id: "owner-1",
        bot_id: "bot-a",
        tg_user_id: 42,
        first_name: "Ana",
        username: "ana_teste",
      }),
    );
  });

  it("only offers plans assigned to this bot", async () => {
    mocks.rows = {
      telegram_chats: [{ chat_id: -100 }],
      gateways: [{ id: "pix-gateway", provider: "nxgate" }],
      plans: [
        {
          id: "p1",
          name: "Plano de outro bot",
          price_cents: 1990,
          all_bots: false,
          bot_ids: ["bot-b"],
        },
        {
          id: "p2",
          name: "Plano deste bot",
          price_cents: 2990,
          all_bots: false,
          bot_ids: ["bot-a"],
        },
      ],
    };
    mocks.rows["telegram_users"] = [{ locale: "pt", selected_currency: "BRL" }];
    await handleUpdate({
      callback_query: {
        id: "plans-callback",
        data: "currency:BRL",
        from: { id: 42 },
        message: { message_id: 2, chat: { id: 42 } },
      },
    });
    const offer = mocks.send.mock.calls.find((call) => call[0] === "sendMessage")?.[1];
    expect(offer.reply_markup.inline_keyboard).toHaveLength(1);
    expect(offer.reply_markup.inline_keyboard[0][0].callback_data).toBe("plan:p2:BRL:pt");
  });

  it("rejects a plan callback from another bot", async () => {
    mocks.rows = {
      telegram_chats: [{ chat_id: -100 }],
      telegram_users: [{ locale: "pt", selected_currency: "BRL" }],
      plans: [
        {
          id: "p1",
          name: "Plano de outro bot",
          price_cents: 1990,
          all_bots: false,
          bot_ids: ["bot-b"],
        },
      ],
    };
    await handleUpdate({
      callback_query: {
        id: "callback-1",
        data: "plan:p1",
        from: { id: 42 },
        message: { chat: { id: 42 } },
      },
    });

    expect(mocks.send).toHaveBeenCalledWith(
      "sendMessage",
      expect.objectContaining({ chat_id: 42, text: "Esse plano não está mais disponível." }),
    );
  });

  it("does not create a real charge or QR for configured test accounts", async () => {
    mocks.rows = {
      bot_test_accounts: [{ id: "test-account" }],
      telegram_chats: [{ chat_id: -100 }],
      telegram_users: [{ locale: "pt", selected_currency: "BRL" }],
      plans: [{ id: "p1", name: "Mensal", price_cents: 1990, all_bots: true }],
    };

    await handleUpdate({
      callback_query: {
        id: "test-callback",
        data: "plan:p1",
        from: { id: 42 },
        message: { chat: { id: 42 } },
      },
    });

    expect(mocks.createCharge).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledWith(
      "sendMessage",
      expect.objectContaining({
        chat_id: 42,
        text: "🧪 Conta de teste: nenhuma cobrança ou QR Code real será gerado.",
      }),
    );
  });

  it("does not record starts, leads or recovery jobs for test accounts", async () => {
    mocks.rows = {
      bot_test_accounts: [{ id: "test-account" }],
      telegram_chats: [],
      spoilers: [],
      recovery_funnel_bots: [{ funnel_id: "funnel-a" }],
      recovery_funnel_steps: [{ funnel_id: "funnel-a", position: 1, delay_minutes: 60 }],
    };

    await handleUpdate(start);

    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("keeps test-account language and currency in callbacks without persisting a lead", async () => {
    mocks.rows = {
      bot_test_accounts: [{ id: "test-account" }],
      gateways: [{ id: "pix-gateway", provider: "nxgate" }],
      telegram_chats: [{ chat_id: -100 }],
      plans: [{ id: "p1", name: "Mensal", price_cents: 1990 }],
      telegram_users: [],
    };

    await chooseLanguage("es");
    const offer = mocks.send.mock.calls.find(
      (call) =>
        call[0] === "sendMessage" &&
        call[1].reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === "menu:plans:es",
    )?.[1];
    expect(offer).toBeDefined();

    await handleUpdate({
      callback_query: {
        id: "test-choose-plans",
        data: "menu:plans:es",
        from: { id: 42 },
        message: { message_id: 10, chat: { id: 42 } },
      },
    });
    const currencyPrompt = mocks.send.mock.calls.find(
      (call) => call[0] === "sendMessage" && call[1].text === "💱 ¿Qué moneda usas?",
    )?.[1];
    expect(currencyPrompt.reply_markup.inline_keyboard[0][0].callback_data).toBe("currency:BRL:es");

    mocks.send.mockClear();
    await handleUpdate({
      callback_query: {
        id: "test-choose-currency",
        data: "currency:BRL:es",
        from: { id: 42 },
        message: { message_id: 11, chat: { id: 42 } },
      },
    });
    const catalog = mocks.send.mock.calls.find((call) => call[0] === "sendMessage")?.[1];
    expect(catalog.reply_markup.inline_keyboard[0][0].callback_data).toBe("plan:p1:BRL:es");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("supports five distinct plan-message templates", async () => {
    const templates = ["button_reveal", "classic", "catalog_grid", "featured", "compact"];
    const outputs: Record<string, any> = {};
    for (const template of templates) {
      mocks.botRow = { ...mocks.botRow, offer_template: template };
      mocks.rows = {
        telegram_chats: [{ chat_id: -100 }],
        spoilers: [],
        plans: [
          { id: "p1", name: "Mensal", price_cents: 1990, duration_days: 30 },
          { id: "p2", name: "Anual", price_cents: 9990, duration_days: 365 },
        ],
      };
      mocks.send.mockClear();
      await chooseLanguage("pt");
      outputs[template] = mocks.send.mock.calls.find((call) => call[0] === "sendMessage")?.[1];
    }

    expect(outputs["button_reveal"].reply_markup.inline_keyboard).toHaveLength(1);
    expect(outputs["classic"].reply_markup.inline_keyboard).toHaveLength(3);
    expect(outputs["classic"].reply_markup.inline_keyboard[0][0]).toMatchObject({
      text: "Mensal",
      callback_data: "featured:p1:pt",
    });
    expect(outputs["catalog_grid"].reply_markup.inline_keyboard).toHaveLength(2);
    expect(outputs["catalog_grid"].reply_markup.inline_keyboard[0]).toHaveLength(2);
    expect(outputs["catalog_grid"].reply_markup.inline_keyboard[0][0]).toMatchObject({
      text: "Mensal",
      callback_data: "featured:p1:pt",
    });
    expect(outputs["featured"].reply_markup.inline_keyboard[0][0].callback_data).toBe(
      "featured:p1:pt",
    );
    expect(outputs["featured"].reply_markup.inline_keyboard[1][0].callback_data).toBe(
      "menu:plans:pt",
    );
    for (const template of templates) {
      expect(outputs[template].reply_markup.inline_keyboard.flat()).toContainEqual(
        expect.objectContaining({ callback_data: "menu:preview:pt" }),
      );
    }
    expect(outputs["compact"].text).not.toMatch(/Mensal|R\$/);
    expect(outputs["compact"].reply_markup.inline_keyboard).toHaveLength(2);
    expect(outputs["compact"].reply_markup.inline_keyboard[0][0]).toMatchObject({
      text: "🔥 Aproveitar",
      callback_data: "menu:plans:pt",
      style: "danger",
    });
  });

  it("omits the free-preview button from every offer template when it is disabled", async () => {
    for (const template of ["button_reveal", "classic", "catalog_grid", "featured", "compact"]) {
      mocks.botRow = {
        ...mocks.botRow,
        offer_template: template,
        preview_button_enabled: false,
      };
      mocks.rows = {
        telegram_chats: [{ chat_id: -100 }],
        spoilers: [],
        plans: [{ id: "p1", name: "Mensal", price_cents: 1990, duration_days: 30 }],
      };
      mocks.send.mockClear();
      await chooseLanguage("pt");

      const welcome = mocks.send.mock.calls.find((call) => call[0] === "sendMessage")?.[1];
      expect(welcome.reply_markup.inline_keyboard.flat()).not.toContainEqual(
        expect.objectContaining({ callback_data: "menu:preview:pt" }),
      );
    }
  });

  it.each(["classic", "catalog_grid"])(
    "asks the customer to choose a currency from the %s offer",
    async (template) => {
      mocks.botRow = { ...mocks.botRow, offer_template: template };
      mocks.rows = {
        gateways: [{ id: "pix-gateway", provider: "nxgate" }],
        telegram_chats: [{ chat_id: -100 }],
        plans: [{ id: "p1", name: "Mensal", price_cents: 1990 }],
      };

      await chooseLanguage("pt");
      const offer = mocks.send.mock.calls.find(
        (call) =>
          call[0] === "sendMessage" &&
          call[1].reply_markup?.inline_keyboard
            ?.flat()
            .some((button: { callback_data?: string }) =>
              button.callback_data?.startsWith("featured:p1:"),
            ),
      )?.[1];
      expect(offer).toBeDefined();

      mocks.send.mockClear();
      await handleUpdate({
        callback_query: {
          id: `buy-${template}`,
          data: "featured:p1:pt",
          from: { id: 42 },
          message: { message_id: 2, chat: { id: 42 } },
        },
      });

      const currencyPrompt = mocks.send.mock.calls.find(
        (call) =>
          call[0] === "sendMessage" &&
          call[1].reply_markup?.inline_keyboard
            ?.flat()
            .some(
              (button: { callback_data?: string }) => button.callback_data === "currency:BRL:pt:p1",
            ),
      )?.[1];
      expect(currencyPrompt).toBeDefined();
    },
  );

  it("localizes the start message after the customer selects English", async () => {
    mocks.botRow = {
      ...mocks.botRow,
      offer_template: "compact",
      welcome_text_en: "Welcome to the club",
      cta_text_en: "Unlock your access",
    };
    mocks.rows = {
      telegram_chats: [{ chat_id: -100 }],
      plans: [{ id: "p1", name: "Mensal", price_cents: 1990 }],
    };

    await chooseLanguage("en");
    expect(mocks.send).not.toHaveBeenCalledWith("deleteMessage", expect.anything());

    const offer = mocks.send.mock.calls.find(
      (call) =>
        call[0] === "sendMessage" &&
        call[1].reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === "menu:plans:en",
    )?.[1];
    expect(offer.text).toContain("<b>Welcome to the club</b>");
    expect(offer.text).toContain("<b>Unlock your access</b>");
    expect(offer.text).not.toContain("Mensal");
    expect(offer.text).not.toContain("R$");
    expect(offer.reply_markup.inline_keyboard).toEqual([
      [
        expect.objectContaining({
          text: "🔥 Get it",
          callback_data: "menu:plans:en",
          style: "danger",
        }),
      ],
      [
        expect.objectContaining({
          text: "🔥 Free preview 🔥",
          callback_data: "menu:preview:en",
          style: "danger",
        }),
      ],
    ]);
  });

  it("sends the preview in the selected language without deleting the menu message", async () => {
    mocks.rows = {
      telegram_users: [{ locale: "pt", selected_currency: "BRL" }],
      spoilers: [
        {
          id: "preview-text",
          media_type: "text",
          caption: "Prévia",
          caption_es: "Vista previa",
          active: true,
        },
      ],
    };

    await handleUpdate({
      callback_query: {
        id: "preview-es",
        data: "menu:preview:es",
        from: { id: 42 },
        message: { message_id: 12, chat: { id: 42 } },
      },
    });

    expect(mocks.send).toHaveBeenCalledWith(
      "sendMessage",
      expect.objectContaining({ chat_id: 42, text: "Vista previa" }),
    );
    expect(mocks.send).not.toHaveBeenCalledWith("deleteMessage", expect.anything());
  });

  it("asks the configured currency and displays plan prices in that currency", async () => {
    mocks.rows = {
      gateways: [{ id: "lustify", provider: "lustify" }],
      telegram_chats: [{ chat_id: -100 }],
      plans: [
        {
          id: "p1",
          name: "Monthly",
          lustify_price_cents: 1299,
          lustify_price_eur_cents: 1599,
        },
      ],
      telegram_users: [{ locale: "en", selected_currency: null }],
    };
    await handleUpdate({
      callback_query: {
        id: "take-offer",
        data: "menu:plans:en",
        from: { id: 42 },
        message: { message_id: 10, chat: { id: 42 } },
      },
    });
    const currencyPrompt = mocks.send.mock.calls.find(
      (call) => call[0] === "sendMessage" && call[1].text === "💱 Which currency do you use?",
    )?.[1];
    expect(currencyPrompt.reply_markup.inline_keyboard).toContainEqual([
      expect.objectContaining({
        text: "🇺🇸 USD · US dollar",
        callback_data: "currency:USD:en",
      }),
    ]);
    expect(currencyPrompt.reply_markup.inline_keyboard.flat()).not.toContainEqual(
      expect.objectContaining({ text: expect.stringContaining("EUR") }),
    );

    mocks.send.mockClear();
    await handleUpdate({
      callback_query: {
        id: "choose-usd",
        data: "currency:USD:en",
        from: { id: 42 },
        message: { message_id: 11, chat: { id: 42 } },
      },
    });
    const catalog = mocks.send.mock.calls.find(
      (call) =>
        call[0] === "sendMessage" &&
        call[1].reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === "plan:p1:USD:en",
    )?.[1];
    expect(catalog.text).toContain("Choose your plan");
    expect(catalog.reply_markup.inline_keyboard[0][0].text).toMatch(/Monthly · \$12\.99/);
  });

  it("asks for currency on a featured offer and checks out the selected plan", async () => {
    mocks.botRow = {
      ...mocks.botRow,
      offer_template: "featured",
      featured_plan_id: "p2",
    };
    mocks.rows = {
      gateways: [{ id: "pix-gateway", provider: "nxgate" }],
      telegram_chats: [{ chat_id: -100 }],
      plans: [
        { id: "p1", name: "Monthly", price_cents: 1990, all_bots: true },
        { id: "p2", name: "Annual", price_cents: 9990, all_bots: true },
      ],
      telegram_users: [{ locale: "en", selected_currency: null }],
    };
    mocks.createCharge.mockResolvedValue({
      id: "tx-featured",
      amount_cents: 9990,
      pix_code: "PIX",
    });

    await handleUpdate({
      callback_query: {
        id: "featured-buy",
        data: "featured:p2:en",
        from: { id: 42 },
        message: { message_id: 1, chat: { id: 42 } },
      },
    });
    const currencyPrompt = mocks.send.mock.calls.find(
      (call) => call[0] === "sendMessage" && call[1].text === "💱 Which currency do you use?",
    )?.[1];
    expect(currencyPrompt.reply_markup.inline_keyboard[0][0].callback_data).toBe(
      "currency:BRL:en:p2",
    );

    await handleUpdate({
      callback_query: {
        id: "featured-currency",
        data: "currency:BRL:en:p2",
        from: { id: 42 },
        message: { message_id: 2, chat: { id: 42 } },
      },
    });

    expect(mocks.createCharge).toHaveBeenCalledWith(
      expect.objectContaining({ planId: "p2", amountCents: 9990 }),
    );
    expect(mocks.createCharge).not.toHaveBeenCalledWith(expect.objectContaining({ planId: "p1" }));
  });

  it("ignores a previously selected EUR currency and offers only supported currencies", async () => {
    mocks.rows = {
      gateways: [
        {
          id: "lustify-gateway",
          provider: "lustify",
          config: { eur_enabled: "true" },
        },
      ],
      telegram_chats: [{ chat_id: -100 }],
      plans: [
        {
          id: "p1",
          name: "Monthly",
          price_cents: 2000,
          lustify_price_cents: 1300,
          lustify_price_eur_cents: 1300,
          all_bots: true,
        },
      ],
      telegram_users: [{ locale: "en", selected_currency: "EUR" }],
    };

    await handleUpdate({
      callback_query: {
        id: "choose-eur-plan",
        data: "plan:p1",
        from: { id: 42 },
        message: { message_id: 30, chat: { id: 42 } },
      },
    });
    expect(mocks.createLustifyCheckout).not.toHaveBeenCalled();
    const currencyPrompt = mocks.send.mock.calls.find(
      (call) => call[0] === "sendMessage" && call[1].text === "💱 Which currency do you use?",
    )?.[1];
    expect(currencyPrompt.reply_markup.inline_keyboard.flat()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          text: "🇺🇸 USD · US dollar",
          callback_data: "currency:USD:en",
        }),
      ]),
    );
    expect(currencyPrompt.reply_markup.inline_keyboard.flat()).not.toContainEqual(
      expect.objectContaining({ text: expect.stringContaining("EUR") }),
    );
  });

  it("uses Fanvue prices and checkout when USD sales are enabled", async () => {
    mocks.fanvueSalesEnabled.mockResolvedValue(true);
    mocks.rows = {
      telegram_chats: [{ chat_id: -100 }],
      plans: [
        {
          id: "p1",
          name: "Monthly",
          price_cents: 2000,
          fanvue_price_cents: 900,
          all_bots: true,
        },
      ],
      telegram_users: [{ locale: "en", selected_currency: "USD" }],
    };
    mocks.createFanvueCharge.mockResolvedValue({
      id: "tx-fanvue",
      checkout_url: "https://checkout.example/fanvue",
      payment_currency: "USD",
      provider_amount_minor: 900,
    });

    await handleUpdate({
      callback_query: {
        id: "choose-usd-plan",
        data: "plan:p1",
        from: { id: 42 },
        message: { message_id: 40, chat: { id: 42 } },
      },
    });

    expect(mocks.createFanvueCharge).toHaveBeenCalledWith(
      expect.objectContaining({
        amountCents: 2000,
        plan: expect.objectContaining({ fanvue_price_cents: 900 }),
      }),
    );
    expect(mocks.send).toHaveBeenCalledWith(
      "sendMessage",
      expect.objectContaining({
        reply_markup: expect.objectContaining({
          inline_keyboard: expect.arrayContaining([
            [expect.objectContaining({ url: "https://checkout.example/fanvue" })],
          ]),
        }),
      }),
    );
  });

  it("adds an accepted upsell to the same Pix charge and saves its delivery content", async () => {
    const upsell = {
      id: "upsell-1",
      name: "Pack extra",
      price_cents: 500,
      content: "https://example.com/pack",
    };
    mocks.rows = {
      gateways: [{ id: "pix-gateway", provider: "nxgate" }],
      telegram_chats: [{ chat_id: -100 }],
      plans: [{ id: "p1", name: "Monthly", price_cents: 1990, all_bots: true }],
      bot_upsells: [upsell],
      telegram_users: [{ locale: "en", selected_currency: "BRL" }],
    };
    mocks.createCharge.mockResolvedValue({
      id: "tx-upsell",
      amount_cents: 2490,
      pix_code: "PIX-CODE",
    });

    await handleUpdate({
      callback_query: {
        id: "pick-plan",
        data: "plan:p1",
        from: { id: 42 },
        message: { message_id: 20, chat: { id: 42 } },
      },
    });
    const upsellOffer = mocks.send.mock.calls.find(
      (call) => call[0] === "sendMessage" && call[1].text?.includes("Pack extra"),
    )?.[1];
    expect(upsellOffer.text).toContain("R$");
    const acceptedToken =
      upsellOffer.reply_markup.inline_keyboard[0][0].callback_data.split(":")[2];

    mocks.rows["telegram_users"] = [
      {
        locale: "en",
        selected_currency: "BRL",
        pending_checkout_token: acceptedToken,
        pending_plan_id: "p1",
        pending_currency: "BRL",
        pending_upsell_id: "upsell-1",
      },
    ];
    await handleUpdate({
      callback_query: {
        id: "accept-upsell",
        data: `upsell:yes:${acceptedToken}`,
        from: { id: 42 },
        message: { message_id: 21, chat: { id: 42 } },
      },
    });

    expect(mocks.createCharge).toHaveBeenCalledWith(
      expect.objectContaining({
        amountCents: 2490,
        upsell: expect.objectContaining({
          id: "upsell-1",
          priceCents: 500,
          currency: "BRL",
          name: "Pack extra",
          content: "https://example.com/pack",
        }),
      }),
    );
  });

  it("shows bold start instructions and applies the configured offer-button color", async () => {
    mocks.botRow = {
      ...mocks.botRow,
      start_help_text: "Toque abaixo para começar",
      offer_button_style: "danger",
    };
    mocks.rows = {
      telegram_chats: [{ chat_id: -100 }],
      plans: [{ id: "p1", name: "Mensal", price_cents: 1990, duration_days: 30 }],
    };

    await chooseLanguage("pt");

    const offer = mocks.send.mock.calls.find((call) => call[0] === "sendMessage")?.[1];
    expect(offer.text).toContain("<b>Toque abaixo para começar</b>");
    expect(offer.text).not.toContain("taxa fixa adicional");
    expect(offer.reply_markup.inline_keyboard[0][0]).toMatchObject({
      style: "danger",
      callback_data: "menu:plans:pt",
    });
    expect(offer.reply_markup.inline_keyboard[0][1].text).toBe("🔥 Prévia grátis 🔥");
  });

  it("discloses the separate R$30 tax before plan purchase without adding it to the plan Pix", async () => {
    mocks.rows = {
      owner_tax_bots: [{ active: true, apply_to_all_bots: true }],
      gateways: [{ id: "pix-gateway", provider: "nxgate" }],
      telegram_chats: [{ chat_id: -100 }],
      telegram_users: [{ locale: "pt", selected_currency: "BRL" }],
      plans: [{ id: "p1", name: "Mensal", price_cents: 1990, all_bots: true }],
    };
    mocks.createCharge.mockResolvedValue({
      id: "tx-1",
      amount_cents: 1990,
      tax_fee_applicable: true,
      pix_code: "PIX-CODE",
    });

    await handleUpdate({
      callback_query: {
        id: "purchase-callback",
        data: "plan:p1",
        from: { id: 42 },
        message: { chat: { id: 42 } },
      },
    });

    expect(mocks.createCharge).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 1990, taxFeeApplicable: true }),
    );
    const pixMessage = mocks.send.mock.calls.find(
      (call) =>
        call[0] === "sendMessage" &&
        typeof call[1].text === "string" &&
        call[1].text.includes("Finalize seu pagamento"),
    )?.[1];
    expect(pixMessage.text).toMatch(/19,90/);
    expect(pixMessage.text).not.toContain("30,00");
  });

  it("creates an OmegaPay PIX without asking the buyer for personal details", async () => {
    mocks.rows = {
      gateways: [{ id: "omega-gateway", provider: "omegapay" }],
      telegram_chats: [{ chat_id: -100 }],
      plans: [{ id: "p1", name: "Mensal", price_cents: 1990, all_bots: true }],
      telegram_users: [{ locale: "pt", selected_currency: "BRL" }],
    };
    mocks.createCharge.mockResolvedValue({
      id: "tx-omega",
      amount_cents: 1990,
      pix_code: "PIX-CODE",
    });

    await handleUpdate({
      callback_query: {
        id: "omega-plan",
        data: "plan:p1",
        from: { id: 42 },
        message: { chat: { id: 42 } },
      },
    });

    expect(mocks.createCharge).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "sale",
        ownerId: "owner-1",
        amountCents: 1990,
        tgUserId: 42,
        botId: "bot-a",
      }),
    );
    const chargeInput = mocks.createCharge.mock.calls[0]?.[0];
    expect(chargeInput).not.toHaveProperty("payerDocument");
    expect(chargeInput).not.toHaveProperty("payerPhone");
  });

  it.each([
    ["omegapay", "omegapay-gateway"],
    ["onixpayments", "onixpayments-gateway"],
    ["omegapay", null],
  ] as const)(
    "requests and forwards real %s buyer details without persisting them",
    async (provider, forceGatewayId) => {
      const gatewayId = `${provider}-gateway`;
      mocks.rows = {
        gateways: [{ id: gatewayId, provider }],
        telegram_chats: [{ chat_id: -100 }],
        plans: [{ id: "p1", name: "Mensal", price_cents: 1990, all_bots: true }],
        telegram_users: [{ locale: "pt", selected_currency: "BRL" }],
      };
      mocks.pixBuyerDataRequirement.mockResolvedValue({ forceGatewayId });
      mocks.createCharge.mockResolvedValue({
        id: "tx-provider",
        amount_cents: 1990,
        pix_code: "PIX-CODE",
      });

      await handleUpdate({
        callback_query: {
          id: `${provider}-plan`,
          data: "plan:p1",
          from: { id: 42 },
          message: { chat: { id: 42 } },
        },
      });

      expect(mocks.createCharge).not.toHaveBeenCalled();
      expect(mocks.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          pending_plan_id: "p1",
          pending_currency: "BRL",
          pending_pix_gateway_id: forceGatewayId,
          awaiting_pix_customer_data: true,
        }),
        { onConflict: "bot_id,tg_user_id" },
      );

      mocks.rows["telegram_users"] = [
        {
          locale: "pt",
          awaiting_pix_customer_data: true,
          pending_plan_id: "p1",
          pending_currency: "BRL",
          pending_pix_gateway_id: forceGatewayId,
          pending_pix_upsell_selected: false,
        },
      ];
      await handleUpdate({
        message: {
          message_id: 55,
          chat: { id: 42, type: "private" },
          from: { id: 42 },
          text: "529.982.247-25; (11) 98765-4321",
        },
      });

      const expectedCharge = {
        payerDocument: "52998224725",
        payerPhone: "11987654321",
        ...(forceGatewayId ? { forceGatewayId } : {}),
      };
      expect(mocks.createCharge).toHaveBeenCalledWith(expect.objectContaining(expectedCharge));
      for (const [values] of mocks.upsert.mock.calls) {
        expect(values).not.toHaveProperty("payerDocument");
        expect(values).not.toHaveProperty("payerPhone");
      }
    },
  );

  it("queues every assigned funnel even if sending the /start message fails", async () => {
    mocks.rows = {
      telegram_chats: [],
      spoilers: [],
      recovery_funnel_bots: [{ funnel_id: "funnel-a" }],
      recovery_funnel_steps: [{ funnel_id: "funnel-a", position: 1, delay_minutes: 60 }],
    };
    mocks.send.mockRejectedValueOnce(new Error("Telegram indisponível"));

    await expect(handleUpdate(start)).rejects.toThrow("Telegram indisponível");

    expect(mocks.upsert).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          funnel_id: "funnel-a",
          bot_id: "bot-a",
          tg_user_id: 42,
          step_position: 1,
        }),
      ],
      { onConflict: "funnel_id,bot_id,tg_user_id" },
    );
  });

  it("uses the chosen featured plan, editable button text, and configured start media", async () => {
    mocks.botRow = {
      ...mocks.botRow,
      offer_template: "featured",
      featured_plan_id: "p2",
      featured_button_text: "Quero esse plano",
    };
    mocks.rows = {
      telegram_chats: [{ chat_id: -100 }],
      spoilers: [],
      bot_message_media: [{ media_type: "audio", media_url: "owner/audio.mp3" }],
      plans: [
        {
          id: "p1",
          name: "Mensal",
          price_cents: 1990,
          chat_id: -100,
          duration_days: 30,
          button_style: "primary",
        },
        {
          id: "p2",
          name: "Anual",
          price_cents: 9990,
          chat_id: -100,
          duration_days: 365,
          button_style: "danger",
        },
      ],
    };

    await chooseLanguage("pt");

    const calls = mocks.send.mock.calls;
    const audioIndex = calls.findIndex(([method]) => method === "sendAudio");
    const offerIndex = calls.findIndex(
      ([method, payload]) => method === "sendMessage" && String(payload.text).includes("Anual"),
    );
    expect(audioIndex).toBeGreaterThan(-1);
    expect(offerIndex).toBeGreaterThan(audioIndex);
    expect(calls[audioIndex]![1]).toEqual(
      expect.objectContaining({ audio: "https://files/owner/audio.mp3" }),
    );
    expect(calls[offerIndex]![1]).toEqual(
      expect.objectContaining({
        text: expect.stringContaining("Anual"),
        reply_markup: {
          inline_keyboard: [
            [{ text: "Quero esse plano", callback_data: "featured:p2:pt", style: "danger" }],
            [{ text: "🔓 Liberar acesso", callback_data: "menu:plans:pt", style: "primary" }],
            [{ text: "🔥 Prévia grátis 🔥", callback_data: "menu:preview:pt", style: "danger" }],
          ],
        },
      }),
    );
  });
});
