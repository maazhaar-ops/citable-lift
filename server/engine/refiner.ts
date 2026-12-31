import type { PlaceholderMatch, ProjectFile } from '../../shared/types.js';
import { extractJsonFromText, GEMINI_MODEL, getGeminiClient } from '../lib/gemini.js';

const PLACEHOLDER_RE = /\[Insert [^\]]{3,100}\]/gi;

function categorizePlaceholder(token: string): PlaceholderMatch['category'] {
  const lower = token.toLowerCase();
  if (/metric|stat|number|%|percent|count|result|benchmark|price|sla|time/.test(lower)) return 'metric';
  if (/quote|testimonial|customer|author|name|role|city/.test(lower)) return 'quote';
  if (/linkedin|twitter|social|profile|url/.test(lower)) return 'social';
  if (/email|phone|address|contact/.test(lower)) return 'contact';
  return 'other';
}

export function extractPlaceholders(files: Pick<ProjectFile, 'filePath' | 'content' | 'kind'>[]): PlaceholderMatch[] {
  const map = new Map<string, { occurrences: number; files: Set<string> }>();

  for (const file of files) {
    if (file.kind === 'doc' || file.kind === 'css') continue;
    const matches = file.content.match(PLACEHOLDER_RE) || [];
    for (const raw of matches) {
      const existing = map.get(raw) || { occurrences: 0, files: new Set<string>() };
      existing.occurrences += 1;
      existing.files.add(file.filePath);
      map.set(raw, existing);
    }
  }

  return Array.from(map.entries()).map(([token, info]) => ({
    token,
    label: token.replace(/^\[Insert\s+/i, '').replace(/\]$/, '').trim(),
    category: categorizePlaceholder(token),
    occurrences: info.occurrences,
    files: Array.from(info.files),
  }));
}

export function countPlaceholders(files: Pick<ProjectFile, 'filePath' | 'content' | 'kind'>[]): number {
  return extractPlaceholders(files).reduce((acc, p) => acc + p.occurrences, 0);
}

export function applyPlaceholderReplacements(
  files: ProjectFile[],
  replacements: Record<string, string>
): { updatedFiles: ProjectFile[]; changedCount: number } {
  const entries = Object.entries(replacements).filter(([token, val]) => token.trim() && val.trim());
  if (entries.length === 0) return { updatedFiles: [], changedCount: 0 };

  const updatedFiles: ProjectFile[] = [];
  let changedCount = 0;

  for (const file of files) {
    let nextContent = file.content;
    let modified = false;
    for (const [token, val] of entries) {
      if (nextContent.includes(token)) {
        const cleanVal = file.kind === 'html'
          ? val.trim().replace(/</g, '&lt;').replace(/>/g, '&gt;')
          : val.trim();
        nextContent = nextContent.split(token).join(cleanVal);
        modified = true;
      }
    }
    if (modified) {
      changedCount += 1;
      updatedFiles.push({
        ...file,
        content: nextContent,
        version: file.version + 1,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return { updatedFiles, changedCount };
}

export async function refineFileWithAi(params: {
  file: Pick<ProjectFile, 'filePath' | 'kind' | 'content'>;
  instruction: string;
  brandName: string;
  geminiApiKey?: string;
}): Promise<{ updatedContent: string; summary: string }> {
  const { file, instruction, brandName, geminiApiKey } = params;
  const client = getGeminiClient(geminiApiKey);
  if (!client) {
    throw new Error('AI refinement requires a Gemini API key (configured on the server or in Settings).');
  }

  const prompt = `You are an expert SEO, AEO, GEO, and front-end engineer editing a single file from the upgraded website for "${brandName}".

Target File: ${file.filePath} (${file.kind})
User Refinement Request: "${instruction}"

CRITICAL PRESERVATION RULES:
- Apply the user's requested edit cleanly and thoroughly.
- If editing HTML: preserve <!doctype html>, valid <title> (25-65 chars), <meta name="description"> (100-165 chars), <link rel="canonical">, Open Graph + Twitter tags, single <h1>, valid heading order, valid <script type="application/ld+json"> syntax (update JSON-LD FAQPage or facts if the user changed FAQs/stats!), <main>/<article> landmarks, <time datetime>, and image alt attributes.
- If editing CSS: keep responsive media queries, accessible contrast, and clean CSS variables.
- Never fabricate statistics or claims that the user did not supply.

Current File Content:
${file.content.slice(0, 32000)}

Return ONLY valid JSON:
{
  "updatedContent": string (the complete updated file content),
  "summary": string (1 concise sentence explaining what changed)
}`;

  const res = await client.models.generateContent({
    model: GEMINI_MODEL,
    contents: prompt,
    config: {
      temperature: 0.2,
      responseMimeType: 'application/json',
    },
  });

  const parsed = extractJsonFromText<{ updatedContent?: string; summary?: string }>(res.text || '');
  if (!parsed?.updatedContent || parsed.updatedContent.trim().length < 20) {
    throw new Error('Could not generate a clean edit for that instruction. Try being more specific.');
  }

  return {
    updatedContent: parsed.updatedContent,
    summary: parsed.summary || `Applied refinement to ${file.filePath}.`,
  };
}
