const money = (value) => {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  if (value >= 1) return `$${value.toFixed(2)}`;
  return `$${value.toFixed(6)}`;
};

const percent = (value) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;

const VOICE = {
  placid: 'quietly',
  steady: 'evenly',
  restless: 'quickly',
  wild: 'loudly',
  feral: 'savagely',
};

const priceCitations = (id) => [
  { label: 'price and 24h change', endpoint: `/simple/price?ids=${id}&vs_currencies=usd&include_24hr_change=true` },
  { label: '30-day range', endpoint: `/coins/${id}/market_chart/range?vs_currency=usd&days=30` },
];

const healthCitations = (id) => [
  { label: 'asset metadata', endpoint: `/coins/${id}?localization=false&tickers=false` },
  { label: 'security score', endpoint: `/onchain/networks/solana/tokens/${id}?include=security` },
];

const originCitations = (id) => [
  { label: 'asset list', endpoint: '/coins/list?include_platform=true' },
  { label: 'onchain pools', endpoint: `/onchain/networks/solana/tokens/${id}/pools` },
];

/**
 * Deterministic replies: templates chosen by traits, filled from the snapshot.
 * Every number in the text appears in the cited payload, which is what makes
 * the citations worth showing.
 */
export function replyFor(snapshot, traits, topic = 'price') {
  const voice = VOICE[traits.temperament] ?? 'evenly';

  if (topic === 'health') {
    return {
      topic,
      text: `I am ${traits.health}. Security reads ${snapshot.securityScore} out of 100, which is why my eyes look like this. I am a ${traits.speciesLabel} grown from ${snapshot.ageDays} days of ${snapshot.assetClass} history.`,
      citations: healthCitations(snapshot.id),
      generatedFrom: { securityScore: snapshot.securityScore, ageDays: snapshot.ageDays, health: traits.health },
    };
  }

  if (topic === 'origin') {
    return {
      topic,
      text: `I was born from ${snapshot.name} (${snapshot.symbol}), a ${snapshot.assetClass} ${snapshot.ageDays} days old. ${snapshot.symbol} has ${money(snapshot.liquidityUsd)} of liquidity, so I am ${traits.size >= 1.6 ? 'solid' : traits.size >= 1.1 ? 'present' : 'thin'}.`,
      citations: originCitations(snapshot.id),
      generatedFrom: { assetClass: snapshot.assetClass, ageDays: snapshot.ageDays, liquidityUsd: snapshot.liquidityUsd },
    };
  }

  return {
    topic: 'price',
    text: `${snapshot.symbol} is ${money(snapshot.priceUsd)}, ${percent(snapshot.change24hPct)} over 24 hours. I ${voice} feel the 30-day swing: ${snapshot.volatilityPct.toFixed(1)}% volatility, ${snapshot.drawdownPct.toFixed(1)}% max drawdown.`,
    citations: priceCitations(snapshot.id),
    generatedFrom: {
      priceUsd: snapshot.priceUsd,
      change24hPct: snapshot.change24hPct,
      volatilityPct: snapshot.volatilityPct,
      drawdownPct: snapshot.drawdownPct,
    },
  };
}

export const ATTRIBUTION = 'Data by Coingecko API';
export const FIXTURE_ATTRIBUTION = 'Data by Coingecko API (cached sample)';
