/**
 * The sprite sheet's metadata: its types and the one parser that turns the
 * JSON next to the PNG into a validated sheet. The engine plays whatever this
 * describes and never needs to know the art.
 *
 * This file is also loaded directly by `scripts/check-art.mjs`, so it must
 * stay free of imports and of syntax that only a TypeScript compiler can
 * remove (enums, namespaces, parameter properties).
 */

/** The metadata format this parser understands. */
export const SHEET_VERSION = 1;

/**
 * A frame shorter than this needs the frame loop. A `slow` animation has no
 * such frame, so the once-a-second scheduler timer can step it. This is the
 * one place the number lives.
 */
export const SLOW_FRAME_MIN_MS = 1000;

/**
 * Frame durations are whole milliseconds in this range: nothing shorter than
 * one screen refresh, nothing a timer could not hold, and no fractions, so
 * stepping through frames is exact integer arithmetic.
 */
export const FRAME_MIN_MS = 16;
export const FRAME_MAX_MS = 600_000;

/**
 * Animation, prop, attach and reversed names: lower-case words joined by
 * underscores. Nothing else is accepted, so a name can never be mistaken for
 * something built into objects (`__proto__`) or carry odd characters.
 */
export const NAME_PATTERN = /^[a-z][a-z0-9_]*$/;

export const STATUSES = ['calibration', 'draft', 'approved'] as const;
export type ArtStatus = (typeof STATUSES)[number];

export const CLOCKS = ['fast', 'slow', 'mixed'] as const;
/**
 * `fast`: every frame is shorter than `SLOW_FRAME_MIN_MS`; frame-loop bursts.
 * `slow`: every frame lasts at least `SLOW_FRAME_MIN_MS`. `mixed`: some of
 * each (a long hold with a quick blink, or a quick raise then a long hold);
 * see `clockClass` in `animation.ts`.
 */
export type Clock = (typeof CLOCKS)[number];

/** Loop for ever, play once, or play a whole number of times. */
export type Play = 'loop' | 'once' | number;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly w: number;
  readonly h: number;
}

export interface Box extends Point, Size {}

export interface SheetAnimation {
  readonly name: string;
  /** Row of the grid; frames run left to right from column 0. */
  readonly row: number;
  /** One duration in whole milliseconds per frame. */
  readonly frames: readonly number[];
  readonly play: Play;
  readonly clock: Clock;
  /** True when facing left is this row mirrored by code. */
  readonly mirror: boolean;
  /** The product phase that first uses this animation. */
  readonly phase: number;
  readonly status: ArtStatus;
  /** Art pixels travelled per cycle, on rows that move along the ground. */
  readonly strideWidth?: number;
  /** The name this row goes by when played backwards (sit down → stand). */
  readonly reversedAs?: string;
  /** Every frame is off the ground. */
  readonly airborne?: boolean;
  /** Only these frames are off the ground. */
  readonly airborneFrames?: readonly number[];
  /** Named points inside the cell, one per frame (`back`, `sign`). */
  readonly attach?: Readonly<Record<string, readonly Point[]>>;
  /** Hash of the approved row's pixels, written by the art generator. */
  readonly sha256?: string;
}

export interface SheetProp extends Size {
  readonly name: string;
  readonly row: number;
  readonly column: number;
  /** The point of the prop that is placed on an attach point. */
  readonly pivot: Point;
  readonly phase: number;
  readonly status: ArtStatus;
  /** Hash of the pixels of the whole row the prop is in, once approved. */
  readonly sha256?: string;
}

/**
 * `animations`, `props` and each `attach` are plain lookup tables with no
 * prototype: `sheet.animations[name]` is an animation of the sheet or
 * `undefined`, whatever the name.
 */
export interface Sheet {
  readonly version: number;
  /** File name of the PNG, next to the metadata. */
  readonly image: string;
  readonly cell: Size;
  readonly columns: number;
  /** The point of a cell that sits on the mascot's position. */
  readonly anchor: Point;
  /** The figure inside a cell, for pointer hits and the keep-out footprint. */
  readonly body: Box;
  readonly palette: readonly string[];
  readonly animations: Readonly<Record<string, SheetAnimation>>;
  readonly props: Readonly<Record<string, SheetProp>>;
}

