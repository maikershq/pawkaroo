# Pawkaroo Public Repository Rules

This repository (`maikershq/pawkaroo`) is the **PUBLIC** open-source release of Pawkaroo. Private internal ops, deployment compose files, internal research/monetization docs, and private Android signing metadata live in `maikershq/pawkaroo-app` (private).

## Never commit here

- Server IPs, SSH aliases (`mkr`), Coolify service IDs/paths, Cloudflare Worker/Origin workarounds, or deployment runbooks.
- Internal research, monetization/margin docs, X scraping logs, or internal postmortems.
- Sibling company product registries or retired single-key wallet lists in `treasury-registry.ts`.
- Real API keys, `.env` files, keystores (`.jks`, `keystore.properties`), or large `.mp4`/`.apk` binaries.
- Local developer paths (`/Users/<name>/...`).

## Before pushing

1. Run `npm test && npm run brand:audit`.
2. Verify zero secrets, IPs, or internal host references in `git diff --cached`.
