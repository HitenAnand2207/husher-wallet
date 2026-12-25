import type { Payment, Prisma, Request, User } from '@prisma/client';
import { ASSETS, findAsset } from './assets.ts';
import { db } from './db.ts';
import type { Husher } from './husher.ts';
import { decrypt, encrypt, randomId } from './secrets.ts';
import type {
  Asset, ClaimView, Kind, LiveAsset, OwnerView, PayerPaymentView, PayerRequestView, PaymentStatus, RequestStatus,
} from './types.d.ts';

export type FullRequest = Request & { user: User; payments: Payment[] };
type WithPayments = Request & { payments: Payment[] };
type Priced = Pick<Request, 'amountUsdt' | 'receiveToken' | 'receiveNetwork'>;

export class UserError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const STATUS: Record<string, PaymentStatus> = {
  'awaiting deposit': 'awaiting',
  'confirming deposit': 'confirming',
  exchanging: 'exchanging',
  'ready for withdrawal': 'sending',
  sending: 'sending',
  partially_completed: 'sending',
  complete: 'complete',
  completed: 'complete',
  failed: 'failed',
};
const TERMINAL = ['complete', 'failed'];
const RECHECK_MS = 4_000;
const HOLD_MS = 60 * 60_000;
const STALE_MS = 7 * 24 * 60 * 60_000;
export const USDT = findAsset('USDT:BSC')!;

const trimZeros = (n: string) => (n.includes('.') ? n.replace(/\.?0+$/, '') : n);
const receiveAsset = (r: Pick<Request, 'receiveToken' | 'receiveNetwork'>) => findAsset(`${r.receiveToken}:${r.receiveNetwork}`);

export function requestStatus(request: WithPayments): RequestStatus {
  const statuses = request.payments.map((p) => p.status);
  if (statuses.includes('complete')) return 'paid';
  if (statuses.some((s) => ['confirming', 'exchanging', 'sending'].includes(s))) return 'processing';
  if (request.cancelledAt) return 'cancelled';
  if (!request.receiveToken) return 'unclaimed';
  return statuses.includes('failed') ? 'failed' : 'open';
}

export function assertPayable(request: WithPayments) {
  const status = requestStatus(request);
  if (status === 'paid') throw new UserError(409, 'This has already been paid.');
  if (status === 'processing') throw new UserError(409, 'A payment is already on its way.');
  if (status === 'cancelled') throw new UserError(410, 'This link was cancelled. Ask for a new one.');
  if (status === 'unclaimed') throw new UserError(409, 'The receiver has not entered their address yet.');
}

export async function liveAssets(husher: Husher): Promise<LiveAsset[]> {
  const coins = await husher.coins();
  return ASSETS.map((asset) => {
    const coin = coins.find((c) => c.token === asset.token && c.network === asset.network);
    return { ...asset, canPay: coin?.deposit === true, canReceive: coin?.withdraw === true };
  });
}

export async function assertCanReceive(husher: Husher, receive: Asset) {
  if (!(await liveAssets(husher)).find((a) => a.id === receive.id)?.canReceive) {
    // Worded for the payer too, who must not learn which coin it is.
    throw new UserError(409, 'The receiving coin is paused at the exchange right now. Try again later.');
  }
}

/** What the payer must send so the receiver gets what `amountUsdt` buys in their coin. */
export async function quote(husher: Husher, request: Priced, pay: Asset) {
  const receive = receiveAsset(request);
  if (!receive) throw new UserError(409, 'The receiver has not chosen a coin yet.');
  await assertCanReceive(husher, receive);
  if (!(await liveAssets(husher)).find((a) => a.id === pay.id)?.canPay) {
    throw new UserError(409, `${pay.token} on ${pay.networkName} is paused at the exchange right now. Pay with another coin.`);
  }
  let result;
  if (pay.token === 'USDT') {
    result = await husher.rate({ pay, receive, sendAmount: request.amountUsdt });
  } else {
    const { receiveAmount } = await husher.rate({ pay: USDT, receive, sendAmount: request.amountUsdt });
    result = await husher.rate({ pay, receive, receiveAmount });
  }
  if (!(Number(result.sendAmount) > 0) || !(Number(result.receiveAmount) > 0)) {
    throw new UserError(502, 'No price is available for this coin right now. Try another coin.');
  }
  if (Number(result.sendAmount) < Number(result.minimumSend ?? 0)
    || Number(result.receiveAmount) < Number(result.minimumReceive ?? 0)) {
    throw new UserError(422, 'This amount is below the minimum for this coin. Try another coin.');
  }
  return { sendAmount: trimZeros(String(result.sendAmount)), receiveAmount: trimZeros(String(result.receiveAmount)) };
}

/**
 * Creates the Husher order. The hold is taken in one atomic update, so of two people paying the same link at once,
 * only one gets an address. `replaces` lets the current payer switch coin without waiting for their own hold to end.
 */
