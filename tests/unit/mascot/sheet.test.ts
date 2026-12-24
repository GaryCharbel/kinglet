import { describe, expect, it } from 'vitest';

import { parseSheet, type Sheet } from '@/src/mascot/sheet';

import { readSheetJson } from './assets';

type Json = Record<string, unknown>;

const realSheet = readSheetJson;

const animation = (patch: Json = {}): Json => ({
  row: 0,
  frames: [1500, 1500],
  play: 'loop',
  clock: 'slow',
  mirror: true,
  phase: 1,
  status: 'approved',
  ...patch,
});

/** The smallest valid sheet: one animation and one prop on a 4x3 grid. */
const sample = (
  animations: Json = { idle: animation() },
  patch: Json = {},
): Json => ({
  version: 1,
  image: 'sheet.png',
  cell: { w: 48, h: 40 },
  columns: 4,
  anchor: { x: 24, y: 40 },
  body: { x: 7, y: 13, w: 33, h: 27 },
  palette: ['#140a2a'],
  animations,
  props: {
    bag: {
      row: 2,
      column: 0,
      w: 16,
      h: 16,
      pivot: { x: 8, y: 5 },
      phase: 4,
      status: 'approved',
    },
  },
  ...patch,
});

const errorsOf = (json: unknown, image?: { width: number; height: number }) => {
  const result = parseSheet(json, image);
  return result.ok ? [] : [...result.errors];
};

const parsed = (json: unknown): Sheet => {
  const result = parseSheet(json);
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.sheet;
};

describe('the real sheet', () => {
  it('parses with no errors, also against the size of its image', () => {
    expect(errorsOf(realSheet())).toEqual([]);
    expect(errorsOf(realSheet(), { width: 384, height: 840 })).toEqual([]);
  });

  it('has the 20 animations in row order and the 2 props', () => {
    const sheet = parsed(realSheet());
    const byRow = Object.values(sheet.animations)
      .sort((a, b) => a.row - b.row)
      .map((a) => a.name);
    expect(byRow).toEqual([
      'idle',
      'blink',
      'look',
      'walk',
      'sit_down',
      'sit_watch',
      'fall_asleep',
      'sleep',
      'sulk',
      'eat',
      'petted',
      'picked_up',
      'fall',
      'land',
      'dance',
      'raise_sign',
      'hold_sign',
      'run_sign',
      'cheer',
      'point',
    ]);
    expect(Object.keys(sheet.props)).toEqual(['mailbag_full', 'mailbag_empty']);
  });

  it('keeps the grid and the fields the engine relies on', () => {
    const sheet = parsed(realSheet());
    expect(sheet.image).toBe('sheet.png');
    expect(sheet.cell).toEqual({ w: 48, h: 40 });
    expect(sheet.columns).toBe(8);
    expect(sheet.anchor).toEqual({ x: 24, y: 40 });
    expect(sheet.animations.walk?.strideWidth).toBe(6);
    expect(sheet.animations.sit_down?.reversedAs).toBe('stand');
    expect(sheet.animations.fall_asleep?.reversedAs).toBe('wake');
    expect(sheet.animations.fall?.airborne).toBe(true);
    expect(sheet.animations.cheer?.airborneFrames).toEqual([1, 2, 3]);
    expect(sheet.animations.eat?.play).toBe(2);
    expect(sheet.animations.sit_watch?.clock).toBe('mixed');
    expect(sheet.animations.point?.clock).toBe('mixed');
    expect(sheet.animations.idle?.attach?.back).toEqual([
      { x: 11, y: 30 },
      { x: 11, y: 29 },
    ]);
    expect(sheet.animations.hold_sign?.attach?.sign?.[1]).toEqual({
      x: 35,
      y: 8,
    });
    expect(sheet.props.mailbag_empty).toMatchObject({ row: 20, column: 1 });
  });

  it('has only approved art', () => {
    const sheet = parsed(realSheet());
    const all = [
      ...Object.values(sheet.animations),
      ...Object.values(sheet.props),
    ];
    expect(all.every((entry) => entry.status === 'approved')).toBe(true);
  });
});

