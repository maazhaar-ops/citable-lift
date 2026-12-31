import JSZip from 'jszip';
import { sanitizeSvgText } from './fetcher.js';

export interface ParsedUploadedSite {
  pages: { path: string; url: string; html: string }[];
  cssCorpus: string;
  robotsTxt: string | null;
  sitemapXml: string | null;
  llmsTxt: string | null;
  llmsFullTxt: string | null;
  inlineImages: {
    fileName: string;
    mimeType: string;
    base64: string;
  }[];
}

const IMAGE_EXT_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  avif: 'image/avif',
};

function isSafeZipPath(entryPath: string): boolean {
  if (!entryPath || entryPath.startsWith('/') || entryPath.includes('\\')) return false;
  const parts = entryPath.split('/');
  if (parts.some((p) => p === '..' || p === '.git' || p === 'node_modules' || p === '__MACOSX')) {
    return false;
  }
  return true;
}

function htmlFilePathToUrlPath(filePath: string): string {
  let clean = filePath.replace(/^\/+/, '');
  if (clean.toLowerCase() === 'index.html' || clean.toLowerCase() === 'index.htm') {
    return '/';
  }
  clean = clean.replace(/\/index\.html?$/i, '');
  clean = clean.replace(/\.html?$/i, '');
  return `/${clean.replace(/^\/+/, '')}`;
}

export async function parseUploadedWebsite(params: {
  fileName: string;
  buffer: Buffer;
  targetOrigin: string;
}): Promise<ParsedUploadedSite> {
  const { fileName, buffer, targetOrigin } = params;
  const lowerName = fileName.toLowerCase();

  // Single HTML file upload
  if (lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
    const html = buffer.toString('utf8');
    if (!html.trim()) {
      throw new Error('The uploaded HTML file is empty.');
    }
    return {
      pages: [{ path: '/', url: `${targetOrigin}/`, html }],
      cssCorpus: '',
      robotsTxt: null,
      sitemapXml: null,
      llmsTxt: null,
      llmsFullTxt: null,
      inlineImages: [],
    };
  }

  if (!lowerName.endsWith('.zip')) {
    throw new Error('Please upload either an .html file or a .zip static website archive.');
  }

  const zip = await JSZip.loadAsync(buffer);
  const allEntries = Object.values(zip.files).filter((f) => {
    if (f.dir) return false;
    const rawName = (f as { unsafeOriginalName?: string }).unsafeOriginalName || f.name;
    return isSafeZipPath(f.name) && isSafeZipPath(rawName);
  });

  if (allEntries.length === 0) {
    throw new Error('No readable files were found inside the uploaded ZIP archive.');
  }
  if (allEntries.length > 250) {
    throw new Error('Uploaded ZIP contains too many files (maximum 250). Exclude node_modules or build caches.');
  }

  // Strip common top-level wrapper folder if every file is inside one directory
  const firstSegments = new Set(allEntries.map((e) => e.name.split('/')[0]));
  const hasSingleRootFolder =
    firstSegments.size === 1 && allEntries.every((e) => e.name.includes('/'));
  const stripPrefix = hasSingleRootFolder ? `${Array.from(firstSegments)[0]}/` : '';

  const pages: { path: string; url: string; html: string }[] = [];
  let cssCorpus = '';
  let robotsTxt: string | null = null;
  let sitemapXml: string | null = null;
  let llmsTxt: string | null = null;
  let llmsFullTxt: string | null = null;
  const inlineImages: { fileName: string; mimeType: string; base64: string }[] = [];

  for (const entry of allEntries) {
    const rel = stripPrefix && entry.name.startsWith(stripPrefix) ? entry.name.slice(stripPrefix.length) : entry.name;
    const lower = rel.toLowerCase();

    if ((lower.endsWith('.html') || lower.endsWith('.htm')) && pages.length < 15) {
      const html = await entry.async('string');
      const urlPath = htmlFilePathToUrlPath(rel);
      pages.push({
        path: urlPath,
        url: urlPath === '/' ? `${targetOrigin}/` : `${targetOrigin}${urlPath}`,
        html: html.slice(0, 400_000),
      });
    } else if (lower.endsWith('.css') && cssCorpus.length < 150_000) {
      const css = await entry.async('string');
      cssCorpus += css.slice(0, 60_000) + '\n';
    } else if (lower === 'robots.txt') {
      robotsTxt = (await entry.async('string')).slice(0, 100_000);
    } else if (lower === 'sitemap.xml') {
      sitemapXml = (await entry.async('string')).slice(0, 500_000);
    } else if (lower === 'llms.txt') {
      llmsTxt = (await entry.async('string')).slice(0, 150_000);
    } else if (lower === 'llms-full.txt') {
      llmsFullTxt = (await entry.async('string')).slice(0, 250_000);
    } else if (inlineImages.length < 10) {
      const extMatch = lower.match(/\.([a-z0-9]+)$/);
      const mime = extMatch ? IMAGE_EXT_MIME[extMatch[1]] : undefined;
      if (mime) {
        const bytes = await entry.async('nodebuffer');
        if (bytes.byteLength > 0 && bytes.byteLength <= 180_000) {
          const finalBuf =
            mime === 'image/svg+xml'
              ? Buffer.from(sanitizeSvgText(bytes.toString('utf8')), 'utf8')
              : bytes;
          inlineImages.push({
            fileName: rel,
            mimeType: mime,
            base64: finalBuf.toString('base64'),
          });
        }
      }
    }
  }

  if (pages.length === 0) {
    throw new Error('No .html pages were found inside the uploaded ZIP archive.');
  }

  // Ensure homepage `/` is first
  pages.sort((a, b) => (a.path === '/' ? -1 : b.path === '/' ? 1 : a.path.localeCompare(b.path)));

  return {
    pages,
    cssCorpus,
    robotsTxt,
    sitemapXml,
    llmsTxt,
    llmsFullTxt,
    inlineImages,
  };
}
