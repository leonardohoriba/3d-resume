/**
 * Reads a node's behavior from its glTF `extras` (GLTFLoader copies them to `userData`), checked
 * against the contract (docs/room-contract.md, "Behaviors"). The runtime trusts nothing else:
 * a node whose behavior is unknown or whose parameters have the wrong type gets no behavior and
 * a warning in development builds.
 */

import {
  type BehaviorExtras,
  isRoomBehavior,
  ROOM_BEHAVIORS,
  type RoomBehavior,
} from '../contract';

/** A behavior's parameters: its `extras` without `behavior` and `label`. */
export type BehaviorParams<B extends RoomBehavior> = Omit<
  Extract<BehaviorExtras, { behavior: B }>,
  'behavior' | 'label'
>;

export interface ParsedBehavior<B extends RoomBehavior = RoomBehavior> {
  behavior: B;
  params: BehaviorParams<B>;
  /** `extras.label`, the short English name for tooltips and screen readers. */
  label: string | null;
}

/** A parsed behavior of any kind, discriminated by `behavior`. */
export type AnyParsedBehavior = { [B in RoomBehavior]: ParsedBehavior<B> }[RoomBehavior];

type ParamType = 'number' | 'string' | 'opening';

interface ParamSpec {
  type: ParamType;
  optional?: boolean;
}

/** Every behavior's parameters and their types, as the contract lists them. */
export const BEHAVIOR_PARAMS: Readonly<Record<RoomBehavior, Readonly<Record<string, ParamSpec>>>> =
  {
    focusScreen: { width: { type: 'number' }, height: { type: 'number' } },
    pressKey: { code: { type: 'string' }, travel: { type: 'number' } },
    hoverScale: { scale: { type: 'number' } },
    swivel: { maxAngle: { type: 'number' } },
    ledBoard: { columns: { type: 'number' }, rows: { type: 'number' } },
    cloth: { columns: { type: 'number' }, rows: { type: 'number' } },
    toggleMusic: {},
    backdrop: { opening: { type: 'opening', optional: true } },
  };

const isNumberArray = (value: unknown, length: number): boolean =>
  Array.isArray(value) &&
  value.length === length &&
  value.every((n) => typeof n === 'number' && Number.isFinite(n));

function matches(type: ParamType, value: unknown): boolean {
  switch (type) {
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'string':
      return typeof value === 'string' && value.length > 0;
    case 'opening': {
      if (typeof value !== 'object' || value === null) return false;
      const opening = value as Record<string, unknown>;
      return (
        isNumberArray(opening.center, 3) &&
        isNumberArray(opening.size, 2) &&
        isNumberArray(opening.normal, 3)
      );
    }
  }
}

const warned = new Set<string>();

/** Warns once per distinct message, and only in development builds. */
function warnOnce(message: string): void {
  if (!import.meta.env.DEV || warned.has(message)) return;
  warned.add(message);
  console.warn(`[room] ${message}`);
}

/**
 * The behavior a node carries, or null when it carries none or an invalid one. `name` only
 * makes warnings useful.
 */
export function parseExtras(
  userData: Readonly<Record<string, unknown>>,
  name = 'a node',
): AnyParsedBehavior | null {
  const behavior = userData.behavior;
  if (behavior === undefined) return null;
  if (!isRoomBehavior(behavior)) {
    warnOnce(
      `Ignoring unknown behavior ${JSON.stringify(behavior)} (known: ${ROOM_BEHAVIORS.join(', ')}).`,
    );
    return null;
  }

  const params: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(BEHAVIOR_PARAMS[behavior])) {
    const value = userData[key];
    if (value === undefined && spec.optional) continue;
    if (!matches(spec.type, value)) {
      warnOnce(
        `${name}: ${behavior}.${key} must be ${spec.type === 'opening' ? 'an opening' : `a ${spec.type}`}, got ${JSON.stringify(value)}; the node gets no behavior.`,
      );
      return null;
    }
    params[key] = value;
  }

  const label = typeof userData.label === 'string' && userData.label ? userData.label : null;
  return { behavior, params, label } as AnyParsedBehavior;
}

/** Clears the warn-once memory. Tests only. */
export function resetExtrasWarnings(): void {
  warned.clear();
}
