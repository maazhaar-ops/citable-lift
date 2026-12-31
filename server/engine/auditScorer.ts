import type {
  AiRubricSummary,
  AuditBundle,
  AuditCheck,
  CrawledPageSummary,
  QuickWin,
  RootInfrastructureReport,
  SearchReadinessScores,
} from '../../shared/types.js';
import { analyzeHtmlPage } from './pageAnalyzer.js';
import { buildRootInfrastructureFromStrings } from './rootChecks.js';
import { fallbackRubric, runAiRubricEvaluation } from './aiRubric.js';

export function buildChecksAndQuickWins(params: {
  origin: string;
  pages: CrawledPageSummary[];
  rootChecks: RootInfrastructureReport;
  aiRubric: AiRubricSummary;
}): {
  checks: AuditCheck[];
  quickWins: QuickWin[];
  scores: SearchReadinessScores;
} {
  const { origin, pages, rootChecks, aiRubric } = params;
  const total = Math.max(1, pages.length);
  const homepage = pages[0];

  const missingTitle = pages.filter((p) => p.titleLength === 0 || p.titleLength < 20 || p.titleLength > 68);
  const missingMeta = pages.filter((p) => p.metaDescriptionLength < 90 || p.metaDescriptionLength > 170);
  const badH1 = pages.filter((p) => p.h1Count !== 1);
  const missingCanonical = pages.filter((p) => !p.canonical);
  const poorAlt = pages.filter((p) => p.imageCount > 0 && p.imagesWithAlt / p.imageCount < 0.8);
  const missingOg = pages.filter((p) => !p.hasOgTags);

  const missingAnswerFirst = pages.filter((p) => !p.answerFirstDetected);
  const noQuestionHeadings = pages.filter((p) => p.questionHeadingCount === 0);
  const noStructuredLists = pages.filter((p) => p.listCount === 0 && p.tableCount === 0);
  const noAeoSchema = pages.filter(
    (p) =>
      p.jsonLd.validCount === 0 ||
      !p.jsonLd.types.some((t) =>
        ['FAQPage', 'HowTo', 'QAPage', 'Product', 'SoftwareApplication', 'Article', 'BreadcrumbList'].includes(t)
      )
  );
  const invalidJsonLd = pages.filter((p) => p.jsonLd.invalidCount > 0);

  const blockedAiBots = rootChecks.robotsTxt.bots.filter(
    (b) => (b.purpose === 'search' || b.purpose === 'assistant') && b.status === 'blocked'
  );
  const missingEntitySchema = pages.filter((p) => !p.jsonLd.hasAuthorOrOrg || !p.jsonLd.hasSameAs);
  const lowStatsPages = pages.filter((p) => p.statCount < 2);
  const missingFreshness = pages.filter((p) => !p.hasFreshnessSignal);
  const weakSemanticLandmarks = pages.filter((p) => !p.hasMainOrArticleLandmark);

  const checks: AuditCheck[] = [
    {
      id: 'seo-https-indexable',
      pillar: 'seo',
      title: 'HTTPS & Indexability',
      plainEnglishWhy: 'Google requires secure HTTPS pages and clean indexable signals to rank your pages.',
      status: pages.every((p) => p.isHttps && p.isIndexable) ? 'pass' : 'fail',
      pointsEarned: pages.every((p) => p.isHttps && p.isIndexable) ? 15 : 6,
      pointsPossible: 15,
      evidence: `${pages.filter((p) => p.isHttps && p.isIndexable).length}/${total} pages are HTTPS & indexable.`,
      affectedUrls: pages.filter((p) => !p.isHttps || !p.isIndexable).map((p) => p.url),
    },
    {
      id: 'seo-titles',
      pillar: 'seo',
      title: 'Title Tags (25–65 characters)',
      plainEnglishWhy: 'Your title tag is the clickable headline in Google Search and strongly signals page topic.',
      status: missingTitle.length === 0 ? 'pass' : missingTitle.length <= Math.ceil(total * 0.3) ? 'warn' : 'fail',
      pointsEarned: Math.round(((total - missingTitle.length) / total) * 20),
      pointsPossible: 20,
      evidence:
        missingTitle.length === 0
          ? `All ${total} pages have clean title lengths.`
          : `${missingTitle.length} of ${total} pages have missing, too short, or truncated title tags.`,
      affectedUrls: missingTitle.map((p) => p.url),
    },
    {
      id: 'seo-meta-desc',
      pillar: 'seo',
      title: 'Meta Descriptions (100–165 characters)',
      plainEnglishWhy: 'Clear meta descriptions lift click-through rates from Google Search results.',
      status: missingMeta.length === 0 ? 'pass' : missingMeta.length <= Math.ceil(total * 0.35) ? 'warn' : 'fail',
      pointsEarned: Math.round(((total - missingMeta.length) / total) * 15),
      pointsPossible: 15,
      evidence:
        missingMeta.length === 0
          ? `All ${total} pages have well-sized meta descriptions.`
          : `${missingMeta.length} of ${total} pages need stronger meta descriptions.`,
      affectedUrls: missingMeta.map((p) => p.url),
    },
    {
      id: 'seo-sitemap-canonical',
      pillar: 'seo',
      title: 'Sitemap XML & Canonical Tags',
      plainEnglishWhy: 'Sitemaps help search engines discover pages fast, and canonicals prevent duplicate-URL dilution.',
      status: rootChecks.sitemapXml.found && missingCanonical.length === 0 ? 'pass' : rootChecks.sitemapXml.found ? 'warn' : 'fail',
      pointsEarned: (rootChecks.sitemapXml.found ? 10 : 0) + Math.round(((total - missingCanonical.length) / total) * 10),
      pointsPossible: 20,
      evidence: `sitemap.xml ${rootChecks.sitemapXml.found ? `found (${rootChecks.sitemapXml.urlCount} URLs)` : 'not found'}; ${total - missingCanonical.length}/${total} pages declare canonical tags.`,
      affectedUrls: missingCanonical.map((p) => p.url),
    },
    {
      id: 'seo-headings-alt',
      pillar: 'seo',
      title: 'Single H1, Image Alt Text & Social Tags',
      plainEnglishWhy: 'Clean heading structure and alt text help Google understand page topics and accessibility.',
      status: badH1.length === 0 && poorAlt.length === 0 && missingOg.length === 0 ? 'pass' : 'warn',
      pointsEarned:
        Math.round(((total - badH1.length) / total) * 12) +
        Math.round(((total - poorAlt.length) / total) * 10) +
        Math.round(((total - missingOg.length) / total) * 8),
      pointsPossible: 30,
      evidence: `${badH1.length} pages with H1 issues, ${poorAlt.length} pages missing image alt text, ${missingOg.length} missing Open Graph tags.`,
      affectedUrls: Array.from(new Set([...badH1, ...poorAlt, ...missingOg].map((p) => p.url))),
    },
    {
      id: 'aeo-answer-first',
      pillar: 'aeo',
      title: 'Answer-First Opening Blocks',
      plainEnglishWhy: 'Google AI Overviews and featured snippets lift concise 40–60 word direct answers placed near the top of a page.',
      status: missingAnswerFirst.length === 0 ? 'pass' : missingAnswerFirst.length <= Math.ceil(total * 0.4) ? 'warn' : 'fail',
      pointsEarned: Math.round(((total - missingAnswerFirst.length) / total) * 30),
      pointsPossible: 30,
      evidence: `${total - missingAnswerFirst.length}/${total} pages open with a concise answer-ready summary block.`,
      affectedUrls: missingAnswerFirst.map((p) => p.url),
    },
    {
      id: 'aeo-question-headings',
      pillar: 'aeo',
      title: 'Question-Driven Subheadings (PAA Ready)',
      plainEnglishWhy: 'Using real buyer questions as H2/H3 headings directly matches People Also Ask and voice search prompts.',
      status: noQuestionHeadings.length <= Math.floor(total * 0.35) ? 'pass' : noQuestionHeadings.length < total ? 'warn' : 'fail',
      pointsEarned: Math.round(((total - noQuestionHeadings.length) / total) * 20),
      pointsPossible: 20,
      evidence: `${total - noQuestionHeadings.length}/${total} pages contain question-phrased H2/H3 headings.`,
      affectedUrls: noQuestionHeadings.map((p) => p.url),
    },
    {
      id: 'aeo-structured-schema',
      pillar: 'aeo',
      title: 'Answer & Rich Schema Markup (JSON-LD)',
      plainEnglishWhy: 'Valid FAQPage, Product, SoftwareApplication, and Article schema makes your answers machine-readable.',
      status: noAeoSchema.length === 0 && invalidJsonLd.length === 0 ? 'pass' : noAeoSchema.length < total ? 'warn' : 'fail',
      pointsEarned: Math.max(0, Math.round(((total - noAeoSchema.length) / total) * 30) - invalidJsonLd.length * 5),
      pointsPossible: 30,
      evidence:
        invalidJsonLd.length > 0
          ? `${invalidJsonLd.length} pages have invalid JSON-LD syntax; ${total - noAeoSchema.length}/${total} pages have rich AEO schema.`
          : `${total - noAeoSchema.length}/${total} pages include structured AEO JSON-LD markup.`,
      affectedUrls: Array.from(new Set([...noAeoSchema, ...invalidJsonLd].map((p) => p.url))),
    },
    {
      id: 'aeo-scannable-lists',
      pillar: 'aeo',
      title: 'Extractable Lists & Comparison Tables',
      plainEnglishWhy: 'Bulleted checklists and HTML comparison tables are the easiest structures for answer engines to quote verbatim.',
      status: noStructuredLists.length <= Math.floor(total * 0.3) ? 'pass' : 'warn',
      pointsEarned: Math.round(((total - noStructuredLists.length) / total) * 20),
      pointsPossible: 20,
      evidence: `${total - noStructuredLists.length}/${total} pages include structured lists or comparison tables.`,
      affectedUrls: noStructuredLists.map((p) => p.url),
    },
    {
      id: 'geo-ai-crawlers',
      pillar: 'geo',
      title: 'AI Search Crawler Access (robots.txt)',
      plainEnglishWhy: 'If robots.txt blocks OAI-SearchBot, PerplexityBot, or ClaudeBot, your site cannot be cited in live AI answers.',
      status: blockedAiBots.length === 0 ? 'pass' : 'fail',
      pointsEarned: Math.round(
        (rootChecks.robotsTxt.aiSearchBotsAllowedCount / Math.max(1, rootChecks.robotsTxt.aiSearchBotsTotal)) * 25
      ),
      pointsPossible: 25,
      evidence:
        blockedAiBots.length === 0
          ? `All ${rootChecks.robotsTxt.aiSearchBotsTotal} major AI search & assistant crawlers are allowed.`
          : `Blocked AI crawlers: ${blockedAiBots.map((b) => b.bot).join(', ')}.`,
      affectedUrls: blockedAiBots.length > 0 ? [`${origin}/robots.txt`] : [],
    },
    {
      id: 'geo-llms-txt',
      pillar: 'geo',
      title: 'llms.txt AI Discovery Index',
      plainEnglishWhy: 'An /llms.txt file gives AI agents a clean, structured map of your product, docs, and key pages.',
      status: rootChecks.llmsTxt.found && rootChecks.llmsTxt.hasTitle && rootChecks.llmsTxt.linkCount >= 1 ? 'pass' : rootChecks.llmsTxt.found ? 'warn' : 'fail',
      pointsEarned: rootChecks.llmsTxt.found
        ? rootChecks.llmsTxt.hasTitle && rootChecks.llmsTxt.linkCount >= 1
          ? 15
          : 9
        : 0,
      pointsPossible: 15,
      evidence: rootChecks.llmsTxt.found
        ? `/llms.txt found with ${rootChecks.llmsTxt.linkCount} structured links.`
        : 'No /llms.txt file found at your domain root.',
      affectedUrls: rootChecks.llmsTxt.found ? [] : [`${origin}/llms.txt`],
    },
    {
      id: 'geo-entity-authority',
      pillar: 'geo',
      title: 'Brand Entity & sameAs Graph',
      plainEnglishWhy: 'Organization schema with sameAs links helps LLMs disambiguate your brand from lookalikes.',
      status: homepage?.jsonLd.hasAuthorOrOrg && homepage?.jsonLd.hasSameAs ? 'pass' : homepage?.jsonLd.hasAuthorOrOrg ? 'warn' : 'fail',
      pointsEarned: homepage?.jsonLd.hasAuthorOrOrg && homepage?.jsonLd.hasSameAs ? 20 : homepage?.jsonLd.hasAuthorOrOrg ? 10 : 0,
      pointsPossible: 20,
      evidence: homepage?.jsonLd.hasAuthorOrOrg
        ? homepage.jsonLd.hasSameAs
          ? 'Homepage declares Organization/Author schema with verified sameAs links.'
          : 'Organization schema detected, but missing sameAs links to authoritative social/directory profiles.'
        : 'No Organization or Author JSON-LD entity found on homepage.',
      affectedUrls: missingEntitySchema.slice(0, 6).map((p) => p.url),
    },
    {
      id: 'geo-citation-density',
      pillar: 'geo',
      title: 'Citation-Worthy Stats, Data & Sources',
      plainEnglishWhy: 'Generative engines cite pages with concrete statistics, benchmarks, and named sources significantly more often.',
      status: lowStatsPages.length <= Math.floor(total * 0.35) ? 'pass' : lowStatsPages.length < total ? 'warn' : 'fail',
      pointsEarned: Math.round(((total - lowStatsPages.length) / total) * 20),
      pointsPossible: 20,
      evidence: `${total - lowStatsPages.length}/${total} pages contain 2+ verifiable stats, figures, or benchmarks.`,
      affectedUrls: lowStatsPages.map((p) => p.url),
    },
    {
      id: 'geo-freshness-landmarks',
      pillar: 'geo',
      title: 'Freshness Dates & Clean Semantic HTML',
      plainEnglishWhy: 'Visible update timestamps and <main>/<article> landmarks help AI retrievers trust recency and ignore nav noise.',
      status: missingFreshness.length <= Math.floor(total * 0.4) && weakSemanticLandmarks.length === 0 ? 'pass' : 'warn',
      pointsEarned:
        Math.round(((total - missingFreshness.length) / total) * 10) +
        Math.round(((total - weakSemanticLandmarks.length) / total) * 10),
      pointsPossible: 20,
      evidence: `${total - missingFreshness.length}/${total} pages show date/freshness signals; ${total - weakSemanticLandmarks.length}/${total} use <main> or <article> landmarks.`,
      affectedUrls: Array.from(new Set([...missingFreshness, ...weakSemanticLandmarks].map((p) => p.url))).slice(0, 8),
    },
  ];

  const sumPillar = (pillar: 'seo' | 'aeo' | 'geo') => {
    const items = checks.filter((c) => c.pillar === pillar);
    const earned = items.reduce((a, b) => a + b.pointsEarned, 0);
    const possible = Math.max(1, items.reduce((a, b) => a + b.pointsPossible, 0));
    return Math.round((earned / possible) * 100);
  };

  const deterministicSeo = sumPillar('seo');
  const deterministicAeo = sumPillar('aeo');
  const deterministicGeo = sumPillar('geo');

  const blend = (det: number, ai: number) =>
    aiRubric.available ? Math.max(0, Math.min(100, Math.round(det * 0.72 + ai * 0.28))) : det;

  const seo = blend(deterministicSeo, aiRubric.semanticClarityScore);
  const aeo = blend(deterministicAeo, aiRubric.answerReadinessScore);
  const geo = blend(deterministicGeo, Math.round((aiRubric.informationGainScore + aiRubric.entityTrustScore) / 2));
  const overall = Math.round(seo * 0.35 + aeo * 0.30 + geo * 0.35);

  const quickWins: QuickWin[] = [];
  if (blockedAiBots.length > 0) {
    quickWins.push({
      id: 'win-unblock-ai-bots',
      pillar: 'geo',
      title: `Unblock ${blockedAiBots.map((b) => b.bot).join(', ')} in robots.txt`,
      summary: 'robots.txt currently blocks live AI search bots.',
      plainEnglishWhy: 'AI search engines cannot cite pages they are blocked from crawling.',
      impact: 'high',
      effort: '5m',
      targetUrl: `${origin}/robots.txt`,
      estimatedScoreLift: 12,
    });
  }
  if (!rootChecks.llmsTxt.found) {
    quickWins.push({
      id: 'win-add-llms-txt',
      pillar: 'geo',
      title: 'Publish an /llms.txt AI discovery index',
      summary: 'Give AI assistants a concise, structured map of your site.',
      plainEnglishWhy: 'Eliminates guesswork when AI models summarize your business.',
      impact: 'high',
      effort: '5m',
      targetUrl: `${origin}/llms.txt`,
      estimatedScoreLift: 9,
    });
  }
  if (homepage && (!homepage.jsonLd.hasAuthorOrOrg || !homepage.jsonLd.hasSameAs)) {
    quickWins.push({
      id: 'win-org-schema',
      pillar: 'geo',
      title: 'Add Organization & sameAs JSON-LD schema',
      summary: 'Connect your domain to authoritative social and directory profiles.',
      plainEnglishWhy: 'Helps Google Knowledge Graph and LLMs verify your brand identity.',
      impact: 'high',
      effort: '5m',
      targetUrl: homepage.url,
      estimatedScoreLift: 8,
    });
  }
  if (noAeoSchema.length > 0) {
    quickWins.push({
      id: 'win-faq-schema',
      pillar: 'aeo',
      title: `Add FAQPage & rich JSON-LD markup (${noAeoSchema.length} pages)`,
      summary: 'Expose product facts and buyer FAQs in structured JSON-LD.',
      plainEnglishWhy: 'Boosts eligibility for Google AI Overviews and voice answers.',
      impact: 'high',
      effort: '5m',
      targetUrl: noAeoSchema[0].url,
      estimatedScoreLift: 10,
    });
  }
  if (missingAnswerFirst.length > 0) {
    quickWins.push({
      id: 'win-answer-first',
      pillar: 'aeo',
      title: `Add a 50-word Answer-First summary (${missingAnswerFirst.length} pages)`,
      summary: 'Lead directly with a concise definition right beneath the hero headline.',
      plainEnglishWhy: 'Answer engines extract direct 2–3 sentence definitions immediately beneath the H1.',
      impact: 'high',
      effort: '30m',
      targetUrl: missingAnswerFirst[0].url,
      estimatedScoreLift: 9,
    });
  }
  if (missingTitle.length > 0 || missingMeta.length > 0) {
    const first = missingTitle[0] || missingMeta[0];
    quickWins.push({
      id: 'win-meta-tags',
      pillar: 'seo',
      title: 'Optimize title tags & meta descriptions',
      summary: `${Math.max(missingTitle.length, missingMeta.length)} pages need cleaner search snippets.`,
      plainEnglishWhy: 'Crisp 55-char titles and 145-char descriptions increase search CTR.',
      impact: 'medium',
      effort: '5m',
      targetUrl: first.url,
      estimatedScoreLift: 7,
    });
  }
  if (lowStatsPages.length > 0) {
    quickWins.push({
      id: 'win-citation-data',
      pillar: 'geo',
      title: 'Add concrete proof stats, benchmarks, and citations',
      summary: `${lowStatsPages.length} of ${total} pages lack quantitative facts.`,
      plainEnglishWhy: 'Generative engines heavily favor pages with concrete numbers over vague copy.',
      impact: 'medium',
      effort: '30m',
      targetUrl: lowStatsPages[0].url,
      estimatedScoreLift: 7,
    });
  }

  return {
    checks,
    quickWins,
    scores: {
      overall,
      seo,
      aeo,
      geo,
      deterministicSeo,
      deterministicAeo,
      deterministicGeo,
      aiRubricScore: aiRubric.available ? aiRubric.overallRubricScore : null,
    },
  };
}

