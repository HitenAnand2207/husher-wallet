import assert from 'node:assert/strict';
import { after } from 'node:test';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { ASSETS } from '../src/assets.ts';
import type { Husher, Order, OrderInput } from '../src/husher.ts';
import type { OwnerView, PayerPaymentView } from '../src/types.d.ts';

export const SOL_ADDRESS = 'So11111111111111111111111111111111111111112';
export const SECRETS = { deposit: 'DEPOSIT-ADDRESS', payerTx: 'PAYER-TX-HASH', payoutTx: 'PAYOUT-TX-HASH', order: 'HUSHER-ORDER' };

const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
process.env.DATABASE_URL = mongo.getUri('test');
process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
export const { db } = await import('../src/db.ts');
// Same unique index `prisma db push` creates.
await db.$runCommandRaw({ createIndexes: 'User', indexes: [{ key: { email: 1 }, name: 'User_email_key', unique: true }] });

/** What the fake Husher reports for every order. Tests change it to move payments along. */
export const order: Order & { hashIn: string } = { status: 'Awaiting Deposit', sendAddress: SECRETS.deposit, hashIn: SECRETS.payerTx };
export const orders: OrderInput[] = [];
export const paused = new Set<string>();
export const failures = { createOrder: false };
const husher: Husher = {
  demo: false,
  coins: async () => ASSETS.map(({ token, network, id }) => ({ token, network, deposit: !paused.has(id), withdraw: !paused.has(id) })),
  rate: async ({ sendAmount, receiveAmount }) => ({
    sendAmount: sendAmount ?? '0.00110000', receiveAmount: receiveAmount ?? '0.70000000', minimumSend: '0',
  }),
  async createOrder(input) {
    if (failures.createOrder) throw new Error('down');
    orders.push(input);
    return `${SECRETS.order}-${orders.length}`;
  },
  getOrder: async () => ({ ...order }),
};

const { createApp } = await import('../src/app.ts');
const server = createApp(husher).listen(0);
const { port } = server.address() as { port: number };
after(async () => {
  server.close();
  await db.$disconnect();
  await mongo.stop();
});

/** One browser. `seen` collects everything the server ever told it. */
export class Client {
  cookie = '';
  seen: string[] = [];

  async call<T = any>(path: string, body?: object): Promise<{ status: number; json: T }> {
    const res = await fetch(`http://localhost:${port}/api${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body && { 'content-type': 'application/json' }), ...(this.cookie && { cookie: this.cookie }) },
      body: body && JSON.stringify(body),
    });
    this.cookie = res.headers.get('set-cookie')?.split(';')[0] ?? this.cookie;
    const text = await res.text();
    this.seen.push(text);
    return { status: res.status, json: JSON.parse(text) };
  }

  async signUp(name: string) {
    const { status } = await this.call('/signup', { name, email: `${name}@example.com`, password: 'correct horse' });
    assert.equal(status, 200);
    return this;
  }

  async link(extra: object = {}) {
    const { status, json } = await this.call<OwnerView>('/requests', {
      kind: 'request', amountUsdt: '100', asset: 'SOL:SOL', address: SOL_ADDRESS, allowReuse: true, ...extra,
    });
    assert.equal(status, 201);
    return json;
  }

  links = async () => (await this.call<{ requests: OwnerView[] }>('/requests')).json.requests;

  pay = (slug: string, extra: object = {}) => this.call<{ id: string }>(`/pay/${slug}/payments`, { asset: 'BTC:BTC', ...extra });

  payment = async (id: string) => (await this.call<PayerPaymentView>(`/payments/${id}`)).json;

  assertNeverSaw(...secrets: string[]) {
    for (const secret of secrets) assert.ok(!this.seen.join().includes(secret), `leaked ${secret}`);
  }
}

/** Sets Husher's status and lets the next page view pick it up immediately. */
export async function husherReports(change: Partial<Order>) {
  Object.assign(order, change);
  await db.payment.updateMany({ data: { checkedAt: new Date(0) } });
}

export const complete = () => husherReports({
  status: 'Complete', receiveAmount: '0.69000000', hashOutUrl: [`https://x/${SECRETS.payoutTx}`],
});
export const databaseDump = async () => JSON.stringify([await db.request.findMany(), await db.payment.findMany()]);
