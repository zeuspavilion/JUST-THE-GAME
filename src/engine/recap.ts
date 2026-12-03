import type { MatchEvent, RecapWindowMinutes, Sport } from '../types/match';

export interface RecapResult {
  text: string;
  windowMinutes: RecapWindowMinutes;
  eventCount: number;
  source: 'gemini' | 'template';
  sourceLabel: string;
}

export function buildDeterministicRecap(
  events: MatchEvent[],
  sport: Sport,
  currentT: number,
  windowMinutes: RecapWindowMinutes,
  captainId: string | null,
  viceCaptainId: string | null,
  playerNames: Map<string, string>
): RecapResult {
  const windowSec = windowMinutes * 60;
  const startT = Math.max(0, currentT - windowSec);
  const windowEvents = events.filter((e) => e.t >= startT && e.t <= currentT);

  if (windowEvents.length === 0) {
    return {
      text: `Last ${windowMinutes} minutes: match just getting started.`,
      windowMinutes,
      eventCount: 0,
      source: 'template',
      sourceLabel: 'Template fallback',
    };
  }

  const latest = windowEvents[windowEvents.length - 1];
  const parts: string[] = [];

  // Lead with followed captain if available
  const summarizeFollowed = (id: string | null, roleLabel: string) => {
    if (!id) return;
    const name = playerNames.get(id) ?? roleLabel;
    const pEvents = windowEvents.filter((e) => e.pId === id || e.rId === id);
    if (pEvents.length === 0) {
      parts.push(`${name}: no involvements.`);
      return;
    }
    if (sport === 'cricket') {
      const wkts = pEvents.filter((e) => e.type === 'wicket' && e.rId === id).length;
      const sixes = pEvents.filter((e) => e.type === 'six' && e.pId === id).length;
      const fours = pEvents.filter((e) => e.type === 'four' && e.pId === id).length;
      const runs = pEvents
        .filter((e) => e.pId === id && e.cricket)
        .reduce((sum, e) => sum + (e.cricket?.runs ?? 0), 0);
      if (wkts > 0) parts.push(`${name}: ${wkts} wicket${wkts > 1 ? 's' : ''}!`);
      else if (sixes > 0 || fours > 0)
        parts.push(`${name}: ${runs} runs (${fours} fours, ${sixes} sixes).`);
      else parts.push(`${name}: ${pEvents.length} balls involved.`);
    } else {
      const goals = pEvents.filter((e) => e.type === 'goal' && e.pId === id).length;
      const shots = pEvents.filter((e) => e.type === 'shot' && e.pId === id).length;
      const touches = pEvents.filter((e) => e.type === 'pass' || e.type === 'carry').length;
      if (goals > 0) parts.push(`${name}: ${goals} goal${goals > 1 ? 's' : ''}!`);
      else if (shots > 0) parts.push(`${name}: ${shots} shot${shots > 1 ? 's' : ''}, ${touches} passes.`);
      else parts.push(`${name}: ${touches} involvements.`);
    }
  };

  summarizeFollowed(captainId, 'Captain');

  if (sport === 'cricket') {
    const wkts = windowEvents.filter((e) => e.type === 'wicket');
    const boundaries = windowEvents.filter((e) => e.type === 'six' || e.type === 'four');
    parts.push(`Score: ${latest.scoreText}.`);
    if (wkts.length > 0) {
      parts.push(`${wkts.length} wicket${wkts.length > 1 ? 's' : ''} fell.`);
    }
    if (boundaries.length > 0) {
      parts.push(`${boundaries.length} boundaries hit.`);
    }
  } else {
    const goals = windowEvents.filter((e) => e.type === 'goal');
    const cards = windowEvents.filter((e) => e.isCard);
    parts.push(`Score: ${latest.scoreText}.`);
    if (goals.length > 0) {
      parts.push(
        goals
          .slice(-2)
          .map((g) => `${g.pName ?? g.team} scored (${g.label})`)
          .join(', ') + '.'
      );
    }
    if (cards.length > 0) {
      parts.push(`${cards.length} card${cards.length > 1 ? 's' : ''} shown.`);
    }
  }

  summarizeFollowed(viceCaptainId, 'Vice-Captain');

  return {
    text: parts.join(' '),
    windowMinutes,
    eventCount: windowEvents.length,
    source: 'template',
    sourceLabel: 'Template fallback',
  };
}

export async function generateRecap(
  events: MatchEvent[],
  sport: Sport,
  currentT: number,
  windowMinutes: RecapWindowMinutes,
  captainId: string | null,
  viceCaptainId: string | null,
  playerNames: Map<string, string>,
  customApiKey?: string
): Promise<RecapResult> {
  const fallback = buildDeterministicRecap(
    events,
    sport,
    currentT,
    windowMinutes,
    captainId,
    viceCaptainId,
    playerNames
  );

  if (fallback.eventCount === 0) return fallback;

  const latest = events.filter((e) => e.t <= currentT).slice(-1)[0];
  const windowSec = windowMinutes * 60;
  const startT = Math.max(0, currentT - windowSec);
  const compactEvents = events
    .filter((e) => e.t >= startT && e.t <= currentT)
    .map((e) => ({
      t: e.t,
      label: e.label,
      type: e.type,
      team: e.team,
      pName: e.pName,
      rName: e.rName,
      outcome: e.outcome,
      scoreText: e.scoreText,
      isKey: e.isKey,
    }));

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    // If user provided their own key in Settings, call provider directly from browser
    if (customApiKey && customApiKey.trim()) {
      const key = customApiKey.trim();
      const prompt = `Summarize the last ${windowMinutes} minutes of this ${sport} match in under 35 words. Current score: ${latest?.scoreText ?? '0-0'}. Followed Captain: ${captainId ? playerNames.get(captainId) ?? 'None' : 'None'}. Use ONLY facts in these events: ${JSON.stringify(compactEvents.filter((e) => e.isKey).slice(-15))}`;
      const isGroq = key.startsWith('gsk_');
      const res = isGroq
        ? await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${key}`,
            },
            signal: controller.signal,
            body: JSON.stringify({
              model: 'llama-3.3-70b-versatile',
              messages: [{ role: 'user', content: prompt }],
              temperature: 0.2,
              max_tokens: 90,
            }),
          })
        : await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { temperature: 0.2, maxOutputTokens: 90 },
              }),
            }
          );
      clearTimeout(timer);
      if (!res.ok) return fallback;
      const d = await res.json();
      const text = isGroq
        ? d?.choices?.[0]?.message?.content?.trim()
        : d?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) return fallback;
      return {
        text,
        windowMinutes,
        eventCount: fallback.eventCount,
        source: 'gemini',
        sourceLabel: 'Written by AI (your key), checked against match data',
      };
    }

    const res = await fetch('/api/recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        events: compactEvents,
        currentT,
        windowMinutes,
        captainName: captainId ? playerNames.get(captainId) ?? null : null,
        viceCaptainName: viceCaptainId ? playerNames.get(viceCaptainId) ?? null : null,
        currentScore: latest?.scoreText ?? '0 - 0',
        sport,
      }),
    });
    clearTimeout(timer);

    if (!res.ok) return fallback;
    const data = await res.json();
    if (!data?.ok || !data?.text) return fallback;

    return {
      text: data.text,
      windowMinutes,
      eventCount: fallback.eventCount,
      source: 'gemini',
      sourceLabel: 'Written by AI, checked against match data',
    };
  } catch {
    return fallback;
  }
}
