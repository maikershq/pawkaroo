const WELCOME_KEY = 'zoofolio:park-welcome-seen';

function nextStep({ connected, hasResidents, empty }) {
  if (empty) return 'Plant a seed at Seedling Camp and see what visits your flowers.';
  if (!hasResidents) return 'Open Wildlife to browse the creatures you can meet.';
  if (!connected) return 'This is a preview park. Tap a habitat to meet its creature.';
  return 'Tap a habitat to meet its creature and play together.';
}

export function mountParkGuide({ store, trigger, dismiss, closeButton, intro, nextStep: hint, guideContext, dialog, onRequestClose }) {
  const page = dialog.ownerDocument;
  let visit = null;
  let welcomed = false;
  try { welcomed = store.getItem(WELCOME_KEY) === '1'; } catch { /* Use session memory. */ }

  function present() {
    if (!visit || page.hidden) return;
    if (!welcomed) {
      welcomed = true;
      intro.hidden = visit.open;
      try { store.setItem(WELCOME_KEY, '1'); } catch { /* The session still remembers. */ }
    }
    if (visit.open) {
      intro.hidden = true;
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
      trigger.focus({ preventScroll: true });
    }
  }

  dismiss.addEventListener('click', () => {
    const restoreFocus = page.activeElement === dismiss;
    intro.hidden = true;
    if (restoreFocus) trigger.focus({ preventScroll: true });
  });
  closeButton.addEventListener('click', onRequestClose);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    onRequestClose();
  });
  page.addEventListener('visibilitychange', present);

  return {
    show(context) {
      visit = context;
      const step = nextStep(context);
      hint.textContent = step;
      guideContext.textContent = step;
      present();
    },
    leave() {
      visit = null;
      intro.hidden = true;
      if (dialog.open) dialog.close();
    },
  };
}
