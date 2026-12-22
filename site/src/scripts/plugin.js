import { t } from '../i18n/index.js';

// The way back to the same results, taken from the page the visitor came from (spec, R14).
const back = document.querySelector('#back');
const from = document.referrer && new URL(document.referrer);
if (from && from.origin === location.origin && from.pathname === new URL(back.href).pathname && from.search) {
  back.href = from.pathname + from.search;
  const q = from.searchParams.get('q')?.trim();
  back.querySelector('span').textContent = q ? t('plugin.backToQuery', { query: q }) : t('plugin.backToResults');
}

const announce = document.querySelector('#copied');
for (const button of document.querySelectorAll('[data-copy]')) {
  let timer;
  button.addEventListener('click', async () => {
    let message = t('install.copied');
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
    } catch {
      message = t('install.copyFailed');
    }
    button.textContent = message;
    announce.textContent = message;
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.textContent = t('install.copy');
      announce.textContent = '';
    }, 2000);
  });
}
