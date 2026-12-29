/**
 * Versioned, deterministic classification configuration. Change a threshold or
 * signature only together with RULES_VERSION: earlier verdicts stay stored.
 */
export const RULES_VERSION = 1;

export const RULES = {
  /** Fetches this soon after sending are unlikely to be a person. */
  immediateSeconds: 10,
  /** Security products usually inspect a message within this window. */
  scannerWindowSeconds: 120,
  /** Identical requests inside this window count once toward unique metrics. */
  duplicateSeconds: 60,
  /** Requests from one address in the duplicate window that look automated. */
  burstRequests: 10,
  scannerAgent: /safelinks|proofpoint|barracuda|mimecast|scanner|urldefense/i,
  botAgent:
    /bot\b|crawler|spider|headless|preview|curl\/|wget\/|python-|go-http-client|okhttp|java\//i,
  imageProxyAgent: /googleimageproxy|ggpht|yahoomailproxy/i,
  /** Apple Mail Privacy Protection commonly sends only this bare token. */
  barePrivacyAgent: /^Mozilla\/5\.0$/,
  securityNetwork:
    /proofpoint|mimecast|barracuda|ironport|forcepoint|trend ?micro|sophos|fortinet|zscaler/i,
  relayNetwork: /icloud|apple|fastly|cloudflare|akamai/i,
  microsoftAsns: [8075, 8068, 8069],
  hostingAsns: [
    16509, 14618, 396982, 14061, 16276, 24940, 63949, 20473, 31898, 45102,
  ],
  hostingNetwork: /hosting|data ?cent(er|re)|cloud|server|vps|colocation/i,
};