export type ParseResult =
  | { readonly ok: true; readonly sheet: Sheet }
  | { readonly ok: false; readonly errors: readonly string[] };

/** The PNG's real size, when the caller has it, so rows are checked too. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

type Json = Record<string, unknown>;

const TOP_KEYS = [
  'version',
  'image',
  'cell',
  'columns',
  'anchor',
  'body',
  'palette',
  'animations',
  'props',
];
const ANIMATION_KEYS = [
  'row',
  'frames',
  'play',
  'clock',
  'mirror',
  'phase',
  'status',
  'strideWidth',
  'reversedAs',
  'airborne',
  'airborneFrames',
  'attach',
  'sha256',
];
const PROP_KEYS = [
  'row',
  'column',
  'w',
  'h',
  'pivot',
  'phase',
  'status',
  'sha256',
];

const IMAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.png$/;
const NAME_RULE =
  'a name is lower-case letters, digits and underscores, starting with a letter';

/** A value as short text for an error message. Never throws. */
const show = (value: unknown): string => {
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    text = undefined;
  }
  if (text === undefined) {
    try {
      text = String(value);
    } catch {
      text = 'an unreadable value';
    }
  }
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
};

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isInteger = (value: unknown, min: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min;

/** The object's own field, never something inherited. */
const own = (object: Json, key: string): unknown =>
  Object.hasOwn(object, key) ? object[key] : undefined;

/** A lookup table with no prototype, so no key can reach built-ins. */
const table = <T>(): Record<string, T> =>
  Object.create(null) as Record<string, T>;

/** Collects errors, each one naming the place in the file it is about. */
class Reader {
  readonly errors: string[] = [];

  fail(path: string, message: string): undefined {
    this.errors.push(`${path}: ${message}`);
    return undefined;
  }

  object(value: unknown, path: string, known: string[]): Json | undefined {
    if (!isObject(value)) {
      return this.fail(path, `must be an object (got ${show(value)})`);
    }
    for (const key of Object.keys(value)) {
      if (!known.includes(key)) {
        this.fail(`${path}.${show(key).slice(1, -1)}`, 'is not a known field');
      }
    }
    return value;
  }

  integer(value: unknown, path: string, min: number): number | undefined {
    if (isInteger(value, min)) return value;
    const kind =
      min > 0
        ? `a whole number of at least ${min}`
        : 'a whole number, 0 or more';
    return this.fail(path, `must be ${kind} (got ${show(value)})`);
  }

  text(value: unknown, path: string): string | undefined {
    if (typeof value === 'string' && value.length > 0) return value;
    return this.fail(path, `must be a non-empty string (got ${show(value)})`);
  }

  flag(value: unknown, path: string): boolean | undefined {
    if (typeof value === 'boolean') return value;
    return this.fail(path, `must be true or false (got ${show(value)})`);
  }

  status(value: unknown, path: string): ArtStatus | undefined {
    const found = STATUSES.find((status) => status === value);
    if (found) return found;
    return this.fail(
      path,
      `must be one of ${STATUSES.join(', ')} (got ${show(value)})`,
    );
  }

  hash(value: unknown, path: string): string | undefined {
    if (typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)) return value;
    return this.fail(
      path,
      `must be 64 lower-case hex digits (got ${show(value)})`,
    );
  }

  /** True when `name` may be used; otherwise records why not. */
  name(name: string, kind: string, path: string): boolean {
    if (NAME_PATTERN.test(name)) return true;
    this.fail(path, `${show(name)} is not a valid ${kind} name; ${NAME_RULE}`);
    return false;
  }

  size(value: unknown, path: string): Size | undefined {
    const raw = this.object(value, path, ['w', 'h']);
    if (!raw) return undefined;
    const w = this.integer(own(raw, 'w'), `${path}.w`, 1);
    const h = this.integer(own(raw, 'h'), `${path}.h`, 1);
    return w === undefined || h === undefined ? undefined : { w, h };
  }

  point(value: unknown, path: string): Point | undefined {
    const raw = this.object(value, path, ['x', 'y']);
    if (!raw) return undefined;
    const x = this.integer(own(raw, 'x'), `${path}.x`, 0);
    const y = this.integer(own(raw, 'y'), `${path}.y`, 0);
    return x === undefined || y === undefined ? undefined : { x, y };
  }
}