describe('a minimal sheet', () => {
  it('parses', () => {
    const sheet = parsed(sample());
    expect(sheet.animations.idle).toEqual({ name: 'idle', ...animation() });
    expect(sheet.props.bag?.name).toBe('bag');
  });

  it('accepts fast and mixed clocks, counted play and attach points', () => {
    const sheet = parsed(
      sample({
        blink: animation({ frames: [70, 110], play: 'once', clock: 'fast' }),
        watch: animation({ row: 1, frames: [4000, 120], clock: 'mixed' }),
        eat: animation({
          row: 3,
          frames: [140, 140],
          play: 2,
          clock: 'fast',
          attach: {
            back: [
              [0, 0],
              [47, 39],
            ],
          },
        }),
      }),
    );
    expect(sheet.animations.eat?.attach?.back).toEqual([
      { x: 0, y: 0 },
      { x: 47, y: 39 },
    ]);
  });
});

describe('structure rules', () => {
  it.each([
    [null, 'sheet: must be an object (got null)'],
    [[], 'sheet: must be an object (got [])'],
    ['sheet', 'sheet: must be an object (got "sheet")'],
  ])('rejects %j as a sheet', (json, message) => {
    expect(errorsOf(json)).toEqual([message]);
  });

  it.each<[string, Json, string]>([
    ['a wrong version', { version: 2 }, 'version: must be 1 (got 2)'],
    [
      'a missing image name',
      { image: '' },
      'image: must be a non-empty string (got "")',
    ],
    [
      'a cell without a height',
      { cell: { w: 48 } },
      'cell.h: must be a whole number of at least 1 (got undefined)',
    ],
    [
      'no columns',
      { columns: 0 },
      'columns: must be a whole number of at least 1 (got 0)',
    ],
    [
      'an anchor outside the cell',
      { anchor: { x: 24, y: 41 } },
      'anchor: point 24,41 is outside the 48x40 cell',
    ],
    [
      'a body box outside the cell',
      { body: { x: 20, y: 13, w: 33, h: 27 } },
      'body: reaches 53,40, outside the 48x40 cell',
    ],
    [
      'a palette entry that is not a colour',
      { palette: ['#140a2a', 'purple'] },
      'palette[1]: must be a colour like "#1a2b3c" (got "purple")',
    ],
    [
      'an unknown field',
      { frameRate: 12 },
      'sheet.frameRate: is not a known field',
    ],
    [
      'no animations',
      { animations: {} },
      'animations: must be an object with at least one animation (got {})',
    ],
    [
      'props that are not an object',
      { props: [] },
      'props: must be an object (got [])',
    ],
  ])('rejects %s', (_label, patch, message) => {
    expect(errorsOf(sample(undefined, patch))).toEqual([message]);
  });

  it('reports every problem at once', () => {
    const errors = errorsOf(
      sample({ idle: animation({ row: -1, mirror: 'yes' }) }, { version: 3 }),
    );
    expect(errors).toEqual([
      'version: must be 1 (got 3)',
      'animations.idle.row: must be a whole number, 0 or more (got -1)',
      'animations.idle.mirror: must be true or false (got "yes")',
    ]);
  });
});

