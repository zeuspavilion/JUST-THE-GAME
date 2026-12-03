import type { FollowedRole, MatchEvent, PhrasingQuality, Player, Sport } from '../types/match';

export interface PhrasedLine {
  displayText: string;
  rawText: string;
  speechText: string;
  aiSource: 'gemini' | 'cached' | 'template';
}

export function formatRawDataLine(event: MatchEvent, sport: Sport): string {
  const p = event.pName ?? event.team;
  if (sport === 'cricket') {
    if (event.type === 'over_end') {
      return `[Over End] ${event.scoreText} (${event.outcome ?? ''})`;
    }
    if (event.type === 'period') {
      return `[Innings] ${event.outcome ?? event.team}`;
    }
    return `[${event.label}] ${event.rName ?? 'Bowler'} → ${p}: ${event.outcome ?? event.type}`;
  }

  if (event.type === 'pass') {
    return event.rName
      ? `[Pass] ${p} → ${event.rName} (${event.outcome ?? 'Complete'})`
      : `[Pass] ${p} (${event.outcome ?? 'Complete'})`;
  }
  if (event.type === 'shot' || event.type === 'goal') {
    const xgStr = event.xg !== null ? ` xG ${event.xg.toFixed(2)}` : '';
    return `[${event.type === 'goal' ? 'Goal' : 'Shot'}] ${p} • ${event.outcome ?? 'Shot'}${xgStr}`;
  }
  if (event.type === 'sub') {
    return `[Sub] ${event.subName ?? '?'} IN, ${p} OUT`;
  }
  return `[${event.type}] ${p}${event.outcome ? ` • ${event.outcome}` : ''}`;
}

const CACHED_FOOTBALL_LINES: Record<string, string[]> = {
  goal: [
    '{player}, goal! {score}.',
    '{player} scores! {score}.',
    '{player} buries it! {score}.',
  ],
  saved: [
    '{player} shoots. Saved!',
    '{player} tests the keeper. Saved.',
    '{player} fires. Denied!',
  ],
  off_target: ['{player} shoots. Wide.', '{player} goes for goal. Over.'],
  blocked: ['{player} shoots. Blocked.', '{player} strikes. Deflected away.'],
};

function pickVariant(variants: string[], seed: number): string {
  return variants[Math.abs(seed) % variants.length];
}

export function applyPhoneticHints(
  text: string,
  playerMap: Map<string, Player>,
  event: MatchEvent
): string {
  let out = text;
  const ids = [event.pId, event.rId, event.subId].filter(
    (id): id is string => id !== null
  );
  for (const id of ids) {
    const p = playerMap.get(id);
    if (p && p.phonetic && p.phonetic !== p.shortName) {
      out = out.replaceAll(p.shortName, p.phonetic);
    }
  }
  return out;
}

export function phraseEventDeterministic(
  event: MatchEvent,
  sport: Sport,
  followedRole: FollowedRole,
  playerMap: Map<string, Player>,
  matchQuality: PhrasingQuality
): PhrasedLine {
  const p = event.pName ?? event.team;
  const r = event.rName;
  const isAiMatch = matchQuality === 'AI-phrased';
  let display = '';
  let source: 'cached' | 'template' = 'template';

  if (sport === 'cricket') {
    const bowler = r ?? 'Bowler';
    const batter = p;
    const isCaptainBatter = followedRole === 'captain' && event.pName === batter;
    const prefix = isCaptainBatter ? 'Your captain ' : '';

    if (event.type === 'wicket') {
      display = `${bowler}. Wicket! ${event.outcome ?? `${batter} out`}.`;
      source = isAiMatch ? 'cached' : 'template';
    } else if (event.type === 'six') {
      display = `${prefix}${batter}. Six!`;
      source = isAiMatch ? 'cached' : 'template';
    } else if (event.type === 'four') {
      display = `${prefix}${batter}. Four.`;
      source = isAiMatch ? 'cached' : 'template';
    } else if (event.type === 'over_end') {
      display = `${event.label}: ${event.outcome}. ${event.scoreText}.`;
      source = isAiMatch ? 'cached' : 'template';
    } else if (event.type === 'period') {
      display = `${event.periodLabel}. ${event.outcome ?? ''}.`;
      source = 'template';
    } else if (event.type === 'run') {
      display = `${bowler} to ${batter}. ${event.outcome}.`;
      source = 'template';
    } else {
      display = `${bowler} to ${batter}. Dot.`;
      source = 'template';
    }

    return {
      displayText: display,
      rawText: formatRawDataLine(event, sport),
      speechText: applyPhoneticHints(display, playerMap, event),
      aiSource: source,
    };
  }

  // Football phrasing
  const score = event.scoreText;
  if (event.type === 'goal') {
    display =
      event.period === 5
        ? `${p} scores! ${score}.`
        : pickVariant(CACHED_FOOTBALL_LINES.goal, event.idx)
            .replace('{player}', p)
            .replace('{score}', score);
    source = isAiMatch ? 'cached' : 'template';
  } else if (event.type === 'card') {
    const color = event.cardType?.includes('Red') ? 'red card' : 'yellow card';
    display = `${p}, ${color}.`;
    source = isAiMatch ? 'cached' : 'template';
  } else if (event.type === 'shot') {
    const out = event.outcome ?? '';
    if (out === 'Saved') {
      display = pickVariant(CACHED_FOOTBALL_LINES.saved, event.idx).replace('{player}', p);
      source = isAiMatch ? 'cached' : 'template';
    } else if (out === 'Blocked') {
      display = pickVariant(CACHED_FOOTBALL_LINES.blocked, event.idx).replace('{player}', p);
      source = isAiMatch ? 'cached' : 'template';
    } else if (out === 'Post') {
      display = `${p} hits the post!`;
    } else {
      display = pickVariant(CACHED_FOOTBALL_LINES.off_target, event.idx).replace('{player}', p);
      source = isAiMatch ? 'cached' : 'template';
    }
  } else if (event.type === 'save') {
    display = event.isKey ? `${p}, big save!` : `${p} collects.`;
  } else if (event.type === 'sub') {
    display = event.subName ? `${event.subName} on for ${p}.` : `${p} subbed off.`;
  } else if (event.type === 'period') {
    display = `${event.periodLabel}: ${event.outcome === 'Half Start' ? 'underway.' : `ends ${score}.`}`;
  } else if (event.type === 'foul') {
    display = event.outcome === 'Penalty Conceded' ? `${p}, penalty conceded!` : `${p}, foul.`;
  } else if (event.type === 'defensive') {
    display = `${p}, ${event.outcome?.toLowerCase() ?? 'defends'}.`;
  } else if (event.type === 'pass') {
    display = r
      ? followedRole !== null
        ? `${p} to ${r}.`
        : `${p}. To ${r}.`
      : `${p} on the ball.`;
  } else {
    display = `${p} on the ball.`;
  }

  return {
    displayText: display,
    rawText: formatRawDataLine(event, sport),
    speechText: applyPhoneticHints(display, playerMap, event),
    aiSource: source,
  };
}