function readFrames(
  reader: Reader,
  value: unknown,
  path: string,
  columns: number | undefined,
): number[] | undefined {
  if (!Array.isArray(value) || value.length === 0) {
    return reader.fail(
      path,
      `must be a list of at least one frame duration (got ${show(value)})`,
    );
  }
  const frames: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const duration: unknown = value[index];
    if (isInteger(duration, FRAME_MIN_MS) && duration <= FRAME_MAX_MS) {
      frames.push(duration);
    } else {
      reader.fail(
        `${path}[${index}]`,
        `must be a whole number of milliseconds from ${FRAME_MIN_MS} to ${FRAME_MAX_MS} (got ${show(duration)})`,
      );
    }
  }
  if (columns !== undefined && value.length > columns) {
    reader.fail(
      path,
      `has ${value.length} frames but the grid is only ${columns} columns wide`,
    );
  }
  return frames.length === value.length ? frames : undefined;
}

function readPlay(
  reader: Reader,
  value: unknown,
  path: string,
): Play | undefined {
  if (value === 'loop' || value === 'once' || isInteger(value, 1)) return value;
  return reader.fail(
    path,
    `must be "loop", "once" or a whole repeat count of at least 1 (got ${show(value)})`,
  );
}

function readClock(
  reader: Reader,
  value: unknown,
  path: string,
  frames: readonly number[] | undefined,
): Clock | undefined {
  const clock = CLOCKS.find((known) => known === value);
  if (!clock) {
    return reader.fail(
      path,
      `must be one of ${CLOCKS.join(', ')} (got ${show(value)})`,
    );
  }
  if (!frames) return clock;
  const quick = frames.findIndex((duration) => duration < SLOW_FRAME_MIN_MS);
  const long = frames.findIndex((duration) => duration >= SLOW_FRAME_MIN_MS);
  if (clock === 'slow' && quick !== -1) {
    reader.fail(
      path,
      `is "slow" but frame ${quick} lasts ${frames[quick]} ms; a slow animation has no frame under ${SLOW_FRAME_MIN_MS} ms (use "fast" or "mixed")`,
    );
  }
  if (clock === 'fast' && long !== -1) {
    reader.fail(
      path,
      `is "fast" but frame ${long} lasts ${frames[long]} ms; a fast animation has no frame of ${SLOW_FRAME_MIN_MS} ms or more (use "mixed" or "slow")`,
    );
  }
  if (clock === 'mixed' && (quick === -1 || long === -1)) {
    const all = quick === -1 ? 'slow' : 'fast';
    reader.fail(
      path,
      `is "mixed" but the frames are all ${all}; a mixed animation has frames both under and at least ${SLOW_FRAME_MIN_MS} ms (use "${all}")`,
    );
  }
  return clock;
}

function readAirborneFrames(
  reader: Reader,
  value: unknown,
  path: string,
  frameCount: number | undefined,
): number[] | undefined {
  if (!Array.isArray(value)) {
    return reader.fail(
      path,
      `must be a list of frame numbers (got ${show(value)})`,
    );
  }
  const seen: number[] = [];
  let sound = true;
  for (let at = 0; at < value.length; at += 1) {
    const index: unknown = value[at];
    if (
      !isInteger(index, 0) ||
      (frameCount !== undefined && index >= frameCount)
    ) {
      reader.fail(
        `${path}[${at}]`,
        `must be a frame number of this animation (got ${show(index)})`,
      );
      sound = false;
    } else if (seen.includes(index)) {
      reader.fail(`${path}[${at}]`, `frame ${index} is listed twice`);
      sound = false;
    } else {
      seen.push(index);
    }
  }
  return sound ? seen : undefined;
}

