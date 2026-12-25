import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Client, SOL_ADDRESS, db, failures, husherReports } from './harness.ts';

const owner = await new Client().signUp('Asha');
beforeEach(() => husherReports({ status: 'Awaiting Deposit', hashOutUrl: null }));

test('accounts: duplicate email, wrong password and missing session are refused', async () => {
  const visitor = new Client();
  assert.equal((await visitor.call('/signup', { name: 'B', email: 'ASHA@example.com', password: 'correct horse' })).status, 409);
  assert.equal((await visitor.call('/login', { email: 'asha@example.com', password: 'wrong password' })).status, 401);
  assert.equal((await visitor.call('/login', { email: { $ne: null }, password: 'x' })).status, 401);
  assert.equal((await visitor.call('/requests')).status, 401);
  assert.equal((await visitor.call('/login', { email: 'asha@example.com', password: 'correct horse' })).status, 200);
});

test('bad amounts and addresses are refused', async () => {
  for (const extra of [{ amountUsdt: '14.99' }, { amountUsdt: '10001' }, { amountUsdt: '1e3' }, { amountUsdt: '-50' }, { address: 'nope' }, { asset: 'XXX:YYY' }]) {
    const { status } = await owner.call('/requests', { amountUsdt: '100', asset: 'SOL:SOL', address: SOL_ADDRESS, ...extra });
    assert.equal(status, 400, JSON.stringify(extra));
  }
});

test('reusing an address needs confirmation', async () => {
  await owner.link();
  const again = await owner.call('/requests', { amountUsdt: '100', asset: 'SOL:SOL', address: SOL_ADDRESS });
  assert.deepEqual([again.status, again.json.code], [409, 'ADDRESS_REUSED']);
});

test('of two people paying at once, only one gets an address', async () => {
  const { slug } = await owner.link();
  const results = await Promise.all([new Client().pay(slug), new Client().pay(slug)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
});

test('switching coin retires the old deposit address', async () => {
  const { slug } = await owner.link();
  const payer = new Client();
  const first = (await payer.pay(slug)).json.id;
  assert.equal((await payer.pay(slug, { replaces: 'guess' })).status, 409);
  const second = await payer.pay(slug, { asset: 'LTC:LTC', replaces: first });
  assert.equal(second.status, 201);
  const old = await payer.payment(first);
  assert.deepEqual([old.expired, old.depositAddress], [true, null]);
  assert.ok((await payer.payment(second.json.id)).depositAddress);
});

test('an unpaid address expires and frees the link; a failed order frees it at once', async () => {
  const { slug } = await owner.link();
  failures.createOrder = true;
  assert.equal((await new Client().pay(slug)).status, 500);
  failures.createOrder = false;
  const { id } = (await new Client().pay(slug)).json;
  const past = new Date(Date.now() - 1000);
  await db.request.updateMany({ where: { slug }, data: { heldUntil: past } });
  await db.payment.updateMany({ where: { id }, data: { expiresAt: past } });
  assert.equal((await new Client().payment(id)).depositAddress, null);
  assert.equal((await new Client().pay(slug)).status, 201);
});

test('cancelling is for the owner only; it blocks payment, hides the deposit address and erases the payout address', async () => {
  const { slug } = await owner.link();
  const { id } = (await new Client().pay(slug)).json;
  assert.equal((await new Client().call(`/requests/${slug}/cancel`, {})).status, 401);
  assert.equal((await (await new Client().signUp('Eve')).call(`/requests/${slug}/cancel`, {})).status, 404);
  assert.equal((await owner.call(`/requests/${slug}/cancel`, {})).status, 200);
  assert.equal((await new Client().pay(slug)).status, 410);
  assert.equal((await new Client().payment(id)).depositAddress, null);
  assert.equal((await db.request.findFirstOrThrow({ where: { slug } })).addressEnc, null);
});
