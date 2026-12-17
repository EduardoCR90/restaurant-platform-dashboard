import {
  effectivePalette,
  paletteContrast,
  resolveVisualTheme,
  type PaletteOverrides,
} from './visual.ts';

// Adjust OKLab lightness while retaining the original chroma and hue as far as sRGB permits.
function shades(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const hue = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const results = new Set<string>();
  for (let distance = 0.01; distance < 1; distance += 0.02) {
    for (const direction of [-1, 1]) {
      const current = lightness + direction * distance;
      if (current <= 0 || current >= 1) continue;
      const x = (current + 0.3963377774 * a + 0.2158037573 * hue) ** 3;
      const y = (current - 0.1055613458 * a - 0.0638541728 * hue) ** 3;
      const z = (current - 0.0894841775 * a - 1.291485548 * hue) ** 3;
      const rgb = [
        4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
        -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
        -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
      ];
      if (rgb.some((v) => v < -0.0001 || v > 1.0001)) continue;
      results.add(
        '#' +
          rgb
            .map((v) =>
              Math.round(
                255 *
                  Math.max(
                    0,
                    Math.min(1, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055),
                  ),
              )
                .toString(16)
                .padStart(2, '0'),
            )
            .join(''),
      );
    }
  }
  return [...results, '#000000', '#ffffff'];
}

export function suggestPalette(theme: Record<string, unknown>, input: PaletteOverrides) {
  let proposed = { ...input };
  let problems = paletteContrast(resolveVisualTheme({ ...theme, colors: proposed }));
  for (const foreground of new Set(problems.map(({ foreground }) => foreground))) {
    const currentProblems = problems.filter((item) => item.foreground === foreground);
    if (!currentProblems.length) continue;
    const labels = new Set(problems.map(({ label }) => label));
    const current = effectivePalette(resolveVisualTheme({ ...theme, colors: proposed }))[
      foreground
    ];
    for (const candidate of shades(current)) {
      const next = { ...proposed, [foreground]: candidate };
      const nextProblems = paletteContrast(resolveVisualTheme({ ...theme, colors: next }));
      if (
        nextProblems.length >= problems.length ||
        nextProblems.some(({ label }) => !labels.has(label))
      )
        continue;
      if (currentProblems.every(({ label }) => nextProblems.some((item) => item.label === label)))
        continue;
      proposed = next;
      problems = nextProblems;
      break;
    }
  }
  return proposed;
}
