import fs from 'node:fs';
import { computeChaseTension, evaluateEventImportance } from '../src/engine/importance.ts';
import { phraseEventDeterministic } from '../src/engine/phraser.ts';
import type { MatchData, Player } from '../src/types/match.ts';

// 1. Football verification
const fb: MatchData = JSON.parse(
  fs.readFileSync('./public/data/matches/wc2022_final.json', 'utf8')
);
const fbMap = new Map<string, Player>(
  Object.values(fb.squads).flat().map((p) => [p.id, p])
);
const messi = Object.values(fb.squads).flat().find((p) => p.shortName === 'Messi')!;
const fbSample = fb.events.slice(200, 400);
let fbSpoken = 0;
let lastP: string | null = null;
for (const ev of fbSample) {
  const res = evaluateEventImportance(ev, 'football', 'action', null, null, lastP);
  if (ev.pId && (ev.type === 'pass' || ev.type === 'carry')) lastP = ev.rId ?? ev.pId;
  if (res.shouldSpeak) fbSpoken++;
}
console.log(`Football Action Tracker sample: ${fbSpoken}/${fbSample.length} (${((fbSpoken / fbSample.length) * 100).toFixed(1)}%)`);

const messiGoals = fb.events.filter((e) => e.pId === messi.id && e.type === 'goal');
const messiSpoken = messiGoals.filter(
  (e) => evaluateEventImportance(e, 'football', 'action', messi.id, null, null).shouldSpeak
).length;
console.log(`Football Captain (Messi) goals announced: ${messiSpoken}/${messiGoals.length}`);

// 2. Cricket verification
const cr: MatchData = JSON.parse(
  fs.readFileSync('./public/data/matches/t20wc2024_final.json', 'utf8')
);
const crMap = new Map<string, Player>(
  Object.values(cr.squads).flat().map((p) => [p.id, p])
);
const bumrah = Object.values(cr.squads).flat().find((p) => p.shortName === 'Bumrah')!;
let crSpoken = 0;
for (const ev of cr.events) {
  const res = evaluateEventImportance(ev, 'cricket', 'action', null, null, null);
  if (res.shouldSpeak) crSpoken++;
}
console.log(`Cricket Action Tracker full match: ${crSpoken}/${cr.events.length} (${((crSpoken / cr.events.length) * 100).toFixed(1)}%)`);

const bumrahWkts = cr.events.filter((e) => e.rId === bumrah.id && e.type === 'wicket');
const bumrahPhrase = bumrahWkts[0]
  ? phraseEventDeterministic(bumrahWkts[0], 'cricket', 'captain', crMap, cr.match.phrasingQuality)
  : null;
console.log(`Cricket Captain (Bumrah) wickets: ${bumrahWkts.length}, sample line: "${bumrahPhrase?.displayText}"`);

const chaseEv = [...cr.events].reverse().find((e) => e.cricket?.innings === 2);
const tension = chaseEv ? computeChaseTension(chaseEv) : null;
console.log(`Cricket 2nd-innings Chase Tension sample:`, tension);
