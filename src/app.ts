import { fileURLToPath } from 'node:url';
import type { User } from '@prisma/client';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import QRCode from 'qrcode';
import { isValidAddress } from './address.ts';
import { ASSETS, findAsset } from './assets.ts';
import { db } from './db.ts';
import { HusherError, type Husher } from './husher.ts';
import {
  USDT, UserError, assertCanReceive, assertPayable, claimView, liveAssets, ownerView, payerPaymentView, payerRequestView, quote, redact, refresh,
  refreshAll, startPayment, type FullRequest,
} from './payments.ts';
import { encrypt, fingerprint, hashPassword, randomId, sha256, verifyPassword } from './secrets.ts';
import type { Config, PayerPaymentView } from './types.d.ts';

const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));
const COOKIE = 'hw_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_USDT = 15; // Husher's minimum is 12 (December 2026); the margin allows for price moves.
const MAX_USDT = 10_000;
const production = process.env.NODE_ENV === 'production';
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: production, path: '/' } as const;

const limit = (minutes: number, max: number) => rateLimit({
  windowMs: minutes * 60_000,
  limit: max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Wait a few minutes and try again.' },
});

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

function requireAsset(id: unknown) {
  const asset = findAsset(id);
  if (!asset) throw new UserError(400, 'Choose a coin from the list.');
  return asset;
}

/** The coin and address someone wants to be paid at. */
function requirePayout(body: Record<string, unknown>) {
  const asset = requireAsset(body.asset);
  const address = text(body.address);
  if (!isValidAddress(asset.network, address)) {
    throw new UserError(400, `That is not a valid ${asset.networkName} address. Copy it again from your wallet.`);
  }
  return { asset, address };
}

