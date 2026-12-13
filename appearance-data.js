// Original, bundled vector artwork. No external wallpaper service or tracking requests.
export const NEW_THEMES = ['midnight', 'nord', 'forest', 'plum', 'coffee', 'abyss'];
export const EXTRA_ACCENTS = {
  cyan: ['#06b6d4', '#0891b2', '#67e8f9'], teal: ['#14b8a6', '#0d9488', '#5eead4'],
  lime: ['#84cc16', '#65a30d', '#bef264'], coral: ['#fb7185', '#f97316', '#fda4af'],
  violet: ['#8b5cf6', '#7c3aed', '#c4b5fd'], ruby: ['#e11d48', '#be123c', '#fb7185'],
  gold: ['#eab308', '#ca8a04', '#fde047'], sapphire: ['#2563eb', '#1d4ed8', '#93c5fd'],
  mint: ['#34d399', '#2dd4bf', '#a7f3d0'], lavender: ['#a78bfa', '#c084fc', '#ddd6fe'],
  peach: ['#fb923c', '#f472b6', '#fed7aa'], ice: ['#38bdf8', '#818cf8', '#bae6fd'],
  magenta: ['#d946ef', '#c026d3', '#f0abfc'],
};
export const SCENES = {
  dunes: 'radial-gradient(ellipse at 20% 90%, #b4530966, transparent 65%), linear-gradient(145deg, #1c1917, #78350f)',
  nebula: 'radial-gradient(ellipse at 25% 25%, #a855f777, transparent 55%), radial-gradient(ellipse at 80% 70%, #06b6d477, transparent 60%), #090e28',
  sunset: 'radial-gradient(ellipse at 50% 70%, #fb923c88, transparent 50%), linear-gradient(160deg, #312e81, #831843 60%, #451a03)',
  cosmos: 'radial-gradient(ellipse at 80% 10%, #4338ca88, transparent 45%), radial-gradient(ellipse at 20% 90%, #be185d55, transparent 50%), #020617',
  lagoon: 'radial-gradient(ellipse at 15% 25%, #2dd4bf66, transparent 55%), linear-gradient(145deg, #082f49, #042f2e)',
  woodland: 'radial-gradient(ellipse at 50% 0%, #84cc1644, transparent 65%), linear-gradient(140deg, #052e16, #14291c, #0b1510)',
  frost: 'radial-gradient(ellipse at 25% 35%, #bae6fd88, transparent 50%), linear-gradient(145deg, #334155, #164e63)',
  lava: 'radial-gradient(ellipse at 30% 80%, #ef444488, transparent 50%), linear-gradient(120deg, #1c1017, #7c2d12)',
  waves: 'repeating-radial-gradient(ellipse at 0% 100%, #0ea5e922 0 25px, transparent 26px 60px), #081c36',
  circuit: 'repeating-linear-gradient(0deg, #14b8a622 0 1px, transparent 1px 48px), repeating-linear-gradient(90deg, #14b8a622 0 1px, transparent 1px 48px), #071e26',
  mosaic: 'repeating-conic-gradient(from 45deg, #312e8144 0% 25%, #0c1838 0% 50%) 0 0 / 100px 100px',
  silk: 'linear-gradient(125deg, #312e81, #701a75 35%, #164e63 65%, #172554)',
};
const ABSTRACT_CATEGORIES = ['Aurora', 'Dunes', 'Orbit', 'Peaks', 'Waves', 'Prism', 'Bloom', 'Grid', 'Ribbons', 'Eclipse'];
export const SUBJECT_CATEGORIES = ['Animals', 'Food', 'Birds', 'Trees', 'People', 'Bridges', 'Cars', 'Rivers', 'Mountains', 'Gardens'];
export const WALLPAPER_CATEGORIES = [...ABSTRACT_CATEGORIES, ...SUBJECT_CATEGORIES];
export const WALLPAPERS = Object.freeze(Array.from({ length: 1000 }, (_, i) => {
  const subject = i >= 500;
  const local = subject ? i - 500 : i;
  const prefix = subject ? "scene" : "prism";
  const number = String(local + 1).padStart(3, '0');
  const category = WALLPAPER_CATEGORIES[Math.floor(i / 50)];
  return Object.freeze({ id: `${prefix}-${number}`, category, title: `${category} ${String(i % 50 + 1).padStart(2, '0')}`, width: 3840, height: 2160, url: `/static/wallpapers/${prefix}-${number}.svg` });
}));
export function wallpaperById(id) { return WALLPAPERS.find((w) => w.id === id) || null; }
export function wallpaperPage(category = 'all', page = 0) {
  const items = category === 'all' ? WALLPAPERS : WALLPAPERS.filter((w) => w.category === category);
  const pages = Math.max(1, Math.ceil(items.length / 20));
  const current = Math.min(Math.max(0, Number.isFinite(page) ? Math.floor(page) : 0), pages - 1);
  return { items: items.slice(current * 20, (current + 1) * 20), page: current, pages, total: items.length };
}
export const APPEARANCE_STRINGS = {
  en: { 'theme.midnight': 'Midnight', 'theme.nord': 'Nord', 'theme.forest': 'Forest', 'theme.plum': 'Plum', 'theme.coffee': 'Coffee', 'theme.abyss': 'Abyss',
    'bg.wallpaper': '4K library', 'bg.dunes': 'Dunes', 'bg.nebula': 'Nebula', 'bg.sunset': 'Sunset', 'bg.cosmos': 'Cosmos', 'bg.lagoon': 'Lagoon', 'bg.woodland': 'Woodland', 'bg.frost': 'Frost', 'bg.lava': 'Lava', 'bg.waves': 'Waves', 'bg.circuit': 'Circuit', 'bg.mosaic': 'Mosaic', 'bg.silk': 'Silk' },
  bn: { 'theme.midnight': 'মিডনাইট', 'theme.nord': 'নর্ড', 'theme.forest': 'ফরেস্ট', 'theme.plum': 'প্লাম', 'theme.coffee': 'কফি', 'theme.abyss': 'অ্যাবিস',
    'bg.wallpaper': '4K লাইব্রেরি', 'bg.dunes': 'ডিউনস', 'bg.nebula': 'নীহারিকা', 'bg.sunset': 'সূর্যাস্ত', 'bg.cosmos': 'মহাকাশ', 'bg.lagoon': 'লেগুন', 'bg.woodland': 'বনভূমি', 'bg.frost': 'তুষার', 'bg.lava': 'লাভা', 'bg.waves': 'ঢেউ', 'bg.circuit': 'সার্কিট', 'bg.mosaic': 'মোজাইক', 'bg.silk': 'সিল্ক' },
};
for (const key of Object.keys(EXTRA_ACCENTS)) {
  APPEARANCE_STRINGS.en[`acc.${key}`] = key.charAt(0).toUpperCase() + key.slice(1);
  APPEARANCE_STRINGS.bn[`acc.${key}`] = APPEARANCE_STRINGS.en[`acc.${key}`];
}
