export type PixBuyerIdentity = {
  payerDocument: string;
  payerPhone: string;
};

function isValidCpf(document: string) {
  if (!/^\d{11}$/.test(document) || /^(\d)\1+$/.test(document)) return false;
  const checkDigit = (length: number) => {
    const sum = [...document.slice(0, length)].reduce(
      (total, digit, index) => total + Number(digit) * (length + 1 - index),
      0,
    );
    const remainder = (sum * 10) % 11;
    return (remainder === 10 ? 0 : remainder) === Number(document[length]);
  };
  return checkDigit(9) && checkDigit(10);
}

function isValidCnpj(document: string) {
  if (!/^\d{14}$/.test(document) || /^(\d)\1+$/.test(document)) return false;
  const checkDigit = (length: number) => {
    const weights =
      length === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = [...document.slice(0, length)].reduce(
      (total, digit, index) => total + Number(digit) * weights[index]!,
      0,
    );
    const remainder = sum % 11;
    return (remainder < 2 ? 0 : 11 - remainder) === Number(document[length]);
  };
  return checkDigit(12) && checkDigit(13);
}

export function parsePixBuyerIdentity(value: string): PixBuyerIdentity | null {
  const parts = value.split(";");
  if (parts.length !== 2) return null;

  const payerDocument = parts[0]!.replace(/\D/g, "");
  let payerPhone = parts[1]!.replace(/\D/g, "");
  if ((payerPhone.length === 12 || payerPhone.length === 13) && payerPhone.startsWith("55"))
    payerPhone = payerPhone.slice(2);

  if (
    !(isValidCpf(payerDocument) || isValidCnpj(payerDocument)) ||
    !/^(\d{10}|\d{11})$/.test(payerPhone)
  )
    return null;

  return { payerDocument, payerPhone };
}
