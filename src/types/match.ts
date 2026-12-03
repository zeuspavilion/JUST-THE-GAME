export type Sport = 'football' | 'cricket';
export type CompanionMode = 'name' | 'action' | 'silent';
export type PhrasingQuality = 'AI-phrased' | 'Template phrasing';

export interface MatchIndexEntry {
  id: string;
  title: string;
  subtitle: string;
  sport: Sport;
  filename: string;
  phrasingQuality: PhrasingQuality;
}

export interface Player {
  id: string;
  fullName: string;
  shortName: string;
  phonetic: string;
  team: string;
  jerseyNumber: number | null;
  position: string;
  started: boolean;
}

export interface MatchMeta {
  id: string;
  sport: Sport;
  competition: string;
  date: string;
  homeTeam: string;
  awayTeam: string;
  finalScore: string;
  attribution: string;
  phrasingQuality: PhrasingQuality;
}

export type UnifiedEventType =
  | 'goal'
  | 'shot'
  | 'save'
  | 'card'
  | 'foul'
  | 'pass'
  | 'carry'
  | 'sub'
  | 'defensive'
  | 'period'
  | 'wicket'
  | 'six'
  | 'four'
  | 'run'
  | 'dot'
  | 'over_end';

export interface CricketContext {
  innings: 1 | 2;
  over: number;
  ball: number;
  runs: number;
  totalRuns: number;
  wickets: number;
  target?: number;
  ballsRemaining?: number;
  wicketsRemaining?: number;
  crr?: number;
  rrr?: number;
}

export interface MatchEvent {
  id: string;
  idx: number;
  t: number; // monotonic replay position in seconds
  label: string; // e.g. "23'" or "45+2'" or "16.4"
  period: number;
  periodLabel: string;
  type: UnifiedEventType;
  team: string;
  pId: string | null;
  pName: string | null;
  rId: string | null;
  rName: string | null;
  subId: string | null;
  subName: string | null;
  outcome: string | null;
  scoreText: string;
  isKey: boolean;
  isGoalOrWicket: boolean;
  isCard: boolean;
  cardType: string | null;
  locX: number | null;
  xg: number | null;
  cricket?: CricketContext;
}

export interface MatchData {
  match: MatchMeta;
  squads: Record<string, Player[]>;
  events: MatchEvent[];
}

export type FollowedRole = 'captain' | 'viceCaptain' | null;

export interface TickerItem {
  id: string;
  eventIdx: number;
  label: string;
  period: number;
  displayText: string;
  rawText: string;
  speechText: string;
  importance: number;
  reasonLabel: string;
  spoken: boolean;
  droppedByRateLimit?: boolean;
  followedRole: FollowedRole;
  followedPlayerName?: string;
  isGoalOrWicket: boolean;
  isCard: boolean;
  isKey: boolean;
  team: string;
  sourceType: UnifiedEventType;
  aiSource: 'gemini' | 'cached' | 'template';
  createdAt: number;
}

export interface JumpMoment {
  label: string;
  t: number;
  eventIdx: number;
  kind: 'goal' | 'wicket' | 'six' | 'kickoff' | 'penalties' | 'innings';
  team?: string;
}

export type RecapWindowMinutes = 5 | 10 | 15;
