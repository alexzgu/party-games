// The main menu dresses up for the holidays (components/Festive.svelte), by this device's own date:
// Christmas from December 1, New Year from December 27 to January 2. Settings > Display turns it off.
export type Season = 'christmas' | 'newyear';

export function seasonOf(d: Date): Season | null {
  const month = d.getMonth(), day = d.getDate();
  if (month === 11) return day <= 26 ? 'christmas' : 'newyear';
  return month === 0 && day <= 2 ? 'newyear' : null;
}

/** What stands in for the 🎲 beside the app's name. */
export const SEASON_LOGO: Record<Season, string> = { christmas: '🎄', newyear: '🎆' };
