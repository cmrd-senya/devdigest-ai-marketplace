// The way back to the same results, taken from the page the visitor came from (spec, R14).
const back = document.querySelector('#back');
const from = document.referrer && new URL(document.referrer);
if (from && from.origin === location.origin && from.pathname === new URL(back.href).pathname && from.search) {
  back.href = from.pathname + from.search;
  const q = from.searchParams.get('q')?.trim();
  back.querySelector('span').textContent = q ? `До результатів за запитом «${q}»` : 'До результатів';
}

const announce = document.querySelector('#copied');
for (const button of document.querySelectorAll('[data-copy]')) {
  let timer;
  button.addEventListener('click', async () => {
    let message = 'Скопійовано';
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
    } catch {
      message = 'Не вдалося';
    }
    button.textContent = message;
    announce.textContent = message;
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.textContent = 'Копіювати';
      announce.textContent = '';
    }, 2000);
  });
}
