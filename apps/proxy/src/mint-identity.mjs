import { addressOf, base58Decode } from '../../../packages/core/src/tx.js';
import { discoveryLabel } from '../../web/collector/discovery.js';

const MAINNET_RPC = 'https://api.mainnet-beta.solana.com';
const MAINNET_GENESIS_HASH = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const METAPLEX = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';
const MINT_SIZE = 82;
const MINT_INITIALIZED_OFFSET = 45;
const ACCOUNT_TYPE_OFFSET = 165;
const MINT_ACCOUNT_TYPE = 1;
const METADATA_POINTER_EXTENSION = 18;
const TOKEN_METADATA_EXTENSION = 19;
const METAPLEX_METADATA_V1 = 4;
const MAX_ACCOUNT_BYTES = 16_384;
const MAX_RESPONSE_BYTES = 48 * 1024;
const TIMEOUT_MS = 4_500;
const NAME_LIMIT = 64;
const SYMBOL_LIMIT = 16;
const utf8 = new TextDecoder('utf-8', { fatal: true });

async function rpc(endpoint, fetchImpl, signal, method, params = []) {
  signal.throwIfAborted();
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: method, method, params }),
    redirect: 'error',
    signal,
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return null;
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    if (length > MAX_RESPONSE_BYTES) return null;
    chunks.push(chunk);
  }
  signal.throwIfAborted();
  const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  return payload?.jsonrpc === '2.0' && payload.id === method && !payload.error ? payload.result : null;
}

function accountBytes(account, owner) {
  if (account?.owner !== owner || account.executable !== false || !Array.isArray(account.data)) return null;
  const [encoded, encoding] = account.data;
  if (encoding !== 'base64' || typeof encoded !== 'string' || encoded.length > 4 * Math.ceil(MAX_ACCOUNT_BYTES / 3)) return null;
  const bytes = Buffer.from(encoded, 'base64');
  return bytes.length <= MAX_ACCOUNT_BYTES && bytes.toString('base64') === encoded ? bytes : null;
}

function isInitializedMint(data, owner) {
  if (!data || data.length < MINT_SIZE || data[MINT_INITIALIZED_OFFSET] !== 1) return false;
  if (data.length === MINT_SIZE) return true;
  return owner === TOKEN_2022 && data.length !== 355 && data[ACCOUNT_TYPE_OFFSET] === MINT_ACCOUNT_TYPE
    && data.subarray(MINT_SIZE, ACCOUNT_TYPE_OFFSET).every((byte) => byte === 0);
}

function readStringField(data, offset, maxBytes) {
  if (offset > data.length - 4) return null;
  const length = data.readUInt32LE(offset);
  const start = offset + 4;
  const end = start + length;
  return length <= maxBytes && end <= data.length ? { bytes: data.subarray(start, end), end } : null;
}

function readLabels(data, offset, metaplex) {
  const name = readStringField(data, offset, metaplex ? 32 : NAME_LIMIT * 4);
  const symbol = name && readStringField(data, name.end, metaplex ? 10 : SYMBOL_LIMIT * 4);
  // Skip the URI bytes and require the following part of the account to exist.
  const uri = symbol && readStringField(data, symbol.end, metaplex ? 200 : MAX_ACCOUNT_BYTES);
  if (!uri || data.length - uri.end < (metaplex ? 5 : 4)) return null;

  try {
    const label = (field, limit) => {
      const value = utf8.decode(field.bytes);
      return discoveryLabel(metaplex ? value.replace(/\0+$/, '') : value, limit);
    };
    const validName = label(name, NAME_LIMIT);
    const validSymbol = label(symbol, SYMBOL_LIMIT);
    return validName && validSymbol ? { name: validName, symbol: validSymbol } : null;
  } catch {
    return null;
  }
}

function inlineMetadata(mintData, mintBytes) {
  let pointer;
  let metadata;
  // Token-2022 stores its mint TLVs after the padded base account and account type.
  for (let offset = ACCOUNT_TYPE_OFFSET + 1; offset + 4 <= mintData.length;) {
    const type = mintData.readUInt16LE(offset);
    if (type === 0) break;
    const start = offset + 4;
    const end = start + mintData.readUInt16LE(offset + 2);
    if (end > mintData.length) return null;
    if (type === METADATA_POINTER_EXTENSION) {
      if (pointer) return null;
      pointer = mintData.subarray(start, end);
    } else if (type === TOKEN_METADATA_EXTENSION) {
      if (metadata) return null;
      metadata = mintData.subarray(start, end);
    }
    offset = end;
  }
  if (pointer?.length !== 64 || !pointer.subarray(32).equals(mintBytes) || !metadata?.subarray(32, 64).equals(mintBytes)) return null;
  return readLabels(metadata, 64, false);
}

/** Read public labels from exact-mint metadata using the server's Solana mainnet RPC. */
export async function readMintIdentity(mint, {
  rpcUrl = process.env.ZOO_MAINNET_RPC_URL || MAINNET_RPC,
  fetchImpl = globalThis.fetch,
  signal,
} = {}) {
  if (typeof mint !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return null;
  try {
    const mintBytes = Buffer.from(base58Decode(mint));
    if (mintBytes.length !== 32) return null;
    const endpoint = new URL(rpcUrl);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.hash) return null;
    const deadline = AbortSignal.timeout(TIMEOUT_MS);
    const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const genesis = await rpc(endpoint, fetchImpl, requestSignal, 'getGenesisHash');
    if (genesis !== MAINNET_GENESIS_HASH) return null;

    const metadataPda = addressOf(['metadata', base58Decode(METAPLEX), mintBytes], METAPLEX);
    const result = await rpc(endpoint, fetchImpl, requestSignal, 'getMultipleAccounts', [
      [mint, metadataPda], { commitment: 'finalized', encoding: 'base64', dataSlice: { offset: 0, length: MAX_ACCOUNT_BYTES } },
    ]);
    if (!Array.isArray(result?.value) || result.value.length !== 2) return null;
    const [mintAccount, metadataAccount] = result.value;
    const mintOwner = mintAccount?.owner;
    if (mintOwner !== TOKEN && mintOwner !== TOKEN_2022) return null;
    const mintData = accountBytes(mintAccount, mintOwner);
    if (!isInitializedMint(mintData, mintOwner)) return null;

    const inline = mintOwner === TOKEN_2022 ? inlineMetadata(mintData, mintBytes) : null;
    if (inline) return { mint, ...inline, source: 'spl-token-metadata' };

    const metadata = accountBytes(metadataAccount, METAPLEX);
    if (metadata?.[0] !== METAPLEX_METADATA_V1 || !metadata.subarray(33, 65).equals(mintBytes)) return null;
    const labels = readLabels(metadata, 65, true);
    return labels ? { mint, ...labels, source: 'metaplex' } : null;
  } catch {
    return null;
  }
}
