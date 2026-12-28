import { fireEvent } from "@testing-library/react";

/** JSDOM's generic pointer events omit identity and coordinates. Supply them
 * explicitly instead of modeling multiple fingers as an undefined pointer. */
export function dispatchPointer(type: string, target: Element, pointerId: number, coordinates: { clientX?: number; clientY?: number } = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerId, button: 0, clientX: 100, clientY: 100, ...coordinates });
  return fireEvent(target, event);
}
