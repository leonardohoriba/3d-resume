import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROOM_BEHAVIORS } from '../../src/room/contract';
import {
  BEHAVIOR_PARAMS,
  parseExtras,
  resetExtrasWarnings,
} from '../../src/room/interaction/extras';

/** The node extras of the committed room GLB, read straight from its JSON chunk. */
function glbNodeExtras(): Array<{ name: string; extras: Record<string, unknown> }> {
  const bytes = readFileSync(join(import.meta.dirname, '../../src/room/assets/room.glb'));
  // GLB: a 12-byte header, then chunks of [length, type, data]; the first chunk is the JSON.
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + length).toString('utf8')) as {
    nodes: Array<{ name: string; extras?: Record<string, unknown> }>;
  };
  return json.nodes.map((node) => ({ name: node.name, extras: node.extras ?? {} }));
}

describe('parseExtras', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetExtrasWarnings();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('parses a behavior into its parameters and label, leaving render hints out', () => {
    expect(
      parseExtras({
        behavior: 'pressKey',
        label: 'C key',
        code: 'KeyC',
        travel: 0.0035,
        castShadow: true,
      }),
    ).toEqual({
      behavior: 'pressKey',
      params: { code: 'KeyC', travel: 0.0035 },
      label: 'C key',
    });
    expect(parseExtras({ behavior: 'hoverScale', scale: 1.12 })).toEqual({
      behavior: 'hoverScale',
      params: { scale: 1.12 },
      label: null,
    });
    expect(parseExtras({ behavior: 'toggleMusic' })).toEqual({
      behavior: 'toggleMusic',
      params: {},
      label: null,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('returns null for a node without a behavior, quietly', () => {
    expect(parseExtras({})).toBeNull();
    expect(parseExtras({ castShadow: true, label: 'Desk' })).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('ignores an unknown behavior with a single warning', () => {
    expect(parseExtras({ behavior: 'teleport' }, 'Lamp')).toBeNull();
    expect(parseExtras({ behavior: 'teleport' }, 'Rug')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('"teleport"');
    expect(parseExtras({ behavior: 42 })).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('checks every parameter type against the contract', () => {
    expect(parseExtras({ behavior: 'pressKey', code: 'KeyC', travel: '0.0035' })).toBeNull();
    expect(parseExtras({ behavior: 'pressKey', code: 67, travel: 0.0035 })).toBeNull();
    expect(parseExtras({ behavior: 'pressKey', code: '', travel: 0.0035 })).toBeNull();
    expect(parseExtras({ behavior: 'hoverScale', scale: Number.NaN })).toBeNull();
    expect(parseExtras({ behavior: 'swivel' })).toBeNull();
    expect(parseExtras({ behavior: 'focusScreen', width: 0.5 })).toBeNull();
    expect(parseExtras({ behavior: 'cloth', columns: 24, rows: null })).toBeNull();
    expect(warn).toHaveBeenCalled();
    expect(String(warn.mock.calls[0]?.[0])).toContain('pressKey.travel must be a number');
  });

  it('accepts a backdrop with or without a well-formed opening', () => {
    const opening = { center: [0, 1.6, 1.55], size: [1.8, 1.3], normal: [1, 0, 0] };
    expect(parseExtras({ behavior: 'backdrop' })?.params).toEqual({});
    expect(parseExtras({ behavior: 'backdrop', opening })?.params).toEqual({ opening });
    expect(parseExtras({ behavior: 'backdrop', opening: { ...opening, size: [1.8] } })).toBeNull();
    expect(parseExtras({ behavior: 'backdrop', opening: 'window' })).toBeNull();
  });

  it('drops a label that is not a non-empty string', () => {
    expect(parseExtras({ behavior: 'swivel', maxAngle: 0.5, label: 7 })?.label).toBeNull();
    expect(parseExtras({ behavior: 'swivel', maxAngle: 0.5, label: '' })?.label).toBeNull();
  });

  it('knows the parameters of every behavior in the contract', () => {
    expect(Object.keys(BEHAVIOR_PARAMS).sort()).toEqual([...ROOM_BEHAVIORS].sort());
  });

  it('parses every interactive node of the committed room GLB', () => {
    const marked = glbNodeExtras().filter((node) => node.extras.behavior !== undefined);
    expect(marked.length).toBeGreaterThan(10);
    for (const { name, extras } of marked) {
      expect(parseExtras(extras, name), name).not.toBeNull();
    }
    expect(warn).not.toHaveBeenCalled();
  });
});