function readAttach(
  reader: Reader,
  value: unknown,
  path: string,
  frameCount: number | undefined,
  cell: Size | undefined,
): Record<string, Point[]> | undefined {
  if (!isObject(value)) {
    return reader.fail(
      path,
      `must be an object of point lists (got ${show(value)})`,
    );
  }
  const attach = table<Point[]>();
  let sound = true;
  for (const key of Object.keys(value)) {
    if (!reader.name(key, 'attach', path)) {
      sound = false;
      continue;
    }
    const list = own(value, key);
    const listPath = `${path}.${key}`;
    if (!Array.isArray(list)) {
      reader.fail(
        listPath,
        `must be a list of [x, y] points (got ${show(list)})`,
      );
      sound = false;
      continue;
    }
    if (frameCount !== undefined && list.length !== frameCount) {
      reader.fail(
        listPath,
        `needs one point per frame: ${frameCount} frames but ${list.length} points`,
      );
      sound = false;
    }
    const points: Point[] = [];
    for (let index = 0; index < list.length; index += 1) {
      const entry: unknown = list[index];
      const pointPath = `${listPath}[${index}]`;
      const pair: unknown[] = Array.isArray(entry) ? entry : [];
      const x = pair[0];
      const y = pair[1];
      if (pair.length !== 2 || !isInteger(x, 0) || !isInteger(y, 0)) {
        reader.fail(
          pointPath,
          `must be an [x, y] pair of whole numbers (got ${show(entry)})`,
        );
        sound = false;
      } else if (cell && (x >= cell.w || y >= cell.h)) {
        reader.fail(
          pointPath,
          `point ${x},${y} is outside the ${cell.w}x${cell.h} cell`,
        );
        sound = false;
      } else {
        points.push({ x, y });
      }
    }
    attach[key] = points;
  }
  return sound ? attach : undefined;
}

function readAnimation(
  reader: Reader,
  name: string,
  value: unknown,
  cell: Size | undefined,
  columns: number | undefined,
): SheetAnimation | undefined {
  const path = `animations.${name}`;
  const raw = reader.object(value, path, ANIMATION_KEYS);
  if (!raw) return undefined;
  const before = reader.errors.length;
  const get = (key: string): unknown => own(raw, key);

  const row = reader.integer(get('row'), `${path}.row`, 0);
  const frames = readFrames(reader, get('frames'), `${path}.frames`, columns);
  const play = readPlay(reader, get('play'), `${path}.play`);
  const clock = readClock(reader, get('clock'), `${path}.clock`, frames);
  const mirror = reader.flag(get('mirror'), `${path}.mirror`);
  const phase = reader.integer(get('phase'), `${path}.phase`, 0);
  const status = reader.status(get('status'), `${path}.status`);

  const strideWidth =
    get('strideWidth') === undefined
      ? undefined
      : reader.integer(get('strideWidth'), `${path}.strideWidth`, 1);
  const reversedAs =
    get('reversedAs') === undefined
      ? undefined
      : reader.text(get('reversedAs'), `${path}.reversedAs`);
  if (reversedAs !== undefined) {
    reader.name(reversedAs, 'reversed', `${path}.reversedAs`);
  }
  const airborne =
    get('airborne') === undefined
      ? undefined
      : reader.flag(get('airborne'), `${path}.airborne`);
  const sha256 =
    get('sha256') === undefined
      ? undefined
      : reader.hash(get('sha256'), `${path}.sha256`);
  const airborneFrames =
    get('airborneFrames') === undefined
      ? undefined
      : readAirborneFrames(
          reader,
          get('airborneFrames'),
          `${path}.airborneFrames`,
          frames?.length,
        );
  if (airborne === false && get('airborneFrames') !== undefined) {
    reader.fail(
      `${path}.airborne`,
      'is false but airborneFrames lists frames off the ground; remove one of the two',
    );
  }
  const attach =
    get('attach') === undefined
      ? undefined
      : readAttach(
          reader,
          get('attach'),
          `${path}.attach`,
          frames?.length,
          cell,
        );

  if (
    reader.errors.length > before ||
    row === undefined ||
    frames === undefined ||
    play === undefined ||
    clock === undefined ||
    mirror === undefined ||
    phase === undefined ||
    status === undefined
  ) {
    return undefined;
  }
  return {
    name,
    row,
    frames,
    play,
    clock,
    mirror,
    phase,
    status,
    ...(strideWidth !== undefined && { strideWidth }),
    ...(reversedAs !== undefined && { reversedAs }),
    ...(airborne !== undefined && { airborne }),
    ...(airborneFrames !== undefined && { airborneFrames }),
    ...(attach !== undefined && { attach }),
    ...(sha256 !== undefined && { sha256 }),
  };
}

