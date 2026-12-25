import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isValidAddress } from '../src/address.ts';

const VALID: [string, string][] = [
  ['BTC', '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'],
  ['BTC', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'],
  ['BTC', 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0'],
  ['ETH', '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'],
  ['BSC', '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed'],
  ['SOL', 'So11111111111111111111111111111111111111112'],
  ['TRX', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'],
];

test('accepts real addresses', () => {
  for (const [network, address] of VALID) assert.ok(isValidAddress(network, address), `${network} ${address}`);
});

test('rejects a one-character typo wherever the format has a checksum', () => {
  const typo = (a: string) => a.slice(0, -2) + (a.at(-2) === 'e' ? 'f' : 'e') + a.at(-1);
  for (const [network, address] of VALID) {
    if (network === 'SOL' || network === 'BSC') continue; // no checksum: Solana, and all-lowercase EVM
    assert.ok(!isValidAddress(network, typo(address)), `${network} ${typo(address)}`);
  }
});

test('rejects addresses from another network and junk', () => {
  assert.ok(!isValidAddress('BTC', VALID[3]![1]));
  assert.ok(!isValidAddress('ETH', VALID[0]![1]));
  assert.ok(!isValidAddress('LTC', VALID[1]![1]));
  assert.ok(!isValidAddress('DOGE', VALID[0]![1]));
  for (const network of ['BTC', 'LTC', 'DOGE', 'TRX', 'SOL', 'ETH', 'BSC']) assert.ok(!isValidAddress(network, ''));
});
