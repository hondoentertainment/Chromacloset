// Names colors and reads them from photos in the browser, without any AI.

export interface NamedColor {
  colorFamily: string;
  colorName: string;
}

const toRgb = (hex: string): [number, number, number] => {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

const toHex = (rgb: number[]): string =>
  `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;

const toHsl = ([r, g, b]: number[]): [number, number, number] => {
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  const range = max - min;
  if (range === 0) return [0, 0, lightness];
  const saturation = range / (1 - Math.abs(2 * lightness - 1));
  const hue = max === red ? ((green - blue) / range) % 6 : max === green ? (blue - red) / range + 2 : (red - green) / range + 4;
  return [(hue * 60 + 360) % 360, saturation, lightness];
};

/** The color family and an everyday name, such as Blue and Navy. */
export const describeColor = (hex: string): NamedColor => {
  const [hue, saturation, lightness] = toHsl(toRgb(hex));
  const named = (colorFamily: string, colorName = colorFamily): NamedColor => ({ colorFamily, colorName });

  if (lightness < 0.1) return named('Black');
  if (lightness > 0.94) return named('White');
  if (saturation < 0.12) {
    if (lightness < 0.18) return named('Black');
    return named('Gray', lightness < 0.35 ? 'Charcoal' : lightness > 0.75 ? 'Light Gray' : 'Gray');
  }
  if (hue >= 15 && hue < 65 && lightness > 0.72 && saturation < 0.65) return named('Neutral', lightness > 0.86 ? 'Cream' : 'Beige');
  if (hue >= 15 && hue < 50 && lightness > 0.5 && saturation < 0.45) return named('Neutral', 'Tan');
  if (hue >= 12 && hue < 48 && lightness < 0.42) return named('Brown', lightness < 0.2 ? 'Espresso' : 'Brown');
  if (hue >= 45 && hue < 85 && lightness < 0.4) return named('Green', 'Olive');
  if (hue < 12 || hue >= 345) return lightness > 0.7 ? named('Pink') : named('Red', lightness < 0.3 ? 'Burgundy' : 'Red');
  if (hue < 45) return named('Orange', lightness < 0.5 ? 'Rust' : 'Orange');
  if (hue < 68) return named('Yellow', lightness < 0.5 ? 'Mustard' : 'Yellow');
  if (hue < 165) return named('Green', lightness < 0.28 ? 'Forest Green' : lightness > 0.7 ? 'Mint' : 'Green');
  if (hue < 195) return named('Blue', lightness < 0.45 ? 'Teal' : 'Aqua');
  if (hue < 255) return named('Blue', lightness < 0.28 ? 'Navy' : lightness > 0.68 ? 'Light Blue' : 'Blue');
  if (hue < 290) return named('Purple', lightness > 0.72 ? 'Lavender' : 'Purple');
  return named('Pink', lightness < 0.35 ? 'Plum' : 'Pink');
};

/**
 * The main color of a garment photo, from RGBA pixels. The background is taken
 * from the photo's edges and ignored, so a shirt on a white bed reads as the shirt.
 */
export const findDominantColor = (pixels: Uint8ClampedArray, width: number, height: number): string => {
  const bucketOf = (i: number) => `${pixels[i] >> 5},${pixels[i + 1] >> 5},${pixels[i + 2] >> 5}`;
  const tally = (isCounted: (x: number, y: number) => boolean) => {
    const buckets = new Map<string, { count: number; sum: number[] }>();
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        if (pixels[i + 3] < 128 || !isCounted(x, y)) continue;
        const bucket = buckets.get(bucketOf(i)) ?? { count: 0, sum: [0, 0, 0] };
        bucket.count += 1;
        bucket.sum = bucket.sum.map((total, channel) => total + pixels[i + channel]);
        buckets.set(bucketOf(i), bucket);
      }
    }
    return [...buckets.entries()].sort((a, b) => b[1].count - a[1].count);
  };

  const edgeX = Math.max(1, Math.round(width * 0.06));
  const edgeY = Math.max(1, Math.round(height * 0.06));
  const isEdge = (x: number, y: number) => x < edgeX || y < edgeY || x >= width - edgeX || y >= height - edgeY;
  const isCentre = (x: number, y: number) =>
    x >= width * 0.2 && x < width * 0.8 && y >= height * 0.2 && y < height * 0.8;

  const background = tally(isEdge)[0];
  const centre = tally(isCentre);
  if (centre.length === 0) return '#808080';

  const total = centre.reduce((sum, [, bucket]) => sum + bucket.count, 0);
  // A background-colored garment fills the middle, so only step past the background when something else is there.
  const main = centre.find(([key, bucket]) => key !== background?.[0] && bucket.count >= total * 0.12) ?? centre[0];
  return toHex(main[1].sum.map((channel) => channel / main[1].count));
};