function readProp(
  reader: Reader,
  name: string,
  value: unknown,
  cell: Size | undefined,
  columns: number | undefined,
): SheetProp | undefined {
  const path = `props.${name}`;
  const raw = reader.object(value, path, PROP_KEYS);
  if (!raw) return undefined;
  const before = reader.errors.length;
  const get = (key: string): unknown => own(raw, key);

  const row = reader.integer(get('row'), `${path}.row`, 0);
  const column = reader.integer(get('column'), `${path}.column`, 0);
  const w = reader.integer(get('w'), `${path}.w`, 1);
  const h = reader.integer(get('h'), `${path}.h`, 1);
  const pivot = reader.point(get('pivot'), `${path}.pivot`);
  const phase = reader.integer(get('phase'), `${path}.phase`, 0);
  const status = reader.status(get('status'), `${path}.status`);
  const sha256 =
    get('sha256') === undefined
      ? undefined
      : reader.hash(get('sha256'), `${path}.sha256`);

  if (column !== undefined && columns !== undefined && column >= columns) {
    reader.fail(
      `${path}.column`,
      `is ${column} but the grid has columns 0 to ${columns - 1}`,
    );
  }
  if (
    cell &&
    w !== undefined &&
    h !== undefined &&
    (w > cell.w || h > cell.h)
  ) {
    reader.fail(path, `is ${w}x${h}, larger than the ${cell.w}x${cell.h} cell`);
  }
  if (
    pivot &&
    w !== undefined &&
    h !== undefined &&
    (pivot.x >= w || pivot.y >= h)
  ) {
    reader.fail(
      `${path}.pivot`,
      `point ${pivot.x},${pivot.y} is outside the ${w}x${h} prop`,
    );
  }

  if (
    reader.errors.length > before ||
    row === undefined ||
    column === undefined ||
    w === undefined ||
    h === undefined ||
    pivot === undefined ||
    phase === undefined ||
    status === undefined
  ) {
    return undefined;
  }
  return {
    name,
    row,
    column,
    w,
    h,
    pivot,
    phase,
    status,
    ...(sha256 !== undefined && { sha256 }),
  };
}

