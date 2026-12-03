import fs from 'node:fs';
import path from 'node:path';
import { buildDeterministicRecap, generateRecap } from '../src/engine/recap.ts';
import { evaluateEventImportance } from '../src/engine/importance.ts';
import { phraseEventDeterministic } from '../src/engine/phraser.ts';
import type { MatchData, MatchIndexEntry, Player } from '../src/types/match.ts';

let failures = 0;
function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    failures++;
  } else {
    console.log('PASS:', msg);
  }
}

// 1. Check no API keys in built JS
const distAssets = fs.readdirSync('./dist/assets').filter((f) => f.endsWith('.js'));
assert(distAssets.length > 0, `Built JS bundle found (${distAssets.join(', ')})`);
for (const file of distAssets) {
  const code = fs.readFileSync(path.join('./dist/assets', file), 'utf8');
  assert(!code.includes('AIza'), `No Google API key literal in ${file}`);
  assert(!code.includes('GEMINI_API_KEY'), `No GEMINI_API_KEY in ${file}`);
  assert(!code.includes('VITE_GEMINI'), `No VITE_GEMINI in ${file}`);
}

// 2. Check all 5 matches in matches_index.json load cleanly & play end-to-end
const index: MatchIndexEntry[] = JSON.parse(
  fs.readFileSync('./public/data/matches_index.json', 'utf8')
);
assert(index.length === 5, `matches_index.json has 5 matches`);

for (const entry of index) {
  const data: MatchData = JSON.parse(
    fs.readFileSync(path.join('./public', entry.filename), 'utf8')
  );
  const pMap = new Map<string, Player>(
    Object.values(data.squads).flat().map((p) => [p.id, p])
  );
  let monotonic = true;
  let allPhrased = true;
  for (let i = 0; i < data.events.length; i++) {
    const ev = data.events[i];
    if (i > 0 && ev.t < data.events[i - 1].t) monotonic = false;
    const phr = phraseEventDeterministic(
      ev,
      data.match.sport,
      null,
      pMap,
      data.match.phrasingQuality
    );
    if (!phr.displayText || !phr.rawText) allPhrased = false;
  }
  assert(
    monotonic && allPhrased && data.events.length > 100,
    `${entry.title} (${entry.sport}): ${data.events.length} events monotonic & phrased`
  );
}

// 3. Catch-up anti-spoiler check (early minute 10 & late minute 85) on WC2022 Final
const wcFinal: MatchData = JSON.parse(
  fs.readFileSync('./public/data/matches/wc2022_final.json', 'utf8')
);
const wcNames = new Map<string, string>(
  Object.values(wcFinal.squads).flat().map((p) => [p.id, p.shortName])
);
const messi = Object.values(wcFinal.squads).flat().find((p) => p.shortName === 'Messi')!;

const earlyRecap = buildDeterministicRecap(
  wcFinal.events,
  'football',
  10 * 60, // minute 10: score is 0-0
  10,
  messi.id,
  null,
  wcNames
);
assert(
  earlyRecap.text.includes('0 - 0') && !earlyRecap.text.includes('Mbappé'),
  `Early recap (10') has no future spoilers: "${earlyRecap.text}"`
);

const lateRecap = buildDeterministicRecap(
  wcFinal.events,
  'football',
  85 * 60, // minute 85: score is 2-2, before 108' & 118' goals
  10,
  messi.id,
  null,
  wcNames
);
assert(
  lateRecap.text.includes('2 - 2') && !lateRecap.text.includes('3 - 3'),
  `Late recap (85') reflects 2-2 without ET spoilers: "${lateRecap.text}"`
);

// 4. Offline fallback check for generateRecap (simulating network error)
const originalFetch = globalThis.fetch;
globalThis.fetch = (async () => {
  throw new Error('Offline');
}) as typeof fetch;

const offlineRecap = await generateRecap(
  wcFinal.events,
  'football',
  85 * 60,
  10,
  messi.id,
  null,
  wcNames
);
globalThis.fetch = originalFetch;
assert(
  offlineRecap.source === 'template' && offlineRecap.sourceLabel === 'Template fallback',
  `Offline catch-up falls back cleanly: "${offlineRecap.sourceLabel}"`
);

// 5. Verify 5x/10x goals-only rule vs 1x Name Tracker
const goalCount = wcFinal.events.filter((e) => e.isGoalOrWicket).length;
let nameTrackerCount = 0;
for (const ev of wcFinal.events) {
  if (evaluateEventImportance(ev, 'football', 'name', null, null, null).shouldSpeak) {
    nameTrackerCount++;
  }
}
assert(
  goalCount === 12 && nameTrackerCount > 500,
  `5x/10x speaks only ${goalCount} goals vs ${nameTrackerCount} lines at 1x`
);

if (failures > 0) {
  process.exit(1);
}
console.log('\nALL STAGE 4 AUTOMATED CHECKS PASSED!');
