import { createReadStream, existsSync } from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { logger, logSafeError } from './logger';

export type Network = { asn: number; provider: string };

/** Numeric form of an address; IPv4-mapped IPv6 is treated as IPv4. */
export function parseAddress(value: string) {
  const address = value.trim().replace(/^::ffff:(?=\d+\.)/i, '');
  const family = isIP(address);
  if (family === 4) return { family, address, value: ipv4(address) };
  if (family === 6 && !address.includes('%'))
    return { family, address, value: ipv6(address) };
  return null;
}

const ipv4 = (address: string) =>
  address.split('.').reduce((sum, part) => sum * 256n + BigInt(part), 0n);

function groups(part: string) {
  if (!part) return [];
  return part.split(':').flatMap((group) => {
    if (!group.includes('.')) return [parseInt(group, 16)];
    const low = ipv4(group);
    return [Number(low >> 16n), Number(low & 0xffffn)];
  });
}

function ipv6(address: string) {
  const [head, tail] = address.split('::');
  const left = groups(head);
  const right = tail === undefined ? [] : groups(tail);
  const gap = Array<number>(8 - left.length - right.length).fill(0);
  return [...left, ...gap, ...right].reduce(
    (sum, group) => (sum << 16n) + BigInt(group),
    0n,
  );
}

/** True when an address falls inside a CIDR block or equals a single address. */
export function inNetwork(address: string, block: string) {
  const [base, length] = block.split('/');
  const candidate = parseAddress(address);
  const network = parseAddress(base);
  if (!candidate || !network || candidate.family !== network.family)
    return false;
  const bits = candidate.family === 4 ? 32 : 128;
  const prefix = length === undefined ? bits : Number(length);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits) return false;
  const shift = BigInt(bits - prefix);
  return candidate.value >> shift === network.value >> shift;
}

type Ranges = {
  starts: BigUint64Array;
  ends: BigUint64Array;
  asns: Uint32Array;
};
type Table = { v4: Ranges; v6: Ranges; providers: Map<number, string> };

/** IPv6 allocations are matched at /64, which keeps the table compact. */
const key = (family: number, value: bigint) =>
  family === 4 ? value : value >> 64n;

function findAsn({ starts, ends, asns }: Ranges, value: bigint) {
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (value < starts[middle]) high = middle - 1;
    else if (value > ends[middle]) low = middle + 1;
    else return asns[middle];
  }
  return null;
}

const collector = () => ({
  starts: [] as bigint[],
  ends: [] as bigint[],
  asns: [] as number[],
});

const compact = (list: ReturnType<typeof collector>): Ranges => ({
  starts: BigUint64Array.from(list.starts),
  ends: BigUint64Array.from(list.ends),
  asns: Uint32Array.from(list.asns),
});

/** Parses the IPtoASN public-domain format: start, end, ASN, country, name. */
export async function loadRanges(file: string): Promise<Table> {
  const lists = { 4: collector(), 6: collector() };
  const providers = new Map<number, string>();
  const lines = createInterface({
    input: createReadStream(file).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    const [from, to, number, , provider] = line.split('\t');
    const asn = Number(number);
    const start = parseAddress(from ?? '');
    const end = parseAddress(to ?? '');
    if (!asn || !start || !end) continue;
    providers.set(asn, provider ?? '');
    const list = lists[start.family as 4 | 6];
    list.starts.push(key(start.family, start.value));
    list.ends.push(key(end.family, end.value));
    list.asns.push(asn);
  }
  return { v4: compact(lists[4]), v6: compact(lists[6]), providers };
}

const databaseFile = () =>
  process.env.GLYPH_IP_DATABASE ??
  path.join(path.dirname(process.argv[1] ?? '.'), 'ip2asn.tsv.gz');

let cached: Promise<Table | null> | undefined;

async function table() {
  const file = databaseFile();
  if (!existsSync(file)) return null;
  cached ??= loadRanges(file).catch((error) => {
    logSafeError(
      logger,
      error,
      'IP network database could not be read',
      'warn',
    );
    cached = undefined;
    return null;
  });
  return cached;
}

/** Local lookup only: no address ever leaves this process. */
export async function lookupNetwork(address: string): Promise<Network | null> {
  const parsed = parseAddress(address);
  const loaded = parsed && (await table());
  if (!parsed || !loaded) return null;
  const asn = findAsn(
    parsed.family === 4 ? loaded.v4 : loaded.v6,
    key(parsed.family, parsed.value),
  );
  return asn === null
    ? null
    : { asn, provider: loaded.providers.get(asn) ?? '' };
}
