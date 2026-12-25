import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client, SECRETS, SOL_ADDRESS, complete, databaseDump, db, husherReports, orders } from './harness.ts';

const everySecret = [SOL_ADDRESS, ...Object.values(SECRETS)];

test('request link: neither side, nor the database, ever reveals an address', async () => {
  const owner = await new Client().signUp('Asha');
  const payer = new Client();
  const { slug } = await owner.link();

  await payer.call(`/pay/${slug}`);
  assert.equal((await payer.call(`/pay/${slug}/quote`, { asset: 'BTC:BTC' })).json.sendAmount, '0.0011');
  const { id } = (await payer.pay(slug)).json;
  assert.equal((await payer.payment(id)).depositAddress, SECRETS.deposit);
  assert.equal(orders.at(-1)!.address, SOL_ADDRESS, 'Husher is told where to pay out');
  let dump = await databaseDump();
  for (const secret of everySecret) assert.ok(!dump.includes(secret), `database holds ${secret} in the clear`);

  await husherReports({ status: 'Exchanging' });
  assert.equal((await payer.payment(id)).status, 'exchanging');
  await complete();
  await payer.payment(id);
  payer.assertNeverSaw(SOL_ADDRESS, SECRETS.payoutTx, SECRETS.payerTx, SECRETS.order, 'SOL');

  const [link] = await owner.links();
  assert.equal(link!.status, 'paid');
  assert.equal(link!.receiveAmount, '0.69');
  assert.deepEqual(link!.payoutTxUrls, [`https://x/${SECRETS.payoutTx}`]);
  assert.equal(link!.address, null);
  owner.assertNeverSaw(SECRETS.deposit, SECRETS.payerTx, SECRETS.order, 'BTC');

  assert.equal((await db.request.findFirstOrThrow({ where: { slug } })).addressEnc, null, 'address is erased');
  assert.equal((await db.payment.findFirstOrThrow({ where: { id } })).depositEnc, null, 'deposit address is erased');
  dump = await databaseDump();
  for (const secret of everySecret) assert.ok(!dump.includes(secret), `database holds ${secret} after payment`);
});

test('send link: the sender pays without learning the coin, address or payout transaction', async () => {
  await husherReports({ status: 'Awaiting Deposit', hashOutUrl: null });
  const sender = await new Client().signUp('Sam');
  const receiver = new Client();
  const { slug } = await sender.link({ kind: 'send', asset: undefined, address: undefined });
  assert.equal((await sender.pay(slug)).status, 409, 'cannot pay before an address is entered');

  const payout = { asset: 'SOL:SOL', address: SOL_ADDRESS };
  assert.equal((await receiver.call(`/claim/${slug}`)).json.status, 'unclaimed');
  assert.equal((await receiver.call(`/claim/${slug}`, { ...payout, address: 'typo' })).status, 400);
  const claims = await Promise.all([receiver.call(`/claim/${slug}`, payout), new Client().call(`/claim/${slug}`, payout)]);
  assert.deepEqual(claims.map((c) => c.status).sort(), [200, 409], 'only one claim wins');

  assert.equal((await receiver.pay(slug)).status, 401, 'the receiver cannot pay it');
  assert.equal((await (await new Client().signUp('Eve')).pay(slug)).status, 403, 'nor can anyone else');
  const { id } = (await sender.pay(slug)).json;
  await complete();
  assert.equal((await sender.payment(id)).status, 'complete');
  await sender.call(`/pay/${slug}`);
  assert.equal((await sender.links())[0]!.status, 'paid');
  assert.equal((await receiver.call(`/claim/${slug}`)).json.status, 'paid');

  sender.assertNeverSaw(SOL_ADDRESS, SECRETS.payoutTx, SECRETS.payerTx, SECRETS.order, 'SOL');
  receiver.assertNeverSaw(SECRETS.deposit, SECRETS.payerTx, SECRETS.order, 'BTC');
  assert.equal((await db.payment.findFirstOrThrow({ where: { id } })).payoutTxEnc, null);
});

test('request links cannot be claimed', async () => {
  const owner = await new Client().signUp('Omar');
  const { slug } = await owner.link();
  assert.equal((await new Client().call(`/claim/${slug}`, { asset: 'SOL:SOL', address: SOL_ADDRESS })).status, 404);
});
