import { crestOf, crestSvg } from './crests.js';
import { CARE, FIELDWORK_PREFIX, JOURNAL_SIZE, MAX_BOND, TRAILS, companionKey, createFieldwork, familiarCompanion } from './fieldwork.js';

const trailById = new Map(TRAILS.map((trail) => [trail.id, trail]));
const esc = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const scene = (trail) => `<span class="fieldwork-scene" data-scene="${trail.scene}" aria-hidden="true"></span>`;
const remaining = (ms) => {
  const seconds = Math.ceil(ms / 1000);
  if (seconds >= 3600) return `${Math.ceil(seconds / 3600)}h`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

function journey(active) {
  const trail = trailById.get(active.trail);
  return `<section class="fieldwork-journey" ${active.remaining ? '' : 'data-ready'} aria-labelledby="fieldwork-trip-name">
    ${scene(trail)}
    <div><h3 id="fieldwork-trip-name">${esc(active.name)} ${active.remaining ? 'is exploring' : 'is back'}</h3>
    <p>${active.remaining ? trail.underway : `See what they brought back from ${trail.name}.`}</p>
    ${active.remaining ? `<div class="fieldwork-countdown"><progress aria-label="Outing progress" value="${active.ends - active.started - active.remaining}" max="${active.ends - active.started}"></progress><span data-remaining aria-hidden="true">${remaining(active.remaining)}</span></div>`
      : `<button type="button" class="fieldwork-primary" data-action="claim" data-trip="${esc(active.id)}">See what they found</button>`}
    </div>
  </section>`;
}

function companionCard({ selected, residents, pet, active, pinecone, careRemaining }, lastCare) {
  const labels = new Map();
  for (const companion of residents) labels.set(companion.name, (labels.get(companion.name) ?? 0) + 1);
  const choices = residents.map((companion) => {
    const suffix = labels.get(companion.name) > 1 ? ` · ${companion.mint?.slice(-5) ?? 'SOL'}` : '';
    return `<option value="${companion.key}" ${companion.key === selected.key ? 'selected' : ''}>${esc(companion.name)}${suffix}</option>`;
  }).join('');
  const actions = (pinecone ? ['brush', 'pinecone'] : ['brush', 'toss']).map((id) => (
    `<button type="button" data-action="care" data-id="${id}" data-companion="${selected.key}" ${active?.key === selected.key ? 'disabled' : ''}>${CARE[id].label}</button>`
  )).join('');
  const reaction = lastCare?.companion.key === selected.key ? lastCare : null;
  const expression = CARE[pet.action]?.expression ?? 'curious';
  const feedback = reaction ? `${esc(selected.name)} ${reaction.reaction}${reaction.earned ? ' +1 bond' : ''}` : '';
  const bondText = pet.bond >= MAX_BOND ? 'Fully bonded' : careRemaining ? `Next care bond in ${careRemaining >= 3600_000 ? remaining(careRemaining) : `${Math.ceil(careRemaining / 60_000)} min`}` : 'Care earns 1 bond';
  return `<section class="fieldwork-companion" ${reaction ? 'data-responding' : ''}>
    <div class="fieldwork-companion-id">
      <div class="fieldwork-portrait" data-expression="${expression}" aria-hidden="true">${crestSvg({ ...crestOf(selected), logo: null })}<span>${pet.mood === 'playful' ? '✦' : '☺'}</span></div>
      <div class="fieldwork-companion-select"><label for="fieldwork-companion">Companion</label><select id="fieldwork-companion" data-focus="companion">${choices}</select>
      <div class="fieldwork-bond" aria-label="Bond ${pet.bond} of ${MAX_BOND}"><b>Bond ${pet.bond}/${MAX_BOND}</b><span aria-hidden="true">${'<i class="filled"></i>'.repeat(pet.bond)}${'<i></i>'.repeat(MAX_BOND - pet.bond)}</span></div></div>
    </div>
    <div class="fieldwork-care">${actions}</div>
    <p class="fieldwork-mood"><b>${pet.mood === 'playful' ? 'Playful pace' : 'Calm pace'}</b> · <span data-care-clock>${bondText}</span></p>
    ${feedback ? `<p class="fieldwork-feedback">${feedback}</p>` : ''}
  </section>`;
}

function outings({ trailOptions, active, pet, journal, selected }) {
  const starterDone = journal.some(({ trail }) => trail === 'gate');
  const choices = trailOptions.filter((trail) => trail.minutes || !starterDone).map((trail) => {
    const description = trail.locked || (trail.recorded ? 'Page logged · revisit' : trail.hint);
    return `<li><button type="button" class="fieldwork-trail" data-action="send" data-id="${trail.id}" data-companion="${selected.key}" ${trail.available ? '' : 'disabled'}>
      ${scene(trail)} <span class="fieldwork-trail-info"><b>${trail.name}</b><small>${description}</small></span>
      <span class="fieldwork-duration">${trail.minutes ? `${trail.minutes} min` : 'Instant'}</span></button></li>`;
  }).join('');
  const pace = pet.mood === 'playful' ? 'Playful' : 'Calm';
  const hint = active ? 'One outing at a time.' : starterDone ? `${pace} pace shapes what your companion finds.` : 'Try the Gate Loop for your first find.';
  return `<section class="fieldwork-outings"><h3>Choose a trail</h3><p>${hint}</p><ul>${choices}</ul></section>`;
}

function findPage(entry, { isNew, earned, unlockedPinecone } = {}) {
  const trail = trailById.get(entry.trail);
  const find = trail.finds[entry.find];
  const caption = `${trail.name} · ${esc(entry.name)} · ${date.format(entry.recorded)}`;
  const reward = [earned ? `+${earned} bond` : '', unlockedPinecone ? 'Pinecone play unlocked' : '', isNew && entry.trail === 'tide' ? 'Lantern Ridge mapped' : ''].filter(Boolean).join(' · ');
  return `<article class="fieldwork-page">
    <div class="fieldwork-postcard">${scene(trail)}<p>${caption}</p></div>
    <div class="fieldwork-page-text"><h3 tabindex="-1" data-focus="find">${find.name}</h3><p>${find.story}</p>
    ${reward ? `<p class="fieldwork-reward">${reward}</p>` : ''}</div>
  </article>`;
}

function journalList(entries) {
  if (!entries.length) return '<p class="fieldwork-empty">Your journal is empty. Take the Gate Loop to record your first find.</p>';
  const pages = entries.map((entry) => {
    const trail = trailById.get(entry.trail);
    return `<li><button type="button" class="fieldwork-trail" data-action="read" data-id="${entry.trail}:${entry.find}">
      ${scene(trail)} <span class="fieldwork-trail-info"><b>${trail.finds[entry.find].name}</b><small>${trail.name} · ${esc(entry.name)}</small></span>
      <span class="fieldwork-duration">${date.format(entry.recorded)}</span></button></li>`;
  }).join('');
  return `<ul class="fieldwork-entries" aria-label="Recorded finds">${pages}</ul>`;
}

export function mountFieldwork({ owner, storage, homeTrigger, familiarTrigger, onReaction, artFor, now } = {}) {
  let game = createFieldwork({ owner, storage, now });
  const dialog = document.createElement('dialog');
  dialog.className = 'fieldwork';
  dialog.id = 'fieldwork-dialog';
  dialog.setAttribute('aria-labelledby', 'fieldwork-title');
  dialog.innerHTML = `<header class="fieldwork-header"><h2 id="fieldwork-title" tabindex="-1">Fieldwork</h2><button type="button" class="fieldwork-close" data-action="close" aria-label="Close fieldwork">×</button></header>
    <nav class="fieldwork-nav" aria-label="Fieldwork"><button type="button" data-action="explore" aria-pressed="true">Explore</button><button type="button" data-action="journal" aria-pressed="false">Journal <span></span></button><a href="#/home/photos" aria-haspopup="dialog">Photo album</a></nav>
    <div class="fieldwork-body"></div><p class="fieldwork-live" aria-live="polite" aria-atomic="true"></p>`;
  document.body.append(dialog);
  const body = dialog.querySelector('.fieldwork-body');
  const live = dialog.querySelector('.fieldwork-live');
  const title = dialog.querySelector('#fieldwork-title');
  const explore = dialog.querySelector('[data-action="explore"]');
  const journal = dialog.querySelector('[data-action="journal"]');
  let mode = 'explore';
  let latestFind = null;
  let reading = null;
  let lastCare = null;
  let familiar = null;
  let trigger = null;
  let timer;
  let loading = false;

  const announce = (message) => { live.textContent = message; };

  function updateTriggers({ residents, active }) {
    const companion = familiarCompanion(residents, familiar);
    const status = active ? (active.remaining ? 'Out exploring' : 'A find is ready') : '';
    if (homeTrigger) {
      homeTrigger.dataset.fieldwork = active ? (active.remaining ? 'away' : 'ready') : '';
      homeTrigger.setAttribute('aria-label', status ? `Fieldwork. ${status}` : 'Fieldwork');
      homeTrigger.title = status ? `Fieldwork · ${status}` : 'Fieldwork';
    }
    if (familiarTrigger) {
      familiarTrigger.hidden = !companion;
      const currentStatus = companion && active?.key === companionKey(companion) ? status : '';
      familiarTrigger.setAttribute('aria-label', currentStatus ? `Play & explore. ${currentStatus}` : 'Play & explore');
      familiarTrigger.dataset.fieldwork = currentStatus ? homeTrigger?.dataset.fieldwork ?? (active.remaining ? 'away' : 'ready') : '';
    }
  }

  function schedule(view) {
    clearTimeout(timer);
    const away = view.active?.remaining;
    if (!away) return;
    timer = setTimeout(tick, dialog.open ? Math.min(away, 1000) : away);
  }

  function tick() {
    const view = game.view();
    updateTriggers(view);
    if (dialog.open && view.active && !view.active.remaining) {
      render(view);
      announce(`${view.active.name} is back. A find is ready.`);
    } else if (dialog.open && view.active) {
      const counter = body.querySelector('[data-remaining]');
      const progress = body.querySelector('progress');
      if (counter && progress) {
        counter.textContent = remaining(view.active.remaining);
        progress.value = progress.max - view.active.remaining;
      }
    } else if (dialog.open && body.querySelector('[data-remaining]')) {
      render(view);
    }
    schedule(view);
  }

  function render(view = game.view()) {
    updateTriggers(view);
    schedule(view);
    if (!dialog.open) return;
    const focus = dialog.contains(document.activeElement) ? document.activeElement.dataset : {};
    explore.setAttribute('aria-pressed', String(mode === 'explore'));
    journal.setAttribute('aria-pressed', String(mode === 'journal'));
    journal.lastElementChild.textContent = `${view.journal.length}/${JOURNAL_SIZE}`;
    const notice = view.sessionOnly ? '<p class="fieldwork-storage" role="status">Device storage is unavailable. Progress lasts until you close this page.</p>' : '';
    const empty = loading ? 'Reading park residents…' : 'Fieldwork companions come from the park wallet. No residents are available.';
    const report = latestFind ? `<section class="fieldwork-return">${findPage(latestFind.entry, latestFind)}<div class="fieldwork-return-actions"><button type="button" data-action="explore">Back to trails</button><button class="fieldwork-primary" type="button" data-action="journal">Open journal</button></div></section>` : '';
    if (mode === 'journal') {
      body.innerHTML = notice + (reading ? `<button type="button" class="fieldwork-back" data-action="pages">‹ All journal pages</button>${findPage(reading)}` : journalList(view.journal));
    } else {
      body.innerHTML = notice + (report || ((view.active ? journey(view.active) : '') + (view.selected
        ? companionCard(view, lastCare) + outings(view)
        : `<p class="fieldwork-empty">${empty}</p>`)));
      const portrait = body.querySelector('.fieldwork-portrait');
      const artwork = portrait && artFor?.(view.selected);
      if (typeof artwork === 'string' && artwork) {
        const img = document.createElement('img');
        img.alt = '';
        img.addEventListener('load', () => portrait.classList.add('has-art'), { once: true });
        img.src = artwork;
        portrait.prepend(img);
      }
    }
    // Keep an active keyboard control across state updates and roster refreshes.
    const match = [...body.querySelectorAll('button:not(:disabled), select')].find((item) => (
      focus.focus && item.dataset.focus === focus.focus || focus.action && item.dataset.action === focus.action && item.dataset.id === focus.id
    ));
    if (match) match.focus({ preventScroll: true });
  }

  function goTo(section, focus = null) {
    mode = section;
    latestFind = null;
    reading = null;
    render();
    dialog.scrollTop = 0;
    focus?.focus({ preventScroll: true });
  }

  function act(button) {
    if (!dialog.open || !button.isConnected || button.disabled) return;
    const { action, id, companion } = button.dataset;
    if (action === 'care') {
      lastCare = game.care(id, companion);
      if (lastCare) {
        render();
        announce(`${lastCare.companion.name} ${lastCare.reaction}${lastCare.earned ? ' Bond increased.' : ''}`);
        onReaction?.(lastCare);
      }
    }
    if (action === 'send') {
      const trip = game.send(id, companion);
      if (!trip) { render(); return; }
      lastCare = null;
      render();
      dialog.scrollTop = 0;
      const destination = body.querySelector('[data-action="claim"]') ?? body.querySelector('h3');
      if (destination?.matches('h3')) destination.setAttribute('tabindex', '-1');
      destination?.focus({ preventScroll: true });
      announce(trip.started === trip.ends ? `${trip.name} is back. A find is ready.` : `${trip.name} headed out to ${trailById.get(id).name}.`);
    }
    if (action === 'claim') {
      latestFind = game.claim(button.dataset.trip);
      render();
      if (latestFind) {
        dialog.scrollTop = 0;
        body.querySelector('[data-focus="find"]')?.focus({ preventScroll: true });
        announce(latestFind.isNew ? 'New find recorded in the journal.' : 'You revisited a journal page.');
      }
    }
  }

  function mutate(operation) {
    // Serialize read + write across browser tabs when the platform supports Web Locks.
    const locks = globalThis.navigator?.locks;
    const requestedOwner = owner;
    if (locks) void locks.request(`${FIELDWORK_PREFIX}${owner}`, () => { if (owner === requestedOwner) operation(); });
    else operation();
  }

  dialog.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    if (action === 'close') dialog.close();
    if (action === 'explore') goTo('explore', explore);
    if (action === 'journal' || action === 'pages') goTo('journal', journal);
    if (action === 'read') {
      reading = game.view().journal.find((entry) => `${entry.trail}:${entry.find}` === id) ?? null;
      render();
      dialog.scrollTop = 0;
      body.querySelector('[data-focus="find"]')?.focus({ preventScroll: true });
    }
    if (['send', 'care', 'claim'].includes(action)) {
      mutate(() => act(button));
    }
  });
  dialog.addEventListener('change', (event) => {
    if (event.target.id !== 'fieldwork-companion') return;
    const selection = event.target.value;
    mutate(() => {
      if (!dialog.open) return;
      game.select(selection);
      lastCare = null;
      render();
    });
  });
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    schedule(game.view());
    trigger?.focus({ preventScroll: true });
    trigger = null;
  });

  function open(resident = null, source = null) {
    if (dialog.open) return;
    trigger = source;
    if (resident) game.select(companionKey(resident));
    mode = 'explore';
    latestFind = null;
    lastCare = null;
    reading = null;
    announce('');
    dialog.showModal();
    render();
    dialog.scrollTop = 0;
    title.focus({ preventScroll: true });
  }

  for (const button of [homeTrigger, familiarTrigger]) {
    button?.setAttribute('aria-haspopup', 'dialog');
    button?.setAttribute('aria-controls', dialog.id);
  }
  homeTrigger?.addEventListener('click', () => open(null, homeTrigger));
  familiarTrigger?.addEventListener('click', () => open(familiarCompanion(game.view().residents, familiar), familiarTrigger));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  globalThis.addEventListener('storage', (event) => { if (event.key === `${FIELDWORK_PREFIX}${encodeURIComponent(owner)}`) render(); });
  render();

  return {
    setOwner(next) {
      if (owner === next) return;
      if (dialog.open) dialog.close();
      owner = next;
      game = createFieldwork({ owner, storage, now });
      mode = 'explore';
      latestFind = reading = lastCare = familiar = null;
      loading = true;
      render();
    },
    update({ residents, familiar: current, loading: pending } = {}) {
      if (residents !== undefined) game.setResidents(residents);
      if (current !== undefined) familiar = current;
      if (pending !== undefined) loading = pending;
      render();
    },
    open,
    close() { if (dialog.open) dialog.close(); },
  };
}