/** Two things drawn in the same cells, or a name that means two things. */
function checkOverlaps(
  reader: Reader,
  animations: Record<string, SheetAnimation>,
  props: Record<string, SheetProp>,
): void {
  const rowOwner = new Map<number, SheetAnimation>();
  const names = new Map<string, string>();
  for (const animation of Object.values(animations)) {
    const path = `animations.${animation.name}`;
    const other = rowOwner.get(animation.row);
    if (other === undefined) {
      rowOwner.set(animation.row, animation);
    } else {
      reader.fail(
        `${path}.row`,
        `row ${animation.row} is already used by "${other.name}"`,
      );
    }
    names.set(animation.name, path);
  }
  // Animations, props and reversed names share one set of names, so a name
  // always means exactly one thing in the sheet.
  for (const prop of Object.values(props)) {
    const path = `props.${prop.name}`;
    const taken = names.get(prop.name);
    if (taken === undefined) {
      names.set(prop.name, path);
    } else {
      reader.fail(path, `"${prop.name}" is already the name of ${taken}`);
    }
  }
  for (const animation of Object.values(animations)) {
    if (animation.reversedAs === undefined) continue;
    const path = `animations.${animation.name}.reversedAs`;
    const taken = names.get(animation.reversedAs);
    if (taken === undefined) {
      names.set(animation.reversedAs, path);
    } else {
      reader.fail(
        path,
        `"${animation.reversedAs}" is already the name of ${taken}`,
      );
    }
  }
  const cellOwner = new Map<string, string>();
  for (const prop of Object.values(props)) {
    const path = `props.${prop.name}`;
    const animation = rowOwner.get(prop.row);
    if (animation && prop.column < animation.frames.length) {
      reader.fail(path, `sits on frame ${prop.column} of "${animation.name}"`);
    }
    const key = `${prop.row},${prop.column}`;
    const other = cellOwner.get(key);
    if (other === undefined) {
      cellOwner.set(key, prop.name);
    } else {
      reader.fail(path, `cell ${key} is already used by "${other}"`);
    }
  }
}

function checkImage(
  reader: Reader,
  image: unknown,
  cell: Size,
  columns: number,
  animations: Record<string, SheetAnimation>,
  props: Record<string, SheetProp>,
): void {
  // The size comes from the caller's own code, not from the metadata file,
  // and real image objects (a decoded bitmap, an image element) expose width
  // and height through their prototype: read them plainly.
  const size =
    typeof image === 'object' && image !== null
      ? (image as { width?: unknown; height?: unknown })
      : undefined;
  const width = size?.width;
  const height = size?.height;
  if (!isInteger(width, 1) || !isInteger(height, 1)) {
    reader.fail(
      'image size',
      `must be a width and height in whole pixels (got ${show(image)} with width ${show(width)}, height ${show(height)})`,
    );
    return;
  }
  if (width !== cell.w * columns) {
    reader.fail(
      'columns',
      `${columns} columns of ${cell.w} px need an image ${cell.w * columns} px wide, but it is ${width} px`,
    );
  }
  if (height % cell.h !== 0) {
    reader.fail(
      'cell.h',
      `the image height ${height} px is not a whole number of ${cell.h} px rows`,
    );
  }
  const rows = Math.floor(height / cell.h);
  const entries: [string, number][] = [
    ...Object.values(animations).map((a): [string, number] => [
      `animations.${a.name}.row`,
      a.row,
    ]),
    ...Object.values(props).map((p): [string, number] => [
      `props.${p.name}.row`,
      p.row,
    ]),
  ];
  for (const [path, row] of entries) {
    if (row >= rows) {
      reader.fail(path, `is ${row} but the image has rows 0 to ${rows - 1}`);
    }
  }
}

