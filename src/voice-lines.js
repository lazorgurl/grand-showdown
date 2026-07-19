// Single source of truth for announcer voice lines.
// keys map to files: public/voice/<key>.mp3
import { TEAMS, MATCH } from './config.js';

const spoken = TEAMS.map(t => t.name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()));
const cash = (MATCH.vaultValue / 1000) + ' thousand dollars';

export const VOICE_LINES = {
  intro: 'Welcome to the GRAND SHOWDOWN! Four teams! One prize! And total... DESTRUCTION!',
  go: 'GO!',
  vault: 'A vault has appeared in the arena!',
  steal: 'The cashout has been stolen!',
  drop: 'The cash is loose!',
  minute: 'One minute left! Make it count!',
  // per-team variants
  ...Object.fromEntries(spoken.flatMap((name, i) => [
    [`cash_${i}`, `${name} have the cash!`],
    [`cashout_${i}`, `${name} have started a cashout!`],
    [`bank_${i}`, `${name} cash out ${cash}!`],
    [`fb_${i}`, `First blood for ${name}!`],
    [`end_${i}`, `That's the match! ${name} take home the grand prize!`],
  ])),
};
