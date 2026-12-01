import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/dashboard")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const days = new URL(request.url).searchParams.get("days") ?? "30";
        if (days !== "7" && days !== "30" && days !== "90") {
          return Response.json({ error: "Período inválido." }, { status: 400 });
        }

        try {
          const { getApprovedAccountSession, getPublicDashboard } =
            await import("@/lib/backend/marketing-dashboard.server");
          const account = await getApprovedAccountSession(request);
          if (!account) {
            return Response.json(
              { error: "A conta ainda não tem acesso ao painel." },
              { status: 401 },
            );
          }
          return Response.json(
            await getPublicDashboard(
              Number(days) as 7 | 30 | 90,
              account.isAdmin ? undefined : account.id,
            ),
            { headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          console.error("Could not load marketing dashboard", error);
          return Response.json(
            { error: "Não foi possível carregar os dados do painel." },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
