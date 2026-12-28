import { DEFAULT_USER_SETTINGS } from "@/config/constants";
import { isBoolean, isFiniteNumber, isPlainRecord } from "./settingsPrimitives";

export type Options = { [K in keyof typeof DEFAULT_USER_SETTINGS]: boolean };
export const EFFECT_IDS = ["delay", "reverb"] as const;
export type EffectType = typeof EFFECT_IDS[number];
export type PanelPositions = Partial<Record<EffectType, { x: number; y: number }>>;
const effect = (value: unknown): value is EffectType => EFFECT_IDS.some(id => id === value);
const owns = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);

export function validatePreferences(input: unknown): { value: Options; repaired: boolean } {
  const source = isPlainRecord(input) ? input : {};
  let repaired = !isPlainRecord(input) || Object.keys(source).some(key => !owns(DEFAULT_USER_SETTINGS, key));
  const value = Object.fromEntries(Object.entries(DEFAULT_USER_SETTINGS).map(([key, fallback]) => {
    if (owns(source, key) && isBoolean(source[key])) return [key, source[key]];
    repaired = true; return [key, fallback];
  })) as Options;
  return { value, repaired };
}

export function validateOpenEffects(input: unknown): { value: Set<EffectType>; repaired: boolean } {
  const items: unknown[] = input instanceof Set ? [...input] : Array.isArray(input) ? input : [];
  const value = new Set(items.filter(effect));
  return { value, repaired: !(input instanceof Set || Array.isArray(input)) || value.size !== items.length };
}

export function validatePanelPositions(input: unknown): { value: PanelPositions; repaired: boolean } {
  const value: PanelPositions = {};
  let repaired = !isPlainRecord(input);
  if (isPlainRecord(input)) for (const [key, position] of Object.entries(input)) {
    if (effect(key) && isPlainRecord(position) && owns(position, "x") && owns(position, "y") && isFiniteNumber(position.x) && isFiniteNumber(position.y)) {
      value[key] = { x: position.x, y: position.y };
      if (Object.keys(position).some(k => k !== "x" && k !== "y")) repaired = true;
    } else repaired = true;
  }
  return { value, repaired };
}
