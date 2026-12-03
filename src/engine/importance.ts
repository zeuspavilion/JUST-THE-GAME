import type { CompanionMode, FollowedRole, MatchEvent, Sport } from '../types/match';

export interface ImportanceEvaluation {
  score: number;
  shouldAnnounceInStream: boolean;
  shouldSpeak: boolean;
  followedRole: FollowedRole;
  followedPlayerName?: string;
  tensionBoost: number;
  reason: string;
  reasonLabel: string;
}

export interface ChaseTension {
  pct: number;
  level: 'Calm' | 'Building' | 'High' | 'Nail-biter';
  reason: string;
}

/**
 * Bonus Cricket 2nd-innings Chase Tension Meter:
 * Built from required rate vs current rate, wickets left, and balls left.
 */
export function computeChaseTension(event: MatchEvent): ChaseTension | null {
  const c = event.cricket;
  if (!c || c.innings !== 2 || c.rrr === undefined || c.crr === undefined) {
    return null;
  }
  const diff = c.rrr - c.crr;
  const ballsLeft = c.ballsRemaining ?? 120;
  const wktsLeft = c.wicketsRemaining ?? 10;

  let score = 35;
  if (diff >= 3.5) score += 30;
  else if (diff >= 1.0) score += 22;
  else if (diff >= -1.0) score += 28; // neck-and-neck!
  else score -= 10;

  if (ballsLeft <= 24) score += 22;
  else if (ballsLeft <= 48) score += 12;

  if (wktsLeft <= 3) score += 20;
  else if (wktsLeft <= 5) score += 10;

  const pct = Math.max(10, Math.min(100, Math.round(score)));
  const level: ChaseTension['level'] =
    pct >= 80 ? 'Nail-biter' : pct >= 60 ? 'High' : pct >= 40 ? 'Building' : 'Calm';

  const reason = `RRR ${c.rrr.toFixed(1)} vs CRR ${c.crr.toFixed(1)} • ${wktsLeft} wkts & ${ballsLeft} balls left`;
  return { pct, level, reason };
}

export function computeTensionSignal(event: MatchEvent, sport: Sport): number {
  if (sport === 'cricket') {
    const c = event.cricket;
    if (!c) return 0;
    let t = 0;
    if (c.over >= 15) t += 0.14; // Death overs
    if (c.innings === 2 && c.rrr !== undefined && c.crr !== undefined) {
      if (Math.abs(c.rrr - c.crr) <= 2.5 || (c.ballsRemaining ?? 120) <= 24) {
        t += 0.16;
      }
    }
    return Math.min(0.24, t);
  }

  let tension = 0;
  if (event.period === 5) return 0.22;
  if (event.period >= 3) tension += 0.14;
  const parts = event.scoreText.split('-').map((s) => parseInt(s.trim(), 10));
  if (parts.length >= 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
    const margin = Math.abs(parts[0] - parts[1]);
    const min = parseInt(event.label, 10) || 0;
    if (min >= 75 && margin <= 1) tension += 0.12;
    else if (min >= 60 && margin === 0) tension += 0.08;
    if (margin === 0 && parts[0] > 0) tension += 0.06;
  }
  return Math.min(0.22, tension);
}

export function getFollowedRole(
  event: MatchEvent,
  captainId: string | null,
  viceCaptainId: string | null
): { role: FollowedRole; playerName?: string } {
  const involves = (id: string | null) =>
    id !== null && (event.pId === id || event.rId === id || event.subId === id);

  if (involves(captainId)) {
    const name =
      event.pId === captainId
        ? event.pName
        : event.rId === captainId
        ? event.rName
        : event.subName;
    return { role: 'captain', playerName: name ?? undefined };
  }
  if (involves(viceCaptainId)) {
    const name =
      event.pId === viceCaptainId
        ? event.pName
        : event.rId === viceCaptainId
        ? event.rName
        : event.subName;
    return { role: 'viceCaptain', playerName: name ?? undefined };
  }
  return { role: null };
}

function buildReasonLabel(
  event: MatchEvent,
  reason: string,
  followedRole: FollowedRole,
  followedPlayerName: string | undefined,
  tensionBoost: number
): string {
  const parts: string[] = [];
  if (followedRole === 'captain' && followedPlayerName) {
    parts.push(`Captain (${followedPlayerName}) priority`);
  } else if (followedRole === 'viceCaptain' && followedPlayerName) {
    parts.push(`Vice-Captain (${followedPlayerName}) priority`);
  }

  const map: Record<string, string> = {
    goal: 'Goal scored',
    card: event.cardType ?? 'Card shown',
    big_chance: event.xg ? `Big chance (xG ${event.xg.toFixed(2)})` : 'Big chance',
    shot: event.xg ? `Shot (xG ${event.xg.toFixed(2)})` : 'Shot attempt',
    save: 'Goalkeeper save',
    sub: 'Substitution',
    period: 'Period / innings boundary',
    penalty_foul: 'Penalty conceded',
    attacking_pass: 'Final-third pass',
    pass: 'Possession pass chain',
    defensive: 'Key defensive action',
    foul: 'Foul committed',
    wicket: 'Wicket!',
    six: 'Six!',
    four: 'Boundary four',
    over_end: 'End of over summary',
    run: 'Runs scored',
    dot: 'Dot ball',
  };

  parts.push(map[reason] ?? event.type);

  if (tensionBoost >= 0.14) {
    parts.push('High-tension stage');
  }
  return parts.join(' • ');
}

