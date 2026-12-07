/**
 * Qualité / performances. settings.quality : 'auto' (défaut) | 'high' | 'low'.
 * « auto » passe en mode économe sur les appareils tactiles, peu puissants ou à petit écran.
 * Mode économe : pas de halos (shadowBlur), 30 images/s en combat, effets réduits, portraits animés moins souvent.
 */
export const Perf = {
  low: false,
  quality: 'auto',
  init(quality = 'auto') {
    this.quality = quality;
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    const weak = (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) || (nav.deviceMemory && nav.deviceMemory <= 4);
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const small = typeof innerWidth === 'number' && Math.min(innerWidth, innerHeight || innerWidth) < 700;
    this.low = quality === 'low' || (quality === 'auto' && !!(weak || touch || small));
    return this.low;
  },
  get fps() { return this.low ? 30 : 60; },
  get maxFx() { return this.low ? 50 : 160; },
  get portraitMs() { return this.low ? 220 : 125; },
  get unitRedrawS() { return this.low ? 0.14 : 0.08; }
};
