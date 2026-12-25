import type { Asset, Config } from '../src/types.d.ts';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
class Html {
  constructor(readonly value: string) {}

  toString() { return this.value; }
}

/** Tagged template that escapes every value, except nested html`` results. */
export const html = (parts: TemplateStringsArray, ...values: unknown[]) => new Html(parts.reduce((out, part, i) => {
  const safe = [values[i - 1] ?? ''].flat()
    .map((v) => (v instanceof Html ? v.value : String(v).replace(/[&<>"']/g, (c) => ESCAPES[c]!)));
  return out + safe.join('') + part;
}));

export function $<T extends HTMLElement = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element ${selector}`);
  return element;
}

export const draw = (element: HTMLElement, content: Html | Html[]) => {
  element.innerHTML = [content].flat().map((c) => c.value).join('');
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}

export async function api<T = unknown>(path: string, body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, body && {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError('No connection. Check your internet and try again.', 0);
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) {
    throw new ApiError(json?.error ?? 'The server is starting up. Try again in a minute.', res.status, json?.code);
  }
  return json;
}

/** Runs a form's action with the button disabled, showing any error in the form's .error element. */
export function onSubmit(form: HTMLFormElement, action: (data: Record<string, string>) => unknown) {
  const button = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const error = form.querySelector('.error')!;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    button.disabled = true;
    try {
      await action(Object.fromEntries(new FormData(form)) as Record<string, string>);
    } catch (err) {
      error.textContent = (err as Error).message;
    } finally {
      button.disabled = false;
    }
  });
}

export function fillAssets(select: HTMLSelectElement, assets: Asset[], selected?: string) {
  select.replaceChildren(...assets.map((a) => new Option(`${a.token} on ${a.networkName}`, a.id)));
  select.value = selected ?? 'SOL:SOL';
  if (select.selectedIndex < 0) select.selectedIndex = 0; // The preferred coin can be paused.
}

export async function loadConfig() {
  const config = await api<Config>('/config');
  if (config.demo) {
    document.body.insertAdjacentHTML('afterbegin',
      '<p class="demo">Demo mode: prices and payments are simulated. Do not send real funds.</p>');
  }
  return config;
}

document.addEventListener('click', async (event) => {
  const button = (event.target as Element).closest<HTMLElement>('[data-copy]');
  if (!button || button.dataset.busy) return;
  const label = button.textContent;
  button.dataset.busy = 'yes';
  try {
    await navigator.clipboard.writeText(button.dataset.copy!);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Copy failed';
  }
  setTimeout(() => { button.textContent = label; delete button.dataset.busy; }, 1500);
});
