export function formatIsoDate(year: number, monthIdx: number, day: number): string {
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseIsoDate(iso: string): { year: number; monthIdx: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').trim());
  if (m) {
    const year = Number(m[1]);
    const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
    const maxDay = new Date(year, monthIdx + 1, 0).getDate();
    const day = Math.max(1, Math.min(maxDay, Number(m[3])));
    return { year, monthIdx, day };
  }
  const now = new Date();
  return { year: now.getFullYear(), monthIdx: now.getMonth(), day: now.getDate() };
}

export function formatReadableDate(iso: string, isFa: boolean): string {
  const { year, monthIdx, day } = parseIsoDate(iso);
  const d = new Date(year, monthIdx, day, 12, 0, 0);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(isFa ? 'fa-IR' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
