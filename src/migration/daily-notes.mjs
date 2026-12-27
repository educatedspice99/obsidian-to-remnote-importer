import { dateValue } from './metadata.mjs';

// A date-shaped filename alone is not enough: dated source documents also exist.
export function dailyNoteDate(note) {
  const date = note.path.split('/').at(-1).replace(/\.md$/i, '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || dateValue(date) !== date) return null;
  const folders = note.path.split('/').slice(0, -1);
  const inDailyFolder = folders.some(folder => /^(daily|daily notes)$/i.test(folder));
  const tags = Object.entries(note.properties ?? {}).filter(([name]) => /^tags?$/i.test(name))
    .flatMap(([, value]) => Array.isArray(value) ? value : [value]);
  const tagged = tags.some(tag => /^#?daily[- ]notes?$/i.test(String(tag).trim()));
  return inDailyFolder || tagged ? date : null;
}

export function dailyDateObject(date) {
  const [year, month, day] = date.split('-').map(Number);
  const result = new Date(0);
  result.setFullYear(year, month - 1, day);
  result.setHours(12, 0, 0, 0);
  return result;
}