describe('animation rules', () => {
  it.each<[string, Json, string]>([
    [
      'a row that is not a whole number',
      { row: 1.5 },
      'animations.idle.row: must be a whole number, 0 or more (got 1.5)',
    ],
    [
      'no frames',
      { frames: [] },
      'animations.idle.frames: must be a list of at least one frame duration (got [])',
    ],
    [
      'more frames than the grid has columns',
      { frames: [1500, 1500, 1500, 1500, 1500] },
      'animations.idle.frames: has 5 frames but the grid is only 4 columns wide',
    ],
    [
      'a zero duration',
      { frames: [1500, 0] },
      'animations.idle.frames[1]: must be a whole number of milliseconds from 16 to 600000 (got 0)',
    ],
    [
      'a negative duration',
      { frames: [-5, 1500] },
      'animations.idle.frames[0]: must be a whole number of milliseconds from 16 to 600000 (got -5)',
    ],
    [
      'a duration that is not a number',
      { frames: ['1500', 1500] },
      'animations.idle.frames[0]: must be a whole number of milliseconds from 16 to 600000 (got "1500")',
    ],
    [
      'a slow clock with a frame under 1000 ms',
      { frames: [1500, 999] },
      'animations.idle.clock: is "slow" but frame 1 lasts 999 ms; a slow animation has no frame under 1000 ms (use "fast" or "mixed")',
    ],
    [
      'a mixed clock whose frames are all slow',
      { clock: 'mixed' },
      'animations.idle.clock: is "mixed" but the frames are all slow; a mixed animation has frames both under and at least 1000 ms (use "slow")',
    ],
    [
      'a mixed clock whose frames are all fast',
      { clock: 'mixed', frames: [100, 100] },
      'animations.idle.clock: is "mixed" but the frames are all fast; a mixed animation has frames both under and at least 1000 ms (use "fast")',
    ],
    [
      'an unknown clock',
      { clock: 'medium' },
      'animations.idle.clock: must be one of fast, slow, mixed (got "medium")',
    ],
    [
      'an unknown play mode',
      { play: 'bounce' },
      'animations.idle.play: must be "loop", "once" or a whole repeat count of at least 1 (got "bounce")',
    ],
    [
      'a repeat count of zero',
      { play: 0 },
      'animations.idle.play: must be "loop", "once" or a whole repeat count of at least 1 (got 0)',
    ],
    [
      'an unknown status',
      { status: 'final' },
      'animations.idle.status: must be one of calibration, draft, approved (got "final")',
    ],
    [
      'a missing status',
      { status: undefined },
      'animations.idle.status: must be one of calibration, draft, approved (got undefined)',
    ],
    [
      'a phase that is not a number',
      { phase: '1' },
      'animations.idle.phase: must be a whole number, 0 or more (got "1")',
    ],
    [
      'a stride of zero',
      { strideWidth: 0 },
      'animations.idle.strideWidth: must be a whole number of at least 1 (got 0)',
    ],
    [
      'an airborne frame the animation does not have',
      { airborneFrames: [0, 2] },
      'animations.idle.airborneFrames[1]: must be a frame number of this animation (got 2)',
    ],
    [
      'a malformed hash',
      { sha256: 'abc' },
      'animations.idle.sha256: must be 64 lower-case hex digits (got "abc")',
    ],
    [
      'an unknown field',
      { speed: 2 },
      'animations.idle.speed: is not a known field',
    ],
    [
      'too few attach points',
      { attach: { back: [[11, 30]] } },
      'animations.idle.attach.back: needs one point per frame: 2 frames but 1 points',
    ],
    [
      'too many attach points',
      {
        attach: {
          back: [
            [11, 30],
            [11, 29],
            [11, 29],
          ],
        },
      },
      'animations.idle.attach.back: needs one point per frame: 2 frames but 3 points',
    ],
    [
      'an attach point right of the cell',
      {
        attach: {
          back: [
            [48, 30],
            [11, 29],
          ],
        },
      },
      'animations.idle.attach.back[0]: point 48,30 is outside the 48x40 cell',
    ],
    [
      'an attach point below the cell',
      {
        attach: {
          sign: [
            [11, 30],
            [11, 40],
          ],
        },
      },
      'animations.idle.attach.sign[1]: point 11,40 is outside the 48x40 cell',
    ],
    [
      'an attach point that is not a pair',
      { attach: { back: [[11, 30], { x: 11, y: 29 }] } },
      'animations.idle.attach.back[1]: must be an [x, y] pair of whole numbers (got {"x":11,"y":29})',
    ],
    [
      'a negative attach point',
      {
        attach: {
          back: [
            [-1, 30],
            [11, 29],
          ],
        },
      },
      'animations.idle.attach.back[0]: must be an [x, y] pair of whole numbers (got [-1,30])',
    ],
  ])('rejects %s', (_label, patch, message) => {
    expect(errorsOf(sample({ idle: animation(patch) }))).toEqual([message]);
  });

  it('rejects two animations on one row', () => {
    const errors = errorsOf(
      sample({ idle: animation(), sulk: animation({ row: 0 }) }),
    );
    expect(errors).toEqual([
      'animations.sulk.row: row 0 is already used by "idle"',
    ]);
  });

  it('rejects a reversed name that is already taken', () => {
    const errors = errorsOf(
      sample({
        sit_down: animation({ reversedAs: 'stand' }),
        stand: animation({ row: 1 }),
      }),
    );
    expect(errors).toEqual([
      'animations.sit_down.reversedAs: "stand" is already the name of animations.stand',
    ]);
  });
});

