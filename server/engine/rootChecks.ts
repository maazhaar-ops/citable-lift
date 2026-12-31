import type { BotAccessRule, RootInfrastructureReport } from '../../shared/types.js';
import { safeFetchText } from './fetcher.js';

interface TrackedBotSpec {
  bot: string;
  owner: string;
  purpose: 'search' | 'training' | 'assistant';
}

export const TRACKED_BOTS: TrackedBotSpec[] = [
  { bot: 'Googlebot', owner: 'Google', purpose: 'search' },
  { bot: 'Google-Extended', owner: 'Google Gemini', purpose: 'training' },
  { bot: 'OAI-SearchBot', owner: 'OpenAI Search', purpose: 'search' },
  { bot: 'ChatGPT-User', owner: 'OpenAI ChatGPT', purpose: 'assistant' },
  { bot: 'GPTBot', owner: 'OpenAI Training', purpose: 'training' },
  { bot: 'PerplexityBot', owner: 'Perplexity', purpose: 'search' },
  { bot: 'ClaudeBot', owner: 'Anthropic', purpose: 'search' },
  { bot: 'Applebot-Extended', owner: 'Apple Intelligence', purpose: 'training' },
];

interface RobotsGroup {
  agents: string[];
  rules: { directive: 'allow' | 'disallow'; path: string }[];
}

export function parseRobotsTxt(rawText: string): {
  bots: BotAccessRule[];
  sitemapsDeclared: string[];
  aiSearchBotsAllowedCount: number;
  aiSearchBotsTotal: number;
} {
  const lines = rawText.split(/\r?\n/);
  const groups: RobotsGroup[] = [];
  const sitemapsDeclared: string[] = [];
  let current: RobotsGroup | null = null;
  let lastWasDirective = false;

  for (const rawLine of lines) {
    const clean = rawLine.replace(/#.*$/, '').trim();
    if (!clean) continue;
    const colonIdx = clean.indexOf(':');
    if (colonIdx === -1) continue;
    const key = clean.slice(0, colonIdx).trim().toLowerCase();
    const val = clean.slice(colonIdx + 1).trim();

    if (key === 'sitemap' && val) {
      sitemapsDeclared.push(val);
      continue;
    }

    if (key === 'user-agent') {
      if (!current || lastWasDirective) {
        current = { agents: [], rules: [] };
        groups.push(current);
        lastWasDirective = false;
      }
      current.agents.push(val.toLowerCase());
    } else if ((key === 'disallow' || key === 'allow') && current) {
      current.rules.push({ directive: key, path: val });
      lastWasDirective = true;
    }
  }

  function evaluateBot(botName: string): { status: 'allowed' | 'blocked' | 'unspecified'; ruleMatched: string } {
    const lowerBot = botName.toLowerCase();
    const exactGroups = groups.filter((g) => g.agents.some((a) => a === lowerBot));
    const wildcardGroups = groups.filter((g) => g.agents.includes('*'));
    const applicable = exactGroups.length > 0 ? exactGroups : wildcardGroups;
    const matchedAgent = exactGroups.length > 0 ? botName : '*';

    if (applicable.length === 0) {
      return { status: 'allowed', ruleMatched: 'No blocking rules (allowed by default)' };
    }

    let bestRule: { directive: 'allow' | 'disallow'; path: string } | null = null;
    for (const group of applicable) {
      for (const rule of group.rules) {
        if (rule.directive === 'disallow' && rule.path === '') {
          if (!bestRule) bestRule = { directive: 'allow', path: '/' };
          continue;
        }
        if (rule.path === '/' || rule.path === '/*' || rule.path === '') {
          if (
            !bestRule ||
            rule.path.length > bestRule.path.length ||
            (rule.path.length === bestRule.path.length && rule.directive === 'allow')
          ) {
            bestRule = rule;
          }
        }
      }
    }

    if (!bestRule) {
      return { status: 'allowed', ruleMatched: `User-agent: ${matchedAgent} (root allowed)` };
    }
    if (bestRule.directive === 'disallow' && bestRule.path === '/') {
      return { status: 'blocked', ruleMatched: `User-agent: ${matchedAgent} -> Disallow: /` };
    }
    return { status: 'allowed', ruleMatched: `User-agent: ${matchedAgent} -> Allow: ${bestRule.path || '/'}` };
  }

  const bots: BotAccessRule[] = TRACKED_BOTS.map((spec) => {
    const result = evaluateBot(spec.bot);
    return {
      bot: spec.bot,
      owner: spec.owner,
      purpose: spec.purpose,
      status: result.status,
      ruleMatched: result.ruleMatched,
    };
  });

  const aiSearchBots = bots.filter((b) => b.purpose === 'search' || b.purpose === 'assistant');
  const aiSearchBotsAllowedCount = aiSearchBots.filter((b) => b.status !== 'blocked').length;

  return {
    bots,
    sitemapsDeclared: Array.from(new Set(sitemapsDeclared)),
    aiSearchBotsAllowedCount,
    aiSearchBotsTotal: aiSearchBots.length,
  };
}

export function parseSitemapXml(xmlText: string, expectedOrigin: string): {
  urls: string[];
  childSitemaps: string[];
  hasLastmod: boolean;
} {
  const isIndex = /<sitemapindex\b/i.test(xmlText);
  const hasLastmod = /<lastmod\b/i.test(xmlText);
  const locs = Array.from(xmlText.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi))
    .map((m) => m[1].trim().replace(/&amp;/g, '&'))
    .filter(Boolean);

  if (isIndex) {
    return { urls: [], childSitemaps: locs.slice(0, 4), hasLastmod };
  }

  const sameOriginUrls = locs.filter((u) => {
    try {
      return new URL(u).origin === expectedOrigin;
    } catch {
      return false;
    }
  });

  return {
    urls: Array.from(new Set(sameOriginUrls)),
    childSitemaps: [],
    hasLastmod,
  };
}

