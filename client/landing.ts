import type { LiveAsset } from '../src/types.d.ts';
import { $, draw, fillAssets, html, loadConfig, onSubmit } from './ui.ts';

const form = $<HTMLFormElement>('#draft');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

function showKind() {
  const sending = new FormData(form).get('kind') === 'send';
  $('#receive').hidden = sending;
  $<HTMLSelectElement>('#asset').disabled = sending;
  $('#receiver-picks').hidden = !sending;
  $('#amount-label').textContent = sending ? 'You send' : 'They pay';
  $('#address-label').textContent = sending ? 'Their address, as you see it' : 'Your address, as the payer sees it';
}
form.addEventListener('change', showKind);
showKind(); // Browsers can restore the previous choice on reload.
onSubmit(form, (draft) => {
  sessionStorage.setItem('draft', JSON.stringify(draft));
  location.href = '/app';
});

/** Rolls each digit up from zero. */
function roll(element: HTMLElement) {
  const digits = [...element.textContent!];
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', element.textContent!);
  draw(element, digits.map((d) => html`<span><i>${Array.from({ length: Number(d) + 1 }, (_, n) => html`<b>${n}</b>`)}</i></span>`));
  for (const [i, strip] of element.querySelectorAll('i').entries()) {
    const end = { transform: `translateY(${(-100 * Number(digits[i])) / (Number(digits[i]) + 1)}%)` };
    strip.animate([{ transform: 'none' }, end], {
      duration: 1100, delay: i * 120, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both',
    });
  }
}

// Content is visible without this: it only animates as it first scrolls into view.
function reveal() {
  const observer = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      const order = [...target.parentElement!.children].indexOf(target) % 3;
      target.animate([{ opacity: 0, transform: 'translateY(48px)' }, { opacity: 1, transform: 'none' }], {
        duration: 700, delay: order * 90, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards',
      });
      target.classList.add('seen');
      const number = target.querySelector<HTMLElement>('.roll');
      if (number) roll(number);
    }
  });
  for (const element of document.querySelectorAll('section h2, .marquee, .feature, .stat, details, .closer')) observer.observe(element);
}

const card = (a: LiveAsset, copy: boolean) => html`<li ${copy ? html`aria-hidden="true"` : ''}>
  <div><span class="coin" data-coin="${a.token}">${a.token[0]}</span><p><strong>${a.token}</strong><br><small>${a.networkName}</small></p></div>
  <p>${a.canPay && a.canReceive ? 'Pay with it or receive it' : a.canPay ? 'Pay with it' : a.canReceive ? 'Receive it' : 'Paused right now'}</p></li>`;

try {
  const { assets } = await loadConfig();
  fillAssets($('#asset'), assets.filter((a) => a.canReceive));
  $('#coin-count').textContent = String(assets.length);
  // The second copy lets the loop restart without a visible jump.
  draw($('#coin-cards'), [false, true].flatMap((copy) => assets.map((a) => card(a, copy))));
} catch (err) {
  $('#draft .error').textContent = (err as Error).message;
}
if (!calm) reveal();
