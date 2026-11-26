// Add new providers here: implement GatewayAdapter and describe it in src/lib/providers-meta.ts.
import type { GatewayAdapter } from "./types";
import { lustify } from "./lustify";
import { nexuspag } from "./nexuspag";
import { nxgate } from "./nxgate";
import { omegapay, onixpayments } from "./producer-pix";
import { smokepay } from "./smokepay";
import { tichupay } from "./tichupay";

const adapters: Record<string, GatewayAdapter> = {
  nxgate,
  nexuspag,
  omegapay,
  onixpayments,
  smokepay,
  tichupay,
  lustify,
};

export const getAdapter = (id: string) => adapters[id];
