import { escapeHtml as esc } from './type.js';
import { fromRawAmount } from './wallet-amount.js';

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const displayDate = (time) => Number.isFinite(Date.parse(time)) ? dates.format(new Date(time)) : '';
const headings = { present: 'In park', away: 'Away', empty: 'Seen at zero' };
const emptyText = {
  present: 'No residents recorded for this wallet yet.',
  away: 'No departures recorded on this device.',
  empty: 'No accounts recorded only at zero.',
};

export function historyNotice(previous, entries) {
  const left = [];
  const returned = [];
  for (const entry of entries) {
    const old = previous.get(entry.key);
    if (!old?.everHeld) continue;
    if (old.status === 'present' && entry.status !== 'present') left.push(entry);
    if (old.status !== 'present' && entry.status === 'present') returned.push(entry);
  }
  if (!left.length && !returned.length) return '';
  if (left.length && returned.length) return `${left.length} left the park · ${returned.length} returned.`;
  const changes = left.length ? left : returned;
  const subject = changes.length === 1 ? changes[0].name : `${changes.length} creatures`;
  return `${subject} ${left.length ? 'left the park.' : 'returned to the park.'}`;
}

export function groupHistory(entries) {
  const groups = { present: [], away: [], empty: [] };
  for (const entry of entries) {
    const group = entry.status === 'present' ? 'present' : entry.everHeld ? 'away' : 'empty';
    groups[group].push(entry);
  }
  for (const rows of Object.values(groups)) {
    rows.sort((a, b) => Date.parse(b.since) - Date.parse(a.since) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  }
  return groups;
}

export function historyRow(entry, { holding, portrait, stakeUnknown = false, balanceUnknown = false } = {}) {
  const present = entry.status === 'present';
  const amount = present ? fromRawAmount(holding?.amountRaw, holding?.decimals) : null;
  const account = entry.key === 'solana' ? 'Native SOL' : entry.key;
  let detail;
  if (present) {
    const balance = amount === null ? '' : `${amount} ${entry.symbol}`;
    const observed = entry.lastReturnedAt ? `Returned · ${displayDate(entry.lastReturnedAt)}` : `First seen · ${displayDate(entry.since)}`;
    detail = [balance, stakeUnknown ? 'Staking unverified' : balanceUnknown ? 'Balance unverified' : '', observed].filter(Boolean).join(' · ');
  } else {
    const reason = entry.status === 'closed' ? 'No token account found' : entry.everHeld ? 'Balance reached zero' : 'Observed at zero';
    const date = displayDate(entry.lastDepartedAt ?? entry.since);
    detail = entry.everHeld ? `${reason} · Left park ${date}` : `${reason} · Seen ${date}`;
  }
  const picture = portrait ? `<img src="${esc(portrait)}" alt="" width="42" height="42" loading="lazy">` : esc([...entry.symbol].slice(0, 2).join(''));
  const body = `<span class="history-portrait" aria-hidden="true">${picture}</span><span class="history-identity"><strong>${esc(entry.name)}</strong><small>${esc(detail)}</small><code>${esc(account)}</code></span>`;
  return `<li>${present ? `<a href="#/f/${esc(encodeURIComponent(entry.id))}">${body}</a>` : `<div>${body}</div>`}</li>`;
}

export function mountHabitatHistory({ dialog, trigger, onClose, getModel }) {
  const filters = [...dialog.querySelectorAll('[data-history-group]')];
  const list = dialog.querySelector('ul');
  const more = dialog.querySelector('[data-history-more]');
  const source = dialog.querySelector('[data-history-source]');
  let group = 'present';
  let limit = 30;
  let lastHtml;

  function draw(model) {
    const groups = groupHistory(model.entries);
    for (const button of filters) {
      const key = button.dataset.historyGroup;
      button.textContent = `${headings[key]} (${groups[key].length})`;
      button.setAttribute('aria-pressed', String(group === key));
    }
    const context = model.connected ? 'Your wallet' : 'Preview wallet';
    const checked = displayDate(model.checkedAt);
    source.textContent = `${context} · ${model.offline ? 'Saved on this device' : 'Observed on this device'}${checked ? ' · ' + checked : ''}`;
    const rows = groups[group];
    list.setAttribute('aria-label', headings[group]);
    const html = rows.length ? rows.slice(0, limit).map(entry => historyRow(entry, model.details(entry))).join('') : `<li class="history-empty">${emptyText[group]}</li>`;
    if (html !== lastHtml) {
      const focused = list.contains(document.activeElement) ? document.activeElement.getAttribute('href') : null;
      list.innerHTML = html;
      if (focused) [...list.querySelectorAll('a')].find(link => link.getAttribute('href') === focused)?.focus({ preventScroll:true });
      lastHtml = html;
    }
    more.hidden = limit >= rows.length;
  }
  for (const button of filters) button.addEventListener('click', () => {
    group = button.dataset.historyGroup;
    limit = 30;
    draw(getModel());
  });
  more.addEventListener('click', () => { limit += 30; draw(getModel()); });
  dialog.querySelector('[data-history-close]').addEventListener('click', onClose);
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); onClose(); });
  return {
    show(open) {
      if (!open) {
        if (dialog.open) { dialog.close(); if (location.hash === '#/home') trigger.focus({ preventScroll:true }); }
        return;
      }
      const model = getModel();
      if (!dialog.open) {
        group = model.entries.some(entry => entry.everHeld && entry.status !== 'present') ? 'away'
          : model.entries.some(entry => entry.status === 'present') ? 'present' : model.entries.length ? 'empty' : 'present';
        limit = 30;
        dialog.showModal();
        dialog.scrollTop = 0;
      }
      draw(model);
    },
  };
}
