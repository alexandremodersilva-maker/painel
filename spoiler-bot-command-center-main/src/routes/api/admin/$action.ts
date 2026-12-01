import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/admin/$action")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const {
          hasAdminSession,
          getAdminAccount,
          getDailyMetrics,
          listAdminAccounts,
          listAdminSales,
        } = await import("@/lib/backend/marketing-dashboard.server");
        if (!hasAdminSession(request)) {
          return Response.json({ error: "Não autorizado." }, { status: 401 });
        }

        try {
          if (params.action === "sales") {
            const accountId = new URL(request.url).searchParams.get("accountId") ?? undefined;
            return Response.json(await listAdminSales(accountId), {
              headers: { "Cache-Control": "no-store" },
            });
          }
          if (params.action === "accounts") {
            const accountId = new URL(request.url).searchParams.get("id");
            if (accountId) {
              const account = await getAdminAccount(accountId);
              if (!account) {
                return Response.json({ error: "Conta não encontrada." }, { status: 404 });
              }
              return Response.json(account, { headers: { "Cache-Control": "no-store" } });
            }
            return Response.json(await listAdminAccounts(), {
              headers: { "Cache-Control": "no-store" },
            });
          }
          if (params.action === "daily") {
            const searchParams = new URL(request.url).searchParams;
            const day = searchParams.get("day") ?? "";
            const accountId = searchParams.get("accountId") ?? "";
            return Response.json(await getDailyMetrics(day, accountId), {
              headers: { "Cache-Control": "no-store" },
            });
          }
          return Response.json({ error: "Rota não encontrada." }, { status: 404 });
        } catch (error) {
          if (error instanceof Error && error.name === "ZodError") {
            return Response.json({ error: "Identificador de conta inválido." }, { status: 400 });
          }
          console.error("Could not load marketing admin data", error);
          return Response.json({ error: "Não foi possível carregar os dados." }, { status: 500 });
        }
      },
      POST: async ({ request, params }) => {
        if (!["session", "sales", "daily"].includes(params.action)) {
          return Response.json({ error: "Rota não encontrada." }, { status: 404 });
        }
        if (params.action === "session") {
          const {
            createAdminSessionCookie,
            clearAccountSessionCookie,
            isSameOriginMutation,
            isAdminLoginBlocked,
            recordAdminLoginFailure,
            clearAdminLoginFailures,
          } = await import("@/lib/backend/marketing-dashboard.server");
          if (!isSameOriginMutation(request)) {
            return Response.json({ error: "Origem da solicitação inválida." }, { status: 403 });
          }
          if (isAdminLoginBlocked(request)) {
            return Response.json(
              { error: "Muitas tentativas. Tente novamente em 15 minutos." },
              { status: 429, headers: { "Retry-After": "900" } },
            );
          }
          try {
            const input = (await request.json()) as { username?: unknown; password?: unknown };
            const username = typeof input.username === "string" ? input.username : "";
            const password = typeof input.password === "string" ? input.password : "";
            const cookie = createAdminSessionCookie(password, username, request);
            if (!cookie) {
              recordAdminLoginFailure(request);
              return Response.json({ error: "Usuário ou senha incorretos." }, { status: 401 });
            }
            clearAdminLoginFailures(request);
            const headers = new Headers({ "Cache-Control": "no-store" });
            headers.append("Set-Cookie", cookie);
            headers.append("Set-Cookie", clearAccountSessionCookie(request));
            return Response.json({ ok: true }, { headers });
          } catch (error) {
            console.error("Admin login could not be completed", error);
            return Response.json(
              { error: "Login indisponível. Verifique a configuração do servidor." },
              { status: 503 },
            );
          }
        }

        const { hasAdminSession, isSameOriginMutation, addSale, saveDailyMetrics } =
          await import("@/lib/backend/marketing-dashboard.server");
        if (!hasAdminSession(request)) {
          return Response.json({ error: "Não autorizado." }, { status: 401 });
        }
        if (!isSameOriginMutation(request)) {
          return Response.json({ error: "Origem da solicitação inválida." }, { status: 403 });
        }

        try {
          const input: unknown = await request.json();
          if (params.action === "sales")
            return Response.json(await addSale(input), {
              status: 201,
              headers: { "Cache-Control": "no-store" },
            });
          if (params.action === "daily") return Response.json(await saveDailyMetrics(input));
          return Response.json({ error: "Rota não encontrada." }, { status: 404 });
        } catch (error) {
          if (error instanceof Error && error.name === "ZodError") {
            return Response.json({ error: "Revise os campos informados." }, { status: 400 });
          }
          if (error instanceof Error && error.name === "AccountNotFoundError") {
            return Response.json({ error: error.message }, { status: 404 });
          }
          console.error("Could not save marketing admin data", error);
          return Response.json({ error: "Não foi possível salvar os dados." }, { status: 500 });
        }
      },
      PATCH: async ({ request, params }) => {
        if (params.action !== "sales" && params.action !== "accounts") {
          return Response.json({ error: "Rota não encontrada." }, { status: 404 });
        }
        const { hasAdminSession, isSameOriginMutation, updateSale, updateAdminAccount } =
          await import("@/lib/backend/marketing-dashboard.server");
        if (!hasAdminSession(request)) {
          return Response.json({ error: "Não autorizado." }, { status: 401 });
        }
        if (!isSameOriginMutation(request)) {
          return Response.json({ error: "Origem da solicitação inválida." }, { status: 403 });
        }

        try {
          if (params.action === "accounts") {
            return Response.json(await updateAdminAccount(await request.json()), {
              headers: { "Cache-Control": "no-store" },
            });
          }
          return Response.json(await updateSale(await request.json()));
        } catch (error) {
          if (error instanceof Error && error.name === "ZodError") {
            return Response.json(
              {
                error:
                  params.action === "accounts"
                    ? "Solicitação de conta inválida."
                    : "Venda inválida.",
              },
              { status: 400 },
            );
          }
          if (error instanceof Error && error.name === "AccountNotFoundError") {
            return Response.json({ error: error.message }, { status: 404 });
          }
          if (error instanceof Error && error.name === "AccountConflictError") {
            return Response.json({ error: error.message }, { status: 409 });
          }
          console.error("Could not update marketing sale", error);
          return Response.json(
            {
              error:
                params.action === "accounts"
                  ? "Não foi possível atualizar a conta."
                  : "Não foi possível atualizar a venda.",
            },
            { status: 500 },
          );
        }
      },
      DELETE: async ({ request, params }) => {
        const {
          hasAdminSession,
          isSameOriginMutation,
          clearAdminSessionCookie,
          deleteAdminAccount,
          deleteSale,
        } = await import("@/lib/backend/marketing-dashboard.server");
        if (!hasAdminSession(request)) {
          if (params.action === "session") {
            return Response.json(
              { ok: true },
              { headers: { "Set-Cookie": clearAdminSessionCookie(request) } },
            );
          }
          return Response.json({ error: "Não autorizado." }, { status: 401 });
        }
        if (!isSameOriginMutation(request)) {
          return Response.json({ error: "Origem da solicitação inválida." }, { status: 403 });
        }
        if (params.action === "session") {
          return Response.json(
            { ok: true },
            { headers: { "Set-Cookie": clearAdminSessionCookie(request) } },
          );
        }
        if (params.action !== "sales" && params.action !== "accounts") {
          return Response.json({ error: "Rota não encontrada." }, { status: 404 });
        }

        try {
          if (params.action === "accounts") {
            await deleteAdminAccount(await request.json());
            return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
          }
          await deleteSale(await request.json());
          return Response.json({ ok: true });
        } catch (error) {
          if (error instanceof Error && error.name === "ZodError") {
            return Response.json(
              { error: params.action === "accounts" ? "Conta inválida." : "Venda inválida." },
              { status: 400 },
            );
          }
          if (error instanceof Error && error.name === "AccountNotFoundError") {
            return Response.json({ error: error.message }, { status: 404 });
          }
          console.error(`Could not delete marketing ${params.action}`, error);
          return Response.json(
            {
              error:
                params.action === "accounts"
                  ? "Não foi possível excluir a conta."
                  : "Não foi possível remover a venda.",
            },
            { status: 500 },
          );
        }
      },
    },
  },
});
