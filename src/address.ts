import { sha256 } from '@noble/hashes/sha2.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { base58, bech32, bech32m, createBase58check } from '@scure/base';

const base58check = createBase58check(sha256);
const attempt = (fn: () => boolean) => { try { return fn(); } catch { return false; } };

const hasVersion = (address: string, versions: number[]) => attempt(() => {
  const bytes = base58check.decode(address);
  return bytes.length === 21 && versions.includes(bytes[0]!);
});

const isSegwit = (address: string, prefix: string) => {
  const check = (codec: typeof bech32 | typeof bech32m, validVersion: (version: number, size: number) => boolean) => attempt(() => {
    const { prefix: found, words } = codec.decode(address as `${string}1${string}`);
    const size = codec.fromWords(words.slice(1)).length;
    return found === prefix && validVersion(words[0]!, size);
  });
  return check(bech32, (v, size) => v === 0 && (size === 20 || size === 32))
    || check(bech32m, (v, size) => v === 1 && size === 32);
};

const isEvm = (address: string) => {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return false;
  const body = address.slice(2);
  const lower = body.toLowerCase();
  if (body === lower || body === body.toUpperCase()) return true;
  // EIP-55: letter case is a checksum, so a mistyped mixed-case address is caught here.
  const hash = bytesToHex(keccak_256(utf8ToBytes(lower)));
  return [...lower].every((c, i) => body[i] === (parseInt(hash[i]!, 16) >= 8 ? c.toUpperCase() : c));
};

const VALIDATORS: Record<string, (address: string) => boolean> = {
  BTC: (a) => hasVersion(a, [0x00, 0x05]) || isSegwit(a, 'bc'),
  LTC: (a) => hasVersion(a, [0x30, 0x32]) || isSegwit(a, 'ltc'),
  DOGE: (a) => hasVersion(a, [0x1e, 0x16]),
  TRX: (a) => hasVersion(a, [0x41]),
  SOL: (a) => attempt(() => base58.decode(a).length === 32),
  ETH: isEvm,
  BSC: isEvm,
};

export const isValidAddress = (network: string, address: string) => VALIDATORS[network]?.(address) ?? false;
