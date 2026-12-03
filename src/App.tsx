import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Crown,
  Star,
  Clock,
  Sparkles,
  RotateCcw,
  Radio,
  SlidersHorizontal,
  MessageSquareText,
  Zap,
  Users,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Flame,
} from 'lucide-react';
import type {
  CompanionMode,
  JumpMoment,
  MatchData,
  MatchEvent,
  MatchIndexEntry,
  Player,
  RecapWindowMinutes,
  TickerItem,
} from './types/match';
import { computeChaseTension, evaluateEventImportance } from './engine/importance';
import { formatRawDataLine, phraseEventDeterministic } from './engine/phraser';
import { generateRecap, type RecapResult } from './engine/recap';
import { speechEngine } from './engine/speech';
import { LiveTicker } from './components/LiveTicker';
import { PlayerPickerModal } from './components/PlayerPickerModal';

interface PendingDelayedItem {
  deliverAt: number;
  tickerItem: TickerItem;
  shouldSpeak: boolean;
}

const STORAGE_SYNC_KEY = 'jtg_sync_offset_sec';
const STORAGE_CUSTOM_KEY = 'jtg_custom_ai_key';

export default function App() {
  const [matchIndex, setMatchIndex] = useState<MatchIndexEntry[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('');
  const [matchData, setMatchData] = useState<MatchData | null>(null);
  const [matchLoading, setMatchLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [speed, setSpeed] = useState<1 | 5 | 10>(1);
  const [currentT, setCurrentT] = useState(0);
  const [eventCursor, setEventCursor] = useState(0);
  const [audioUnlocked, setAudioUnlocked] = useState(false);

  // Companion settings
  const [companionEnabled, setCompanionEnabled] = useState(true);
  const [mode, setMode] = useState<CompanionMode>('name');
  const [volume, setVolume] = useState(0.9);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>('');
  const [aiPhrasingEnabled, setAiPhrasingEnabled] = useState(true);
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);

  // Follow My Player (Dream11 hook)
  const [captainId, setCaptainId] = useState<string | null>(null);
  const [viceCaptainId, setViceCaptainId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Sync Offset (0..60s)
  const [syncOffsetSec, setSyncOffsetSec] = useState<number>(() => {
    const saved = localStorage.getItem(STORAGE_SYNC_KEY);
    const parsed = saved ? Number(saved) : 0;
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 60 ? parsed : 0;
  });

  // Live ticker & stats
  const [tickerItems, setTickerItems] = useState<TickerItem[]>([]);
  const [rawProcessedCount, setRawProcessedCount] = useState(0);
  const [spokenCount, setSpokenCount] = useState(0);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [nextSyncInSec, setNextSyncInSec] = useState<number | null>(null);

  // Recap (Stage 1: Real Gemini via /api/recap with template fallback)
  const [recapWindow, setRecapWindow] = useState<RecapWindowMinutes>(10);
  const [recapResult, setRecapResult] = useState<RecapResult | null>(null);
  const [recapLoading, setRecapLoading] = useState(false);
  const [customApiKey, setCustomApiKey] = useState<string>(() => localStorage.getItem(STORAGE_CUSTOM_KEY) || '');

  // Refs for accurate timer & sync buffer
  const pendingBufferRef = useRef<PendingDelayedItem[]>([]);
  const lastPossessionPlayerRef = useRef<string | null>(null);
  const modeRef = useRef(mode);
  const companionEnabledRef = useRef(companionEnabled);
  const captainIdRef = useRef(captainId);
  const viceCaptainIdRef = useRef(viceCaptainId);
  const syncOffsetRef = useRef(syncOffsetSec);
  const aiPhrasingRef = useRef(aiPhrasingEnabled);
  const matchDataRef = useRef(matchData);
  const speedRef = useRef(speed);

  modeRef.current = mode;
  companionEnabledRef.current = companionEnabled;
  captainIdRef.current = captainId;
  viceCaptainIdRef.current = viceCaptainId;
  syncOffsetRef.current = syncOffsetSec;
  aiPhrasingRef.current = aiPhrasingEnabled;
  matchDataRef.current = matchData;
  speedRef.current = speed;

  // 1. Load match index on mount
  useEffect(() => {
    fetch('/data/matches_index.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((list: MatchIndexEntry[]) => {
        setMatchIndex(list);
        if (list.length > 0) {
          setSelectedMatchId(list[0].id);
        }
      })
      .catch((err) => {
        setLoadError(err.message || 'Failed to load matches index');
        setMatchLoading(false);
      });
  }, []);

  // 2. Load selected match on demand & fully reset state
  useEffect(() => {
    if (!selectedMatchId || matchIndex.length === 0) return;
    const entry = matchIndex.find((m) => m.id === selectedMatchId);
    if (!entry) return;

    // Full reset on match change
    speechEngine.clear();
    pendingBufferRef.current = [];
    lastPossessionPlayerRef.current = null;
    setIsPlaying(false);
    setHasStarted(false);
    setCurrentT(0);
    setEventCursor(0);
    setTickerItems([]);
    setRawProcessedCount(0);
    setSpokenCount(0);
    setPendingSyncCount(0);
    setNextSyncInSec(null);
    setRecapResult(null);
    setCaptainId(null);
    setViceCaptainId(null);
    setMatchLoading(true);
    setLoadError(null);

    fetch(entry.filename)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: MatchData) => {
        setMatchData(data);
        // Pick a sensible default star captain from the loaded match's first squad
        const teams = Object.keys(data.squads);
        const firstSquad = teams.length > 0 ? data.squads[teams[0]] : [];
        const preferred =
          firstSquad.find((p) =>
            ['Messi', 'Kohli', 'Yamal', 'Van Dijk', 'Babar'].includes(p.shortName)
          ) ?? firstSquad[0];
        if (preferred) setCaptainId(preferred.id);
        setMatchLoading(false);
      })
      .catch((err) => {
        setLoadError(err.message || 'Failed to load match data');
        setMatchLoading(false);
      });
  }, [selectedMatchId, matchIndex]);

  // Load browser voices
  useEffect(() => {
    const refreshVoices = () => setVoices(speechEngine.getAvailableVoices());
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = refreshVoices;
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_SYNC_KEY, String(syncOffsetSec));
  }, [syncOffsetSec]);

  // Dynamic player lookup maps & quick-pick chips (zero hardcoded players!)
  const { playerMap, playerNameMap, quickPickPlayers } = useMemo(() => {
    const pMap = new Map<string, Player>();
    const nMap = new Map<string, string>();
    if (!matchData) {
      return {
        playerMap: pMap,
        playerNameMap: nMap,
        quickPickPlayers: [] as Player[],
      };
    }
    const teams = Object.keys(matchData.squads);
    const all: Player[] = [];
    for (const t of teams) {
      for (const p of matchData.squads[t]) {
        pMap.set(p.id, p);
        nMap.set(p.id, p.shortName);
        all.push(p);
      }
    }

    // Pick top recognizable players dynamically from both teams
    const teamA = teams[0] ? matchData.squads[teams[0]] : [];
    const teamB = teams[1] ? matchData.squads[teams[1]] : [];
    const starOrder = [
      'Messi', 'Mbappé', 'Di María', 'Griezmann',
      'Yamal', 'Nico Williams', 'Bellingham', 'Kane',
      'Van Dijk', 'Gakpo',
      'Kohli', 'Rohit', 'Bumrah', 'Hardik', 'Klaasen', 'Rabada', 'Babar', 'Shaheen',
    ];
    const stars = starOrder
      .map((name) => all.find((p) => p.shortName === name))
      .filter((p): p is Player => Boolean(p));

    const quick =
      stars.length >= 4
        ? stars.slice(0, 5)
        : [...teamA.slice(0, 3), ...teamB.slice(0, 2)];

    return { playerMap: pMap, playerNameMap: nMap, quickPickPlayers: quick };
  }, [matchData]);

  // Dynamic jump-to-moment milestones derived strictly from loaded events
  const jumpMoments = useMemo<JumpMoment[]>(() => {
    if (!matchData || matchData.events.length === 0) return [];
    const moments: JumpMoment[] = [
      {
        label: matchData.match.sport === 'cricket' ? 'Start' : 'Kickoff',
        t: 0,
        eventIdx: 0,
        kind: 'kickoff',
      },
    ];

    if (matchData.match.sport === 'cricket') {
      for (const e of matchData.events) {
        if (e.type === 'period' && e.period === 2) {
          moments.push({
            label: '2nd Innings',
            t: e.t,
            eventIdx: e.idx,
            kind: 'innings',
          });
        } else if (e.type === 'wicket') {
          moments.push({
            label: `Wkt ${e.label}`,
            t: Math.max(0, e.t - 12),
            eventIdx: Math.max(0, e.idx - 1),
            kind: 'wicket',
            team: e.team,
          });
        } else if (e.type === 'six' && moments.length < 9) {
          moments.push({
            label: `${e.pName} 6 (${e.label})`,
            t: Math.max(0, e.t - 12),
            eventIdx: Math.max(0, e.idx - 1),
            kind: 'six',
            team: e.team,
          });
        }
      }
      return moments.slice(0, 10);
    }

    // Football goals & penalties
    for (const e of matchData.events) {
      if (e.isGoalOrWicket && e.period < 5) {
        moments.push({
          label: `${e.pName} ${e.label}`,
          t: Math.max(0, e.t - 4),
          eventIdx: Math.max(0, e.idx - 3),
          kind: 'goal',
          team: e.team,
        });
      }
    }
    const penStart = matchData.events.find((e) => e.period === 5);
    if (penStart) {
      moments.push({
        label: 'Penalties',
        t: penStart.t,
        eventIdx: penStart.idx,
        kind: 'penalties',
      });
    }
    return moments;
  }, [matchData]);

  const maxTimelineT = useMemo(() => {
    if (!matchData || matchData.events.length === 0) return 5400;
    return matchData.events[matchData.events.length - 1].t;
  }, [matchData]);

  const latestEvent: MatchEvent | null = useMemo(() => {
    if (!matchData || matchData.events.length === 0) return null;
    const idx = Math.max(0, Math.min(eventCursor - 1, matchData.events.length - 1));
    return matchData.events[idx];
  }, [matchData, eventCursor]);

  const chaseTension = useMemo(() => {
    if (!latestEvent || matchData?.match.sport !== 'cricket') return null;
    return computeChaseTension(latestEvent);
  }, [latestEvent, matchData]);

  const deliverTickerItem = (item: TickerItem, shouldSpeak: boolean) => {
    const activeMode = modeRef.current;
    const canSpeak =
      companionEnabledRef.current && shouldSpeak && activeMode !== 'silent';

    const textToSpeak = aiPhrasingRef.current ? item.speechText : item.rawText;

    let actuallySpoken = false;
    if (canSpeak) {
      actuallySpoken = speechEngine.enqueue({
        id: item.id,
        text: textToSpeak,
        importance: item.importance,
        followedRole: item.followedRole,
        isGoal: item.isGoalOrWicket,
      });
    }

    if (actuallySpoken) {
      setSpokenCount((c) => c + 1);
    }

    setTickerItems((prev) => [
      {
        ...item,
        spoken: actuallySpoken,
        droppedByRateLimit: canSpeak && !actuallySpoken,
      },
      ...prev.slice(0, 79),
    ]);
  };

  const processMatchEvent = (ev: MatchEvent) => {
    const activeMatch = matchDataRef.current;
    if (!activeMatch) return;
    setRawProcessedCount((c) => c + 1);

    if (!companionEnabledRef.current) return;

    const evalRes = evaluateEventImportance(
      ev,
      activeMatch.match.sport,
      modeRef.current,
      captainIdRef.current,
      viceCaptainIdRef.current,
      lastPossessionPlayerRef.current
    );

    if (ev.pId !== null && (ev.type === 'pass' || ev.type === 'carry')) {
      lastPossessionPlayerRef.current = ev.rId ?? ev.pId;
    }

    if (!evalRes.shouldAnnounceInStream) return;

    const phrased = phraseEventDeterministic(
      ev,
      activeMatch.match.sport,
      evalRes.followedRole,
      playerMap,
      activeMatch.match.phrasingQuality
    );

    const item: TickerItem = {
      id: `${ev.id}-${Date.now()}`,
      eventIdx: ev.idx,
      label: ev.label,
      period: ev.period,
      displayText: phrased.displayText,
      rawText: phrased.rawText || formatRawDataLine(ev, activeMatch.match.sport),
      speechText: phrased.speechText,
      importance: evalRes.score,
      reasonLabel: evalRes.reasonLabel,
      spoken: false,
      followedRole: evalRes.followedRole,
      followedPlayerName: evalRes.followedPlayerName,
      isGoalOrWicket: ev.isGoalOrWicket,
      isCard: ev.isCard,
      isKey: ev.isKey,
      team: ev.team,
      sourceType: ev.type,
      aiSource: phrased.aiSource,
      createdAt: Date.now(),
    };

    // At 5x/10x in Action Tracker, only goals/wickets speak; Name Tracker stays active (rate-limited by queue)
    const shouldSpeak =
      speedRef.current >= 5 && modeRef.current === 'action'
        ? ev.isGoalOrWicket
        : evalRes.shouldSpeak;

    const delayMs = syncOffsetRef.current * 1000;
    if (delayMs <= 0) {
      deliverTickerItem(item, shouldSpeak);
    } else {
      pendingBufferRef.current.push({
        deliverAt: Date.now() + delayMs,
        tickerItem: item,
        shouldSpeak,
      });
      setPendingSyncCount(pendingBufferRef.current.length);
    }
  };

  // Sync-offset delivery & countdown loop
  useEffect(() => {
    const timer = setInterval(() => {
      if (pendingBufferRef.current.length === 0) {
        setNextSyncInSec(null);
        return;
      }
      const now = Date.now();
      const ready: PendingDelayedItem[] = [];
      const waiting: PendingDelayedItem[] = [];

      for (const entry of pendingBufferRef.current) {
        if (entry.deliverAt <= now) ready.push(entry);
        else waiting.push(entry);
      }

      if (ready.length > 0) {
        pendingBufferRef.current = waiting;
        setPendingSyncCount(waiting.length);
        for (const r of ready) {
          deliverTickerItem(r.tickerItem, r.shouldSpeak);
        }
      }

      if (waiting.length > 0) {
        const earliest = Math.min(...waiting.map((w) => w.deliverAt));
        setNextSyncInSec(Math.max(1, Math.ceil((earliest - now) / 1000)));
      } else {
        setNextSyncInSec(null);
      }
    }, 200);

    return () => clearInterval(timer);
  }, []);

  // Main replay engine tick
  useEffect(() => {
    if (!isPlaying || !matchData) return;

    const tickMs = 250;
    const timer = setInterval(() => {
      setCurrentT((prevT) => {
        const nextT = Math.min(maxTimelineT, prevT + (tickMs / 1000) * speed);
        if (nextT >= maxTimelineT) {
          setIsPlaying(false);
        }
        return nextT;
      });
    }, tickMs);

    return () => clearInterval(timer);
  }, [isPlaying, speed, matchData, maxTimelineT]);

  // Advance event cursor only after Play / Jump
  useEffect(() => {
    if (!matchData || !hasStarted) return;
    const events = matchData.events;
    let cursor = eventCursor;

    while (cursor < events.length && events[cursor].t <= currentT) {
      processMatchEvent(events[cursor]);
      cursor++;
    }

    if (cursor !== eventCursor) {
      setEventCursor(cursor);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentT, matchData, hasStarted]);

  const handleTogglePlay = () => {
    if (!audioUnlocked) {
      speechEngine.unlockAudio();
      setAudioUnlocked(true);
    }
    if (!hasStarted) setHasStarted(true);

    if (isPlaying) {
      setIsPlaying(false);
      speechEngine.clear();
    } else {
      if (currentT >= maxTimelineT) {
        handleJumpTo(0, 0);
      } else {
        setIsPlaying(true);
      }
    }
  };

  const handleJumpTo = (targetT: number, targetIdx?: number) => {
    if (!matchData) return;
    speechEngine.unlockAudio();
    setAudioUnlocked(true);
    setHasStarted(true);
    speechEngine.clear();
    pendingBufferRef.current = [];
    setPendingSyncCount(0);
    setNextSyncInSec(null);
    lastPossessionPlayerRef.current = null;

    const idx =
      targetIdx !== undefined
        ? targetIdx
        : matchData.events.findIndex((e) => e.t >= targetT);
    const safeIdx = idx === -1 ? matchData.events.length : idx;

    setTickerItems([]);
    setRawProcessedCount(0);
    setSpokenCount(0);
    setCurrentT(targetT);
    setEventCursor(safeIdx);
    setIsPlaying(true);
  };

  const handleModeChange = (nextMode: CompanionMode) => {
    if (!audioUnlocked) {
      speechEngine.unlockAudio();
      setAudioUnlocked(true);
    }
    setMode(nextMode);
    if (nextMode === 'silent') speechEngine.clear();
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    speechEngine.setVolume(val);
  };

  const handleVoiceChange = (uri: string) => {
    setSelectedVoiceURI(uri);
    speechEngine.setVoiceURI(uri || null);
  };

  const handleRecap = async () => {
    if (!matchData) return;
    speechEngine.unlockAudio();
    setAudioUnlocked(true);
    setRecapLoading(true);
    const res = await generateRecap(
      matchData.events,
      matchData.match.sport,
      currentT,
      recapWindow,
      captainId,
      viceCaptainId,
      playerNameMap,
      customApiKey
    );
    setRecapResult(res);
    setRecapLoading(false);

    if (companionEnabled && mode !== 'silent') {
      speechEngine.speakImmediate(res.text);
    }
  };

  const followedNames = useMemo(() => {
    const names: string[] = [];
    if (captainId && playerNameMap.has(captainId)) names.push(playerNameMap.get(captainId)!);
    if (viceCaptainId && playerNameMap.has(viceCaptainId)) names.push(playerNameMap.get(viceCaptainId)!);
    return names;
  }, [captainId, viceCaptainId, playerNameMap]);

  const captainName = captainId ? playerNameMap.get(captainId) : null;
  const activeEntry = matchIndex.find((m) => m.id === selectedMatchId);

  const scaledRawCount = rawProcessedCount;

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-center">
        <div className="max-w-md bg-[#141923] border border-rose-500/40 rounded-2xl p-6 space-y-2">
          <h1 className="text-lg font-bold text-rose-400">Failed to load match data</h1>
          <p className="text-sm text-slate-300">{loadError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100 flex flex-col">
      {/* Top Brand Bar */}
      <header className="border-b border-slate-800/80 bg-[#0F131C]/95 backdrop-blur sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-600 to-rose-500 flex items-center justify-center shadow-lg shadow-rose-500/20">
              <Radio className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-extrabold tracking-tight text-white">
                  JUST THE GAME
                </span>
                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/35">
                  AI Companion
                </span>
              </div>
              <p className="text-[11px] text-slate-300">
                Sound-off match companion • Football &amp; Cricket
              </p>
            </div>
          </div>

          {activeEntry && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                activeEntry.phrasingQuality === 'AI-phrased'
                  ? 'bg-purple-500/15 border-purple-500/35 text-purple-200'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              {activeEntry.phrasingQuality}
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-4 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN (Desktop) / TOP SECTION (Mobile) */}
        <div className="lg:col-span-5 space-y-3.5">
          {/* Match Picker */}
          {matchIndex.length > 0 && (
            <section className="bg-[#141923] border border-slate-800/90 rounded-2xl p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold uppercase tracking-wider text-slate-300">
                  Select Match
                </span>
                <span className="text-slate-400">
                  {matchIndex.length} matches ready
                </span>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {matchIndex.map((m) => {
                  const active = m.id === selectedMatchId;
                  return (
                    <button
                      key={m.id}
                      onClick={() => setSelectedMatchId(m.id)}
                      className={`shrink-0 px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
                        active
                          ? 'bg-rose-500/15 border-rose-500 text-white'
                          : 'bg-[#0F131C] border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <span>{m.sport === 'cricket' ? '🏏' : '⚽'}</span>
                        <span>{m.title}</span>
                      </div>
                      <div className="text-[10px] text-slate-300 mt-0.5 flex items-center gap-1.5">
                        <span>{m.subtitle}</span>
                        <span className="px-1 py-0.2 rounded bg-slate-800 text-slate-300">
                          {m.phrasingQuality}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {matchLoading || !matchData ? (
            <div className="bg-[#141923] border border-slate-800 rounded-2xl p-8 flex flex-col items-center gap-3">
              <div className="w-7 h-7 border-2 border-rose-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-slate-300">Loading match event stream...</p>
            </div>
          ) : (
            <>
              {/* Score Card */}
              <section className="bg-[#141923] border border-slate-800/90 rounded-2xl p-4 shadow-xl space-y-3">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span className="font-semibold text-slate-200">
                    {matchData.match.competition}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 font-medium">
                      {latestEvent?.periodLabel ??
                        (matchData.match.sport === 'cricket' ? '1st Innings' : '1st Half')}
                    </span>
                    <span className="font-mono-num font-bold text-rose-400">
                      {latestEvent?.label ?? (matchData.match.sport === 'cricket' ? '0.0' : "0'")}
                    </span>
                  </div>
                </div>

                {matchData.match.sport === 'football' ? (
                  <div className="grid grid-cols-3 items-center text-center gap-2">
                    <div className="text-base sm:text-lg font-extrabold text-white">
                      {matchData.match.homeTeam}
                    </div>
                    <div className="font-mono-num text-2xl sm:text-3xl font-black tracking-tight text-white">
                      {latestEvent?.scoreText ?? '0 - 0'}
                    </div>
                    <div className="text-base sm:text-lg font-extrabold text-white">
                      {matchData.match.awayTeam}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 text-center">
                    <div className="flex items-center justify-center gap-2 text-sm font-bold text-slate-300">
                      <span>{matchData.match.homeTeam}</span>
                      <span className="text-slate-500">vs</span>
                      <span>{matchData.match.awayTeam}</span>
                    </div>
                    <div className="font-mono-num text-lg sm:text-xl font-black text-white">
                      {latestEvent?.scoreText ?? `${matchData.match.homeTeam} 0/0 (0.0)`}
                    </div>

                    {/* Bonus 2nd-Innings Chase Tension Meter */}
                    {chaseTension && (
                      <div className="mt-2 bg-[#0F131C] border border-slate-800 rounded-xl p-2.5 text-left space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                            <Flame className="w-3.5 h-3.5" />
                            Chase Tension: {chaseTension.level}
                          </span>
                          <span className="font-mono-num text-slate-300">
                            {chaseTension.pct}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500 transition-all"
                            style={{ width: `${chaseTension.pct}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-slate-300 font-mono-num">
                          {chaseTension.reason}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Single Primary Play + Replay Bar */}
              <section className="bg-[#141923] border border-slate-800/90 rounded-2xl p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleTogglePlay}
                      className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs transition cursor-pointer shadow-lg ${
                        isPlaying
                          ? 'bg-slate-800 text-white hover:bg-slate-700'
                          : 'bg-gradient-to-r from-rose-600 to-rose-500 text-white hover:from-rose-500 hover:to-rose-400 shadow-rose-600/25'
                      }`}
                    >
                      {isPlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5" /> Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 fill-current" /> Play Match Audio
                        </>
                      )}
                    </button>

                    <button
                      onClick={() => handleJumpTo(0, 0)}
                      className="p-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
                      title="Restart match"
                      aria-label="Restart match"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1 bg-[#0B0E14] p-1 rounded-xl border border-slate-800">
                    {([1, 5, 10] as const).map((sp) => (
                      <button
                        key={sp}
                        onClick={() => setSpeed(sp)}
                        className={`px-2.5 py-1 rounded-lg font-mono-num text-xs font-bold transition cursor-pointer ${
                          speed === sp
                            ? 'bg-rose-500 text-white'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {sp}x
                      </button>
                    ))}
                  </div>
                </div>

                {/* Scrubber with Goal / Wicket Markers */}
                <div className="relative pt-2 pb-1">
                  <div className="relative h-2 flex items-center">
                    <input
                      type="range"
                      min={0}
                      max={maxTimelineT}
                      value={currentT}
                      onChange={(e) => handleJumpTo(Number(e.target.value))}
                      className="w-full accent-rose-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer relative z-10"
                      aria-label="Match timeline scrubber"
                    />
                    <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 pointer-events-none z-20">
                      {jumpMoments
                        .filter((m) => m.kind === 'goal' || m.kind === 'wicket')
                        .map((m) => {
                          const leftPct = Math.min(98, Math.max(2, (m.t / maxTimelineT) * 100));
                          return (
                            <span
                              key={`dot-${m.eventIdx}`}
                              style={{ left: `${leftPct}%` }}
                              className={`absolute -top-2.5 -translate-x-1/2 w-2 h-2 rounded-full border border-[#0B0E14] ${
                                m.team === matchData.match.homeTeam
                                  ? 'bg-sky-400'
                                  : 'bg-indigo-400'
                              }`}
                              title={m.label}
                            />
                          );
                        })}
                    </div>
                  </div>
                </div>

                {/* Jump-to-Moment chips */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-amber-300 font-semibold flex items-center gap-1">
                      <Zap className="w-3 h-3" />{' '}
                      {matchData.match.sport === 'cricket'
                        ? 'Try it: jump to a wicket or six'
                        : 'Try it: jump to a goal'}
                    </span>
                    <span className="text-slate-400">Scroll →</span>
                  </div>
                  <div className="relative">
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pr-8">
                      {jumpMoments.map((m) => (
                        <button
                          key={`${m.label}-${m.eventIdx}`}
                          onClick={() => handleJumpTo(m.t, m.eventIdx)}
                          className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                            m.kind === 'goal' || m.kind === 'wicket'
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25'
                              : m.kind === 'six' || m.kind === 'penalties'
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-200 hover:bg-amber-500/25'
                              : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-slate-500'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                    <div className="pointer-events-none absolute right-0 top-0 bottom-1 w-10 bg-gradient-to-l from-[#141923] to-transparent" />
                  </div>
                </div>
              </section>

              {/* MOBILE ONLY: Live Stream above settings */}
              <div className="lg:hidden">
                <LiveTicker
                  items={tickerItems}
                  sport={matchData.match.sport}
                  homeTeam={matchData.match.homeTeam}
                  mode={mode}
                  rawProcessedCount={scaledRawCount}
                  spokenCount={spokenCount}
                  nextSyncInSec={nextSyncInSec}
                  pendingSyncCount={pendingSyncCount}
                  syncOffsetSec={syncOffsetSec}
                  followedNames={followedNames}
                  aiPhrasingEnabled={aiPhrasingEnabled}
                  onToggleAiPhrasing={() => setAiPhrasingEnabled((v) => !v)}
                />
              </div>

              {/* Mobile Collapsible Settings Strip */}
              <div className="lg:hidden">
                <button
                  onClick={() => setMobileSettingsOpen((o) => !o)}
                  className="w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-[#141923] border border-slate-800 text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <SlidersHorizontal className="w-4 h-4 text-rose-400" />
                    <span>Settings</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                      {mode === 'name' ? 'Name' : mode === 'action' ? 'Action' : 'Silent'}
                    </span>
                    {captainName && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                        C: {captainName}
                      </span>
                    )}
                    {syncOffsetSec > 0 && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300">
                        +{syncOffsetSec}s
                      </span>
                    )}
                  </div>
                  {mobileSettingsOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </button>
              </div>

              {/* Settings Panels */}
              <div
                className={`space-y-3.5 ${
                  mobileSettingsOpen ? 'block' : 'hidden lg:block'
                }`}
              >
                {/* Companion Mode */}
                <section className="bg-[#141923] border border-slate-800/90 rounded-2xl p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <SlidersHorizontal className="w-4 h-4 text-rose-400" />
                      <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                        Companion Mode
                      </h2>
                    </div>

                    <button
                      onClick={() => {
                        const next = !companionEnabled;
                        setCompanionEnabled(next);
                        if (!next) speechEngine.clear();
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                        companionEnabled
                          ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                          : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                    >
                      {companionEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: 'name',
                          title: 'Name Tracker',
                          desc:
                            matchData.match.sport === 'cricket'
                              ? 'Bowler to batter'
                              : 'Pass flow & ball',
                        },
                        {
                          id: 'action',
                          title: 'Action Tracker',
                          desc: 'Only the big moments',
                        },
                        {
                          id: 'silent',
                          title: 'Silent Text',
                          desc: 'Meetings • No audio',
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => handleModeChange(opt.id)}
                        className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                          mode === opt.id
                            ? 'bg-rose-500/20 border-rose-500 text-white'
                            : 'bg-[#0F131C] border-slate-800 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <div className="text-xs font-bold flex items-center justify-between">
                          {opt.title}
                          {opt.id === 'silent' && (
                            <VolumeX className="w-3.5 h-3.5 text-slate-300" />
                          )}
                        </div>
                        <div className="text-[10px] text-slate-300 mt-0.5">
                          {opt.desc}
                        </div>
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                    <div className="flex items-center gap-2.5 bg-[#0F131C] border border-slate-800 rounded-xl px-3 py-2">
                      {volume <= 0.01 || mode === 'silent' ? (
                        <VolumeX className="w-4 h-4 text-slate-400 shrink-0" />
                      ) : (
                        <Volume2 className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={volume}
                        onChange={(e) => handleVolumeChange(Number(e.target.value))}
                        disabled={mode === 'silent'}
                        className="flex-1 accent-rose-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                        aria-label="Speech volume"
                      />
                      <span className="font-mono-num text-[11px] text-slate-300 w-8 text-right">
                        {Math.round(volume * 100)}%
                      </span>
                    </div>

                    <select
                      value={selectedVoiceURI}
                      onChange={(e) => handleVoiceChange(e.target.value)}
                      disabled={mode === 'silent' || voices.length === 0}
                      className="bg-[#0F131C] border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-rose-500/60"
                      aria-label="Select speech voice"
                    >
                      <option value="">Auto Voice (Natural English)</option>
                      {voices.map((v) => (
                        <option key={v.voiceURI} value={v.voiceURI}>
                          {v.name} ({v.lang})
                        </option>
                      ))}
                    </select>
                  </div>
                </section>

                {/* Follow My Player */}
                <section className="bg-[#141923] border border-slate-800/90 rounded-2xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Crown className="w-4 h-4 text-amber-400 shrink-0" />
                      <div>
                        <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                          Follow My Player
                        </h2>
                        <p className="text-[11px] text-slate-300">
                          Prioritises your captain&apos;s key moments.
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => setPickerOpen(true)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/45 text-amber-200 text-xs font-bold hover:bg-amber-500/25 transition cursor-pointer shrink-0"
                    >
                      <Users className="w-3.5 h-3.5" />
                      Squads
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {quickPickPlayers.map((p) => {
                      const isC = captainId === p.id;
                      const isVC = viceCaptainId === p.id;
                      return (
                        <button
                          key={p.id}
                          onClick={() => {
                            if (!audioUnlocked) {
                              speechEngine.unlockAudio();
                              setAudioUnlocked(true);
                            }
                            if (isC) setCaptainId(null);
                            else {
                              if (viceCaptainId === p.id) setViceCaptainId(null);
                              setCaptainId(p.id);
                            }
                          }}
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                            isC
                              ? 'bg-amber-500 text-slate-950 border-amber-300 ring-2 ring-amber-400/40'
                              : isVC
                              ? 'bg-sky-500/25 text-sky-200 border-sky-400 ring-2 ring-sky-400/30'
                              : 'bg-[#0F131C] border-slate-700 text-slate-200 hover:border-slate-500'
                          }`}
                        >
                          {isC && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-black">
                              <Crown className="w-3 h-3" /> C
                            </span>
                          )}
                          {isVC && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-black">
                              <Star className="w-3 h-3" /> VC
                            </span>
                          )}
                          {p.shortName}
                        </button>
                      );
                    })}
                    {(captainId !== null || viceCaptainId !== null) && (
                      <button
                        onClick={() => {
                          setCaptainId(null);
                          setViceCaptainId(null);
                        }}
                        className="px-2 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer shrink-0"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </section>

                {/* Sync Offset Slider */}
                <section className="bg-[#141923] border border-slate-800/90 rounded-2xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-indigo-400" />
                      <span className="text-xs font-bold uppercase tracking-wider text-white">
                        TV / Stream Sync Delay
                      </span>
                    </div>
                    <span className="font-mono-num text-xs font-bold text-indigo-200 bg-indigo-500/20 border border-indigo-500/40 px-2 py-0.5 rounded-lg">
                      {nextSyncInSec !== null
                        ? `Speaking in ${nextSyncInSec}s`
                        : `${syncOffsetSec}s delay`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    step={1}
                    value={syncOffsetSec}
                    onChange={(e) => setSyncOffsetSec(Number(e.target.value))}
                    className="w-full accent-indigo-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                    aria-label="TV sync delay offset in seconds"
                  />
                  <p className="text-[11px] text-slate-300">
                    Delay audio by 0–60s so spoilers never arrive before your TV stream.
                  </p>
                </section>

                {/* Optional Bring-Your-Own AI Key (stored locally in browser) */}
                <section className="bg-[#141923] border border-slate-800/90 rounded-2xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-white">
                      Use Your Own AI Key (Optional)
                    </span>
                    <span className="text-[11px] text-slate-400">Stored in browser only</span>
                  </div>
                  <input
                    type="password"
                    value={customApiKey}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      setCustomApiKey(val);
                      if (val) localStorage.setItem(STORAGE_CUSTOM_KEY, val);
                      else localStorage.removeItem(STORAGE_CUSTOM_KEY);
                    }}
                    placeholder="Optional: paste Groq (gsk_...) or Gemini (AIza...) key"
                    className="w-full bg-[#0F131C] border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder-slate-400 focus:outline-none focus:border-rose-500/60"
                    aria-label="Optional custom AI API key"
                  />
                </section>
              </div>

              {/* Dream11 Catch-Up (Stage 1: Real Gemini via /api/recap) */}
              <section className="bg-[#141923] border border-slate-800/90 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <MessageSquareText className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-bold uppercase tracking-wider text-white">
                      10-Second Catch-Up
                    </span>
                  </div>

                  <div className="flex items-center gap-1 bg-[#0B0E14] p-0.5 rounded-lg border border-slate-800">
                    {([5, 10, 15] as const).map((w) => (
                      <button
                        key={w}
                        onClick={() => setRecapWindow(w)}
                        className={`px-2 py-0.5 rounded-md font-mono-num text-[11px] font-bold transition cursor-pointer ${
                          recapWindow === w
                            ? 'bg-emerald-500 text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {w}m
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  onClick={handleRecap}
                  disabled={recapLoading || currentT < 300}
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-emerald-200 text-xs font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {currentT < 300
                    ? "Nothing to catch up on yet (available after 5')"
                    : recapLoading
                    ? 'Asking Gemini & checking match data...'
                    : captainName
                    ? `What happened to ${captainName}? (Last ${recapWindow}m)`
                    : `What happened to my captain? (Last ${recapWindow}m)`}
                </button>

                {recapResult && (
                  <div className="bg-[#0F131C] border border-slate-700 rounded-xl p-2.5 text-xs text-slate-100 leading-relaxed space-y-1.5">
                    <p>{recapResult.text}</p>
                    <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-800/80">
                      <span
                        className={
                          recapResult.source === 'gemini'
                            ? 'text-purple-300 font-semibold'
                            : 'text-slate-300'
                        }
                      >
                        {recapResult.sourceLabel}
                      </span>
                      <button
                        onClick={() => setRecapResult(null)}
                        className="text-slate-300 hover:text-white cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
        </div>

        {/* RIGHT COLUMN (Desktop): Sticky Live Stream */}
        <div className="hidden lg:block lg:col-span-7 lg:sticky lg:top-20">
          {matchData && (
            <LiveTicker
              items={tickerItems}
              sport={matchData.match.sport}
              homeTeam={matchData.match.homeTeam}
              mode={mode}
              rawProcessedCount={scaledRawCount}
              spokenCount={spokenCount}
              nextSyncInSec={nextSyncInSec}
              pendingSyncCount={pendingSyncCount}
              syncOffsetSec={syncOffsetSec}
              followedNames={followedNames}
              aiPhrasingEnabled={aiPhrasingEnabled}
              onToggleAiPhrasing={() => setAiPhrasingEnabled((v) => !v)}
            />
          )}
        </div>
      </main>

      {/* Footer with dynamic attribution */}
      <footer className="border-t border-slate-800/80 py-4 px-4 text-center text-xs text-slate-300 space-y-1">
        <p>
          {matchData?.match.sport === 'cricket' ? (
            <>
              Data source:{' '}
              <a
                href="https://cricsheet.org/"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-white"
              >
                Cricsheet
              </a>
              , licensed under{' '}
              <a
                href="https://opendatacommons.org/licenses/by/1.0/"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-white"
              >
                ODC-By 1.0
              </a>
              .
            </>
          ) : (
            <>
              Data source:{' '}
              <a
                href="https://github.com/statsbomb/open-data"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-white"
              >
                StatsBomb Open Data
              </a>{' '}
              (
              <a
                href="https://github.com/statsbomb/open-data/blob/master/LICENSE.pdf"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-white"
              >
                User Agreement
              </a>
              ).
            </>
          )}
        </p>
        <p className="text-slate-400">
          Just the Game • Unified event-to-speech engine for Football &amp; Cricket
        </p>
      </footer>

      {matchData && (
        <PlayerPickerModal
          isOpen={pickerOpen}
          onClose={() => setPickerOpen(false)}
          squads={matchData.squads}
          captainId={captainId}
          viceCaptainId={viceCaptainId}
          onSelectCaptain={setCaptainId}
          onSelectViceCaptain={setViceCaptainId}
        />
      )}
    </div>
  );
}
