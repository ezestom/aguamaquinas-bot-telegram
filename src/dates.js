export const DEFAULT_TIMEZONE = 'America/Argentina/Buenos_Aires';

// Fecha de hoy en la zona horaria del negocio: { iso: '2026-11-29', label: 'domingo, 29 de noviembre de 2026' }.
export function today(timeZone = DEFAULT_TIMEZONE, now = new Date()) {
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const label = new Intl.DateTimeFormat('es-AR', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);
  return { iso, label };
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// '2026-12-03' → 'jue 3/12'
export function shortDate(iso) {
  if (!isValidIsoDate(iso)) return '';
  const date = new Date(`${iso}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat('es-AR', { timeZone: 'UTC', weekday: 'short' })
    .format(date)
    .replace('.', '');
  return `${weekday} ${date.getUTCDate()}/${date.getUTCMonth() + 1}`;
}
