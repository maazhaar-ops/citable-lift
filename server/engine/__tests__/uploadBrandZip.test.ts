import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { parseUploadedWebsite } from '../uploadParser.js';
import { buildDeployReadyZip } from '../zipPackager.js';
import { createBrandFallbackSvg, extractBrandAndAssets, contrastRatio } from '../brandExtractor.js';
import { applyPlaceholderReplacements, extractPlaceholders } from '../refiner.js';
import type { ProjectAsset, ProjectFile } from '../../../shared/types.js';

describe('Upload Parser, Brand Extractor, Refiner & ZIP Packager', () => {
  it('parses a static website ZIP safely and ignores path traversal entries', async () => {
    const zip = new JSZip();
    zip.file('my-site/index.html', '<!doctype html><html><head><title>Old Site</title></head><body><h1>Hello</h1><p>Content here.</p></body></html>');
    zip.file('my-site/about.html', '<!doctype html><html><head><title>About Us</title></head><body><h1>About</h1></body></html>');
    zip.file('my-site/robots.txt', 'User-agent: *\nAllow: /');
    zip.file('my-site/../../evil.html', '<h1>should be skipped</h1>');

    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    const parsed = await parseUploadedWebsite({
      fileName: 'my-site.zip',
      buffer: buf,
      targetOrigin: 'https://oldsite.example',
    });

    expect(parsed.pages).toHaveLength(2);
    expect(parsed.pages[0].path).toBe('/');
    expect(parsed.pages[1].path).toBe('/about');
    expect(parsed.robotsTxt).toContain('User-agent: *');
  });

  it('extracts WCAG-accessible brand palette and social sameAs URLs from HTML', async () => {
    const html = `<!doctype html>
      <html>
        <head>
          <title>Acme Labs | Analytics</title>
          <meta name="theme-color" content="#f5f5dc" />
          <style>:root { --accent: #ffdd00; } .btn { background: #1a56db; }</style>
        </head>
        <body>
          <header><img src="/logo.png" alt="Acme logo" /></header>
          <a href="https://www.linkedin.com/company/acmelabs">LinkedIn</a>
          <a href="https://github.com/acmelabs">GitHub</a>
          <a href="mailto:team@acmelabs.example">Email</a>
        </body>
      </html>`;

    const { brandProfile, images } = await extractBrandAndAssets({
      origin: 'https://acmelabs.example',
      domain: 'acmelabs.example',
      homepageHtml: html,
      fetchExternalCss: false,
    });

    expect(brandProfile.brandName).toBe('Acme Labs');
    expect(contrastRatio(brandProfile.primaryColor, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(brandProfile.sameAsUrls).toContain('https://www.linkedin.com/company/acmelabs');
    expect(brandProfile.sameAsUrls).toContain('https://github.com/acmelabs');
    expect(brandProfile.contactEmail).toBe('team@acmelabs.example');
    expect(images.some((i) => i.role === 'logo')).toBe(true);
  });

  it('detects and batch-replaces [Insert ...] placeholders cleanly', () => {
    const files: ProjectFile[] = [
      {
        id: 'f1',
        ownerId: 'u1',
        projectId: 'p1',
        filePath: 'index.html',
        kind: 'html',
        pageUrl: 'https://demo.example/',
        pageTitle: 'Home',
        content: '<p>Results: [Insert your metric] and [Insert customer quote]</p>',
        version: 1,
        updatedAt: '2026-12-31T00:00:00Z',
      },
      {
        id: 'f2',
        ownerId: 'u1',
        projectId: 'p1',
        filePath: 'llms-full.txt',
        kind: 'root',
        pageUrl: 'https://demo.example/llms-full.txt',
        pageTitle: 'llms-full.txt',
        content: 'Proof: [Insert your metric]',
        version: 1,
        updatedAt: '2026-12-31T00:00:00Z',
      },
    ];

    const found = extractPlaceholders(files);
    expect(found).toHaveLength(2);
    expect(found[0].occurrences).toBe(2);

    const replaced = applyPlaceholderReplacements(files, {
      '[Insert your metric]': '99.4% uptime across 12,000 teams',
    });
    expect(replaced.changedCount).toBe(2);
    expect(replaced.updatedFiles[0].content).toContain('99.4% uptime across 12,000 teams');
    expect(replaced.updatedFiles[1].content).toContain('99.4% uptime across 12,000 teams');
  });

  it('builds a self-contained deploy-ready ZIP with SVG fallback remapping when remote asset is absent', async () => {
    const files: ProjectFile[] = [
      {
        id: 'f1',
        ownerId: 'u1',
        projectId: 'p1',
        filePath: 'index.html',
        kind: 'html',
        pageUrl: 'https://demo.example/',
        pageTitle: 'Home',
        content: '<html><body><img src="assets/images/hero-1.png" alt="Hero" /></body></html>',
        version: 1,
        updatedAt: '2026-12-31T00:00:00Z',
      },
      {
        id: 'f2',
        ownerId: 'u1',
        projectId: 'p1',
        filePath: 'robots.txt',
        kind: 'root',
        pageUrl: 'https://demo.example/robots.txt',
        pageTitle: 'robots.txt',
        content: 'User-agent: *\nAllow: /',
        version: 1,
        updatedAt: '2026-12-31T00:00:00Z',
      },
    ];

    const assets: ProjectAsset[] = [
      {
        id: 'a1',
        ownerId: 'u1',
        projectId: 'p1',
        localPath: 'assets/images/hero-1.png',
        originalUrl: '',
        mimeType: 'image/png',
        role: 'hero',
        alt: 'Hero',
        width: 960,
        height: 540,
        fallbackSvg: createBrandFallbackSvg({
          brandName: 'Demo',
          label: 'Hero',
          primaryColor: '#1e3a5f',
          accentColor: '#b45309',
          role: 'hero',
        }),
        createdAt: '2026-12-31T00:00:00Z',
      },
    ];

    const zipBuf = await buildDeployReadyZip({ files, assets });
    const loaded = await JSZip.loadAsync(zipBuf);

    expect(loaded.file('robots.txt')).not.toBeNull();
    expect(loaded.file('assets/images/hero-1.svg')).not.toBeNull();
    const indexHtml = await loaded.file('index.html')!.async('string');
    expect(indexHtml).toContain('assets/images/hero-1.svg');
  });
});
