/**
 * The behavior registry: each `extras.behavior` name maps to the factory that brings such a node
 * to life. Adding a behavior is one import and one entry in `BEHAVIORS`.
 *
 * A node whose behavior has no entry keeps its static look and takes no input.
 */

import type { Object3D } from 'three';
import type { RoomBehavior } from '../contract';
import { type AnyParsedBehavior, type ParsedBehavior, parseExtras } from '../interaction/extras';
import { backdrop } from './backdrop';
import { cloth } from './cloth';
import { focusScreen } from './focusScreen';
import { hoverScale } from './hoverScale';
import { ledBoard } from './ledBoard';
import { pressKey } from './pressKey';
import { swivel } from './swivel';
import { toggleMusic } from './toggleMusic';
import type { Behavior, BehaviorContext, BehaviorFactory } from './types';

export type { Behavior, BehaviorContext, BehaviorFactory, PointerRole } from './types';

export type BehaviorRegistry = { readonly [B in RoomBehavior]?: BehaviorFactory<B> };

export const BEHAVIORS: BehaviorRegistry = {
  focusScreen,
  pressKey,
  hoverScale,
  swivel,
  ledBoard,
  cloth,
  toggleMusic,
  backdrop,
};

function instantiate<B extends RoomBehavior>(
  registry: BehaviorRegistry,
  node: Object3D,
  parsed: ParsedBehavior<B>,
  ctx: BehaviorContext,
): Behavior | null {
  const factory = registry[parsed.behavior] as BehaviorFactory<B> | undefined;
  return factory ? factory({ node, ...parsed }, ctx) : null;
}

/** Builds a behavior for every node under `root` that carries a valid, implemented one. */
export function createBehaviors(
  root: Object3D,
  ctx: BehaviorContext,
  registry: BehaviorRegistry = BEHAVIORS,
): Behavior[] {
  // Collect first: a factory may add helper objects to the tree.
  const marked: Array<[Object3D, AnyParsedBehavior]> = [];
  root.traverse((node) => {
    const parsed = parseExtras(node.userData, node.name);
    if (parsed) marked.push([node, parsed]);
  });
  const behaviors: Behavior[] = [];
  for (const [node, parsed] of marked) {
    const behavior = instantiate(registry, node, parsed, ctx);
    if (behavior) behaviors.push(behavior);
  }
  return behaviors;
}