export async function auditInMemoryStaticSite(params: {
  origin: string;
  domain: string;
  htmlPages: { url: string; html: string }[];
  robotsTxt?: string | null;
  sitemapXml?: string | null;
  llmsTxt?: string | null;
  llmsFullTxt?: string | null;
  runAiRubric?: boolean;
  geminiApiKey?: string;
}): Promise<AuditBundle> {
  const { origin, domain, htmlPages, robotsTxt, sitemapXml, llmsTxt, llmsFullTxt, runAiRubric = false, geminiApiKey } = params;

  const rootChecks = buildRootInfrastructureFromStrings({
    origin,
    robotsTxt,
    sitemapXml,
    llmsTxt,
    llmsFullTxt,
  });

  const aiBotRatio =
    rootChecks.robotsTxt.aiSearchBotsAllowedCount / Math.max(1, rootChecks.robotsTxt.aiSearchBotsTotal);

  const pages = htmlPages.map((p) =>
    analyzeHtmlPage({
      url: p.url,
      html: p.html,
      status: 200,
      fetchMs: 12,
      llmsTxtFound: rootChecks.llmsTxt.found,
      aiSearchBotsRatio: aiBotRatio,
    })
  );

  const aiRubricSummary =
    runAiRubric && pages.length > 0
      ? await runAiRubricEvaluation({
          domain,
          pages,
          rootChecks,
          geminiApiKey,
        })
      : pages[0]
        ? fallbackRubric(domain, pages[0])
        : {
            available: false,
            overallRubricScore: 0,
            semanticClarityScore: 0,
            informationGainScore: 0,
            answerReadinessScore: 0,
            entityTrustScore: 0,
            inferredBrandName: domain,
            inferredIndustry: 'Digital Business',
            inferredSummary: '',
            strengths: [],
            blindSpots: [],
          };

  const { checks, quickWins, scores } = buildChecksAndQuickWins({
    origin,
    pages,
    rootChecks,
    aiRubric: aiRubricSummary,
  });

  return {
    scores,
    rootChecks,
    pages,
    checks,
    quickWins,
    aiRubricSummary,
    auditedAt: new Date().toISOString(),
  };
}
