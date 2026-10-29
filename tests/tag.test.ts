import { describe, expect, it } from 'vitest';
import { fmt, pillBox } from '../src/ui/paint';

const width = (s: string) => s.length * 7;
const TAKE = 'Take Taipei · all 106k troops · lands at Zhongli, in Taipei 7 Jan · ships lift 47 of 15k · 6 of 7 places cannot go · means war';

describe('the drag tag', () => {
  it('stays left of the margin panel when the pointer is near it', () => {
    const box = pillBox(TAKE, width, 900, 400, 1040, 900);
    expect(box.x + box.w).toBeLessThanOrEqual(1040);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.w).toBeLessThanOrEqual(440);
    expect(box.lines.join(' · ')).toBe(TAKE);
  });

  it('breaks at its stops into lines that fit a narrow map', () => {
    const box = pillBox(TAKE, width, 100, 100, 400, 900);
    expect(box.lines.length).toBeGreaterThan(1);
    expect(box.x + box.w).toBeLessThanOrEqual(400);
    expect(box.lines.join(' · ')).toBe(TAKE);
  });

  it('keeps a short tag on one line beside the pointer', () => {
    const box = pillBox('Move to Fuzhou', width, 300, 200, 1040, 900);
    expect(box.lines).toEqual(['Move to Fuzhou']);
    expect([box.x, box.y]).toEqual([316, 214]);
  });

  it('goes above the pointer near the bottom of the screen', () => {
    const box = pillBox('Move to Fuzhou', width, 300, 890, 1040, 900);
    expect(box.y + box.h).toBeLessThanOrEqual(890);
  });
});

describe('fmt', () => {
  it('shows a stock below ten thousand exactly, so each drop shows', () => {
    expect([fmt(840), fmt(1149), fmt(1100), fmt(9999)]).toEqual(['840', '1,149', '1,100', '9,999']);
  });

  it('rounds large counts', () => {
    expect([fmt(12_400), fmt(1_234_567), fmt(3.4e9)]).toEqual(['12k', '1.2m', '3.4bn']);
  });
});
