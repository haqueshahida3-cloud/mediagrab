// Display resolution heights without inventing fractional-K marketing names.
export function qualityLabel(height) {
  const n = Number(height);
  if (!Number.isFinite(n) || n <= 0) return '';
  return n === 4320 ? '8K' : n === 2160 ? '4K' : `${Math.round(n)}p`;
}
