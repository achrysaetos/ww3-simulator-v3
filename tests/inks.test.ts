import { describe, expect, it } from 'vitest';
import { INK, OWNER_INK } from '../src/ui/paint';
import { WASH, skyInk } from '../src/ui/sky';

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** CIELAB under D65, from an sRGB hex colour. */
function lab(h: string): number[] {
  const [r, g, b] = rgb(h).map(linear);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const apart = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));
const over = (base: string, ink: string, alpha: number) => `#${rgb(base).map((c, i) => Math.round((c + (rgb(ink)[i] - c) * alpha) * 255).toString(16).padStart(2, '0')).join('')}`;

// Catches inks a player cannot tell apart where they meet: US and Taiwanese fleets side by side in a
// quarantine cordon, and a held sky washed so near the sea's own colour that it does not read.
describe('the nations\' inks read where they meet', () => {
  it('US and Taiwanese tokens are at least 20 CIELAB units apart', () => {
    expect(apart(OWNER_INK.USA, OWNER_INK.TWN)).toBeGreaterThanOrEqual(20);
  });

  it('a sky held outright washes the sea at least 18 units off it for China, Taiwan, South Korea and the US', () => {
    for (const iso of ['CHN', 'TWN', 'KOR', 'USA']) expect(apart(over(INK.sea, skyInk(iso), WASH[1]), INK.sea), iso).toBeGreaterThanOrEqual(18);
  });
});