describe('prop rules', () => {
  const withProp = (patch: Json): Json => {
    const json = sample();
    const props = json.props as { bag: Json };
    return { ...json, props: { bag: { ...props.bag, ...patch } } };
  };

  it.each<[string, Json, string]>([
    [
      'an unknown status',
      { status: 'done' },
      'props.bag.status: must be one of calibration, draft, approved (got "done")',
    ],
    [
      'a column outside the grid',
      { column: 4 },
      'props.bag.column: is 4 but the grid has columns 0 to 3',
    ],
    [
      'a prop larger than a cell',
      { w: 49 },
      'props.bag: is 49x16, larger than the 48x40 cell',
    ],
    [
      'a pivot outside the prop',
      { pivot: { x: 16, y: 5 } },
      'props.bag.pivot: point 16,5 is outside the 16x16 prop',
    ],
    [
      'a prop drawn over an animation frame',
      { row: 0, column: 1 },
      'props.bag: sits on frame 1 of "idle"',
    ],
  ])('rejects %s', (_label, patch, message) => {
    expect(errorsOf(withProp(patch))).toEqual([message]);
  });

  it('rejects two props in one cell', () => {
    const json = sample();
    const props = json.props as { bag: Json };
    const errors = errorsOf({
      ...json,
      props: { bag: props.bag, spare: props.bag },
    });
    expect(errors).toEqual(['props.spare: cell 2,0 is already used by "bag"']);
  });
});

describe('fit against the image', () => {
  it('accepts an image the grid fills exactly', () => {
    expect(errorsOf(sample(), { width: 192, height: 120 })).toEqual([]);
  });

  it('rejects a width that is not columns times the cell width', () => {
    expect(errorsOf(sample(), { width: 384, height: 120 })).toEqual([
      'columns: 4 columns of 48 px need an image 192 px wide, but it is 384 px',
    ]);
  });

  it('rejects rows the image does not have', () => {
    expect(errorsOf(sample(), { width: 192, height: 80 })).toEqual([
      'props.bag.row: is 2 but the image has rows 0 to 1',
    ]);
    expect(
      errorsOf(sample({ idle: animation({ row: 3 }) }), {
        width: 192,
        height: 120,
      }),
    ).toEqual(['animations.idle.row: is 3 but the image has rows 0 to 2']);
  });

  it('rejects a height that is not a whole number of rows', () => {
    expect(errorsOf(sample(), { width: 192, height: 130 })).toEqual([
      'cell.h: the image height 130 px is not a whole number of 40 px rows',
    ]);
  });
});

