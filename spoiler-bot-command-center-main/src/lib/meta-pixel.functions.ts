import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const pixelIdSchema = z
  .string()
  .trim()
  .regex(/^\d{5,20}$/, "Informe um ID de Pixel numérico válido.");

export const getMetaPixelDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { getMetaPixelDashboard } = await import("@/lib/backend/meta-pixel.server");
    return getMetaPixelDashboard(context.userId);
  });

export const saveMetaPixelSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        pixelId: pixelIdSchema,
        accessToken: z.string().trim().max(4096).optional(),
        clearAccessToken: z.boolean().default(false),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { saveMetaPixelSettings } = await import("@/lib/backend/meta-pixel.server");
    return saveMetaPixelSettings({
      ownerId: context.userId,
      pixelId: data.pixelId,
      clearAccessToken: data.clearAccessToken,
      ...(data.accessToken !== undefined ? { accessToken: data.accessToken } : {}),
    });
  });

export const disconnectMetaPixel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { disconnectMetaPixel } = await import("@/lib/backend/meta-pixel.server");
    await disconnectMetaPixel(context.userId);
    return { disconnected: true };
  });

export const testMetaPixelConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        testEventCode: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9_-]{1,64}$/, "Informe o código de teste do Events Manager."),
      })
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { sendMetaPixelTest } = await import("@/lib/backend/meta-pixel.server");
    return sendMetaPixelTest(context.userId, data.testEventCode);
  });
