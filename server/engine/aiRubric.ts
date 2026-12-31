import type { AiRubricSummary, CrawledPageSummary, RootInfrastructureReport } from '../../shared/types.js';
import { extractJsonFromText, GEMINI_MODEL, getGeminiClient } from '../lib/gemini.js';
import { inferBrandNameFromSite } from './brandExtractor.js';

export function fallbackRubric(domain: string, homepage: CrawledPageSummary): AiRubricSummary {
  const guessedBrand = inferBrandNameFromSite({
    domain,
    title: homepage.title,
  });

  return {
    available: false,
    overallRubricScore: homepage.overallScore,
    semanticClarityScore: homepage.answerFirstDetected ? 78 : 52,
    informationGainScore: homepage.statCount >= 2 ? 76 : 48,
    answerReadinessScore: homepage.aeoScore,
    entityTrustScore: homepage.jsonLd.hasAuthorOrOrg && homepage.jsonLd.hasSameAs ? 82 : homepage.jsonLd.hasAuthorOrOrg ? 68 : 45,
    inferredBrandName: guessedBrand.slice(0, 60),
    inferredIndustry: 'Digital Business',
    inferredSummary: homepage.metaDescription || homepage.openingSnippet || `Website at ${domain}`,
    strengths: [
      homepage.isHttps ? 'Site uses clean HTTPS URLs.' : 'Crawlable HTML content detected.',
      homepage.title ? `Clear title detected: "${homepage.title.slice(0, 70)}".` : 'Core page structure extracted.',
    ],
    blindSpots: [
      !homepage.answerFirstDetected
        ? 'Opening copy does not immediately define what the business offers in plain terms.'
        : 'Add more original data points and structured comparison tables.',
      homepage.jsonLd.validCount === 0
        ? 'Missing Schema.org JSON-LD entity markup.'
        : 'Expand FAQPage and Organization sameAs entity signals.',
    ],
  };
}

export async function runAiRubricEvaluation(params: {
  domain: string;
  pages: CrawledPageSummary[];
  rootChecks: RootInfrastructureReport;
  geminiApiKey?: string;
}): Promise<AiRubricSummary> {
  const { domain, pages, rootChecks, geminiApiKey } = params;
  const homepage = pages[0];
  if (!homepage) {
    throw new Error('No pages available for AI rubric evaluation.');
  }

  const client = getGeminiClient(geminiApiKey);
  if (!client) {
    return fallbackRubric(domain, homepage);
  }

  const samplePages = pages.slice(0, 5).map((p) => ({
    path: p.path,
    title: p.title,
    metaDescription: p.metaDescription,
    h1: p.h1Text,
    headings: p.headings.slice(0, 10).map((h) => `H${h.level}: ${h.text}`),
    schemaTypes: p.jsonLd.types,
    wordCount: p.wordCount,
    statCount: p.statCount,
    listCount: p.listCount,
    tableCount: p.tableCount,
    excerpt: p.textExcerpt.slice(0, 1000),
  }));

  const prompt = `You are a world-class SEO, AEO (Answer Engine Optimization), and GEO (Generative Engine Optimization) strategist advising a founder in plain English.
Evaluate this website (${domain}) strictly based on the extracted evidence below. Never hallucinate features or facts not present in the crawl.

Root Infrastructure:
- robots.txt found: ${rootChecks.robotsTxt.found}
- AI Search Bots Allowed: ${rootChecks.robotsTxt.aiSearchBotsAllowedCount}/${rootChecks.robotsTxt.aiSearchBotsTotal}
- sitemap.xml found: ${rootChecks.sitemapXml.found} (${rootChecks.sitemapXml.urlCount} URLs)
- llms.txt found: ${rootChecks.llmsTxt.found}

Sampled Pages:
${JSON.stringify(samplePages, null, 2)}

Return ONLY a valid JSON object matching this exact structure:
{
  "semanticClarityScore": number (0-100, how clearly the site states who it is for and what it does),
  "informationGainScore": number (0-100, originality, concrete data, benchmarks, non-generic insights),
  "answerReadinessScore": number (0-100, how easily featured snippets & AI Overviews can extract concise direct answers),
  "entityTrustScore": number (0-100, clear brand identity, proof, author/founder trust signals, authority),
  "inferredBrandName": string (short brand name),
  "inferredIndustry": string (concise category, e.g. "B2B Email Marketing SaaS"),
  "inferredSummary": string (1-2 clear sentences describing what this site offers),
  "strengths": [string, string, string] (3 concrete plain-English strengths grounded in the pages),
  "blindSpots": [string, string, string] (3 highest-leverage plain-English blind spots or opportunities)
}`;

  try {
    const response = await client.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    });

    const parsed = extractJsonFromText<{
      semanticClarityScore?: number;
      informationGainScore?: number;
      answerReadinessScore?: number;
      entityTrustScore?: number;
      inferredBrandName?: string;
      inferredIndustry?: string;
      inferredSummary?: string;
      strengths?: string[];
      blindSpots?: string[];
    }>(response.text || '');

    if (!parsed) return fallbackRubric(domain, homepage);

    const clamp = (n: unknown, def: number) =>
      typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : def;

    const semanticClarityScore = clamp(parsed.semanticClarityScore, 60);
    const informationGainScore = clamp(parsed.informationGainScore, 55);
    const answerReadinessScore = clamp(parsed.answerReadinessScore, homepage.aeoScore);
    const entityTrustScore = clamp(parsed.entityTrustScore, 55);
    const overallRubricScore = Math.round(
      (semanticClarityScore + informationGainScore + answerReadinessScore + entityTrustScore) / 4
    );

    return {
      available: true,
      overallRubricScore,
      semanticClarityScore,
      informationGainScore,
      answerReadinessScore,
      entityTrustScore,
      inferredBrandName:
        (parsed.inferredBrandName || domain.replace(/^www\./, '').split('.')[0]).slice(0, 80),
      inferredIndustry: (parsed.inferredIndustry || 'Digital Business').slice(0, 100),
      inferredSummary: (parsed.inferredSummary || homepage.metaDescription || `Website at ${domain}`).slice(0, 400),
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.slice(0, 4).map(String) : [],
      blindSpots: Array.isArray(parsed.blindSpots) ? parsed.blindSpots.slice(0, 4).map(String) : [],
    };
  } catch {
    return fallbackRubric(domain, homepage);
  }
}
