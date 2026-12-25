import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client, SOL_ADDRESS, paused } from './harness.ts';

const owner = await new Client().signUp('Asha');

test('paused coins cannot be chosen or paid, and the payer is not told which coin the receiver uses', async () => {
  const { slug } = await owner.link();
  const payer = new Client();
  paused.add('LTC:LTC');
  assert.equal((await payer.pay(slug, { asset: 'LTC:LTC' })).status, 409);
  paused.add('SOL:SOL');
  assert.equal((await payer.pay(slug)).status, 409);
  payer.assertNeverSaw('SOL', 'Solana');
  assert.equal((await owner.call('/requests', { amountUsdt: '100', asset: 'SOL:SOL', address: SOL_ADDRESS, allowReuse: true })).status, 409);
  paused.clear();
  assert.equal((await payer.pay(slug)).status, 201);
});