describe('names', () => {
  /** JSON text keeps `__proto__` as a real key, as a file on disk would. */
  const fromText = (text: string): unknown => JSON.parse(text);
  const idle = JSON.stringify(animation());
  const bag = JSON.stringify((sample().props as { bag: Json }).bag);
  const sheetText = (animations: string, props = `{"bag":${bag}}`): string =>
    JSON.stringify(sample()).replace(
      /"animations":.*$/,
      `"animations":${animations},"props":${props}}`,
    );

  const rule =
    'a name is lower-case letters, digits and underscores, starting with a letter';

  it.each([
    ['__proto__', '"__proto__"'],
    ['', '""'],
    ['two\nlines', '"two\\nlines"'],
    ['Idle', '"Idle"'],
    ['9lives', '"9lives"'],
    ['sit-down', '"sit-down"'],
  ])('rejects %j as an animation name', (name, shown) => {
    const json = fromText(
      sheetText(`{"idle":${idle},${JSON.stringify(name)}:${idle}}`),
    );
    expect(errorsOf(json)).toEqual([
      `animations: ${shown} is not a valid animation name; ${rule}`,
    ]);
  });

  it('does not let __proto__ hide an unapproved animation', () => {
    const draft = JSON.stringify(animation({ status: 'draft' }));
    const json = fromText(sheetText(`{"idle":${idle},"__proto__":${draft}}`));
    const result = parseSheet(json);
    expect(result.ok).toBe(false);
  });

  it.each(['__proto__', '', 'two\nlines'])(
    'rejects %j as a prop name',
    (name) => {
      const json = fromText(
        sheetText(`{"idle":${idle}}`, `{${JSON.stringify(name)}:${bag}}`),
      );
      expect(errorsOf(json)).toEqual([
        `props: ${JSON.stringify(name)} is not a valid prop name; ${rule}`,
      ]);
    },
  );

  it.each(['__proto__', '', 'two\nlines'])(
    'rejects %j as an attach name',
    (name) => {
      const withAttach = JSON.stringify(animation()).replace(
        /}$/,
        `,"attach":{${JSON.stringify(name)}:[[1,1],[1,1]]}}`,
      );
      const json = fromText(sheetText(`{"idle":${withAttach}}`));
      expect(errorsOf(json)).toEqual([
        `animations.idle.attach: ${JSON.stringify(name)} is not a valid attach name; ${rule}`,
      ]);
    },
  );

  it('rejects a reversed name that is not a valid name', () => {
    expect(
      errorsOf(sample({ idle: animation({ reversedAs: '__proto__' }) })),
    ).toEqual([
      `animations.idle.reversedAs: "__proto__" is not a valid reversed name; ${rule}`,
    ]);
  });

  it('keeps a name that objects have built in as an ordinary name', () => {
    const name: string = 'constructor';
    const sheet = parsed(
      sample({
        [name]: animation({
          attach: {
            [name]: [
              [1, 1],
              [2, 2],
            ],
          },
        }),
      }),
    );
    expect(Object.keys(sheet.animations)).toEqual([name]);
    expect(sheet.animations[name]?.name).toBe(name);
    expect(sheet.animations[name]?.attach?.[name]).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 2 },
    ]);
  });

  it('gives lookup tables with nothing inherited', () => {
    const sheet = parsed(realSheet());
    for (const name of [
      'constructor',
      'toString',
      '__proto__',
      'hasOwnProperty',
    ]) {
      expect(sheet.animations[name]).toBeUndefined();
      expect(sheet.props[name]).toBeUndefined();
      expect(sheet.animations.idle?.attach?.[name]).toBeUndefined();
    }
    expect(Object.getPrototypeOf(sheet.animations)).toBeNull();
    expect(Object.getPrototypeOf(sheet.props)).toBeNull();
  });
});

