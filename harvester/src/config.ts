// Configuration comes from environment variables (repository variables in the workflow).
// No URLs are hard-coded here; see .env.example for the values used in production.

export interface Config {
  txBaseUrl: string;
  feedUrl: string;
  refsetEcl: string;
  vsUrlPrefix: string;
  sctAuModule: string;
  contactEmail: string;
  repoUrl: string;
  pageSize: number;
  maxSiteBytes: number;
}

export const DEFAULT_PAGE_SIZE = 10_000; // tuned in the spike, see docs/spike.md
export const DEFAULT_MAX_SITE_BYTES = 800 * 1024 * 1024; // U7

const REQUIRED = ['TX_BASE_URL', 'FEED_URL', 'REFSET_ECL', 'VS_URL_PREFIX', 'SCT_AU_MODULE'] as const;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const missing = REQUIRED.filter((k) => !env[k]?.trim());
  if (missing.length) {
    throw new Error(`Missing configuration: ${missing.join(', ')}. Set them as environment or repository variables (see .env.example).`);
  }
  const num = (key: string, fallback: number) => {
    const raw = env[key]?.trim();
    if (!raw) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) throw new Error(`${key} must be a positive number, got "${raw}"`);
    return n;
  };
  return {
    txBaseUrl: env.TX_BASE_URL!.trim().replace(/\/+$/, ''),
    feedUrl: env.FEED_URL!.trim(),
    refsetEcl: env.REFSET_ECL!.trim(),
    vsUrlPrefix: env.VS_URL_PREFIX!.trim(),
    sctAuModule: env.SCT_AU_MODULE!.trim(),
    contactEmail: env.CONTACT_EMAIL?.trim() ?? '',
    repoUrl: env.REPO_URL?.trim() ?? '',
    pageSize: num('PAGE_SIZE', DEFAULT_PAGE_SIZE),
    maxSiteBytes: num('MAX_SITE_BYTES', DEFAULT_MAX_SITE_BYTES),
  };
}

export function userAgent(cfg: Pick<Config, 'contactEmail' | 'repoUrl'>): string {
  const contact = [cfg.repoUrl && `+${cfg.repoUrl}`, cfg.contactEmail].filter(Boolean).join('; ');
  return `sct-au-membership-lookup/1.0${contact ? ` (${contact})` : ''}`;
}
