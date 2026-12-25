import { $, fillAssets, loadConfig, onSubmit } from './ui.ts';

const form = $<HTMLFormElement>('#draft');
const amount = $<HTMLInputElement>('[name=amountUsdt]');
form.addEventListener('input', () => { $('#amount').textContent = amount.value || '0'; });
onSubmit(form, (draft) => {
  sessionStorage.setItem('draft', JSON.stringify(draft));
  location.href = '/app';
});

const { assets } = await loadConfig();
fillAssets($('#asset'), assets.filter((a) => a.canReceive));
