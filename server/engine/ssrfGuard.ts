import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

export function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  const version = net.isIP(ip);
  if (version === 4) {
    const n = ipv4ToInt(ip);
    if (n === null) return true;
    const first = (n >>> 24) & 0xff;
    const second = (n >>> 16) & 0xff;
    if (first === 0) return true;
    if (first === 10) return true;
    if (first === 127) return true;
    if (first === 169 && second === 254) return true;
    if (first === 172 && second >= 16 && second <= 31) return true;
    if (first === 192 && second === 168) return true;
    if (first === 100 && second >= 64 && second <= 127) return true;
    if (first >= 224) return true;
    return false;
  }

  if (version === 6) {
    if (ip === '::1' || ip === '::') return true;
    if (ip.startsWith('::ffff:')) {
      return isPrivateIp(ip.slice('::ffff:'.length));
    }
    const firstHex = ip.split(':')[0] || '';
    const firstWord = Number.parseInt(firstHex, 16);
    if (!Number.isNaN(firstWord)) {
      if ((firstWord & 0xfe00) === 0xfc00) return true;
      if ((firstWord & 0xffc0) === 0xfe80) return true;
      if ((firstWord & 0xff00) === 0xff00) return true;
    }
    return false;
  }

  return true;
}

export function normalizeSiteUrl(input: string): URL {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Please enter a website URL.');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Invalid URL format. Example: https://yourdomain.com');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not allowed.');
  }
  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    if (net.isIP(parsed.hostname) === 0) {
      throw new Error('Please enter a valid public domain name.');
    }
  }
  parsed.hash = '';
  return parsed;
}

export async function assertSafeUrl(rawUrl: string): Promise<URL> {
  const parsed = normalizeSiteUrl(rawUrl);
  const hostname = parsed.hostname.toLowerCase();

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw new Error('Private or internal hostnames cannot be scanned.');
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateIp(hostname)) {
      throw new Error('Private or reserved IP addresses cannot be scanned.');
    }
    return parsed;
  }

  let records: { address: string }[];
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve DNS for ${hostname}. Verify the domain is publicly reachable.`);
  }

  if (!records.length) {
    throw new Error(`No DNS records found for ${hostname}.`);
  }

  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error('Target domain resolves to a private or reserved network address.');
    }
  }

  return parsed;
}