describe('rules added after review', () => {
  const one = (patch: Json): string[] =>
    errorsOf(sample({ idle: animation(patch) }));

  it.each<[string, Json, string]>([
    [
      'a fast clock with a frame of a second',
      { clock: 'fast', frames: [120, 1000] },
      'animations.idle.clock: is "fast" but frame 1 lasts 1000 ms; a fast animation has no frame of 1000 ms or more (use "mixed" or "slow")',
    ],
    [
      'a fast clock whose frames are all long',
      { clock: 'fast' },
      'animations.idle.clock: is "fast" but frame 0 lasts 1500 ms; a fast animation has no frame of 1000 ms or more (use "mixed" or "slow")',
    ],
    [
      'a fractional duration',
      { frames: [1500.5, 1500] },
      'animations.idle.frames[0]: must be a whole number of milliseconds from 16 to 600000 (got 1500.5)',
    ],
    [
      'a duration under one screen refresh',
      { clock: 'mixed', frames: [1500, 15] },
      'animations.idle.frames[1]: must be a whole number of milliseconds from 16 to 600000 (got 15)',
    ],
    [
      'a duration over ten minutes',
      { frames: [1500, 600001] },
      'animations.idle.frames[1]: must be a whole number of milliseconds from 16 to 600000 (got 600001)',
    ],
    [
      'an attach that is not an object',
      { attach: [[11, 30]] },
      'animations.idle.attach: must be an object of point lists (got [[11,30]])',
    ],
    [
      'an attach list that is not a list',
      { attach: { back: 'shoulder' } },
      'animations.idle.attach.back: must be a list of [x, y] points (got "shoulder")',
    ],
    [
      'airborne frames that are not a list',
      { airborneFrames: 1 },
      'animations.idle.airborneFrames: must be a list of frame numbers (got 1)',
    ],
    [
      'an airborne frame listed twice',
      { airborneFrames: [1, 1] },
      'animations.idle.airborneFrames[1]: frame 1 is listed twice',
    ],
    [
      'airborne false together with airborne frames',
      { airborne: false, airborneFrames: [1] },
      'animations.idle.airborne: is false but airborneFrames lists frames off the ground; remove one of the two',
    ],
  ])('rejects %s', (_label, patch, message) => {
    expect(one(patch)).toEqual([message]);
  });

  it('accepts the shortest and the longest frame', () => {
    expect(one({ clock: 'mixed', frames: [16, 600000] })).toEqual([]);
  });

  it('accepts airborne frames on their own or with airborne true', () => {
    expect(one({ airborneFrames: [0, 1] })).toEqual([]);
    expect(one({ airborne: true })).toEqual([]);
  });

  it.each<[string, Json, string[]]>([
    [
      'a missing palette',
      { palette: undefined },
      ['palette: must be a list of at least one colour (got undefined)'],
    ],
    [
      'an empty palette',
      { palette: [] },
      ['palette: must be a list of at least one colour (got [])'],
    ],
    [
      'an anchor on the right edge',
      { anchor: { x: 48, y: 40 } },
      ['anchor: point 48,40 is outside the 48x40 cell'],
    ],
    [
      'an image in a folder',
      { image: 'art/sheet.png' },
      [
        'image: must be a bare PNG file name such as "sheet.png", with no folder (got "art/sheet.png")',
      ],
    ],
    [
      'an image one folder up',
      { image: '..\\sheet.png' },
      [
        'image: must be a bare PNG file name such as "sheet.png", with no folder (got "..\\\\sheet.png")',
      ],
    ],
    [
      'an image that is not a PNG',
      { image: 'sheet.gif' },
      [
        'image: must be a bare PNG file name such as "sheet.png", with no folder (got "sheet.gif")',
      ],
    ],
    [
      'a body box one pixel too wide',
      { body: { x: 7, y: 13, w: 42, h: 27 } },
      ['body: reaches 49,40, outside the 48x40 cell'],
    ],
    [
      'a body box one pixel too tall',
      { body: { x: 7, y: 13, w: 33, h: 28 } },
      ['body: reaches 40,41, outside the 48x40 cell'],
    ],
  ])('rejects %s', (_label, patch, messages) => {
    expect(errorsOf(sample(undefined, patch))).toEqual(messages);
  });

  it('accepts the anchor and the body box right at their limits', () => {
    expect(errorsOf(sample(undefined, { anchor: { x: 47, y: 40 } }))).toEqual(
      [],
    );
    expect(errorsOf(sample(undefined, { anchor: { x: 0, y: 0 } }))).toEqual([]);
    expect(
      errorsOf(sample(undefined, { body: { x: 0, y: 0, w: 48, h: 40 } })),
    ).toEqual([]);
    expect(
      errorsOf(sample(undefined, { body: { x: 47, y: 39, w: 1, h: 1 } })),
    ).toEqual([]);
  });

  it('reads a hash on a prop and rejects a malformed one', () => {
    const json = sample();
    const bag = (json.props as { bag: Json }).bag;
    const hash = 'a'.repeat(64);
    const good = parsed({ ...json, props: { bag: { ...bag, sha256: hash } } });
    expect(good.props.bag?.sha256).toBe(hash);
    expect(
      errorsOf({ ...json, props: { bag: { ...bag, sha256: 'ABC' } } }),
    ).toEqual([
      'props.bag.sha256: must be 64 lower-case hex digits (got "ABC")',
    ]);
  });
});