export function evaluateEventImportance(
  event: MatchEvent,
  sport: Sport,
  mode: CompanionMode,
  captainId: string | null,
  viceCaptainId: string | null,
  lastPossessionPlayerId: string | null
): ImportanceEvaluation {
  const { role: followedRole, playerName: followedPlayerName } = getFollowedRole(
    event,
    captainId,
    viceCaptainId
  );
  const tensionBoost = computeTensionSignal(event, sport);

  let base = 0.1;
  let reason: string = event.type;

  if (sport === 'cricket') {
    // Cricket importance ranking: wicket > six > four > over_end > run > dot
    if (event.type === 'wicket') base = 1.0;
    else if (event.type === 'six') base = 0.94;
    else if (event.type === 'four') base = 0.85;
    else if (event.type === 'over_end') base = 0.72;
    else if (event.type === 'period') base = 0.88;
    else if (event.type === 'run') base = 0.34;
    else if (event.type === 'dot') base = 0.14;
  } else {
    if (event.type === 'goal') {
      base = 1.0;
      reason = 'goal';
    } else if (event.type === 'card') {
      base = 0.92;
      reason = 'card';
    } else if (event.type === 'shot') {
      base = event.isKey ? 0.88 : 0.72;
      reason = event.isKey ? 'big_chance' : 'shot';
    } else if (event.type === 'save') {
      base = event.isKey ? 0.82 : 0.4;
      reason = event.isKey ? 'save' : 'keeper_routine';
    } else if (event.type === 'sub') {
      base = 0.72;
      reason = 'sub';
    } else if (event.type === 'period') {
      base = 0.85;
      reason = 'period';
    } else if (event.type === 'foul') {
      base = event.outcome === 'Penalty Conceded' ? 0.95 : 0.44;
      reason = event.outcome === 'Penalty Conceded' ? 'penalty_foul' : 'foul';
    } else if (event.type === 'defensive') {
      base = event.locX !== null && event.locX >= 85 ? 0.56 : 0.34;
      reason = 'defensive';
    } else if (event.type === 'pass') {
      const inFinalThird = event.locX !== null && event.locX >= 80;
      const isComplete = event.outcome === 'Complete';
      if (!isComplete) {
        base = 0.22;
        reason = 'incomplete_pass';
      } else if (inFinalThird) {
        base = 0.46;
        reason = 'attacking_pass';
      } else {
        base = 0.28;
        reason = 'pass';
      }
    } else if (event.type === 'carry') {
      base = event.locX !== null && event.locX >= 85 ? 0.36 : 0.14;
      reason = 'carry';
    }
  }

  let followBoost = 0;
  if (followedRole === 'captain') followBoost = 0.38;
  else if (followedRole === 'viceCaptain') followBoost = 0.28;

  const score = Math.min(1, base + followBoost + tensionBoost * 0.5);

  const isRepeatPossession =
    sport === 'football' &&
    event.type === 'carry' &&
    event.pId !== null &&
    event.pId === lastPossessionPlayerId &&
    followedRole === null;

  if (isRepeatPossession) {
    return {
      score: 0.05,
      shouldAnnounceInStream: false,
      shouldSpeak: false,
      followedRole,
      followedPlayerName,
      tensionBoost,
      reason: 'repeat_suppressed',
      reasonLabel: 'Repeat carry suppressed',
    };
  }

  const actionThreshold = Math.max(0.46, 0.58 - tensionBoost * 0.35);

  if (mode === 'action' || mode === 'silent') {
    const isFollowedKey =
      followedRole !== null &&
      (sport === 'cricket'
        ? event.type !== 'dot'
        : event.type === 'goal' ||
          event.type === 'card' ||
          event.type === 'shot' ||
          event.type === 'sub' ||
          event.type === 'foul' ||
          (event.type === 'pass' && event.outcome === 'Complete'));

    const passFilter = isFollowedKey || score >= actionThreshold;

    return {
      score,
      shouldAnnounceInStream: passFilter,
      shouldSpeak: mode === 'action' && passFilter,
      followedRole,
      followedPlayerName,
      tensionBoost,
      reason,
      reasonLabel: buildReasonLabel(
        event,
        reason,
        followedRole,
        followedPlayerName,
        tensionBoost
      ),
    };
  }

  // Name Tracker mode
  const isNameTrackerEvent =
    sport === 'cricket'
      ? event.type !== 'dot' || followedRole !== null
      : event.type === 'goal' ||
        event.type === 'card' ||
        event.type === 'shot' ||
        event.type === 'sub' ||
        event.type === 'period' ||
        (event.type === 'pass' && event.outcome === 'Complete' && event.rName !== null) ||
        (event.type === 'save' && event.isKey) ||
        (followedRole !== null && event.type !== 'carry');

  return {
    score,
    shouldAnnounceInStream: isNameTrackerEvent,
    shouldSpeak: isNameTrackerEvent,
    followedRole,
    followedPlayerName,
    tensionBoost,
    reason,
    reasonLabel: buildReasonLabel(
      event,
      reason,
      followedRole,
      followedPlayerName,
      tensionBoost
    ),
  };
}
