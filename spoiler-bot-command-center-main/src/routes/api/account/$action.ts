import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/account/$action")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        if (params.action !== "session") {
          return Response.json({ error: "Rota não encontrada." }, { status: 404 });
        }

        try {
          const { getApprovedAccountSession } =
            await import("@/lib/backend/marketing-dashboard.server");
          const account = await getApprovedAccountSession(request);
          if (!account) {
            return Response.json(
              { status: "signedOut" },
              { status: 401, headers: { "Cache-Control": "no-store" } },
            );
          }
          return Response.json(
            { status: "approved", name: account.name, isAdmin: account.isAdmin },
            { headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          console.error("Could not check marketing account session", error);
          return Response.json(
            { error: "Não foi possível verificar o acesso." },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
      POST: async ({ request, params }) => {
        if (params.action !== "session" && params.action !== "register") {
          return Response.json({ error: "Rota não encontrada." }, { status: 404 });
        }
        const { isSameOriginMutation } = await import("@/lib/backend/marketing-dashboard.server");
        if (!isSameOriginMutation(request)) {
          return Response.json({ error: "Origem da solicitação inválida." }, { status: 403 });
        }

        if (params.action === "register") {
          try {
            const { registerAccount } = await import("@/lib/backend/marketing-dashboard.server");
            const result = await registerAccount(await request.json());
            return Response.json(result, {
              status: 201,
              headers: { "Cache-Control": "no-store" },
            });
          } catch (error) {
            if (error instanceof Error && error.name === "ZodError") {
              return Response.json(
                { error: "Confira nome, e-mail e senha (mínimo 8 caracteres)." },
                { status: 400 },
              );
            }
            if (error instanceof Error && error.name === "AccountConflictError") {
              return Response.json({ error: error.message }, { status: 409 });
            }
            console.error("Could not register marketing account", error);
            return Response.json({ error: "Não foi possível enviar o cadastro." }, { status: 503 });
          }
        }

        const {
          loginAccount,
          clearAdminSessionCookie,
          isAccountLoginBlocked,
          recordAccountLoginFailure,
          clearAccountLoginFailures,
        } = await import("@/lib/backend/marketing-dashboard.server");
        if (isAccountLoginBlocked(request)) {
          return Response.json(
            { error: "Muitas tentativas. Tente novamente em 15 minutos." },
            { status: 429, headers: { "Retry-After": "900" } },
          );
        }

        try {
          const result = await loginAccount(await request.json(), request);
          if (result.status === "invalid") {
            recordAccountLoginFailure(request);
            return Response.json({ error: "E-mail ou senha incorretos." }, { status: 401 });
          }
          if (result.status === "pending") {
            return Response.json(
              { status: "pending", error: "Seu cadastro está aguardando aprovação do admin." },
              { status: 403 },
            );
          }
          if (result.status === "rejected") {
            return Response.json(
              { status: "rejected", error: "Este cadastro não foi aprovado." },
              { status: 403 },
            );
          }
          clearAccountLoginFailures(request);
          const headers = new Headers({ "Cache-Control": "no-store" });
          headers.append("Set-Cookie", result.cookie);
          headers.append("Set-Cookie", clearAdminSessionCookie(request));
          return Response.json(
            { status: "approved", name: result.account.name, isAdmin: false },
            { headers },
          );
        } catch (error) {
          if (error instanceof Error && error.name === "ZodError") {
            return Response.json({ error: "E-mail ou senha inválidos." }, { status: 400 });
          }
          console.error("Could not sign in marketing account", error);
          return Response.json({ error: "Não foi possível entrar na conta." }, { status: 503 });
        }
      },
      DELETE: async ({ request, params }) => {
        if (params.action !== "session") {
          return Response.json({ error: "Rota não encontrada." }, { status: 404 });
        }
        const { clearAccountSessionCookie, clearAdminSessionCookie, isSameOriginMutation } =
          await import("@/lib/backend/marketing-dashboard.server");
        if (!isSameOriginMutation(request)) {
          return Response.json({ error: "Origem da solicitação inválida." }, { status: 403 });
        }
        const headers = new Headers({ "Cache-Control": "no-store" });
        headers.append("Set-Cookie", clearAccountSessionCookie(request));
        headers.append("Set-Cookie", clearAdminSessionCookie(request));
        return Response.json({ ok: true }, { headers });
      },
    },
  },
});