describe('never throws', () => {
  const cyclic: Json = {};
  cyclic.self = cyclic;
  const sparseFrames: unknown[] = [];
  sparseFrames[1] = 1500;
  const sparsePoints: unknown[] = [];
  sparsePoints[1] = [1, 1];
  const hostile = new Proxy(
    {},
    {
      ownKeys() {
        throw new Error('no keys for you');
      },
    },
  );

  it.each<[string, unknown]>([
    ['a big integer', 10n],
    ['a symbol', Symbol('sheet')],
    ['a function', () => 1],
    ['a cyclic object', cyclic],
    ['a big integer field', sample(undefined, { version: 10n })],
    ['a cyclic field', sample(undefined, { cell: cyclic })],
    ['a cyclic animation', sample({ idle: cyclic })],
    ['a big integer duration', sample({ idle: animation({ frames: [10n] }) })],
    ['sparse frames', sample({ idle: animation({ frames: sparseFrames }) })],
    [
      'sparse attach points',
      sample({ idle: animation({ attach: { back: sparsePoints } }) }),
    ],
    ['a sparse palette', sample(undefined, { palette: new Array(2) })],
    ['an object that throws when read', hostile],
  ])('reports %s as errors', (_label, json) => {
    const result = parseSheet(json);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThan(0);
      for (const error of result.errors) expect(typeof error).toBe('string');
    }
  });

  it('names the hole in a sparse list', () => {
    expect(
      errorsOf(sample({ idle: animation({ frames: sparseFrames }) })),
    ).toEqual([
      'animations.idle.frames[0]: must be a whole number of milliseconds from 16 to 600000 (got undefined)',
    ]);
  });

  it('says so when reading fails outright', () => {
    expect(errorsOf(hostile)).toEqual([
      'sheet: could not be read ("no keys for you")',
    ]);
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['a number', 384],
    ['a missing height', { width: 192 }],
    ['a fractional width', { width: 192.5, height: 120 }],
    ['a zero height', { width: 192, height: 0 }],
    ['text', { width: '192', height: '120' }],
    ['a big integer', { width: 192n, height: 120n }],
  ])('rejects %s as the image size', (_label, image) => {
    const result = parseSheet(
      sample(),
      image as { width: number; height: number },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatch(
        /^image size: must be a width and height in whole pixels \(got /,
      );
    }
  });
});

describe('one meaning per name', () => {
  const bag = (): Json => (sample().props as { bag: Json }).bag;

  it('rejects a prop named like an animation', () => {
    expect(errorsOf({ ...sample(), props: { idle: bag() } })).toEqual([
      'props.idle: "idle" is already the name of animations.idle',
    ]);
  });

  it('rejects a reversed name that is the name of a prop', () => {
    expect(
      errorsOf(sample({ idle: animation({ reversedAs: 'bag' }) })),
    ).toEqual([
      'animations.idle.reversedAs: "bag" is already the name of props.bag',
    ]);
  });

  it('rejects a reversed name that is its own animation', () => {
    expect(
      errorsOf(sample({ idle: animation({ reversedAs: 'idle' }) })),
    ).toEqual([
      'animations.idle.reversedAs: "idle" is already the name of animations.idle',
    ]);
  });

  it('rejects two animations with the same reversed name', () => {
    expect(
      errorsOf(
        sample({
          sit_down: animation({ reversedAs: 'stand' }),
          kneel: animation({ row: 1, reversedAs: 'stand' }),
        }),
      ),
    ).toEqual([
      'animations.kneel.reversedAs: "stand" is already the name of animations.sit_down.reversedAs',
    ]);
  });
});

