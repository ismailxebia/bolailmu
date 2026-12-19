// Quality tiers. Mobile defaults to "low"; force with ?q=low|medium|high.
const TIERS = {
  high: {
    bladesPerTile: 12000,
    bladeWidth: 0.044,
    lodNear: 32,
    lodFar: 95,
    shadowMapSize: 2048,
    shadowExtent: 50,
    shadowRadius: 4,
    msaa: 4,
    bloom: false,
    maxPixelRatio: 2,
    minPixelRatio: 1,
    foliageDensity: 1,
    flowerDensity: 1,
    particles: 260,
  },
  medium: {
    bladesPerTile: 7000,
    bladeWidth: 0.052,
    lodNear: 28,
    lodFar: 80,
    shadowMapSize: 2048,
    shadowExtent: 48,
    shadowRadius: 3.5,
    msaa: 4,
    bloom: false,
    maxPixelRatio: 1.5,
    minPixelRatio: 0.85,
    foliageDensity: 0.85,
    flowerDensity: 0.8,
    particles: 180,
  },
  low: {
    bladesPerTile: 5400,
    bladeWidth: 0.054,
    lodNear: 22,
    lodFar: 65,
    shadowMapSize: 1024,
    shadowExtent: 45,
    shadowRadius: 2.5,
    msaa: 4,
    bloom: false,
    maxPixelRatio: 1.5,
    minPixelRatio: 0.75,
    foliageDensity: 0.65,
    flowerDensity: 0.6,
    particles: 110,
  },
};

export function detectQuality(params) {
  const ua = navigator.userAgent;
  const isMobile =
    /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
  let tier = params.get('q');
  const automatic = !Object.hasOwn(TIERS, tier);
  if (automatic) tier = isMobile ? 'low' : 'high';
  const q = { ...TIERS[tier], tier, isMobile, automatic };
  // Preserve full blade density at boot/cinematic distance, thin the
  // background sooner in the broadcast view. Explicit tiers stay exact.
  if (automatic && !isMobile) {
    q.lodNear = 16;
    q.lodFar = 66;
  }
  const shadow = params.get('shadow');
  q.shadowType = shadow === 'pcf' || shadow === 'vsm' ? shadow : 'vsm';
  // Optional overrides: ?bloom=1|0, ?smap=1024|2048|4096, ?msaa=0|2|4
  if (params.has('bloom')) q.bloom = params.get('bloom') !== '0';
  const smap = parseInt(params.get('smap'), 10);
  if ([512, 1024, 2048, 4096].includes(smap)) q.shadowMapSize = smap;
  const msaa = parseInt(params.get('msaa'), 10);
  if ([0, 2, 4, 8].includes(msaa)) q.msaa = msaa;
  // tuning overrides: ?blades=<per tile> ?bw=<blade width>
  const bl = parseInt(params.get('blades'), 10);
  if (bl > 500 && bl < 40000) q.bladesPerTile = bl;
  const bw = parseFloat(params.get('bw'));
  if (bw > 0.01 && bw < 0.2) q.bladeWidth = bw;
  q.grassArea = { x0: -64, x1: 64, z0: -28, z1: 36 };
  return q;
}

// Bound the whole HDR + depth + post chain by physical pixel count. A
// Retina window can be much larger than a phone even at the same ratio.
export function displayLimits(q, width, height, dpr, params) {
  const desktopAuto = q.automatic && !q.isMobile;
  const budget = desktopAuto ? Math.sqrt(3_240_000 / Math.max(1, width * height)) : Infinity;
  const maxPR = Math.min(dpr || 1, q.maxPixelRatio, Math.max(q.minPixelRatio, budget));
  const forcedPR = parseFloat(params.get('pr'));
  const ratio = forcedPR > 0 ? forcedPR : maxPR;
  const dense = ratio >= 1.75 || (desktopAuto && width * height * ratio * ratio > 2_000_000);
  const msaa = dense && !params.has('msaa') ? Math.min(2, q.msaa) : q.msaa;
  return { maxPR, ratio, msaa };
}
