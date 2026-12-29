import { createRequire } from 'node:module';

// The offline location dataset is large, so it loads on first use.
const load = createRequire(import.meta.url);
const countries = () =>
  load(
    '@coroboros/location-timezone/countries',
  ) as typeof import('@coroboros/location-timezone/countries');
const locations = () =>
  load(
    '@coroboros/location-timezone/locations',
  ) as typeof import('@coroboros/location-timezone/locations');
const states = () =>
  load(
    '@coroboros/location-timezone/states-ansi',
  ) as typeof import('@coroboros/location-timezone/states-ansi');

export const INDIVIDUAL_DEFAULT_TIME = '07:31';
export const INDIVIDUAL_FALLBACK_ZONE = 'Etc/GMT+8';
const normalize = (value: string) =>
  value.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase();

function locationRegion(state: string, countryText: string) {
  const usState =
    states().findStateAnsiByName(state) ??
    states().findStateAnsiByUspsCode(state);
  const aliases: Record<string, string> = {
    'united states': 'US',
    'u.s.': 'US',
    'u.s.a.': 'US',
    'united kingdom': 'GB',
    uk: 'GB',
    'great britain': 'GB',
    'south korea': 'KR',
    'north korea': 'KP',
    russia: 'RU',
    vietnam: 'VN',
    taiwan: 'TW',
  };
  const countryValue = aliases[normalize(countryText)] ?? countryText;
  const country =
    countries().findCountryByIso(countryValue) ??
    countries().findCountryByName(countryValue);
  return {
    usState,
    country,
    countryIso: country?.iso2 ?? (usState ? 'US' : undefined),
  };
}

/** Only unambiguous, exact matches in an offline dataset are trusted.
 * PST fallback is intentionally fixed UTC-08:00, not daylight-saving Pacific.
 */
export function individualLeadTimeZone(location: {
  city?: string | null;
  state?: string | null;
  country?: string | null;
}) {
  const city = normalize(location.city ?? '');
  const state = normalize(location.state ?? '');
  const countryText = (location.country ?? '').trim();
  const { usState, country, countryIso } = locationRegion(state, countryText);
  const fallback = {
    timeZone: INDIVIDUAL_FALLBACK_ZONE,
    source: 'fallback' as const,
  };
  if (countryText && !country) return fallback;
  if (!countryIso) return fallback;
  if (!city && !state) {
    return country?.timezones.length === 1
      ? { timeZone: country.timezones[0], source: 'salesforce' as const }
      : fallback;
  }
  const matches = locations()
    .getLocations()
    .filter((candidate) => {
      if (countryIso && candidate.country.iso2 !== countryIso) return false;
      if (
        city &&
        ![candidate.city, candidate.cityAscii].some(
          (name) => normalize(name) === city,
        )
      )
        return false;
      if (state) {
        if (countryIso === 'US' && usState)
          return candidate.state.toUpperCase() === usState.uspsCode;
        return [candidate.state, candidate.province].some(
          (name) => normalize(name) === state,
        );
      }
      return true;
    });
  const zones = [...new Set(matches.map((candidate) => candidate.timezone))];
  return zones.length === 1
    ? { timeZone: zones[0], source: 'salesforce' as const }
    : fallback;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function localParts(epoch: number, zone: string) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      calendar: 'iso8601',
      numberingSystem: 'latn',
    });
    formatters.set(zone, formatter);
  }
  const parts = formatter.formatToParts(epoch);
  const part = (type: string) =>
    parts.find((value) => value.type === type)!.value;
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
  };
}

export function individualLocalTimeToUtc(
  date: string,
  time: string,
  zone: string,
) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
  )
    throw new Error('Choose a valid local date and time.');
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (
    !Number.isFinite(wall) ||
    new Date(wall).toISOString().slice(0, 16) !== `${date}T${time}`
  )
    throw new Error('Choose a valid calendar date.');
  const candidates = new Set<number>();
  for (const hours of [-36, -12, 0, 12, 36]) {
    const probe = wall + hours * 3_600_000;
    const local = localParts(probe, zone);
    const offset = Date.parse(`${local.date}T${local.time}:00Z`) - probe;
    const candidate = wall - offset;
    const roundTrip = localParts(candidate, zone);
    if (roundTrip.date === date && roundTrip.time === time)
      candidates.add(candidate);
  }
  if (!candidates.size)
    throw new Error(
      'That time does not exist during a clock change. Choose a different time.',
    );
  // Repeated local times choose the earlier occurrence deterministically.
  return new Date(Math.min(...candidates)).toISOString();
}

export function defaultIndividualSchedule(
  delaysInDays: number[],
  zone: string,
  now = Date.now(),
) {
  const local = localParts(now, zone);
  const addDays = (date: string, days: number) =>
    new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000)
      .toISOString()
      .slice(0, 10);
  let date =
    local.time < INDIVIDUAL_DEFAULT_TIME ? local.date : addDays(local.date, 1);
  return delaysInDays.map((days, index) => {
    if (index) date = addDays(date, Math.max(1, days));
    else date = addDays(date, days);
    return { sendDate: date, sendTime: INDIVIDUAL_DEFAULT_TIME };
  });
}

export function resolveIndividualSchedules(
  steps: { sendDate: string; sendTime: string }[],
  zone: string,
  now = Date.now(),
) {
  let previous = now;
  return steps.map((step) => {
    const at = individualLocalTimeToUtc(step.sendDate, step.sendTime, zone);
    if (Date.parse(at) <= previous)
      throw new Error(
        'All send times must be in the future and in step order.',
      );
    previous = Date.parse(at);
    return at;
  });
}
