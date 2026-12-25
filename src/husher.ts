import { ASSETS } from './assets.ts';
import { randomId } from './secrets.ts';
import type { Asset } from './types.d.ts';

const BASE_URL = 'https://api.husher.net';
const COINS_MS = 60_000;

type Coin = Pick<Asset, 'token' | 'network'>;

export interface RateInput { pay: Coin; receive: Coin; sendAmount?: string; receiveAmount?: string }
export interface Rate { sendAmount: string; receiveAmount: string; minimumSend?: string; minimumReceive?: string }
export interface OrderInput { pay: Coin; receive: Coin; amount: string; address: string }
export interface Order {
  status: string; sendAddress?: string | null; sendTag?: string | null; receiveAmount?: string | null;
  hashOutUrl?: string[] | string | null;
}
export interface CoinStatus { token: string; network: string; deposit: boolean; withdraw: boolean }
export interface Husher {
  demo: boolean;
  /** Quotes succeed even for coins that are switched off, so this has to be checked separately. */
  coins(): Promise<CoinStatus[]>;
  rate(input: RateInput): Promise<Rate>;
  createOrder(input: OrderInput): Promise<string>;
  getOrder(id: string): Promise<Order>;
}

export class HusherError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function liveHusher(apiKey: string): Husher {
  let coins: { list: CoinStatus[]; at: number } | undefined;

  async function call<T>(path: string, { query, body }: { query?: Record<string, string>; body?: object } = {}): Promise<T> {
    const url = new URL(path, BASE_URL);
    if (query) url.search = new URLSearchParams(query).toString();
    let res: Response;
    let json: { success?: boolean; message?: string; data: T };
    try {
      res = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-api-key': apiKey, ...(body && { 'content-type': 'application/json' }) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
      json = await res.json() as typeof json;
    } catch (err) {
      throw new HusherError(503, `${path}: ${(err as Error).message}`);
    }
    if (!res.ok || !json.success) throw new HusherError(res.status, json.message ?? 'Unknown Husher error');
    return json.data;
  }

  return {
    demo: false,
    async coins() {
      if (!coins || Date.now() - coins.at > COINS_MS) {
        const { networks } = await call<{ networks: CoinStatus[] }>('/api/v2/husher/currencies');
        coins = { list: networks, at: Date.now() };
      }
      return coins.list;
    },
    async rate({ pay, receive, sendAmount, receiveAmount }) {
      const data = await call<{
        sendAmount: string; receiveAmount: string; minimumSendAmount?: string;
        withdrawLimits?: { receiveToken?: { withdrawMin?: string } | null };
      }>('/api/v1/husher/rate', {
        query: {
          provider: 'private',
          sendToken: pay.token, sendNetwork: pay.network,
          receiveToken: receive.token, receiveNetwork: receive.network,
          ...(sendAmount ? { amountType: 'send', sendAmount } : { amountType: 'receive', receiveAmount: receiveAmount ?? '' }),
        },
      });
      return {
        sendAmount: data.sendAmount,
        receiveAmount: data.receiveAmount,
        minimumSend: data.minimumSendAmount,
        minimumReceive: data.withdrawLimits?.receiveToken?.withdrawMin,
      };
    },
    // The payer's IP address is optional in Husher's API, so it is deliberately not sent.
    createOrder: ({ pay, receive, amount, address }) => call('/api/v1/exchange/private/create', {
      body: {
        send: pay.token, sendNetwork: pay.network,
        receive: receive.token, receiveNetwork: receive.network,
        amount: Number(amount), receiveAddress: address,
      },
    }),
    getOrder: (id) => call(`/api/v1/exchange/private/order/${encodeURIComponent(id)}`),
  };
}

const DEMO_USD: Record<string, number> = { USDT: 1, USDC: 1, BTC: 90_000, ETH: 3_000, SOL: 140, BNB: 850, TRX: 0.28, LTC: 85, DOGE: 0.13 };
const DEMO_STEPS: [number, string][] = [[15, 'Awaiting Deposit'], [22, 'Confirming Deposit'], [30, 'Exchanging'], [38, 'Sending']];

/** Same interface as liveHusher with invented prices. Progress comes from the timestamp in the id, so restarts are harmless. */
export function demoHusher(): Husher {
  return {
    demo: true,
    coins: async () => ASSETS.map(({ token, network }) => ({ token, network, deposit: true, withdraw: true })),
    async rate({ pay, receive, sendAmount, receiveAmount }) {
      const rate = (DEMO_USD[pay.token]! / DEMO_USD[receive.token]!) * 0.995;
      return {
        sendAmount: sendAmount ?? (Number(receiveAmount) / rate).toFixed(8),
        receiveAmount: receiveAmount ?? (Number(sendAmount) * rate).toFixed(8),
        minimumSend: String(5 / DEMO_USD[pay.token]!),
      };
    },
    createOrder: async () => `demo.${Date.now()}.${randomId(6)}`,
    async getOrder(id) {
      const [, startedAt, suffix] = id.split('.');
      const elapsed = (Date.now() - Number(startedAt)) / 1000;
      return {
        status: DEMO_STEPS.find(([until]) => elapsed < until)?.[1] ?? 'Complete',
        sendAddress: `DEMO-DO-NOT-SEND-FUNDS-${suffix}`,
      };
    },
  };
}
