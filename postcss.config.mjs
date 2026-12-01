import tailwind from '@tailwindcss/postcss';
import appearanceColors from './scripts/postcss-appearance.mjs';
export default { plugins: [tailwind(), appearanceColors()] };