describe('only what the file itself says counts', () => {
  /** An object with nothing of its own that inherits every field. */
  const inherited = (fields: Json): Json => Object.create(fields) as Json;

  it('ignores an inherited sheet', () => {
    const errors = errorsOf(inherited(sample()));
    expect(errors).toContain('version: must be 1 (got undefined)');
    expect(errors).toContain(
      'animations: must be an object with at least one animation (got undefined)',
    );
  });

  it('ignores inherited animation fields', () => {
    const errors = errorsOf(sample({ idle: inherited(animation()) }));
    expect(errors).toEqual([
      'animations.idle.row: must be a whole number, 0 or more (got undefined)',
      'animations.idle.frames: must be a list of at least one frame duration (got undefined)',
      'animations.idle.play: must be "loop", "once" or a whole repeat count of at least 1 (got undefined)',
      'animations.idle.clock: must be one of fast, slow, mixed (got undefined)',
      'animations.idle.mirror: must be true or false (got undefined)',
      'animations.idle.phase: must be a whole number, 0 or more (got undefined)',
      'animations.idle.status: must be one of calibration, draft, approved (got undefined)',
    ]);
  });

  it('ignores inherited optional fields instead of reading them', () => {
    const idle = Object.assign(
      inherited({
        status: 'draft',
        sha256: 'not a hash',
        attach: 'nonsense',
        airborneFrames: 'nonsense',
        reversedAs: 'idle',
        strideWidth: -1,
        airborne: 'nonsense',
      }),
      animation(),
    );
    const sheet = parsed(sample({ idle }));
    expect(sheet.animations.idle).toEqual({ name: 'idle', ...animation() });
  });

  it('ignores inherited prop, cell, anchor and body fields', () => {
    const json = sample();
    const bag = (json.props as { bag: Json }).bag;
    expect(errorsOf({ ...json, props: { bag: inherited(bag) } })).toContain(
      'props.bag.row: must be a whole number, 0 or more (got undefined)',
    );
    expect(
      errorsOf(sample(undefined, { cell: inherited({ w: 48, h: 40 }) })),
    ).toEqual([
      'cell.w: must be a whole number of at least 1 (got undefined)',
      'cell.h: must be a whole number of at least 1 (got undefined)',
    ]);
    expect(
      errorsOf(sample(undefined, { anchor: inherited({ x: 24, y: 40 }) })),
    ).toEqual([
      'anchor.x: must be a whole number, 0 or more (got undefined)',
      'anchor.y: must be a whole number, 0 or more (got undefined)',
    ]);
    expect(
      errorsOf(
        sample(undefined, { body: inherited({ x: 7, y: 13, w: 33, h: 27 }) }),
      ),
    ).toContain('body.x: must be a whole number, 0 or more (got undefined)');
  });

  it('does not see an animation, prop or attach list that is only inherited', () => {
    expect(errorsOf(sample(inherited({ idle: animation() })))).toEqual([
      'animations: must be an object with at least one animation (got {})',
    ]);
    const noProps = parsed({
      ...sample(),
      props: inherited(sample().props as Json),
    });
    expect(Object.keys(noProps.props)).toEqual([]);
    const idle = parsed(
      sample({
        idle: animation({
          attach: inherited({
            back: [
              [1, 1],
              [2, 2],
            ],
          }),
        }),
      }),
    ).animations.idle;
    expect(Object.keys(idle?.attach ?? { none: true })).toEqual([]);
  });
});

describe('the image size argument', () => {
  it('accepts a size that the image object inherits, as real images do', () => {
    class Bitmap {
      get width(): number {
        return 192;
      }
      get height(): number {
        return 120;
      }
    }
    const bitmap = new Bitmap();
    expect(Object.keys(bitmap)).toEqual([]);
    expect(errorsOf(sample(), bitmap)).toEqual([]);
  });

  it('still checks an inherited size against the grid', () => {
    const wide = Object.create({ width: 384, height: 120 }) as {
      width: number;
      height: number;
    };
    expect(errorsOf(sample(), wide)).toEqual([
      'columns: 4 columns of 48 px need an image 192 px wide, but it is 384 px',
    ]);
  });

  it('says which part of the size is wrong', () => {
    expect(errorsOf(sample(), { width: 192, height: 0 })).toEqual([
      'image size: must be a width and height in whole pixels (got {"width":192,"height":0} with width 192, height 0)',
    ]);
  });
});
