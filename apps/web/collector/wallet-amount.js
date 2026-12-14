export const SOL = 'So11111111111111111111111111111111111111112';
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const isMint = (mint) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint ?? '');

const U64_MAX = (1n << 64n) - 1n;
const validDecimals = (decimals) => Number.isInteger(decimals) && decimals >= 0 && decimals <= 255;

export function toRawAmount(text, decimals, { allowZero = false } = {}) {
  if (!validDecimals(decimals)) throw new RangeError('Token precision unavailable. Refresh wallet balances.');
  const value = String(text).trim().replace(',', '.');
  if (allowZero && !value) return '0';
  if (value.length > 280 || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) {
    throw new RangeError('Enter an amount using digits and a decimal separator.');
  }
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > decimals) throw new RangeError(`Use no more than ${decimals} decimal places.`);
  const raw = BigInt(`${whole || '0'}${fraction.padEnd(decimals, '0')}`);
  if (raw > U64_MAX) throw new RangeError('Amount exceeds the token limit.');
  if (!allowZero && raw === 0n) throw new RangeError('Enter an amount greater than zero.');
  return String(raw);
}

export function fromRawAmount(raw, decimals) {
  if (!validDecimals(decimals) || !/^\d+$/.test(raw ?? '')) return null;
  const digits = String(raw).padStart(decimals + 1, '0');
  if (decimals === 0) return digits;
  const fraction = digits.slice(-decimals).replace(/0+$/, '');
  const whole = digits.slice(0, -decimals);
  return fraction ? `${whole}.${fraction}` : whole;
}

export function walletBalancesPath(owner, mints) {
  return '/api/wallet/balances?' + new URLSearchParams({ owner, mints: [...new Set(mints)].join(',') });
}
