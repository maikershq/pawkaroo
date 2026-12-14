#!/usr/bin/env bash
# One command for the on-chain checks: fresh validator, deploy, assert, clean up.
# The ledger is reset every run because the configuration account is a singleton.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
RPC="${ZOO_RPC:-http://127.0.0.1:8899}"
LEDGER="${ZOO_LEDGER:-/tmp/zoofolio-ledger}"

pkill -f "solana-test-validator.*${LEDGER}" 2>/dev/null || true
sleep 1
solana-test-validator --reset --quiet --ledger "$LEDGER" >/tmp/zoofolio-validator.log 2>&1 &
VALIDATOR_PID=$!
cleanup() {
  if [ "${ZOO_KEEP_VALIDATOR:-0}" = "1" ]; then
    echo "validator left running (pid $VALIDATOR_PID)"
  else
    kill "$VALIDATOR_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

for _ in $(seq 1 40); do
  if solana cluster-version --url "$RPC" >/dev/null 2>&1; then break; fi
  sleep 0.5
done

PROGRAM_ID="$(solana-keygen pubkey "$ROOT/target/deploy/zoofolio-keypair.json")"
solana program deploy "$ROOT/target/deploy/zoofolio.so" \
  --url "$RPC" \
  --program-id "$ROOT/target/deploy/zoofolio-keypair.json" >/dev/null

# `deploy` returns as soon as the upload lands, which can be a moment before the
# program answers invocations. The pay check sends to it immediately, so wait.
for _ in $(seq 1 40); do
  if solana program show "$PROGRAM_ID" --url "$RPC" >/dev/null 2>&1; then break; fi
  sleep 0.5
done

ZOO_RPC="$RPC" node "$HERE/tx-check.mjs"
ZOO_RPC="$RPC" node "$HERE/check.mjs"
ZOO_RPC="$RPC" node "$HERE/pay-check.mjs"