export async function startPayment(husher: Husher, request: WithPayments, pay: Asset, replaces?: string) {
  assertPayable(request);
  if (!request.addressEnc) throw new UserError(410, 'This link can no longer be paid. Ask for a new one.');
  const amounts = await quote(husher, request, pay);
  const id = randomId();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + HOLD_MS);
  const { count } = await db.request.updateMany({
    where: {
      id: request.id,
      cancelledAt: null,
      OR: [{ heldUntil: { lt: now } }, ...(replaces ? [{ heldBy: replaces }] : [])],
    },
    data: { heldBy: id, heldUntil: expiresAt },
  });
  if (!count) throw new UserError(409, 'Someone already has a payment address for this link. It frees up within an hour if they do not pay.');

  let orderId: string;
  try {
    orderId = await husher.createOrder({
      pay, receive: receiveAsset(request)!, amount: amounts.sendAmount, address: decrypt(request.addressEnc),
    });
  } catch (err) {
    await db.request.updateMany({
      where: { id: request.id, heldBy: id }, data: { heldBy: request.heldBy, heldUntil: request.heldUntil },
    });
    throw err;
  }
  // Saved before the deposit address is known: if the next call fails, polling picks the address up later.
  const payment = await db.payment.create({
    data: {
      id, requestId: request.id, orderEnc: encrypt(orderId), payToken: pay.token, payNetwork: pay.network,
      ...amounts, expiresAt, checkedAt: new Date(0),
    },
  });
  if (replaces) {
    await db.payment.updateMany({ where: { id: replaces, requestId: request.id }, data: { expiresAt: now } });
  }
  return refresh(husher, request, payment);
}

/** Updates a payment from Husher. Runs on page views, so no background worker is needed on hosts that sleep. */
export async function refresh(husher: Husher, request: Request, payment: Payment): Promise<Payment> {
  if (TERMINAL.includes(payment.status) || Date.now() - payment.checkedAt.getTime() < RECHECK_MS) return payment;
  let order;
  try {
    order = await husher.getOrder(decrypt(payment.orderEnc));
  } catch (err) {
    console.error(`Status check failed for a payment: ${redact((err as Error).message)}`);
    return payment;
  }
  const status = STATUS[String(order.status).toLowerCase()] ?? payment.status;
  const payoutTxUrls = [order.hashOutUrl ?? []].flat();
  const update = db.payment.updateMany({
    // A slow reply must not move a finished payment backwards.
    where: { id: payment.id, status: { notIn: TERMINAL } },
    data: {
      status,
      depositEnc: status !== 'awaiting' ? null
        : order.sendAddress ? encrypt(JSON.stringify([order.sendAddress, order.sendTag ?? null])) : payment.depositEnc,
      payoutTxEnc: request.kind === 'request' && payoutTxUrls.length ? encrypt(JSON.stringify(payoutTxUrls)) : null,
      receiveAmount: order.receiveAmount ? trimZeros(String(order.receiveAmount)) : payment.receiveAmount,
      checkedAt: new Date(),
    },
  });
  const eraseAddress = db.request.updateMany({ where: { id: request.id }, data: { addressEnc: null } });
  const writes: Prisma.PrismaPromise<unknown>[] = status === 'complete' ? [update, eraseAddress] : [update];
  await db.$transaction(writes);
  return db.payment.findUniqueOrThrow({ where: { id: payment.id } });
}

export async function refreshAll<T extends WithPayments>(husher: Husher, request: T): Promise<T> {
  const payments = await Promise.all(request.payments.map((p) => (
    // shortcut: abandoned payments stop being checked after a week, use a Husher webhook if one is ever offered.
    p.status === 'awaiting' && Date.now() - p.createdAt.getTime() > STALE_MS ? p : refresh(husher, request, p))));
  return { ...request, payments };
}

/** Husher messages can quote addresses and order IDs, which must not end up in logs. */
export const redact = (message: string) => message.replace(/[A-Za-z0-9_-]{20,}|order\/\S+/g, '[hidden]');

// The views below are the privacy boundary. Each lists its fields, so nothing new leaks by accident.
// The payer never gets the receiver's coin, address or payout transaction, even when the payer owns the link.
// The receiver never gets the payer's coin, deposit address or deposit transaction.

const base = (request: WithPayments) => ({
  amountUsdt: request.amountUsdt, note: request.note, status: requestStatus(request),
});

export const payerRequestView = (request: FullRequest): PayerRequestView => ({
  ...base(request), kind: request.kind as Kind, toName: request.kind === 'send' ? 'your receiver' : request.user.name,
});

export const claimView = (request: FullRequest): ClaimView => ({ ...base(request), fromName: request.user.name });

/** `request` decides whether the deposit address is still safe to show: not once it was paid otherwise or cancelled. */
export function payerPaymentView(payment: Payment, request: WithPayments): Omit<PayerPaymentView, 'qr'> {
  const closed = ['paid', 'processing', 'cancelled'].includes(requestStatus(request));
  const expired = payment.status === 'awaiting' && (closed || payment.expiresAt <= new Date());
  const [depositAddress, depositTag]: [string | null, string | null] = payment.depositEnc && !expired
    ? JSON.parse(decrypt(payment.depositEnc)) : [null, null];
  return {
    id: payment.id,
    status: payment.status as PaymentStatus,
    expired,
    payToken: payment.payToken,
    networkName: findAsset(`${payment.payToken}:${payment.payNetwork}`)?.networkName ?? payment.payNetwork,
    sendAmount: payment.sendAmount,
    depositAddress,
    depositTag,
  };
}

export function ownerView(request: WithPayments): OwnerView {
  const shared = {
    ...base(request), slug: request.slug, kind: request.kind as Kind, createdAt: request.createdAt.toISOString(),
  };
  if (request.kind !== 'request') {
    return { ...shared, receive: null, address: null, receiveAmount: null, payoutTxUrls: [] };
  }
  const paid = request.payments.find((p) => p.status === 'complete');
  return {
    ...shared,
    receive: receiveAsset(request) ?? null,
    address: request.addressEnc && decrypt(request.addressEnc),
    receiveAmount: paid?.receiveAmount ?? null,
    payoutTxUrls: paid?.payoutTxEnc ? JSON.parse(decrypt(paid.payoutTxEnc)) : [],
  };
}
