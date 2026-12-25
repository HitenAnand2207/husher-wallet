import type { ClaimView, RequestStatus } from '../src/types.d.ts';
import { $, api, draw, fillAssets, html, loadConfig, onSubmit } from './ui.ts';

const slug = encodeURIComponent(location.pathname.split('/')[2] ?? '');
const view = $('#view');
const MESSAGES: Record<Exclude<RequestStatus, 'unclaimed'>, string> = {
  open: 'Address saved. Waiting for the sender to pay. If you did not enter it, tell them not to pay.',
  processing: 'The payment is on its way.',
  paid: 'Delivered. The address has been erased from our records.',
  cancelled: 'The sender cancelled this link.',
  failed: 'The exchange could not finish this payment. Ask the sender to contact support.',
};
const heading = (claim: ClaimView) => html`<h2>${claim.fromName} wants to send you</h2>
  <p class="figure">${claim.amountUsdt} USDT</p>
  ${claim.note && html`<p>${claim.note}</p>`}`;

async function follow(claim: ClaimView) {
  let current = claim;
  while (current.status !== 'unclaimed') {
    draw(view, html`${heading(current)}<p aria-live="polite"><strong>${MESSAGES[current.status]}</strong></p>`);
    if (current.status === 'paid' || current.status === 'cancelled') return;
    await new Promise((resolve) => { setTimeout(resolve, 8_000); });
    if (!document.hidden) current = await api<ClaimView>(`/claim/${slug}`).catch(() => current);
  }
}

try {
  const [{ assets }, claim] = await Promise.all([loadConfig(), api<ClaimView>(`/claim/${slug}`)]);
  document.title = `From ${claim.fromName} | Husher Wallet`;
  if (claim.status !== 'unclaimed') {
    await follow(claim);
  } else {
    draw(view, html`${heading(claim)}
      <form class="stack" id="form">
        <label>Receive it as <select name="asset"></select></label>
        <label>Your wallet address <small>Encrypted, and erased once you are paid. ${claim.fromName} never sees it or your coin.</small>
          <input name="address" autocomplete="off" spellcheck="false" required></label>
        <p class="error" role="alert"></p>
        <button type="submit">Use this address</button>
        <p class="small soft">You cannot change it afterwards, so check it carefully. For the most privacy, use an address you have not used before.</p>
      </form>`);
    fillAssets($('#form select'), assets.filter((a) => a.canReceive));
    onSubmit($('#form'), async (data) => { void follow(await api<ClaimView>(`/claim/${slug}`, data)); });
  }
} catch (err) {
  draw(view, html`<h2>This link did not open</h2><p class="error">${(err as Error).message}</p>`);
}