const sessionToken = (req: Request) => req.headers.cookie?.match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`))?.[1];

async function requireUser(req: Request): Promise<User> {
  const token = sessionToken(req);
  const session = token ? await db.session.findUnique({ where: { id: sha256(token) } }) : null;
  const user = session && session.expiresAt > new Date()
    ? await db.user.findUnique({ where: { id: session.userId } }) : null;
  if (!user) throw new UserError(401, 'Log in to continue.');
  return user;
}

async function logIn(res: Response, user: User) {
  const token = randomId(32);
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.session.create({
    data: { id: sha256(token), userId: user.id, expiresAt: new Date(Date.now() + SESSION_MS) },
  });
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_MS });
  res.json({ name: user.name });
}

async function findRequest(slug: string): Promise<FullRequest> {
  const request = await db.request.findUnique({ where: { slug }, include: { user: true, payments: true } });
  if (!request) throw new UserError(404, 'This link does not exist. Check it and try again.');
  return request;
}

/** Anyone may pay a request, but only its creator may pay a send link: the receiver holds that link too. */
async function findPayable(req: Request, slug: string) {
  const request = await findRequest(slug);
  if (request.kind === 'send' && (await requireUser(req)).id !== request.userId) {
    throw new UserError(403, 'Only the person who created this link can pay it.');
  }
  return request;
}

async function findClaimable(slug: string) {
  const request = await findRequest(slug);
  if (request.kind !== 'send') throw new UserError(404, 'This link does not exist. Check it and try again.');
  return request;
}

export function createApp(husher: Husher) {
  const app = express();
  app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 0));
  app.use(helmet({
    contentSecurityPolicy: {
      directives: { 'upgrade-insecure-requests': production ? [] : null },
    },
  }));

  const api = express.Router();
  api.use(limit(1, 120), express.json({ limit: '10kb' }));
  api.use((req, res, next) => { req.body ??= {}; res.set('Cache-Control', 'no-store'); next(); });

  api.get('/health', (req, res) => { res.json({ ok: true }); });
  api.get('/config', async (req, res) => {
    // Pages must still open while Husher is down. The server checks the coin again before any payment.
    const assets = await liveAssets(husher).catch(() => ASSETS.map((a) => ({ ...a, canPay: true, canReceive: true })));
    res.json({ demo: husher.demo, assets, minUsdt: MIN_USDT, maxUsdt: MAX_USDT } satisfies Config);
  });

  const authLimit = limit(15, 20);

  api.post('/signup', authLimit, async (req, res) => {
    const name = text(req.body.name);
    const email = text(req.body.email).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!name || name.length > 40) throw new UserError(400, 'Enter a name of up to 40 characters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new UserError(400, 'Enter a valid email address.');
    if (password.length < 10 || password.length > 200) throw new UserError(400, 'Use a password of at least 10 characters.');
    let user;
    try {
      user = await db.user.create({ data: { name, email, passwordHash: await hashPassword(password) } });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new UserError(409, 'This email already has an account. Log in instead.');
      throw err;
    }
    await logIn(res, user);
  });

  // Checked when the email is unknown, so response time does not reveal which emails have accounts.
  const decoyHash = hashPassword(randomId());

  api.post('/login', authLimit, async (req, res) => {
    const user = await db.user.findUnique({ where: { email: text(req.body.email).toLowerCase() } });
    const password = typeof req.body.password === 'string' ? req.body.password.slice(0, 200) : '';
    const matches = await verifyPassword(password, user?.passwordHash ?? await decoyHash);
    if (!user || !matches) throw new UserError(401, 'Email or password is incorrect.');
    await logIn(res, user);
  });

  api.post('/logout', async (req, res) => {
    const token = sessionToken(req);
    if (token) await db.session.deleteMany({ where: { id: sha256(token) } });
    res.clearCookie(COOKIE, cookieOptions).json({ ok: true });
  });

  api.get('/requests', async (req, res) => {
    const user = await requireUser(req);
    // shortcut: newest 50 only, add paging when someone has more.
    const requests = await db.request.findMany({
      where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 50, include: { payments: true },
    });
    const current = await Promise.all(requests.map((request) => refreshAll(husher, request)));
    res.json({ name: user.name, requests: current.map(ownerView) });
  });

  api.post('/requests', async (req, res) => {
    const user = await requireUser(req);
    const kind = req.body.kind === 'send' ? 'send' : 'request';
    const amount = text(req.body.amountUsdt);
    const note = text(req.body.note);
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(amount) || Number(amount) < MIN_USDT || Number(amount) > MAX_USDT) {
      throw new UserError(400, `Enter an amount from ${MIN_USDT} to ${MAX_USDT.toLocaleString('en-US')} USDT, with up to 2 decimals.`);
    }
    if (note.length > 100) throw new UserError(400, 'Keep the note under 100 characters.');
    let payout = null;
    if (kind === 'request') {
      const { asset, address } = requirePayout(req.body);
      await assertCanReceive(husher, asset);
      const addressFingerprint = fingerprint(user.id, address);
      if (!req.body.allowReuse && await db.request.findFirst({ where: { userId: user.id, addressFingerprint } })) {
        throw new UserError(409, 'You have used this address before. Anyone looking at the blockchain can link payments that go to the same address.', 'ADDRESS_REUSED');
      }
      payout = {
        receiveToken: asset.token, receiveNetwork: asset.network, addressEnc: encrypt(address), addressFingerprint,
      };
    }
    const request = await db.request.create({
      data: {
        slug: randomId(12), kind, userId: user.id, amountUsdt: String(Number(amount)), note: note || null,
        // Written as explicit nulls, because Prisma's null filter skips MongoDB fields that are missing.
        ...(payout ?? { receiveToken: null, receiveNetwork: null, addressEnc: null }),
        cancelledAt: null, heldUntil: new Date(0),
      },
      include: { payments: true },
    });
    res.status(201).json(ownerView(request));
  });

  api.post('/requests/:slug/cancel', async (req, res) => {
    const user = await requireUser(req);
    const { count } = await db.request.updateMany({
      where: { slug: req.params.slug, userId: user.id }, data: { cancelledAt: new Date(), addressEnc: null },
    });
    if (!count) throw new UserError(404, 'Request not found.');
    res.json({ ok: true });
  });

  api.get('/claim/:slug', async (req, res) => {
    res.json(claimView(await refreshAll(husher, await findClaimable(req.params.slug))));
  });

  api.post('/claim/:slug', limit(10, 20), async (req, res) => {
    const { asset, address } = requirePayout(req.body);
    const { slug, amountUsdt } = await findClaimable(req.params.slug as string);
    // Checked now, because the sender could not be told which coin was the problem.
    await quote(husher, { amountUsdt, receiveToken: asset.token, receiveNetwork: asset.network }, USDT);
    const { count } = await db.request.updateMany({
      where: { slug, receiveToken: null, cancelledAt: null },
      data: { receiveToken: asset.token, receiveNetwork: asset.network, addressEnc: encrypt(address) },
    });
    if (!count) throw new UserError(409, 'This link was already claimed or cancelled. If that was not you, tell the sender not to pay.');
    res.json(claimView(await findClaimable(slug)));
  });

  api.get('/pay/:slug', async (req, res) => { res.json(payerRequestView(await findRequest(req.params.slug))); });

  api.post('/pay/:slug/quote', limit(1, 30), async (req, res) => {
    const pay = requireAsset(req.body.asset);
    const request = await findPayable(req, req.params.slug as string);
    assertPayable(request);
    const { sendAmount } = await quote(husher, request, pay);
    res.json({ sendAmount });
  });

  api.post('/pay/:slug/payments', limit(10, 10), async (req, res) => {
    const pay = requireAsset(req.body.asset);
    // Another payer may have sent funds since the last check.
    const request = await refreshAll(husher, await findPayable(req, req.params.slug as string));
    const payment = await startPayment(husher, request, pay, text(req.body.replaces) || undefined);
    res.status(201).json({ id: payment.id });
  });

  api.get('/payments/:id', async (req, res) => {
    const found = await db.payment.findUnique({
      where: { id: req.params.id }, include: { request: { include: { payments: true } } },
    });
    if (!found) throw new UserError(404, 'Payment not found.');
    const { request, ...payment } = found;
    const view = payerPaymentView(await refresh(husher, request, payment), request);
    const qr = view.depositAddress && await QRCode.toDataURL(view.depositAddress, { margin: 1, width: 240 });
    res.json({ ...view, qr } satisfies PayerPaymentView);
  });

  api.use((req, res) => { res.status(404).json({ error: 'Not found.' }); });
  api.use((err: Error & { type?: string }, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err instanceof UserError) return res.status(err.status).json({ error: err.message, code: err.code });
    if (err.type?.startsWith('entity.')) return res.status(400).json({ error: 'The request could not be read.' });
    if (err instanceof HusherError) {
      console.error(`Husher ${err.status}: ${redact(err.message)}`);
      return res.status(502).json({
        error: err.status === 400
          ? 'This coin is not available for this payment. Try another coin.'
          : 'The exchange is not responding. Nothing was sent. Try again in a minute.',
      });
    }
    console.error(redact(err.stack ?? err.message));
    return res.status(500).json({ error: 'Something broke on our side. Try again in a minute.' });
  });

  app.use('/api', api);
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));
  app.get(['/pay/:slug', '/pay/:slug/:payment', '/claim/:slug'], (req, res) => {
    const page = req.path.startsWith('/claim/') ? 'claim.html' : 'pay.html';
    res.set('X-Robots-Tag', 'noindex').sendFile(page, { root: PUBLIC_DIR });
  });
  app.use((req, res) => { res.redirect('/'); });
  return app;
}