export function parseLlmsTxt(rawText: string): {
  hasTitle: boolean;
  hasSummary: boolean;
  linkCount: number;
} {
  const hasTitle = /^#\s+\S+/m.test(rawText);
  const hasSummary = /^>\s+\S+/m.test(rawText);
  const linkCount = (rawText.match(/\[[^\]]+\]\(https?:\/\/[^)]+\)/g) || []).length;
  return { hasTitle, hasSummary, linkCount };
}

export function buildRootInfrastructureFromStrings(params: {
  origin: string;
  robotsTxt?: string | null;
  sitemapXml?: string | null;
  llmsTxt?: string | null;
  llmsFullTxt?: string | null;
}): RootInfrastructureReport {
  const { origin, robotsTxt, sitemapXml, llmsTxt, llmsFullTxt } = params;
  const robotsFound = Boolean(robotsTxt && robotsTxt.trim().length > 0);
  const parsedRobots = robotsFound
    ? parseRobotsTxt(robotsTxt!)
    : {
        bots: TRACKED_BOTS.map((b) => ({
          ...b,
          status: 'allowed' as const,
          ruleMatched: 'No robots.txt found (crawlers allowed by default)',
        })),
        sitemapsDeclared: [],
        aiSearchBotsAllowedCount: TRACKED_BOTS.filter((b) => b.purpose !== 'training').length,
        aiSearchBotsTotal: TRACKED_BOTS.filter((b) => b.purpose !== 'training').length,
      };

  const sitemapFound = Boolean(sitemapXml && /<(?:urlset|sitemapindex)\b/i.test(sitemapXml));
  const parsedSitemap = sitemapFound ? parseSitemapXml(sitemapXml!, origin) : { urls: [], childSitemaps: [], hasLastmod: false };

  const llmsFound = Boolean(llmsTxt && llmsTxt.trim().length > 20);
  const llmsParsed = llmsFound ? parseLlmsTxt(llmsTxt!) : { hasTitle: false, hasSummary: false, linkCount: 0 };

  const llmsFullFound = Boolean(llmsFullTxt && llmsFullTxt.trim().length > 20);

  return {
    robotsTxt: {
      found: robotsFound,
      status: robotsFound ? 200 : 404,
      rawPreview: robotsFound ? robotsTxt!.slice(0, 1800) : '',
      sitemapsDeclared: parsedRobots.sitemapsDeclared,
      bots: parsedRobots.bots,
      aiSearchBotsAllowedCount: parsedRobots.aiSearchBotsAllowedCount,
      aiSearchBotsTotal: parsedRobots.aiSearchBotsTotal,
    },
    sitemapXml: {
      found: sitemapFound,
      url: `${origin}/sitemap.xml`,
      urlCount: parsedSitemap.urls.length,
      hasLastmod: parsedSitemap.hasLastmod,
      discoveredUrls: parsedSitemap.urls.slice(0, 150),
    },
    llmsTxt: {
      found: llmsFound,
      url: `${origin}/llms.txt`,
      status: llmsFound ? 200 : 404,
      hasTitle: llmsParsed.hasTitle,
      hasSummary: llmsParsed.hasSummary,
      linkCount: llmsParsed.linkCount,
      rawPreview: llmsFound ? llmsTxt!.slice(0, 1800) : '',
    },
    llmsFullTxt: {
      found: llmsFullFound,
      url: `${origin}/llms-full.txt`,
    },
  };
}

