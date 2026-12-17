export const ROOM_WIDTH = 960;
export const ROOM_HEIGHT = 540;
export const MAX_PROPS_PER_FLOOR = 12;
export const ARCADE_ENTRY_COST = 10;
export const ARCADE_MAX_PAYOUT = 120;

export const FLOOR_UPGRADES = [
  { floor: 1, name: 'Ground Floor', coinCost: 0, buckCost: 0 },
  { floor: 2, name: 'Upstairs Loft', coinCost: 2500, buckCost: 15 },
  { floor: 3, name: 'VIP Lounge', coinCost: 7500, buckCost: 40 },
  { floor: 4, name: 'Rooftop Penthouse', coinCost: 15000, buckCost: 75 }
];

export const AVATARS = [
  { id: 'av-blue', name: 'Street Kid', coinCost: 0, color: 0x52c7ff },
  { id: 'av-rat', name: 'Alley Rat', coinCost: 0, color: 0x9aa4b2 },
  { id: 'av-punk', name: 'Mohawk', coinCost: 0, color: 0xff5e8e },
  { id: 'av-toxic', name: 'Sludge', coinCost: 120, color: 0x6bff7b },
  { id: 'av-gold', name: 'High Roller', coinCost: 300, color: 0xffd75e },
  { id: 'av-vip', name: 'Crown Boss', buckCost: 10, color: 0xb96bff }
];

export const BACKGROUNDS = [
  { id: 'floor-concrete', name: 'Grimy Concrete', coinCost: 0, base: 0x283044, alt: 0x2e374e, line: 0x1f2536 },
  { id: 'floor-checker', name: 'Skate Checker', coinCost: 100, base: 0x222228, alt: 0x3b3b47, line: 0x141418 },
  { id: 'floor-wood', name: 'Dive Bar Wood', coinCost: 180, base: 0x4b3324, alt: 0x5a3e2c, line: 0x352217 },
  { id: 'floor-neon', name: 'Arcade Carpet', coinCost: 320, base: 0x1a1333, alt: 0x2a1b54, line: 0xff3ea5 },
  { id: 'floor-velvet', name: 'VIP Velvet', buckCost: 12, base: 0x451226, alt: 0x5c1733, line: 0xffd75e }
];

export const PROPS = [
  { id: 'prop-couch', name: 'Torn Couch', coinCost: 0, w: 148, h: 78, color: 0x8c3b3b },
  { id: 'prop-amp', name: 'Guitar Amp', coinCost: 0, w: 80, h: 90, color: 0x262933 },
  { id: 'prop-trash', name: 'Trash Can', coinCost: 0, w: 62, h: 78, color: 0x687382 },
  { id: 'prop-rug', name: 'Stained Rug', coinCost: 0, w: 176, h: 104, color: 0x456b54, isFloor: true },
  { id: 'prop-arcade', name: 'Arcade Cab', coinCost: 120, w: 86, h: 124, color: 0x3c4fd6, interactive: 'arcade' },
  { id: 'prop-fridge', name: 'Mini Fridge', coinCost: 150, w: 76, h: 98, color: 0xdbe3f0 },
  { id: 'prop-neon', name: 'Neon Sign', coinCost: 220, w: 132, h: 64, color: 0xff3ea5 },
  {
    id: 'prop-roulette',
    name: 'Roulette Table',
    coinCost: 1000,
    buckCost: 8,
    w: 156,
    h: 92,
    color: 0x186a3b,
    interactive: 'roulette'
  },
  { id: 'prop-throne', name: 'Gold Throne', buckCost: 10, w: 88, h: 112, color: 0xe6b422 },
  { id: 'prop-disco', name: 'Disco Booth', buckCost: 15, w: 124, h: 92, color: 0x9b59ff }
];

export const COIN_PACKS = [
  { id: 'pack-small', name: '600 Coins', buckCost: 5, coins: 600 },
  { id: 'pack-med', name: '2,200 Coins', buckCost: 15, coins: 2200 },
  { id: 'pack-big', name: '6,000 Coins', buckCost: 35, coins: 6000 }
];

// Wire your real Stripe Payment Link URLs here when ready (append ?client_reference_id={userId})
export const BUCK_BUNDLES = [
  { id: 'bucks-10', name: '10 Grime Bucks', bucks: 10, priceLabel: '$1.99', checkoutUrl: 'https://buy.stripe.com/aFa4gA8B0eSj2urg887AI01' },
  { id: 'bucks-30', name: '30 Grime Bucks', bucks: 30, priceLabel: '$4.99', checkoutUrl: 'https://buy.stripe.com/aFadRa18y9xZ3yv4pq7AI02' },
  { id: 'bucks-80', name: '80 Grime Bucks', bucks: 80, priceLabel: '$9.99', checkoutUrl: 'https://buy.stripe.com/9B600k04ueSj4Cz09a7AI03' }
];

export const SLOT_SYMBOLS = [
  { icon: '🐀', weight: 30, mult3: 4 },
  { icon: '🍺', weight: 26, mult3: 6 },
  { icon: '🎸', weight: 20, mult3: 10 },
  { icon: '💀', weight: 14, mult3: 18 },
  { icon: '💎', weight: 7, mult3: 35 },
  { icon: '7️⃣', weight: 3, mult3: 75 }
];

export const ROULETTE_REDS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36
]);