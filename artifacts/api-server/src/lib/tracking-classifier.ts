import { RULES } from './tracking-rules';

export const CLASSIFICATIONS = [
  'LIKELY_HUMAN',
  'LIKELY_AUTOMATED',
  'PRIVACY_PROXY',
  'SECURITY_SCANNER',
  'SENDER_SELF_OPEN',
  'UNKNOWN',
] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];

export type Signals = {
  userAgent: string;
  asn: number | null;
  provider: string | null;
  elapsedSeconds: number | null;
  internalRecipients: boolean;
  internalNetwork: boolean;
  recentFromAddress: number;
};

export type Verdict = {
  classification: Classification;
  confidence: number;
  reasons: string[];
};

export type NetworkType =
  | 'image_proxy'
  | 'privacy_relay'
  | 'security_vendor'
  | 'microsoft'
  | 'hosting'
  | 'other'
  | 'unknown';

export function networkType(signals: Signals): NetworkType {
  const { userAgent, asn, provider } = signals;
  if (RULES.imageProxyAgent.test(userAgent)) return 'image_proxy';
  if (asn === null) return 'unknown';
  const name = provider ?? '';
  if (RULES.securityNetwork.test(name)) return 'security_vendor';
  if (RULES.microsoftAsns.includes(asn)) return 'microsoft';
  if (RULES.barePrivacyAgent.test(userAgent) && RULES.relayNetwork.test(name))
    return 'privacy_relay';
  if (RULES.hostingAsns.includes(asn) || RULES.hostingNetwork.test(name))
    return 'hosting';
  return 'other';
}

const within = (value: number | null, limit: number) =>
  value !== null && value < limit;

const verdict = (
  classification: Classification,
  confidence: number,
  ...reasons: string[]
): Verdict => ({ classification, confidence, reasons });

type Rule = (signals: Signals, network: NetworkType) => Verdict | null;

const internal: Rule = (signals, network) => {
  if (signals.internalRecipients)
    return verdict(
      'SENDER_SELF_OPEN',
      90,
      'Every recipient is the sender or a configured test account',
    );
  if (signals.internalNetwork && network !== 'image_proxy')
    return verdict(
      'SENDER_SELF_OPEN',
      60,
      'Request came from a network you excluded; shared networks can mislead',
    );
  return null;
};

const scanner: Rule = (signals, network) => {
  if (RULES.scannerAgent.test(signals.userAgent))
    return verdict('SECURITY_SCANNER', 85, 'Scanner signature in user agent');
  if (network === 'security_vendor')
    return verdict('SECURITY_SCANNER', 85, 'Email security vendor network');
  if (
    network === 'microsoft' &&
    within(signals.elapsedSeconds, RULES.scannerWindowSeconds)
  )
    return verdict(
      'SECURITY_SCANNER',
      65,
      'Microsoft network shortly after sending',
    );
  return null;
};

const proxy: Rule = (signals, network) => {
  if (network === 'image_proxy')
    return verdict(
      'PRIVACY_PROXY',
      80,
      'Mail provider image proxy; a person may or may not have opened it',
    );
  if (RULES.barePrivacyAgent.test(signals.userAgent))
    return verdict(
      'PRIVACY_PROXY',
      network === 'privacy_relay' ? 70 : 50,
      'Pattern typical of Apple Mail Privacy Protection',
    );
  return null;
};

const automated: Rule = (signals, network) => {
  const reasons: string[] = [];
  if (RULES.botAgent.test(signals.userAgent))
    reasons.push('Automation signature in user agent');
  if (within(signals.elapsedSeconds, RULES.immediateSeconds))
    reasons.push('Requested within seconds of sending');
  if (signals.recentFromAddress >= RULES.burstRequests)
    reasons.push('Unusually frequent requests from one address');
  if (network === 'hosting' || network === 'microsoft')
    reasons.push('Data center or provider infrastructure');
  if (!reasons.length) return null;
  return verdict(
    'LIKELY_AUTOMATED',
    Math.min(90, 45 + reasons.length * 15),
    ...reasons,
  );
};

const human: Rule = (signals, network) => {
  if (network !== 'other' || !/^Mozilla\//.test(signals.userAgent)) return null;
  if (within(signals.elapsedSeconds, RULES.scannerWindowSeconds)) return null;
  return verdict(
    'LIKELY_HUMAN',
    55,
    'Browser-like client with no proxy or automation signal',
    'This is an estimate, not proof that a person read it',
  );
};

export function classify(signals: Signals): Verdict {
  const network = networkType(signals);
  for (const rule of [internal, scanner, proxy, automated, human]) {
    const result = rule(signals, network);
    if (result) return result;
  }
  return verdict('UNKNOWN', 30, 'Not enough evidence either way');
}
