// Leest de uitvoer van het commando /usage van Claude Code, bijvoorbeeld:
// "Current session: 57% used · 2h 42m of 5h · resets Dec 20, 7pm (Europe/Amsterdam)"
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 24 * 60 * 60_000;

// Geeft het tijdstip in milliseconden, of null als de vorm onbekend is. De tijd is de lokale tijd van de pc.
function parseReset(text, now) {
  const match = text.match(/resets (?:([A-Z][a-z]{2}) (\d{1,2})(?:,| at) )?(\d{1,2})(?::(\d{2}))?(am|pm)/);
  if (!match) return null;
  const [, month, day, hour, minute, half] = match;
  const date = new Date(now);
  if (month) {
    if (!MONTHS.includes(month)) return null;
    date.setMonth(MONTHS.indexOf(month), Number(day));
  }
  date.setHours((Number(hour) % 12) + (half === 'pm' ? 12 : 0), Number(minute ?? 0), 0, 0);
  // Zonder jaar of dag in de tekst: kies het eerstvolgende moment.
  if (date.getTime() < now - DAY_MS && month) date.setFullYear(date.getFullYear() + 1);
  else if (date.getTime() < now && !month) date.setDate(date.getDate() + 1);
  return date.getTime();
}

// Elke limiet: { kind: 'session' | 'week', model: naam of null, percent, resetsAt }.
function parseUsage(text, now = Date.now()) {
  return text.split('\n').flatMap((line) => {
    const match = line.match(/^Current (session|week)(?: \(([^)]+)\))?: (\d+(?:\.\d+)?)% used(.*)$/);
    if (!match) return [];
    const [, kind, scope, percent, rest] = match;
    return [{
      kind,
      model: !scope || scope === 'all models' ? null : scope.replace(/ only$/, ''),
      percent: Math.min(100, Math.round(Number(percent))),
      resetsAt: parseReset(rest, now),
    }];
  });
}

module.exports = { parseUsage };
