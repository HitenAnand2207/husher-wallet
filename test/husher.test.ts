import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';

process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
const { liveHusher } = await import('../src/husher.ts');

const pay = { token: 'BTC', network: 'BTC' };
const receive = { token: 'SOL', network: 'SOL' };
const reply = (status: number, json: object) => mock.method(globalThis as unknown as { fetch: (url: URL, init: RequestInit) => Promise<Response> }, 'fetch', async (_url: URL, _init: RequestInit) => new Response(JSON.stringify(json), { status }));
afterEach(() => mock.restoreAll());

test('rate follows the documented query and response shape', async () => {
  const fetch = reply(200, {
    success: true,
    data: { sendAmount: '0.001', receiveAmount: '0.7', minimumSendAmount: '0.0001', withdrawLimits: { receiveToken: { withdrawMin: '0.1' } } },
  });
  assert.deepEqual(await liveHusher('key').rate({ pay, receive, receiveAmount: '0.7' }), {
    sendAmount: '0.001', receiveAmount: '0.7', minimumSend: '0.0001', minimumReceive: '0.1',
  });
  const [url, options] = fetch.mock.calls[0]!.arguments;
  assert.equal((options.headers as Record<string, string>)['x-api-key'], 'key');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    provider: 'private', sendToken: 'BTC', sendNetwork: 'BTC', receiveToken: 'SOL', receiveNetwork: 'SOL',
    amountType: 'receive', receiveAmount: '0.7',
  });
});

test('create sends a numeric amount and no payer details', async () => {
  const fetch = reply(200, { success: true, data: 'abc12xyz' });
  assert.equal(await liveHusher('key').createOrder({ pay, receive, amount: '0.001', address: 'ADDR' }), 'abc12xyz');
  assert.deepEqual(JSON.parse(String(fetch.mock.calls[0]!.arguments[1].body)), {
    send: 'BTC', sendNetwork: 'BTC', receive: 'SOL', receiveNetwork: 'SOL', amount: 0.001, receiveAddress: 'ADDR',
  });
});

test('API errors keep their status; network failures become 503', async () => {
  reply(400, { success: false, message: 'Invalid trading pair' });
  await assert.rejects(liveHusher('key').getOrder('x'), { status: 400, message: 'Invalid trading pair' });
  mock.restoreAll();
  mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  await assert.rejects(liveHusher('key').getOrder('x'), { status: 503 });
});

test('log redaction hides addresses and order IDs', async () => {
  const { redact } = await import('../src/payments.ts');
  const out = redact('/api/v1/exchange/private/order/abc12xyz: bad address 9hdFgZCq1XnV5mR7tYkLpA3sWdE8uJbN2cQxHvG4eTzM');
  assert.ok(!out.includes('abc12xyz') && !out.includes('9hdFgZC'), out);
});
