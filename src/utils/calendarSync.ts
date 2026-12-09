import { BRAND_CONFIG } from '../config/brand';

export interface CalendarEventInput {
  title: string;
  dateIso: string; // YYYY-MM-DD
  startTime?: string; // HH:MM (default 18:00)
  durationHours?: number; // default 5 for events, 2 for degustação
  location?: string;
  description?: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIcsLocalDateTime(dateIso: string, hours: number, minutes: number): string {
  const [y, m, d] = dateIso.split('-').map((v) => Number.parseInt(v, 10));
  const dt = new Date(y || 2026, (m || 1) - 1, d || 1, hours, minutes, 0);
  return `${dt.getFullYear()}${pad2(dt.getMonth() + 1)}${pad2(dt.getDate())}T${pad2(
    dt.getHours()
  )}${pad2(dt.getMinutes())}00`;
}

function parseStartAndEnd(input: CalendarEventInput): { start: string; end: string } {
  const [hRaw, mRaw] = (input.startTime || '18:00').split(':');
  const startHours = Number.isFinite(Number(hRaw)) ? Number(hRaw) : 18;
  const startMinutes = Number.isFinite(Number(mRaw)) ? Number(mRaw) : 0;
  const duration = input.durationHours && input.durationHours > 0 ? input.durationHours : 4;

  const [y, m, d] = input.dateIso.split('-').map((v) => Number.parseInt(v, 10));
  const startDate = new Date(y || 2026, (m || 1) - 1, d || 1, startHours, startMinutes, 0);
  const endDate = new Date(startDate.getTime() + duration * 60 * 60 * 1000);

  const start = `${startDate.getFullYear()}${pad2(startDate.getMonth() + 1)}${pad2(
    startDate.getDate()
  )}T${pad2(startDate.getHours())}${pad2(startDate.getMinutes())}00`;
  const end = `${endDate.getFullYear()}${pad2(endDate.getMonth() + 1)}${pad2(
    endDate.getDate()
  )}T${pad2(endDate.getHours())}${pad2(endDate.getMinutes())}00`;

  return { start, end };
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function buildGoogleCalendarUrl(input: CalendarEventInput): string {
  const { start, end } = parseStartAndEnd(input);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: input.title,
    dates: `${start}/${end}`,
    details: input.description || `Agendamento sincronizado via ${BRAND_CONFIG.name}`,
    location: input.location || '',
    ctz: 'America/Sao_Paulo',
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function generateIcsContent(input: CalendarEventInput): string {
  const { start, end } = parseStartAndEnd(input);
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(
    now.getUTCDate()
  )}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;
  const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}@${BRAND_CONFIG.shortName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')}.app`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${BRAND_CONFIG.name}//Agenda de Eventos//PT-BR`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;TZID=America/Sao_Paulo:${start}`,
    `DTEND;TZID=America/Sao_Paulo:${end}`,
    `SUMMARY:${escapeIcsText(input.title)}`,
    `DESCRIPTION:${escapeIcsText(
      input.description || `Agendamento gerado via ${BRAND_CONFIG.name}`
    )}`,
    ...(input.location ? [`LOCATION:${escapeIcsText(input.location)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}

export function downloadIcsFile(input: CalendarEventInput, filenameSlug?: string): void {
  const content = generateIcsContent(input);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const slug = (filenameSlug || input.title)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  const link = document.createElement('a');
  link.href = url;
  link.download = `${slug || 'evento'}-${input.dateIso}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export { formatIcsLocalDateTime };
