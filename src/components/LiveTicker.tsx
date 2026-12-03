import React, { useState } from 'react';
import {
  Volume2,
  VolumeX,
  Crown,
  Star,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Database,
  Clock,
} from 'lucide-react';
import type { CompanionMode, TickerItem } from '../types/match';

interface LiveTickerProps {
  items: TickerItem[];
  sport: 'football' | 'cricket';
  homeTeam: string;
  mode: CompanionMode;
  rawProcessedCount: number;
  spokenCount: number;
  nextSyncInSec: number | null;
  pendingSyncCount: number;
  syncOffsetSec: number;
  followedNames: string[];
  aiPhrasingEnabled: boolean;
  onToggleAiPhrasing: () => void;
}

function highlightNames(text: string, names: string[]): React.ReactNode {
  if (names.length === 0) return text;
  const escaped = names
    .filter(Boolean)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) return text;

  const regex = new RegExp(`(${escaped.join('|')})`, 'g');
  const parts = text.split(regex);
  return parts.map((part, i) =>
    names.includes(part) ? (
      <span key={i} className="font-bold text-amber-300">
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

export const LiveTicker: React.FC<LiveTickerProps> = ({
  items,
  sport,
  homeTeam,
  mode,
  rawProcessedCount,
  spokenCount,
  nextSyncInSec,
  pendingSyncCount,
  syncOffsetSec,
  followedNames,
  aiPhrasingEnabled,
  onToggleAiPhrasing,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filteredPct =
    rawProcessedCount > 0
      ? Math.max(0, Math.round((1 - spokenCount / rawProcessedCount) * 100))
      : 0;

  return (
    <div className="bg-[#141923] border border-slate-800/90 rounded-2xl flex flex-col overflow-hidden shadow-xl lg:h-full">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-800/80 bg-[#10151E] space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
            </span>
            <span className="text-xs font-bold uppercase tracking-wider text-white">
              Live Stream
            </span>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 font-medium">
              {mode === 'name'
                ? 'Name Tracker'
                : mode === 'action'
                ? 'Action Tracker'
                : 'Silent Text'}
            </span>
          </div>

          {/* AI Phrasing Toggle */}
          <button
            onClick={onToggleAiPhrasing}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
              aiPhrasingEnabled
                ? 'bg-purple-500/20 border-purple-500/50 text-purple-200'
                : 'bg-slate-800 border-slate-700 text-slate-300'
            }`}
            title="Switch between AI-phrased lines and raw structured data templates"
          >
            {aiPhrasingEnabled ? (
              <>
                <Sparkles className="w-3 h-3 text-purple-300" />
                AI Phrasing: ON
              </>
            ) : (
              <>
                <Database className="w-3 h-3 text-slate-300" />
                Raw Data: ON
              </>
            )}
          </button>
        </div>

        {/* Running noise-filter total & sync countdown */}
        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
          <span
            className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono-num font-medium"
            title="Running ratio of spoken/shown lines vs raw match events"
          >
            {rawProcessedCount > 0
              ? `Spoke ${spokenCount} of ${rawProcessedCount} events (${filteredPct}% filtered)`
              : 'Spoke 0 of 0 events'}
          </span>

          {syncOffsetSec > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-500/40 font-mono-num font-semibold">
              <Clock className="w-3 h-3 text-indigo-300" />
              {nextSyncInSec !== null
                ? `Speaking in ${nextSyncInSec}s (${pendingSyncCount} queued)`
                : `+${syncOffsetSec}s TV sync active`}
            </span>
          )}
        </div>
      </div>

      {/* Ticker Items */}
      <div className="p-3 space-y-2 flex-1 min-h-[260px] max-h-[380px] lg:max-h-[620px] overflow-y-auto">
        {items.length === 0 ? (
          <div className="py-12 text-center space-y-2 px-4">
            <p className="text-sm font-semibold text-slate-200">
              {syncOffsetSec > 0 && nextSyncInSec !== null
                ? `TV sync delay active — speaking in ${nextSyncInSec}s...`
                : 'Press Play or tap a goal moment to start'}
            </p>
            <p className="text-xs text-slate-300">
              Silence is a feature: the AI filters out routine noise and speaks only what matters.
            </p>
          </div>
        ) : (
          items.map((item) => {
            const isHome = item.team === homeTeam;
            const isFollowed = item.followedRole !== null;
            const isExpanded = expandedId === item.id;
            const textToShow = aiPhrasingEnabled ? item.displayText : item.rawText;
            const isAiTag =
              aiPhrasingEnabled &&
              (item.aiSource === 'gemini' ||
                item.aiSource === 'cached' ||
                item.isGoalOrWicket ||
                item.isCard ||
                item.followedRole !== null);

            return (
              <div
                key={item.id}
                onClick={() => setExpandedId(isExpanded ? null : item.id)}
                className={`group rounded-xl border transition-all cursor-pointer ${
                  item.isGoalOrWicket
                    ? 'bg-emerald-500/12 border-emerald-500/50 hover:border-emerald-400'
                    : isFollowed
                    ? 'bg-amber-500/12 border-amber-500/50 hover:border-amber-400 shadow-sm shadow-amber-500/10'
                    : 'bg-[#0F131C] border-slate-800/80 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start gap-3 p-2.5">
                  {/* Team accent bar */}
                  <div
                    className={`w-1 self-stretch rounded-full shrink-0 ${
                      item.isGoalOrWicket
                        ? 'bg-emerald-400'
                        : isFollowed
                        ? 'bg-amber-400'
                        : isHome
                        ? 'bg-sky-400'
                        : 'bg-indigo-400'
                    }`}
                  />

                  {/* Minute or Over */}
                  <div className="font-mono-num text-xs font-bold text-slate-300 w-10 pt-0.5 shrink-0">
                    {item.label}
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      {item.followedRole === 'captain' && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-extrabold uppercase">
                          <Crown className="w-2.5 h-2.5" /> Captain (C)
                        </span>
                      )}
                      {item.followedRole === 'viceCaptain' && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-400 text-slate-950 text-[10px] font-extrabold uppercase">
                          <Star className="w-2.5 h-2.5" /> Vice-Capt (VC)
                        </span>
                      )}
                      {item.isGoalOrWicket && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 text-[10px] font-extrabold uppercase">
                          {sport === 'cricket' ? 'Wicket' : 'Goal'}
                        </span>
                      )}
                      {item.sourceType === 'six' && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase">
                          Six
                        </span>
                      )}
                      {item.sourceType === 'four' && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-400 text-slate-950 text-[10px] font-extrabold uppercase">
                          Four
                        </span>
                      )}
                      {item.isCard && (
                        <span className="px-1.5 py-0.5 rounded bg-yellow-400 text-slate-950 text-[10px] font-extrabold uppercase">
                          Card
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          isAiTag
                            ? 'bg-purple-500/20 text-purple-200 border border-purple-500/30'
                            : 'bg-slate-800 text-slate-300 border border-slate-700'
                        }`}
                      >
                        {!aiPhrasingEnabled ? (
                          'Data-only'
                        ) : isAiTag ? (
                          <>
                            <Sparkles className="w-2.5 h-2.5" /> AI-phrased
                          </>
                        ) : (
                          'Routine · template'
                        )}
                      </span>
                    </div>

                    <p className="text-sm font-medium text-slate-100 leading-snug">
                      {highlightNames(textToShow, followedNames)}
                    </p>
                  </div>

                  {/* Audio & expand icons */}
                  <div className="flex items-center gap-1.5 pt-0.5 shrink-0">
                    {item.spoken ? (
                      <Volume2 className="w-3.5 h-3.5 text-rose-400" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5 text-slate-500" />
                    )}
                    {isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </div>
                </div>

                {/* Tap-for-detail AI decision breakdown */}
                {isExpanded && (
                  <div className="px-3 pb-2.5 pt-1.5 border-t border-slate-800/80 bg-[#0B0E14]/60 rounded-b-xl text-[11px] text-slate-300 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">AI Importance Score</span>
                      <span className="font-mono-num font-bold text-emerald-300">
                        {item.importance.toFixed(2)} / 1.00
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-slate-400 shrink-0">Why spoken:</span>
                      <span className="text-right text-slate-200 font-medium">
                        {item.reasonLabel}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-slate-400 shrink-0">Raw event:</span>
                      <span className="text-right font-mono-num text-slate-300">
                        {item.rawText}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
