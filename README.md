# Pawkaroo

**What's living in your wallet?**

[![Solana](https://img.shields.io/badge/Solana-Mainnet_%2B_Devnet-14F195?logo=solana&logoColor=black)](https://solana.com)
[![CoinGecko API](https://img.shields.io/badge/Data-CoinGecko_API-8DC63F?logo=coingecko&logoColor=white)](https://www.coingecko.com/en/api)
[![License: All Rights Reserved](https://img.shields.io/badge/License-All_Rights_Reserved-111111.svg)](./LICENSE)

[pawkaroo.com](https://pawkaroo.com/) · [Open Hosted App](https://app.pawkaroo.com/)

Explore your Solana wallet as a creature park. Each holding lives in its own habitat, with a gem above every creature showing how its token moved today. Scan the park for jade or plum, tap a creature to inspect the live quote behind its gem, and save an illustrated collector card without exposing your address or balances.

| Meet the residents | Find two reef neighbors | Check Jupiter's gem | Keep the card |
| --- | --- | --- | --- |
| ![Pawkaroo welcome screen](./docs/screenshots/welcome.png) | ![JUP and RAY in neighboring reef habitats](./docs/screenshots/reef.png) | ![Jupiter's gem color, price and turnover with the quote time](./docs/screenshots/jade.png) | ![Jupiter's collector card](./docs/screenshots/card.png) |

## Long Tail: Consumer Apps with Coingecko Data

Built for [Long Tail: Consumer Apps with Coingecko Data](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/). Powered by [Coingecko API](https://www.coingecko.com/en/api).

### Try it live

1. Open [app.pawkaroo.com](https://app.pawkaroo.com/) (or [pawkaroo.com](https://pawkaroo.com/) -> **Open Pawkaroo**) with a Solana Wallet Standard browser wallet and select **Connect wallet**. Viewing the park and saving cards require no transaction.
2. Tap a resident or open **Wildlife** and search for **Jupiter (JUP)** or **Raydium (RAY)**. Wildlife works even if you hold neither token.
3. Check **Overview**, then **Creature -> Creature traits & health -> What shapes this creature?** to inspect the live CoinGecko price, 24h change, gem color rule, and quote timestamp.
4. Tap **Card** and choose **Full Art** or **Manga Foil** -> **Save card** (exported JPEG omits wallet address, balances, and prices).

![Raydium's timestamped gem color shift from plum to honey](./docs/screenshots/raydium.png)

## How Coingecko API is used

- The [market proxy](./apps/proxy/src/character-markets.mjs) requests `/coins/markets` for mapped assets and `/simple/token_price/solana` for eligible SPL mints, keeping all credentials strictly server-side.
- The [appearance rules](./apps/web/collector/character-appearance.js) map unit price to gem cut, 24-hour change to color (`>= +2%` jade, `<= -2%` plum, between `-2%` and `+2%` honey, unknown change pearl), and volume-to-market-cap turnover to sparks. A missing or stale (`> 24h`) quote turns the gem off.
- The Arena roster ([`scripts/import-arena.mjs`](./scripts/import-arena.mjs)) ingests Solana ecosystem tokens from CoinGecko alongside Jupiter's verified list and renders deterministic card battles with `Data by Coingecko API` attribution.
- Attribution: [Data by Coingecko API](https://www.coingecko.com/en/api).

## How Solana is used

- [Mainnet reads](./apps/web/collector/wallet-holdings.js) detect native SOL and every distinct positive SPL and Token-2022 mint in the connected wallet, populating a personal habitat per holding and sizing creatures from wallet supply share when available.
- **Pouch** displays balances, **Visitor log** tracks on-device habitat arrivals/departures, and **Pouch trade** / **Oasis Pool** / **Nest SKR** prepare unsigned Jupiter, Kamino, and SKR staking transactions for wallet review and approval (Pawkaroo never holds keys).
- The Anchor program in [`programs/`](./programs/) supports on-chain familiar registration and generation-two lineage via Solana Pay transaction requests (`apps/proxy/src/solana-pay.mjs`, deployed on devnet at `Ae1yt83QUomgBYHDR8GTrgVbVpZddNGf52zqgNSHqwmz`).

## Built from 1 December 2026

The December Long Tail build delivered the connected Solana wallet park, CoinGecko market-driven creature traits and gem colors, on-device visitor log, touch/desktop navigation, collectible card export, Arena card battles, and mainnet wallet actions (`Pouch trade`, `Oasis Pool`, `Nest SKR`, `Rally in Wildlife`).

## Setup and local run

Requires Node.js `>=22.18.0`.

```bash
npm ci
npm test
PORT=18786 npm start
```

Open [http://localhost:18786](http://localhost:18786).

### Environment variables (optional)

Copy [`.env.example`](./.env.example) to `.env` (contains zero real keys):

```bash
cp .env.example .env
PORT=18786 node --env-file=.env apps/proxy/src/server.mjs
```

- Without any API key, the app boots immediately using cached catalogue samples and keyless public CoinGecko character quotes.
- To enable paid CoinGecko Pro/Analyst pricing, set `COINGECKO_API_KEY`, uncomment `COINGECKO_BASE_URL=https://pro-api.coingecko.com/api/v3`, and optionally set `ZOO_LIVE=1`.
- Optional: set `ZOO_MAINNET_RPC_URL` for a dedicated Solana mainnet RPC.

## Architecture

```text
packages/core   pure deterministic logic: snapshot normalization, traits, genome hash, SVG creatures, combat & tx bytes
apps/proxy      Node HTTP server: CoinGecko market proxy, wallet RPC/quote routes, caching & attribution headers
apps/web        zero-build mobile/desktop web client, Three.js 3D habitats, collector cards & Arena UI
programs        Anchor Solana program for on-chain creature registration & lineage
apps/chain      local-validator integration checks for the Anchor program
scripts         bundling, Three.js tree-shaking, CoinGecko/Jupiter roster importers & brand audit
```

## License

All Rights Reserved (Source-Available) — see [LICENSE](./LICENSE).
