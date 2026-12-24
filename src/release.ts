/**
 * The product phase the next release ships. This is the one place it is
 * written down: the art gate (`npm run check:art`) reads it from here and
 * refuses a release while any art of this phase or an earlier one is not
 * approved. Raise it when work on the next phase starts shipping.
 *
 * Loaded directly by `scripts/check-art.mjs`: keep it free of imports and of
 * syntax only a TypeScript compiler can remove.
 */
export const RELEASE_PHASE = 1;
