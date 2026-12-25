// Instrument power intent is separate from the browser's context state.
// Graph owners subscribe for their lifetime; this owns no audio resources.
const poweredOff = new WeakSet<AudioContext>();
const listeners = new WeakMap<AudioContext, Set<() => void>>();

export function onInstrumentPowerOff(context: AudioContext, callback: () => void) {
  let callbacks = listeners.get(context);
  if (!callbacks) { callbacks = new Set(); listeners.set(context, callbacks); }
  callbacks.add(callback);
  return () => {
    callbacks.delete(callback);
    if (callbacks.size === 0 && listeners.get(context) === callbacks) listeners.delete(context);
  };
}

export function notifyInstrumentPowerOff(context: AudioContext) {
  poweredOff.add(context);
  for (const callback of listeners.get(context) ?? []) callback();
}

export function notifyInstrumentPowerOn(context: AudioContext) {
  poweredOff.delete(context);
}

export function isInstrumentPoweredOff(context: AudioContext) {
  return poweredOff.has(context);
}
