import type { OwnerView, RequestStatus } from '../src/types.d.ts';
import { $, ApiError, api, draw, fillAssets, html, loadConfig, onSubmit } from './ui.ts';

const STATUS: Record<RequestStatus, string> = {
  unclaimed: 'Waiting for the receiver', open: 'Waiting for payment', processing: 'Payment on its way', paid: 'Paid',
  cancelled: 'Cancelled', failed: 'Payment failed',
};
const form = $<HTMLFormElement>('#create');
const amount = $<HTMLInputElement>('[name=amountUsdt]');
const note = $<HTMLInputElement>('[name=note]');
const address = $<HTMLInputElement>('[name=address]');
const asset = $<HTMLSelectElement>('#asset');
const list = $('#list');
const listError = $('#list-error');
let links: OwnerView[] = [];
let freshSlug: string | undefined;

function nextStep(r: OwnerView) {
  const share = `${location.origin}/${r.kind === 'send' ? 'claim' : 'pay'}/${r.slug}`;
  if (r.kind === 'send' && r.status !== 'unclaimed') {
    return html`<p>Your receiver has entered their address. Check with them that it was really them before you pay.</p>
      <div class="actions"><a class="button" href="/pay/${r.slug}">Pay ${r.amountUsdt} USDT</a>
        <button class="link" data-cancel="${r.slug}">Cancel link</button></div>`;
  }
  return html`<p class="url"><a href="${share}">${share}</a></p>
    <div class="actions"><button class="quiet" data-copy="${share}">Copy link</button>
      <button class="link" data-cancel="${r.slug}">Cancel link</button></div>`;
}

const row = (r: OwnerView) => html`<li class="${r.slug === freshSlug ? 'fresh' : ''}">
  <div class="split">
    <h3>${r.receive ? `Get ${r.amountUsdt} USDT as ${r.receive.token} on ${r.receive.networkName}` : `Send ${r.amountUsdt} USDT`}</h3>
    <span class="status ${r.status}">${STATUS[r.status]}</span>
  </div>
  ${r.note && html`<p>${r.note}</p>`}
  ${r.address && html`<p class="small soft url">To ${r.address}</p>`}
  ${r.receive && r.status === 'paid' ? html`<p>You received <strong>${r.receiveAmount} ${r.receive.token}</strong>. Your address has been erased from our records.
    ${r.payoutTxUrls.filter((u) => u.startsWith('https://')).map((u) => html`<a href="${u}" target="_blank" rel="noreferrer">View transaction</a> `)}</p>` : ''}
  ${r.status === 'failed' ? html`<p class="error">The exchange could not finish this payment. Contact support before paying again.</p>` : ''}
  ${['unclaimed', 'open', 'failed'].includes(r.status) ? nextStep(r) : ''}
</li>`;

function render() {
  if (links.length) draw(list, links.map(row));
  else draw(list, html`<li>No links yet. Create your first one and it will appear here.</li>`);
}

async function load(): Promise<void> {
  try {
    const data = await api<{ name: string; requests: OwnerView[] }>('/requests');
    $('#who').textContent = data.name;
    const changed = JSON.stringify(data.requests) !== JSON.stringify(links);
    links = data.requests;
    if (changed || !links.length) render();
    listError.textContent = '';
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      location.href = '/login';
      return new Promise(() => {}); // Stop here, so the draft survives until after login.
    }
    listError.textContent = (err as Error).message;
  }
}

function showKind() {
  const sending = new FormData(form).get('kind') === 'send';
  $('#payout').hidden = sending;
  $('#send-hint').hidden = !sending;
  address.disabled = sending;
  asset.disabled = sending;
}

async function create(data: object): Promise<OwnerView | undefined> {
  try {
    return await api<OwnerView>('/requests', data);
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== 'ADDRESS_REUSED') throw err;
    return confirm(`${err.message}\n\nUse it anyway? A new address is more private.`)
      ? create({ ...data, allowReuse: true }) : undefined;
  }
}

onSubmit(form, async (data) => {
  const created = await create(data);
  if (!created) return;
  freshSlug = created.slug;
  links = [created, ...links];
  render();
  for (const field of [amount, note, address]) field.value = '';
});
for (const radio of form.querySelectorAll('[name=kind]')) radio.addEventListener('change', showKind);

list.addEventListener('click', async (event) => {
  const slug = (event.target as HTMLElement).dataset.cancel;
  if (!slug || !confirm('Cancel this link? It will stop accepting payments.')) return;
  try {
    await api(`/requests/${slug}/cancel`, {});
    await load();
  } catch (err) {
    listError.textContent = (err as Error).message;
  }
});

$('#logout').addEventListener('click', async () => {
  await api('/logout', {});
  location.href = '/';
});

const [{ assets }] = await Promise.all([loadConfig(), load()]);
const draft: { kind?: string; amountUsdt?: string; asset?: string } = JSON.parse(sessionStorage.getItem('draft') ?? '{}');
sessionStorage.removeItem('draft');
amount.value = draft.amountUsdt ?? '';
if (draft.kind === 'send') $<HTMLInputElement>('[name=kind][value=send]').checked = true;
fillAssets(asset, assets.filter((a) => a.canReceive), draft.asset);
showKind(); // Browsers can restore the previous choice on reload.
setInterval(() => { if (!document.hidden) load(); }, 10_000);
