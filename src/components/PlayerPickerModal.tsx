import React, { useEffect, useState } from 'react';
import { Crown, Star, X, Search } from 'lucide-react';
import type { Player } from '../types/match';

interface PlayerPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  squads: Record<string, Player[]>;
  captainId: string | null;
  viceCaptainId: string | null;
  onSelectCaptain: (id: string | null) => void;
  onSelectViceCaptain: (id: string | null) => void;
}

export const PlayerPickerModal: React.FC<PlayerPickerModalProps> = ({
  isOpen,
  onClose,
  squads,
  captainId,
  viceCaptainId,
  onSelectCaptain,
  onSelectViceCaptain,
}) => {
  const teamNames = Object.keys(squads);
  const [tab, setTab] = useState<string>(teamNames[0] ?? '');
  const [assignRole, setAssignRole] = useState<'captain' | 'viceCaptain'>('captain');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (teamNames.length > 0 && !squads[tab]) {
      setTab(teamNames[0]);
    }
  }, [squads, tab, teamNames]);

  if (!isOpen) return null;

  const list = (squads[tab] ?? []).filter(
    (p) =>
      p.shortName.toLowerCase().includes(query.toLowerCase()) ||
      p.fullName.toLowerCase().includes(query.toLowerCase()) ||
      p.position.toLowerCase().includes(query.toLowerCase())
  );

  const handlePick = (id: string) => {
    if (assignRole === 'captain') {
      if (captainId === id) {
        onSelectCaptain(null);
      } else {
        if (viceCaptainId === id) onSelectViceCaptain(null);
        onSelectCaptain(id);
      }
    } else {
      if (viceCaptainId === id) {
        onSelectViceCaptain(null);
      } else {
        if (captainId === id) onSelectCaptain(null);
        onSelectViceCaptain(id);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-[#141923] border border-slate-800 shadow-2xl flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-800">
          <div>
            <h3 className="text-base font-bold text-white">Follow My Player</h3>
            <p className="text-xs text-slate-300">
              Pick your Fantasy Captain (2x) &amp; Vice-Captain (1.5x)
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            aria-label="Close player picker"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Role toggle */}
        <div className="grid grid-cols-2 gap-2 p-3 border-b border-slate-800/80 bg-[#0F131C]">
          <button
            onClick={() => setAssignRole('captain')}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              assignRole === 'captain'
                ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Crown className="w-3.5 h-3.5" />
            Assign Captain (2x)
          </button>
          <button
            onClick={() => setAssignRole('viceCaptain')}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              assignRole === 'viceCaptain'
                ? 'bg-sky-500/15 border-sky-500/60 text-sky-300'
                : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Star className="w-3.5 h-3.5" />
            Assign Vice-Captain (1.5x)
          </button>
        </div>

        {/* Dynamic Team tabs & search */}
        <div className="px-3 pt-3 pb-2 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            {teamNames.map((team, idx) => (
              <button
                key={team}
                onClick={() => setTab(team)}
                className={`py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  tab === team
                    ? idx === 0
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-500/50'
                      : 'bg-indigo-500/20 text-indigo-200 border border-indigo-500/50'
                    : 'bg-slate-900/60 text-slate-300 border border-slate-800 hover:text-white'
                }`}
              >
                {team}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search player or position..."
              className="w-full bg-[#0B0E14] border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-200 placeholder-slate-400 focus:outline-none focus:border-rose-500/60"
            />
          </div>
        </div>

        {/* Squad list */}
        <div className="overflow-y-auto px-3 pb-4 space-y-1.5 flex-1">
          {list.map((player) => {
            const isC = captainId === player.id;
            const isVC = viceCaptainId === player.id;
            return (
              <button
                key={player.id}
                onClick={() => handlePick(player.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-left transition cursor-pointer ${
                  isC
                    ? 'bg-amber-500/10 border-amber-500/50'
                    : isVC
                    ? 'bg-sky-500/10 border-sky-500/50'
                    : 'bg-[#0F131C] border-slate-800/80 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono-num text-xs font-bold w-6 h-6 rounded-lg bg-slate-800/90 text-slate-200 flex items-center justify-center shrink-0">
                    {player.jerseyNumber ?? '-'}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {player.shortName}
                    </div>
                    <div className="text-[11px] text-slate-300 truncate">
                      {player.position} {player.started ? '• Starter' : '• Sub'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isC && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-slate-950">
                      C • 2x
                    </span>
                  )}
                  {isVC && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-400 text-slate-950">
                      VC • 1.5x
                    </span>
                  )}
                  {!isC && !isVC && (
                    <span className="text-[11px] text-slate-400">Select</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
