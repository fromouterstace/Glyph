import {
  findCountryByIso,
  findCountryByName,
} from '@coroboros/location-timezone/countries';
import {
  findLocationsByCountryIso,
  findLocationsByState,
  getLocations,
  type Location,
} from '@coroboros/location-timezone/locations';
import { findStateAnsiByName, findStateAnsiByUspsCode } from '@coroboros/location-timezone/states-ansi';

export const FALLBACK_SEQUENCE_TIME_ZONE = 'Etc/GMT+8';
export const FALLBACK_SEQUENCE_TIME_ZONE_LABEL = 'PST (UTC−08:00)';
export const DEFAULT_SEQUENCE_SEND_TIME = '07:31';

type SalesforceLocation = {
  city?: string | null;
  state?: string | null;
  country?: string | null;
};

export type ResolvedSequenceTimeZone = {
  timeZone: string;
  source: 'salesforce' | 'fallback';
};

const locationCache = new Map<string, ResolvedSequenceTimeZone>();
const MAX_LOCATION_CACHE = 10_000;

function normalized(value: string) {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function knownCountry(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return (
    findCountryByIso(trimmed) ??
    findCountryByName(trimmed) ??
    (normalized(trimmed) === 'united states of america'
      ? findCountryByIso('US')
      : undefined)
  );
}

function distinctZones(locations: readonly Location[]) {
  return [...new Set(locations.map((location) => location.timezone).filter(Boolean))];
}

function resolveLocations(
  city: string,
  state: string,
  countryIso: string | undefined,
): string | undefined {
  let candidates: readonly Location[];
  if (countryIso) candidates = findLocationsByCountryIso(countryIso);
  else if (state) candidates = findLocationsByState(state);
  else candidates = getLocations();

  const cityKey = normalized(city);
  let matches = candidates.filter(
    (location) =>
      normalized(location.city) === cityKey ||
      normalized(location.cityAscii) === cityKey,
  );
  if (!matches.length) return undefined;

  if (state) {
    if (countryIso === 'US') {
      const stateCode =
        findStateAnsiByUspsCode(state)?.uspsCode ??
        findStateAnsiByName(state)?.uspsCode;
      if (stateCode) {
        const stateMatches = matches.filter(
          (location) => location.state.toUpperCase() === stateCode,
        );
        if (stateMatches.length) matches = stateMatches;
      }
    } else {
      const stateKey = normalized(state);
      const provinceMatches = matches.filter(
        (location) => normalized(location.province) === stateKey,
      );
      if (provinceMatches.length) matches = provinceMatches;
    }
  }
  const zones = distinctZones(matches);
  return zones.length === 1 ? zones[0] : undefined;
}

export function resolveSequenceTimeZone(
  location: SalesforceLocation,
): ResolvedSequenceTimeZone {
  const city = location.city?.trim() ?? '';
  const state = location.state?.trim() ?? '';
  const countryValue = location.country?.trim() ?? '';
  const stateIdentity =
    findStateAnsiByUspsCode(state) ?? findStateAnsiByName(state);
  const country =
    knownCountry(countryValue) ??
    (!countryValue && stateIdentity ? findCountryByIso('US') : undefined);
  const countryIso = country?.iso2;
  const key = [
    normalized(city),
    normalized(state),
    countryIso ?? normalized(countryValue),
  ].join('|');
  const cached = locationCache.get(key);
  if (cached) return cached;

  let timeZone: string | undefined;
  if (city) timeZone = resolveLocations(city, state, countryIso);
  if (!timeZone && !city && state && countryIso === 'US') {
    const stateCode = stateIdentity?.uspsCode;
    if (stateCode) {
      const zones = distinctZones(findLocationsByState(stateCode));
      if (zones.length === 1) timeZone = zones[0];
    }
  }
  if (!timeZone && !city && !state && country?.timezones.length === 1)
    timeZone = country.timezones[0];

  const result: ResolvedSequenceTimeZone = timeZone
    ? { timeZone, source: 'salesforce' }
    : { timeZone: FALLBACK_SEQUENCE_TIME_ZONE, source: 'fallback' };
  if (locationCache.size >= MAX_LOCATION_CACHE) locationCache.clear();
  locationCache.set(key, result);
  return result;
}

type LocalDateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let result = formatterCache.get(timeZone);
  if (!result) {
    result = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      calendar: 'iso8601',
      numberingSystem: 'latn',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(timeZone, result);
  }
  return result;
}

function partsAt(epochMs: number, timeZone: string): LocalDateParts {
  const parts = formatter(timeZone).formatToParts(epochMs);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
  };
}

function sameParts(left: LocalDateParts, right: LocalDateParts) {
  return (
    left.year === right.year &&
    left.month === right.month &&
    left.day === right.day &&
    left.hour === right.hour &&
    left.minute === right.minute
  );
}

function offsetMinutesAt(epochMs: number, timeZone: string) {
  const rounded = Math.floor(epochMs / 60_000) * 60_000;
  const parts = partsAt(rounded, timeZone);
  return (Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
  ) -
    rounded) /
    60_000;
}

function validLocalParts(date: string, time: string): LocalDateParts {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new Error('Choose a valid local date and time.');
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const local = { year, month, day, hour, minute };
  const normalizedDate = new Date(
    Date.UTC(year, month - 1, day, hour, minute),
  )
    .toISOString()
    .slice(0, 16);
  if (normalizedDate !== `${date}T${time}`)
    throw new Error('Choose a valid calendar date and time.');
  return local;
}

/** Convert a wall-clock time to UTC, rejecting DST gaps and choosing the earlier
 * occurrence when clocks move backward and the local time occurs twice.
 */
export function localSequenceTimeToUtc(
  date: string,
  time: string,
  timeZone: string,
) {
  const local = validLocalParts(date, time);
  const wallClockMs = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
  );
  const offsets = new Set<number>();
  for (const hours of [-36, -12, 0, 12, 36])
    offsets.add(offsetMinutesAt(wallClockMs + hours * 3_600_000, timeZone));
  const matches = [...offsets]
    .map((offset) => wallClockMs - offset * 60_000)
    .filter((candidate) => sameParts(partsAt(candidate, timeZone), local))
    .sort((a, b) => a - b);
  if (!matches.length)
    throw new Error(
      'That local time does not exist because the timezone changes clocks then. Choose another time.',
    );
  return new Date(matches[0]).toISOString();
}

export function localSequenceParts(
  instant: Date | number,
  timeZone: string,
): { date: string; time: string } {
  const parts = partsAt(
    instant instanceof Date ? instant.getTime() : instant,
    timeZone,
  );
  return {
    date: `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`,
    time: `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`,
  };
}

function addCalendarDays(date: string, days: number) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
}

export function defaultIndividualStepSchedules(
  delays: number[],
  timeZone: string,
  now = Date.now(),
) {
  const localNow = localSequenceParts(now, timeZone);
  let date =
    localNow.time < DEFAULT_SEQUENCE_SEND_TIME
      ? localNow.date
      : addCalendarDays(localNow.date, 1);
  return delays.map((delayHours, index) => {
    if (index > 0)
      date = addCalendarDays(date, Math.max(1, Math.ceil(delayHours / 24)));
    return {
      sendDate: date,
      sendTime: DEFAULT_SEQUENCE_SEND_TIME,
    };
  });
}
