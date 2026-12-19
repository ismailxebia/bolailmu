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
  if (!TIERS[tier]) tier = isMobile ? 'low' : 'high';
  const q = { ...TIERS[tier], tier, isMobile };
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
