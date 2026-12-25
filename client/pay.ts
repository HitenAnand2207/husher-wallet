import type { LiveAsset, PayerPaymentView, PayerRequestView, PaymentStatus, RequestStatus } from '../src/types.d.ts';
import { $, ApiError, api, draw, fillAssets, html, loadConfig, onSubmit } from './ui.ts';

const [, , slug = '', paymentId = ''] = location.pathname.split('/').map(encodeURIComponent);
const replaces = new URLSearchParams(location.search).get('replaces');
const view = $('#view');
const STEPS: [PaymentStatus, string][] = [
  ['awaiting', 'Waiting for your payment'],
  ['confirming', 'Payment seen, confirming'],
  ['exchanging', 'Converting'],
  ['sending', 'Sending to the receiver'],
  ['complete', 'Delivered'],
];
const CLOSED: Partial<Record<RequestStatus, string>> = {
  paid: 'This has already been paid.',
  processing: 'A payment is already on its way.',
  cancelled: 'This link was cancelled. Ask for a new one if you still need to pay.',
  unclaimed: 'The receiver has not entered their address yet.',
};

const heading = (request: PayerRequestView) => html`
  <h2>Pay ${request.toName}</h2>
  <p class="figure">${request.amountUsdt} USDT</p>
  ${request.note && html`<p>${request.note}</p>`}`;

function showChooser(request: PayerRequestView, assets: LiveAsset[]) {
  const closed = CLOSED[request.status];
  draw(view, html`${heading(request)}
    <dl class="facts"><div><dt>Their address</dt><dd><span class="covered" role="img" aria-label="Hidden"></span></dd></div></dl>
    ${closed ? html`<p><strong>${closed}</strong></p>` : html`
      ${request.status === 'failed' ? html`<p class="warning">An earlier payment failed. If it was yours, contact support before paying again.</p>` : ''}
      <form class="stack" id="form">
        <label>Pay with <select name="asset"></select></label>
        <p aria-live="polite" id="quote"></p>
        <p class="error" role="alert"></p>
        <button type="submit">Get payment address</button>
        <p class="small soft">You will get a one-time address for this payment. The receiver never sees yours.</p>
      </form>`}`);
  if (closed) return;
  const select = $<HTMLSelectElement>('#form select');
  const error = $('#form .error');
  fillAssets(select, assets.filter((a) => a.canPay), 'USDT:BSC');

  const updateQuote = async () => {
    const asset = select.value;
    error.textContent = '';
    $('#quote').textContent = 'Getting the price';
    let message = html``;
    let problem = '';
    try {
      const { sendAmount } = await api<{ sendAmount: string }>(`/pay/${slug}/quote`, { asset });
      message = html`You send about <strong>${sendAmount} ${asset.split(':')[0]}</strong>, plus your wallet’s network fee.`;
    } catch (err) {
      problem = (err as Error).message;
    }
    // A slower reply for a coin that is no longer selected must not replace the current one.
    if (select.value !== asset) return;
    draw($('#quote'), message);
    error.textContent = problem;
  };
  select.addEventListener('change', updateQuote);
  onSubmit($('#form'), async ({ asset }) => {
    const { id } = await api<{ id: string }>(`/pay/${slug}/payments`, { asset, replaces });
    location.href = `/pay/${slug}/${id}`;
  });
  void updateQuote();
}

function depositSteps(p: PayerPaymentView) {
  if (p.expired) {
    return html`<p class="warning"><strong>Do not send to this payment’s address any more.</strong> It has expired or been replaced.
      If you already sent, keep this page open and it will update.</p>
      <a class="button" href="/pay/${slug}">Start a new payment</a>`;
  }
  if (!p.depositAddress) return html`<p>Getting your payment address. This takes a few seconds.</p>`;
  return html`
    <div class="copyable"><div><span class="soft">Send exactly</span><br><strong>${p.sendAmount} ${p.payToken}</strong></div>
      <button class="quiet" data-copy="${p.sendAmount}">Copy amount</button></div>
    <div class="deposit"><img src="${p.qr}" alt="QR code of the payment address">
      <div class="stack"><div><span class="soft">To this ${p.networkName} address</span><br><strong class="url">${p.depositAddress}</strong></div>
      <button class="quiet" data-copy="${p.depositAddress}">Copy address</button></div></div>
    ${p.depositTag && html`<div class="copyable"><div><span class="soft">With this memo (required)</span><br><strong>${p.depositTag}</strong></div>
      <button class="quiet" data-copy="${p.depositTag}">Copy memo</button></div>`}
    <p class="warning">Send only ${p.payToken} on ${p.networkName}, in one transfer, within an hour. Another coin or network will be lost.</p>
    <p class="small"><a href="/pay/${slug}?replaces=${p.id}">Pay with a different coin</a></p>`;
}

function showPayment(request: PayerRequestView, p: PayerPaymentView) {
  const current = STEPS.findIndex(([id]) => id === p.status);
  const progress = html`<ol class="progress">${STEPS.map(([, label], i) => {
    const done = i < current || p.status === 'complete';
    return html`<li class="${done ? 'done' : i === current ? 'now' : ''}" ${i === current ? html`aria-current="step"` : ''}>${label}</li>`;
  })}</ol>`;
  draw(view, html`${heading(request)}
    ${p.status === 'awaiting' ? depositSteps(p) : ''}
    ${p.status === 'failed'
    ? html`<p class="error">The exchange could not finish this payment. Contact support with this reference: ${p.id}</p>` : progress}
    ${p.status === 'complete' ? html`<p class="status complete">The payment has been delivered.</p>` : ''}`);
}

async function pollPayment(request: PayerRequestView) {
  let last: PayerPaymentView | undefined;
  while (last?.status !== 'complete' && last?.status !== 'failed') {
    if (!document.hidden) {
      try {
        const payment = await api<PayerPaymentView>(`/payments/${paymentId}`);
        // Redraw only on change, so a copy button is not replaced mid-click.
        if (JSON.stringify(payment) !== JSON.stringify(last)) showPayment(request, payment);
        last = payment;
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) throw err;
        if (!last) draw(view, html`<p class="error">${(err as Error).message}</p>`);
      }
    }
    await new Promise((resolve) => { setTimeout(resolve, 5_000); });
  }
}

try {
  const [{ assets }, request] = await Promise.all([loadConfig(), api<PayerRequestView>(`/pay/${slug}`)]);
  document.title = `Pay ${request.toName} | Husher Wallet`;
  if (paymentId) await pollPayment(request);
  else showChooser(request, assets);
} catch (err) {
  draw(view, html`<h2>This link did not open</h2><p class="error">${(err as Error).message}</p>`);
}
