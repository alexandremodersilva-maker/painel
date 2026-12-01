export type SaleRegion = "br" | "international";
export type SaleStatus = "approved" | "pending";

export type DashboardSale = {
  account_id: string | null;
  id: string;
  gateway: string;
  customer_name: string | null;
  amount_cents: number;
  region: SaleRegion;
  source: string;
  status: SaleStatus;
  created_at: string;
};

export type DailyMetrics = {
  account_id: string | null;
  day: string;
  investment_cents: number;
};

export type AdminAccount = {
  id: string;
  name: string;
  email: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
};

export type DashboardData = {
  metrics: {
    pixGenerated: number;
    pixUnpaid: number;
    pendingAmountCents: number;
    confirmedPayments: number;
    investmentCents: number;
    revenueCents: number;
    profitCents: number;
    pixConversion: number;
    brConversion: number;
    internationalConversion: number;
  };
  chart: Array<{
    day: string;
    pixGenerated: number;
    confirmedPayments: number;
    revenueCents: number;
  }>;
  sources: Array<{ name: string; payments: number; revenueCents: number }>;
  recentSales: DashboardSale[];
};
