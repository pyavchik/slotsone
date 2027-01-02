/** Win celebrations, biggest first. `min` is the win divided by the bet. */
export const TIERS = [
  { min: 40, label: 'ULTRA WIN', color: 0xff4d6d, coins: 130, seconds: 5, sound: 'win_ultra' },
  { min: 18, label: 'MEGA WIN', color: 0xff2fb9, coins: 95, seconds: 4.2, sound: 'win_mega' },
  { min: 8, label: 'BIG WIN', color: 0xffd24a, coins: 60, seconds: 3.4, sound: 'win_big' },
  { min: 3, label: 'NICE WIN', color: 0x22e6ff, coins: 24, seconds: 2.2, sound: 'win_nice' },
] as const;

/** The amount counts up from COUNT_START for this share of the celebration. */
export const COUNT_SHARE = 0.55;
export const COUNT_START = 0.25;
