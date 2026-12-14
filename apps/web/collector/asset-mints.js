// Solana contracts from CoinGecko's /coins/list?include_platform=true, joined
// to the catalogue by CoinGecko ID. Refresh rows with scripts/import-asset-mints.mjs.
const assetIdByMint = new Map([
  ['AavE1kKKnesPw4MuRJmJ9jZs9QzEE8CPxQ3ViczUDfc1', 'aave'],
  ['AUSD1jCcCyPLybk1YnvPWsHQSrZ46dxwoMniN4N2UEB9', 'agora-dollar'],
  ['BPxxfRCXkUVhig4HS1Lh7kZqV6SPJhzfEk4x6fVBjPCy', 'backpack'],
  ['EPeUFDgHRxs9xxEPVaL6kfGQvCon7jmAWKVUHuux1Tpz', 'basic-attention-token'],
  ['DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', 'bonk'],
  ['CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH', 'cash-4'],
  ['LinkhB3afbBKb2EQQu7s7umdZceV3wcvAUJhQAfQ23L', 'chainlink'],
  ['XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1', 'circle-xstock'],
  ['cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', 'coinbase-wrapped-btc'],
  ['CARDSccUMFKoPRZxt5vt3ksUbxEFEcnZ3H2pd3dKxYjp', 'collector-crypt'],
  ['EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', 'dogwifcoin'],
  ['72QvBVwpxqmheEPfaCwWSWqEFsUy3rhWt6JhQBMNTwD1', 'ethena'],
  ['Eh6XEPhSwoLv5wFApukmnaVSHQ6sAnoD9BmgmwQoN2sN', 'ethena-staked-usde'],
  ['DEkqHyPN7GMRJ5cArtQFAWefqbZb33Hyf6s5iCwjEonT', 'ethena-usde'],
  ['HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr', 'euro-coin'],
  ['GzX1ireZDU865FiMaKrdVB1H6AE8LAqWYCg6chrMrfBw', 'frax-usd'],
  ['GThUuvC3NMqgJbu5PKCa1NnrPFSPwQehRjt656p4JTub', 'gatechain-token'],
  ['2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH', 'global-dollar'],
  ['Grass7B4RdKfBCjTKgSqnXkqjwiGvQyFbuSCUJr3XXjs', 'grass'],
  ['1NJMqVM4PadjuzYmeB7zV7q7DV8oB3ExaQCd9x6KsLz', 'injective-protocol'],
  ['J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', 'jito-staked-sol'],
  ['JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', 'jupiter-exchange-solana'],
  ['27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4', 'jupiter-perpetuals-liquidity-provider-token'],
  ['KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS', 'kamino'],
  ['LBTCgU4b3wsFKsPwBn1rRZDx5DoFutM6RPiEt1TPDsY', 'lombard-staked-btc'],
  ['METvsvVRapdj9cFLzq4Tr43xK4tAjQfwX76z3n6mWQL', 'meteora'],
  ['Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh', 'nvidia-xstock'],
  ['6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN', 'official-trump'],
  ['A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6', 'ondo-us-dollar-yield'],
  ['5Y8NV33Vv7WbnLfq3zBcKSdYPrk7g2KoiQoe7M2tcxp5', 'onyc'],
  ['ousd2mJsPEckLHcSCDxyKD7NDGARZcfLbDZkKiatYHB', 'open-usd'],
  ['4qQeZ5LwSz6HuupUu8jCtgXyW1mYQcNbFAW1sWZp89HL', 'pancakeswap-token'],
  ['5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW', 'pax-gold'],
  ['2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', 'paypal-usd'],
  ['2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv', 'pudgy-penguins'],
  ['pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', 'pump-fun'],
  ['HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', 'pyth-network'],
  ['4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', 'raydium'],
  ['2uxaYT1fVrp6Fg2BrxQcyKSW91hefM6dG9krpbeDiirT', 're-protocol-reusd'],
  ['rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof', 'render-token'],
  ['DghpMkatCiUsofbTmid3M3kAbDTPqDwKiYHnudXeGG52', 'societe-generale-forge-eurcv'],
  ['APhcqtzE73es3KAGiVksZFMLGwJDiAey5qZKUrQHEHfS', 'sofiusd'],
  ['4eDf52YYzL6i6gbZ6FXqrLUPXbtP61f1gPSFM66M4XHe', 'soon-2'],
  ['J3NKxxXZcnNiMjKw9hYb2K4LUxgwB6t1FtPtQVsv3KFr', 'spx6900'],
  ['HsRpHQn6VbyMs5b5j5SV6xQ2VvpvvCCzu19GjytVSCoz', 'starknet'],
  ['AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj', 'syrupusdc'],
  ['6DNSN2BJsaPFdFFc1zP37kkeNe4Usc1Sqkzr9C9vPWcU', 'tbtc'],
  ['Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 'tether'],
  ['AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P', 'tether-gold-tokens'],
  ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'usd-coin'],
  ['USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB', 'usd1-wlfi'],
  ['72puLt71H93Z9CzHuBRTwFpL4TG3WZUhnoCC7p8gxigu', 'usdgo'],
  ['USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA', 'usds'],
  ['3iQL8BFS2vE7mww4ehAqQHAsbmRNCrPxizWAT2Zfyr9y', 'virtual-protocol'],
  ['WLFinEv6ypjkczcS83FZqFpgFZYwQXutRbxGe7oC16g', 'world-liberty-financial'],
  ['5XZw2LKTyrfvfiskJ78AMpackRjPcyCif1WhUsPDuVqQ', 'wrapped-bitcoin'],
  ['So11111111111111111111111111111111111111112', 'wrapped-solana'],
  ['4Zp52aF4hZi9fzH19xpbWKYKQvgLyCN67KFbrQDqeTKh', 'zama'],
  ['ZBCNpuD7YMXzTHB2fhGkGi78MNsHGLRXUhRewNRm9RU', 'zebec-network'],
]);

export function catalogueIdForMint(mint) {
  return assetIdByMint.get(mint);
}

/** Resolve by exact held mint or catalogue ID; similarly named tokens are distinct. */
export function tradeMint(asset) {
  const snapshot = asset?.snapshot ?? asset;
  if (!snapshot) return null;
  if (snapshot.mint) return snapshot.mint;
  if (snapshot.id === 'solana') return 'So11111111111111111111111111111111111111112';
  for (const [mint, id] of assetIdByMint) if (id === snapshot.id) return mint;
  return null;
}
