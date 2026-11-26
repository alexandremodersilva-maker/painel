import { describe, expect, it } from "vitest";
import { parsePixBuyerIdentity } from "@/lib/pix-buyer-identity";

describe("parsePixBuyerIdentity", () => {
  it("normalizes a valid CPF and phone number", () => {
    expect(parsePixBuyerIdentity("529.982.247-25; (11) 98765-4321")).toEqual({
      payerDocument: "52998224725",
      payerPhone: "11987654321",
    });
  });

  it("accepts a valid CNPJ and removes a Brazilian country prefix", () => {
    expect(parsePixBuyerIdentity("11.222.333/0001-81; +55 (11) 2345-6789")).toEqual({
      payerDocument: "11222333000181",
      payerPhone: "1123456789",
    });
  });

  it("rejects invalid documents, phone numbers, and ambiguous input", () => {
    expect(parsePixBuyerIdentity("111.111.111-11; 11987654321")).toBeNull();
    expect(parsePixBuyerIdentity("529.982.247-25; 12345")).toBeNull();
    expect(parsePixBuyerIdentity("529.982.247-25 11987654321")).toBeNull();
  });
});