export async function inspectRootInfrastructure(origin: string): Promise<RootInfrastructureReport> {
  const robotsUrl = `${origin}/robots.txt`;
  const defaultSitemapUrl = `${origin}/sitemap.xml`;
  const llmsUrl = `${origin}/llms.txt`;
  const llmsFullUrl = `${origin}/llms-full.txt`;

  const [robotsRes, llmsRes, llmsFullRes] = await Promise.all([
    safeFetchText(robotsUrl, { timeoutMs: 6000, maxBytes: 200_000, accept: 'text/plain,*/*' }),
    safeFetchText(llmsUrl, { timeoutMs: 6000, maxBytes: 200_000, accept: 'text/markdown,text/plain,*/*' }),
    safeFetchText(llmsFullUrl, { timeoutMs: 5000, maxBytes: 100_000, accept: 'text/markdown,text/plain,*/*' }),
  ]);

  const robotsFound = robotsRes.ok && !robotsRes.contentType.includes('text/html');
  const parsedRobots = robotsFound
    ? parseRobotsTxt(robotsRes.text)
    : {
        bots: TRACKED_BOTS.map((b) => ({
          ...b,
          status: 'allowed' as const,
          ruleMatched: 'No robots.txt found (crawlers allowed by default)',
        })),
        sitemapsDeclared: [],
        aiSearchBotsAllowedCount: TRACKED_BOTS.filter((b) => b.purpose !== 'training').length,
        aiSearchBotsTotal: TRACKED_BOTS.filter((b) => b.purpose !== 'training').length,
      };

  const sitemapCandidate = parsedRobots.sitemapsDeclared[0] || defaultSitemapUrl;
  const sitemapRes = await safeFetchText(sitemapCandidate, {
    timeoutMs: 7000,
    maxBytes: 1_500_000,
    accept: 'application/xml,text/xml,*/*',
  });

  let sitemapFound = sitemapRes.ok && /<(?:urlset|sitemapindex)\b/i.test(sitemapRes.text);
  let discoveredUrls: string[] = [];
  let hasLastmod = false;

  if (sitemapFound) {
    const parsed = parseSitemapXml(sitemapRes.text, origin);
    hasLastmod = parsed.hasLastmod;
    discoveredUrls = parsed.urls;

    if (parsed.childSitemaps.length > 0 && discoveredUrls.length === 0) {
      const childResults = await Promise.all(
        parsed.childSitemaps.slice(0, 2).map((childUrl) =>
          safeFetchText(childUrl, { timeoutMs: 6000, maxBytes: 1_000_000, accept: 'application/xml,text/xml,*/*' })
        )
      );
      for (const child of childResults) {
        if (child.ok && /<urlset\b/i.test(child.text)) {
          const parsedChild = parseSitemapXml(child.text, origin);
          if (parsedChild.hasLastmod) hasLastmod = true;
          discoveredUrls.push(...parsedChild.urls);
        }
      }
      discoveredUrls = Array.from(new Set(discoveredUrls));
    }
  }

  const llmsFound =
    llmsRes.ok &&
    !llmsRes.contentType.includes('text/html') &&
    !/^\s*<!doctype\s+html/i.test(llmsRes.text) &&
    llmsRes.text.trim().length > 20;
  const llmsParsed = llmsFound
    ? parseLlmsTxt(llmsRes.text)
    : { hasTitle: false, hasSummary: false, linkCount: 0 };

  const llmsFullFound =
    llmsFullRes.ok &&
    !llmsFullRes.contentType.includes('text/html') &&
    !/^\s*<!doctype\s+html/i.test(llmsFullRes.text) &&
    llmsFullRes.text.trim().length > 20;

  return {
    robotsTxt: {
      found: robotsFound,
      status: robotsRes.status,
      rawPreview: robotsFound ? robotsRes.text.slice(0, 1800) : '',
      sitemapsDeclared: parsedRobots.sitemapsDeclared,
      bots: parsedRobots.bots,
      aiSearchBotsAllowedCount: parsedRobots.aiSearchBotsAllowedCount,
      aiSearchBotsTotal: parsedRobots.aiSearchBotsTotal,
    },
    sitemapXml: {
      found: sitemapFound,
      url: sitemapCandidate,
      urlCount: discoveredUrls.length,
      hasLastmod,
      discoveredUrls: discoveredUrls.slice(0, 150),
    },
    llmsTxt: {
      found: llmsFound,
      url: llmsUrl,
      status: llmsRes.status,
      hasTitle: llmsParsed.hasTitle,
      hasSummary: llmsParsed.hasSummary,
      linkCount: llmsParsed.linkCount,
      rawPreview: llmsFound ? llmsRes.text.slice(0, 1800) : '',
    },
    llmsFullTxt: {
      found: llmsFullFound,
      url: llmsFullUrl,
    },
  };
}
