// Vercel Serverless Function: POST /api/recap
// Holds GEMINI_API_KEY strictly server-side (never VITE_ prefixed).

interface RecapEventInput {
  t: number;
  label: string; // e.g. "23'" or "18.4"
  type: string;
  team: string;
  pName: string | null;
  rName: string | null;
  outcome: string | null;
  scoreText: string;
  isKey: boolean;
}

interface RecapRequestBody {
  events?: RecapEventInput[];
  currentT?: number;
  windowMinutes?: number;
  captainName?: string | null;
  viceCaptainName?: string | null;
  currentScore?: string;
  sport?: 'football' | 'cricket';
}

const COMMON_SPORTS_WORDS = new Set([
  'Last', 'Minutes', 'Minute', 'Over', 'Overs', 'Score', 'Is', 'In', 'The',
  'And', 'To', 'For', 'Of', 'With', 'No', 'Goals', 'Goal', 'Wicket', 'Wickets',
  'Six', 'Sixes', 'Four', 'Fours', 'Shot', 'Shots', 'Save', 'Saved', 'Card',
  'Yellow', 'Red', 'Captain', 'Vice', 'Run', 'Runs', 'Quiet', 'Spell', 'Chase',
  'Needed', 'Balls', 'Ball', 'Off', 'From', 'By', 'At', 'On', 'As', 'But',
  'Still', 'After', 'Since', 'Yet', 'Had', 'Has', 'Have', 'Scored', 'Took',
  'Hit', 'Conceded', 'Booked', 'Subbed', 'Touches', 'Involvements', 'Key',
  'Match', 'First', 'Second', 'Half', 'Extra', 'Time', 'Penalties', 'Innings',
]);

function validateRecapOutput(
  text: string,
  visibleEvents: RecapEventInput[],
  body: RecapRequestBody
): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 280) return false;

  // Build allowed numbers from visible events, currentScore, and windowMinutes
  const allowedNums = new Set<string>();
  if (body.windowMinutes !== undefined) allowedNums.add(String(body.windowMinutes));

  const addNumsFromStr = (s?: string | null) => {
    if (!s) return;
    const matches = s.match(/\d+/g);
    if (matches) matches.forEach((n) => allowedNums.add(n));
  };

  addNumsFromStr(body.currentScore);
  for (const ev of visibleEvents) {
    addNumsFromStr(ev.label);
    addNumsFromStr(ev.scoreText);
    addNumsFromStr(ev.outcome);
  }

  const outNums = trimmed.match(/\d+/g) ?? [];
  for (const n of outNums) {
    if (!allowedNums.has(n)) return false;
  }

  // Build allowed proper names from visible events + followed players
  const allowedNames = new Set<string>();
  const addTokens = (s?: string | null) => {
    if (!s) return;
    for (const part of s.split(/[\s.,/()-]+/)) {
      if (part.length > 1) allowedNames.add(part.toLowerCase());
    }
  };

  addTokens(body.captainName);
  addTokens(body.viceCaptainName);
  for (const ev of visibleEvents) {
    addTokens(ev.team);
    addTokens(ev.pName);
    addTokens(ev.rName);
  }

  const capWords = trimmed.match(/[A-ZÀ-ÖØ-Ý][a-zA-ZÀ-ÖØ-öø-ÿ'-]+/g) ?? [];
  for (const w of capWords) {
    if (COMMON_SPORTS_WORDS.has(w)) continue;
    if (!allowedNames.has(w.toLowerCase())) {
      return false;
    }
  }

  return true;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, fallback: true, reason: 'Method not allowed' });
  }

  const groqKey = process.env.GROQ_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!groqKey && !geminiKey) {
    return res.status(200).json({ ok: false, fallback: true, reason: 'No server key configured' });
  }

  const body: RecapRequestBody =
    typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

  const currentT = Number(body.currentT ?? 0);
  const windowMinutes = Number(body.windowMinutes ?? 10);
  const allEvents = Array.isArray(body.events) ? body.events : [];

  // Anti-spoiler guard: drop any event after currentT
  const windowSec = windowMinutes * 60;
  const startT = Math.max(0, currentT - windowSec);
  const visibleEvents = allEvents.filter((e) => e.t >= startT && e.t <= currentT);

  if (visibleEvents.length === 0) {
    return res.status(200).json({ ok: false, fallback: true, reason: 'No events in window' });
  }

  const captainLower = body.captainName?.toLowerCase() ?? null;
  const vcLower = body.viceCaptainName?.toLowerCase() ?? null;
  const involvesFollowed = (e: RecapEventInput) =>
    (captainLower &&
      (e.pName?.toLowerCase() === captainLower || e.rName?.toLowerCase() === captainLower)) ||
    (vcLower &&
      (e.pName?.toLowerCase() === vcLower || e.rName?.toLowerCase() === vcLower));

  const compactEvents = visibleEvents
    .filter((e) => e.isKey || involvesFollowed(e))
    .slice(-20);

  const prompt = `You are a concise ${body.sport || 'sports'} audio companion.
Summarize the last ${windowMinutes} minutes of play in under 35 words.
Current score: ${body.currentScore || '0-0'}.
Followed Captain: ${body.captainName || 'None'}.
RULES:
1. Lead with the followed captain if they appear in the events.
2. Use ONLY names, scores, and minutes/overs present in the JSON below.
3. Never invent any player, stat, or future event.
Events: ${JSON.stringify(compactEvents)}`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5500);
    let text = '';
    let usedModel = '';

    if (groqKey) {
      usedModel = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: usedModel,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.2,
          max_tokens: 90,
        }),
      });
      clearTimeout(timeout);

      if (!response.ok) {
        return res.status(200).json({
          ok: false,
          fallback: true,
          reason: `Groq HTTP ${response.status}`,
        });
      }
      const data = await response.json();
      text = data?.choices?.[0]?.message?.content?.trim() ?? '';
    } else if (geminiKey) {
      usedModel = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${usedModel}:generateContent?key=${encodeURIComponent(geminiKey)}`,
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
      clearTimeout(timeout);

      if (!response.ok) {
        return res.status(200).json({
          ok: false,
          fallback: true,
          reason: `Gemini HTTP ${response.status}`,
        });
      }
      const data = await response.json();
      text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
    }

    if (!validateRecapOutput(text, visibleEvents, body)) {
      return res.status(200).json({
        ok: false,
        fallback: true,
        reason: 'Failed grounding validation',
      });
    }

    return res.status(200).json({
      ok: true,
      fallback: false,
      text,
      model: usedModel,
    });
  } catch {
    return res.status(200).json({
      ok: false,
      fallback: true,
      reason: 'Timeout or network error',
    });
  }
}