function read(
  reader: Reader,
  json: unknown,
  image: unknown,
): Sheet | undefined {
  const raw = reader.object(json, 'sheet', TOP_KEYS);
  if (!raw) return undefined;
  const get = (key: string): unknown => own(raw, key);

  if (get('version') !== SHEET_VERSION) {
    reader.fail(
      'version',
      `must be ${SHEET_VERSION} (got ${show(get('version'))})`,
    );
  }
  const imageName = reader.text(get('image'), 'image');
  if (imageName !== undefined && !IMAGE_NAME.test(imageName)) {
    reader.fail(
      'image',
      `must be a bare PNG file name such as "sheet.png", with no folder (got ${show(imageName)})`,
    );
  }
  const cell = reader.size(get('cell'), 'cell');
  const columns = reader.integer(get('columns'), 'columns', 1);
  const anchor = reader.point(get('anchor'), 'anchor');
  // The bottom edge of the cell (y equal to its height) is the baseline the
  // boots stand on, so it is a valid anchor; the right edge is not.
  if (anchor && cell && (anchor.x >= cell.w || anchor.y > cell.h)) {
    reader.fail(
      'anchor',
      `point ${anchor.x},${anchor.y} is outside the ${cell.w}x${cell.h} cell`,
    );
  }

  let body: Box | undefined;
  const rawBody = reader.object(get('body'), 'body', ['x', 'y', 'w', 'h']);
  if (rawBody) {
    const x = reader.integer(own(rawBody, 'x'), 'body.x', 0);
    const y = reader.integer(own(rawBody, 'y'), 'body.y', 0);
    const w = reader.integer(own(rawBody, 'w'), 'body.w', 1);
    const h = reader.integer(own(rawBody, 'h'), 'body.h', 1);
    if (
      x !== undefined &&
      y !== undefined &&
      w !== undefined &&
      h !== undefined
    ) {
      body = { x, y, w, h };
      if (cell && (x + w > cell.w || y + h > cell.h)) {
        reader.fail(
          'body',
          `reaches ${x + w},${y + h}, outside the ${cell.w}x${cell.h} cell`,
        );
      }
    }
  }

  const palette: string[] = [];
  const rawPalette = get('palette');
  if (!Array.isArray(rawPalette) || rawPalette.length === 0) {
    reader.fail(
      'palette',
      `must be a list of at least one colour (got ${show(rawPalette)})`,
    );
  } else {
    for (let index = 0; index < rawPalette.length; index += 1) {
      const colour: unknown = rawPalette[index];
      if (typeof colour === 'string' && /^#[0-9a-f]{6}$/i.test(colour)) {
        palette.push(colour);
      } else {
        reader.fail(
          `palette[${index}]`,
          `must be a colour like "#1a2b3c" (got ${show(colour)})`,
        );
      }
    }
  }

  const animations = table<SheetAnimation>();
  const rawAnimations = get('animations');
  if (!isObject(rawAnimations) || Object.keys(rawAnimations).length === 0) {
    reader.fail(
      'animations',
      `must be an object with at least one animation (got ${show(rawAnimations)})`,
    );
  } else {
    for (const name of Object.keys(rawAnimations)) {
      if (!reader.name(name, 'animation', 'animations')) continue;
      const animation = readAnimation(
        reader,
        name,
        own(rawAnimations, name),
        cell,
        columns,
      );
      if (animation) animations[name] = animation;
    }
  }

  const props = table<SheetProp>();
  const rawProps = get('props');
  if (!isObject(rawProps)) {
    reader.fail('props', `must be an object (got ${show(rawProps)})`);
  } else {
    for (const name of Object.keys(rawProps)) {
      if (!reader.name(name, 'prop', 'props')) continue;
      const prop = readProp(reader, name, own(rawProps, name), cell, columns);
      if (prop) props[name] = prop;
    }
  }

  checkOverlaps(reader, animations, props);
  if (image !== undefined && cell && columns !== undefined) {
    checkImage(reader, image, cell, columns, animations, props);
  }

  if (
    reader.errors.length > 0 ||
    imageName === undefined ||
    cell === undefined ||
    columns === undefined ||
    anchor === undefined ||
    body === undefined
  ) {
    return undefined;
  }
  return {
    version: SHEET_VERSION,
    image: imageName,
    cell,
    columns,
    anchor,
    body,
    palette,
    animations,
    props,
  };
}

/**
 * Validates sheet metadata. Returns the typed sheet, or every problem found,
 * each as "where: what is wrong". Pass the PNG's size to also check that the
 * grid and every row fit the image; without it, rows have no upper limit.
 *
 * It never throws, whatever it is given: anything it cannot read is an error
 * in the result.
 *
 * Attach points are `[x, y]` pairs in the file and `{ x, y }` in the result.
 */
export function parseSheet(json: unknown, image?: ImageSize): ParseResult {
  const reader = new Reader();
  try {
    const sheet = read(reader, json, image);
    if (sheet && reader.errors.length === 0) return { ok: true, sheet };
  } catch (error) {
    const why =
      error instanceof Error ? error.message : 'an unexpected failure';
    reader.fail('sheet', `could not be read (${show(why)})`);
  }
  if (reader.errors.length === 0) {
    reader.fail('sheet', 'could not be read');
  }
  return { ok: false, errors: reader.errors };
}
