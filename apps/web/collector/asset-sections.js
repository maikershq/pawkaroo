/** Two views of the same subject. Changing tabs never replaces the stage. */
export function mountAssetSections(root) {
  const bar = root.querySelector('[role="tablist"]');
  const tabs = [...bar.querySelectorAll('[role="tab"]')];
  const panels = tabs.map(tab => root.querySelector('#' + tab.getAttribute('aria-controls')));
  let current = 0;

  function select(index) {
    current = index;
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index));
    tab.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const keys = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      };
      if (!Object.hasOwn(keys, event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      select(keys[event.key]);
      tabs[current].focus({ preventScroll: true });
    });
  });

  return {
    show({ generation, turning = false }) {
      bar.hidden = generation === 2;
      for (const section of root.querySelectorAll('details')) section.open = false;
      select(bar.hidden ? 1 : turning ? current : 0);
    },
  };
}
