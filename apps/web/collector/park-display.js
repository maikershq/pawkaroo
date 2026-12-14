const CHANNEL = 'zoofolioParkDisplay';

/** Ask the Android shell to present only signed-out Connect edge-to-edge. */
export function setParkDisplay(state) {
  const mode = state === 'connect' ? 'immersive' : state === 'home' ? 'normal' : null;
  const channel = globalThis.window?.[CHANNEL];
  if (!mode || typeof channel?.postMessage !== 'function') return false;
  try {
    channel.postMessage(mode);
    return true;
  } catch {
    // Browsers and outdated WebViews keep their ordinary presentation.
    return false;
  }
}
