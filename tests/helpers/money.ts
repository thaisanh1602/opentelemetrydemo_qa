export interface Money {
  currencyCode: string;
  units: number;
  nanos: number;
}

export const toCents = ({ units, nanos }: Money) => Math.round(Number(units) * 100 + nanos / 1e7);

/** Định dạng giống giao diện, ví dụ 20995 -> "$ 209.95". */
export const formatUsd = (cents: number) => `$ ${(cents / 100).toFixed(2)}`;

const SYMBOLS: Record<string, string> = { USD: '$', EUR: '€' };

/** Định dạng một giá trị từ API giống giao diện, ví dụ "€ 185.71". */
export const formatMoney = ({ currencyCode, units, nanos }: Money) =>
  `${SYMBOLS[currencyCode]} ${(Number(units) + nanos / 1e9).toFixed(2)}`;
