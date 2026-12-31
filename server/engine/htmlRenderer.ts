import type { BrandProfile, NavLinkItem, UpgradedPageBlueprint } from '../../shared/types.js';
import { buildGoogleFontsLink } from './designSystem.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function clampSeoTitle(rawTitle: string, brandName: string): string {
  let t = rawTitle.replace(/\s+/g, ' ').trim();
  if (!t) t = `${brandName} — Official Overview & Guide`;
  if (t.length < 28) {
    t = `${t} | ${brandName} Guide`;
  }
  if (t.length < 28) {
    t = `${t} — Verified Overview`;
  }
  if (t.length > 62) {
    t = `${t.slice(0, 59).replace(/\s+\S*$/, '').trim()}`;
    if (t.length < 26) t = rawTitle.slice(0, 60).trim();
  }
  return t;
}

export function clampMetaDescription(rawDesc: string, brandName: string, fallbackSummary: string): string {
  let d = rawDesc.replace(/\s+/g, ' ').trim();
  if (d.length < 105) {
    const extra = fallbackSummary.replace(/\s+/g, ' ').trim();
    d = `${d} ${extra} Explore clear answers, comparisons, and verified details from ${brandName}.`.replace(/\s+/g, ' ').trim();
  }
  if (d.length > 158) {
    d = d.slice(0, 155).replace(/\s+\S*$/, '').trim();
    if (!/[.!?]$/.test(d)) d += '.';
  }
  return d;
}

export function clampAnswerFirstParagraph(rawText: string, brandName: string, summary: string): string {
  let cleaned = rawText
    .replace(/^(welcome to|in today'?s|have you ever wondered|cookie|we use cookies)[^.]*\.\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  let words = cleaned.split(/\s+/).filter(Boolean);

  if (words.length < 28) {
    cleaned = `${cleaned} ${brandName} focuses on delivering clear outcomes with transparent pricing, practical steps, and verifiable support. ${summary}`
      .replace(/\s+/g, ' ')
      .trim();
    words = cleaned.split(/\s+/).filter(Boolean);
  }
  if (words.length > 72) {
    cleaned = words.slice(0, 62).join(' ');
    if (!/[.!?]$/.test(cleaned)) cleaned += '.';
  }
  return cleaned;
}

export function computeRelativePrefix(filePath: string): string {
  const depth = filePath.split('/').length - 1;
  return depth === 0 ? '' : '../'.repeat(depth);
}

export function resolveHrefFromFile(fromFilePath: string, targetFilePath: string): string {
  const prefix = computeRelativePrefix(fromFilePath);
  if (targetFilePath === 'index.html') {
    return prefix === '' ? './' : prefix;
  }
  if (targetFilePath.endsWith('/index.html')) {
    return `${prefix}${targetFilePath.slice(0, -'index.html'.length)}`;
  }
  return `${prefix}${targetFilePath}`;
}

export function canonicalUrlForPath(origin: string, urlPath: string): string {
  const cleanOrigin = origin.replace(/\/$/, '');
  const cleanPath = urlPath.startsWith('/') ? urlPath : `/${urlPath}`;
  if (cleanPath === '/') return `${cleanOrigin}/`;
  return `${cleanOrigin}${cleanPath.replace(/\/$/, '')}/`;
}

export function renderUpgradedPageHtml(params: {
  origin: string;
  domain: string;
  brand: BrandProfile;
  blueprint: UpgradedPageBlueprint;
  navPages: { label: string; path: string; filePath: string }[];
  heroAssetLocalPath: string | null;
  logoAssetLocalPath: string | null;
  updatedDateIso: string;
}): string {
  const {
    origin,
    domain,
    brand,
    blueprint,
    navPages,
    heroAssetLocalPath,
    logoAssetLocalPath,
    updatedDateIso,
  } = params;

  const prefix = computeRelativePrefix(blueprint.filePath);
  const canonicalUrl = canonicalUrlForPath(origin, blueprint.path);
  const safeTitle = clampSeoTitle(blueprint.title, brand.brandName);
  const safeDesc = clampMetaDescription(blueprint.metaDescription, brand.brandName, brand.summary);
  const safeAnswerFirst = clampAnswerFirstParagraph(
    blueprint.answerFirstParagraph,
    brand.brandName,
    brand.summary
  );
  const dateOnly = updatedDateIso.slice(0, 10);
  const fontsUrl = buildGoogleFontsLink(brand);

  const sameAs =
    brand.sameAsUrls.length > 0
      ? brand.sameAsUrls
      : [`https://www.linkedin.com/company/${brand.brandName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`];

  const orgType = brand.businessType === 'local_service' ? 'LocalBusiness' : 'Organization';
  const orgNode: Record<string, unknown> = {
    '@type': orgType,
    '@id': `${origin.replace(/\/$/, '')}/#organization`,
    name: brand.brandName,
    url: `${origin.replace(/\/$/, '')}/`,
    description: brand.summary,
    sameAs,
  };
  if (logoAssetLocalPath) {
    orgNode.logo = `${origin.replace(/\/$/, '')}/${logoAssetLocalPath}`;
  }
  if (brand.contactEmail) orgNode.email = brand.contactEmail;
  if (brand.contactPhone) orgNode.telephone = brand.contactPhone;

  const breadcrumbItems = [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Home',
      item: `${origin.replace(/\/$/, '')}/`,
    },
  ];
  if (blueprint.path !== '/') {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 2,
      name: blueprint.navLabel,
      item: canonicalUrl,
    });
  }

  const pagePrimaryNode: Record<string, unknown> = {
    '@type': blueprint.schemaPrimaryType === 'WebPage' ? 'Article' : blueprint.schemaPrimaryType,
    '@id': `${canonicalUrl}#primary`,
    name: safeTitle,
    headline: blueprint.h1,
    description: safeDesc,
    url: canonicalUrl,
    datePublished: dateOnly,
    dateModified: dateOnly,
    publisher: { '@id': `${origin.replace(/\/$/, '')}/#organization` },
    author: { '@id': `${origin.replace(/\/$/, '')}/#organization` },
    speakable: {
      '@type': 'SpeakableSpecification',
      cssSelector: ['.answer-first-card', 'h1'],
    },
  };

  const faqNode = {
    '@type': 'FAQPage',
    mainEntity: blueprint.faqs.slice(0, 6).map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };

  const breadcrumbNode = {
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  };

  const jsonLdGraph = {
    '@context': 'https://schema.org',
    '@graph': [orgNode, pagePrimaryNode, faqNode, breadcrumbNode],
  };

  const ogImageUrl = heroAssetLocalPath
    ? `${origin.replace(/\/$/, '')}/${heroAssetLocalPath}`
    : `${origin.replace(/\/$/, '')}/assets/images/hero-1.svg`;

  const navHtml = navPages
    .map((item) => {
      const href = resolveHrefFromFile(blueprint.filePath, item.filePath);
      const isCurrent = item.path === blueprint.path;
      return `<a href="${escapeHtml(href)}"${isCurrent ? ' aria-current="page"' : ''}>${escapeHtml(item.label)}</a>`;
    })
    .join('\n          ');

  const homeHref = resolveHrefFromFile(blueprint.filePath, 'index.html');
  const llmsHref = `${prefix}llms.txt`;
  const sitemapHref = `${prefix}sitemap.xml`;
  const robotsHref = `${prefix}robots.txt`;
  const cssHref = `${prefix}assets/styles.css`;

  const logoHtml = logoAssetLocalPath
    ? `<img src="${escapeHtml(`${prefix}${logoAssetLocalPath}`)}" alt="${escapeHtml(`${brand.brandName} logo`)}" width="140" height="36" loading="eager" />`
    : `<span class="brand-dot" aria-hidden="true"></span>`;

  const heroImgSrc = heroAssetLocalPath ? `${prefix}${heroAssetLocalPath}` : null;

  const breadcrumbsHtml =
    blueprint.path !== '/'
      ? `<nav class="breadcrumbs" aria-label="Breadcrumb">
          <a href="${escapeHtml(homeHref)}">Home</a>
          <span aria-hidden="true">/</span>
          <span aria-current="page">${escapeHtml(blueprint.navLabel)}</span>
        </nav>`
      : '';

  const sectionsHtml = blueprint.sections
    .map(
      (sec) => `
          <div class="info-card">
            <h2>${escapeHtml(sec.questionHeading)}</h2>
            <p>${escapeHtml(sec.introParagraph)}</p>
            <ul>
              ${sec.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('\n              ')}
            </ul>
            ${sec.calloutStat ? `<div class="stat-callout">${escapeHtml(sec.calloutStat)}</div>` : ''}
          </div>`
    )
    .join('\n');

  const metricsHtml = blueprint.proofMetrics
    .map(
      (m) => `
          <div class="metric-card">
            <div class="metric-value">${escapeHtml(m.value)}</div>
            <div class="metric-label">${escapeHtml(m.label)}</div>
            <div class="metric-context">${escapeHtml(m.context)}</div>
          </div>`
    )
    .join('\n');

  const tableCols = blueprint.comparisonTable.columns.length >= 2
    ? blueprint.comparisonTable.columns
    : ['Criteria', brand.brandName, 'Typical Alternative'];
  const tableRows = blueprint.comparisonTable.rows.length > 0
    ? blueprint.comparisonTable.rows
    : [
        ['Setup Clarity', 'Clear step-by-step guidance', 'Fragmented documentation'],
        ['Support', 'Direct responsive help', 'Slow ticket queues'],
      ];

  const citationsHtml = blueprint.citations
    .filter((c) => /^https?:\/\//i.test(c.url))
    .map(
      (c) =>
        `<li><a href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.label)}</a> — ${escapeHtml(c.note)}</li>`
    )
    .join('\n            ');

  const faqsHtml = blueprint.faqs
    .map(
      (faq, idx) => `
          <details class="faq-item"${idx === 0 ? ' open' : ''}>
            <summary><h3>${escapeHtml(faq.question)}</h3></summary>
            <p class="faq-answer">${escapeHtml(faq.answer)}</p>
          </details>`
    )
    .join('\n');

  const socialFooterLinks = brand.sameAsUrls
    .slice(0, 5)
    .map((u) => {
      let hostLabel = u;
      try {
        hostLabel = new URL(u).hostname.replace(/^www\./, '');
      } catch {
        // ignore
      }
      return `<li><a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer">${escapeHtml(hostLabel)}</a></li>`;
    })
    .join('\n            ');

  const resolveCtaHref = (raw: string): string => {
    if (!raw || raw.startsWith('#') || raw.startsWith('mailto:') || raw.startsWith('tel:') || /^https?:\/\//i.test(raw)) {
      return raw || '#faq';
    }
    const matched = navPages.find((n) => n.path === raw || n.path === raw.replace(/\/$/, ''));
    return matched ? resolveHrefFromFile(blueprint.filePath, matched.filePath) : '#answer-summary';
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(safeTitle)}</title>
  <meta name="description" content="${escapeHtml(safeDesc)}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${escapeHtml(brand.brandName)}" />
  <meta property="og:title" content="${escapeHtml(safeTitle)}" />
  <meta property="og:description" content="${escapeHtml(safeDesc)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(ogImageUrl)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(safeTitle)}" />
  <meta name="twitter:description" content="${escapeHtml(safeDesc)}" />
  <meta property="article:modified_time" content="${escapeHtml(updatedDateIso)}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="${escapeHtml(fontsUrl)}" />
  <link rel="stylesheet" href="${escapeHtml(cssHref)}" />
  <script type="application/ld+json">
${JSON.stringify(jsonLdGraph, null, 2)}
  </script>
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to main content</a>

  <header class="site-header">
    <div class="container header-inner">
      <a class="brand-mark" href="${escapeHtml(homeHref)}">
        ${logoHtml}
        <span>${escapeHtml(brand.brandName)}</span>
      </a>
      <nav class="primary-nav" aria-label="Primary navigation">
        ${navHtml}
      </nav>
    </div>
  </header>

  <main id="main-content">
    <article>
      <section class="hero">
        <div class="container">
          ${breadcrumbsHtml}
          <div class="hero-grid">
            <div>
              <span class="eyebrow">${escapeHtml(blueprint.heroEyebrow)}</span>
              <h1>${escapeHtml(blueprint.h1)}</h1>
              <div class="hero-subtitle">${escapeHtml(blueprint.heroSubtitle)}</div>
              <div class="cta-row">
                <a class="btn btn-primary" href="${escapeHtml(resolveCtaHref(blueprint.primaryCtaHref))}">${escapeHtml(blueprint.primaryCtaLabel)}</a>
                <a class="btn btn-secondary" href="${escapeHtml(resolveCtaHref(blueprint.secondaryCtaHref))}">${escapeHtml(blueprint.secondaryCtaLabel)}</a>
              </div>
              <div class="freshness-bar">
                <span>Published by <strong>${escapeHtml(brand.brandName)}</strong></span>
                <span>Last updated <time datetime="${escapeHtml(dateOnly)}">${escapeHtml(dateOnly)}</time></span>
              </div>
            </div>
            ${
              heroImgSrc
                ? `<div class="hero-media">
              <img src="${escapeHtml(heroImgSrc)}" alt="${escapeHtml(blueprint.heroImageAlt || `${brand.brandName} visual overview`)}" width="960" height="600" loading="eager" />
            </div>`
                : ''
            }
          </div>
        </div>
      </section>

      <div class="container">
        <section id="answer-summary" class="answer-first-card" aria-labelledby="answer-heading">
          <span class="answer-badge">Direct Answer</span>
          <h2 id="answer-heading">${escapeHtml(blueprint.answerFirstHeading)}</h2>
          <p class="answer-first-copy">${escapeHtml(safeAnswerFirst)}</p>
          <ul class="takeaway-list">
            ${blueprint.keyTakeaways.map((item) => `<li>${escapeHtml(item)}</li>`).join('\n            ')}
          </ul>
        </section>

        <section aria-label="Key facts and metrics">
          <div class="metrics-grid">
            ${metricsHtml}
          </div>
        </section>

        <section class="content-section" aria-label="Detailed guide">
          <div class="section-card-grid">
            ${sectionsHtml}
          </div>
        </section>

        <section id="comparison" class="content-section" aria-labelledby="comparison-heading">
          <h2 id="comparison-heading">${escapeHtml(blueprint.comparisonTable.heading)}</h2>
          <div class="table-wrap">
            <table>
              <caption>${escapeHtml(blueprint.comparisonTable.caption)}</caption>
              <thead>
                <tr>
                  ${tableCols.map((c) => `<th scope="col">${escapeHtml(c)}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${tableRows
                  .map(
                    (row) =>
                      `<tr>${tableCols.map((_, i) => `<td>${escapeHtml(row[i] || '—')}</td>`).join('')}</tr>`
                  )
                  .join('\n                ')}
              </tbody>
            </table>
          </div>
        </section>

        <section class="content-section" aria-labelledby="proof-heading">
          <h2 id="proof-heading">What do customers and trusted sources say about ${escapeHtml(brand.brandName)}?</h2>
          <blockquote class="quote-block">
            <p>“${escapeHtml(blueprint.quote.text.replace(/^["“]|["”]$/g, ''))}”</p>
            <footer>— ${escapeHtml(blueprint.quote.author)}${blueprint.quote.role ? `, ${escapeHtml(blueprint.quote.role)}` : ''}</footer>
          </blockquote>
          ${
            citationsHtml
              ? `<h3>References &amp; Supporting Resources</h3>
          <ul class="citations-list">
            ${citationsHtml}
          </ul>`
              : ''
          }
        </section>

        <section id="faq" class="content-section" aria-labelledby="faq-heading">
          <h2 id="faq-heading">Frequently asked questions about ${escapeHtml(brand.brandName)}</h2>
          <div class="faq-list">
            ${faqsHtml}
          </div>
        </section>
      </div>
    </article>
  </main>

  <footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div>
          <strong>${escapeHtml(brand.brandName)}</strong>
          <p>${escapeHtml(brand.summary)}</p>
          ${brand.contactEmail ? `<p>Email: <a href="mailto:${escapeHtml(brand.contactEmail)}">${escapeHtml(brand.contactEmail)}</a></p>` : ''}
          ${brand.contactPhone ? `<p>Phone: <a href="tel:${escapeHtml(brand.contactPhone)}">${escapeHtml(brand.contactPhone)}</a></p>` : ''}
        </div>
        <div>
          <strong>Pages</strong>
          <ul class="footer-links">
            ${navPages
              .map(
                (item) =>
                  `<li><a href="${escapeHtml(resolveHrefFromFile(blueprint.filePath, item.filePath))}">${escapeHtml(item.label)}</a></li>`
              )
              .join('\n            ')}
          </ul>
        </div>
        <div>
          <strong>Machine-Readable &amp; Profiles</strong>
          <ul class="footer-links">
            <li><a href="${escapeHtml(llmsHref)}">llms.txt (AI Index)</a></li>
            <li><a href="${escapeHtml(sitemapHref)}">sitemap.xml</a></li>
            <li><a href="${escapeHtml(robotsHref)}">robots.txt</a></li>
            ${socialFooterLinks}
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© ${new Date().getFullYear()} ${escapeHtml(brand.brandName)} (${escapeHtml(domain)})</span>
        <span>Updated <time datetime="${escapeHtml(dateOnly)}">${escapeHtml(dateOnly)}</time></span>
      </div>
    </div>
  </footer>
</body>
</html>
`;
}

export function generateRobotsTxt(origin: string, domain: string, allowTrainingBots: boolean): string {
  const cleanOrigin = origin.replace(/\/$/, '');
  return [
    `# AI-Search & SEO Ready robots.txt for ${domain}`,
    'User-agent: *',
    'Allow: /',
    '',
    '# Search & Live AI Citation Crawlers (Always Allowed)',
    'User-agent: Googlebot',
    'Allow: /',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    'User-agent: ChatGPT-User',
    'Allow: /',
    'User-agent: PerplexityBot',
    'Allow: /',
    'User-agent: ClaudeBot',
    'Allow: /',
    '',
    '# AI Model Training Crawlers',
    'User-agent: GPTBot',
    allowTrainingBots ? 'Allow: /' : 'Disallow: /',
    'User-agent: Google-Extended',
    allowTrainingBots ? 'Allow: /' : 'Disallow: /',
    'User-agent: Applebot-Extended',
    allowTrainingBots ? 'Allow: /' : 'Disallow: /',
    '',
    `Sitemap: ${cleanOrigin}/sitemap.xml`,
    '',
  ].join('\n');
}

export function generateSitemapXml(origin: string, pages: { path: string }[], updatedDateIso: string): string {
  const dateOnly = updatedDateIso.slice(0, 10);
  const entries = pages.map((p, idx) => {
    const loc = canonicalUrlForPath(origin, p.path);
    const priority = idx === 0 ? '1.0' : '0.8';
    return `  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <lastmod>${dateOnly}</lastmod>\n    <priority>${priority}</priority>\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

export function generateLlmsTxt(params: {
  origin: string;
  brand: BrandProfile;
  blueprints: UpgradedPageBlueprint[];
  updatedDateIso: string;
}): string {
  const { origin, brand, blueprints, updatedDateIso } = params;
  const cleanOrigin = origin.replace(/\/$/, '');
  const lines = [
    `# ${brand.brandName}`,
    '',
    `> ${brand.summary}`,
    '',
    '## Key Pages',
    ...blueprints.map((bp) => {
      const url = canonicalUrlForPath(cleanOrigin, bp.path);
      return `- [${bp.title.replace(/[\[\]]/g, '')}](${url}): ${bp.metaDescription}`;
    }),
    '',
    '## Brand & Entity Facts',
    `- Official Website: ${cleanOrigin}/`,
    `- Industry: ${brand.industry}`,
    `- Full Markdown Digest: ${cleanOrigin}/llms-full.txt`,
    `- Sitemap: ${cleanOrigin}/sitemap.xml`,
    ...(brand.contactEmail ? [`- Contact Email: ${brand.contactEmail}`] : []),
    ...(brand.contactPhone ? [`- Contact Phone: ${brand.contactPhone}`] : []),
    ...(brand.sameAsUrls.length > 0 ? [`- Verified Profiles: ${brand.sameAsUrls.join(', ')}`] : []),
    `- Last Updated: ${updatedDateIso.slice(0, 10)}`,
    '',
  ];
  return lines.join('\n');
}

export function generateLlmsFullTxt(params: {
  origin: string;
  brand: BrandProfile;
  blueprints: UpgradedPageBlueprint[];
  updatedDateIso: string;
}): string {
  const { origin, brand, blueprints, updatedDateIso } = params;
  const cleanOrigin = origin.replace(/\/$/, '');
  const chunks: string[] = [
    `# ${brand.brandName} — Complete Machine-Readable Site Digest`,
    '',
    `> ${brand.summary}`,
    '',
    `Website: ${cleanOrigin}/`,
    `Industry: ${brand.industry}`,
    `Last Updated: ${updatedDateIso.slice(0, 10)}`,
    '',
  ];

  for (const bp of blueprints) {
    chunks.push('---', '');
    chunks.push(`## ${bp.h1} (${canonicalUrlForPath(cleanOrigin, bp.path)})`, '');
    chunks.push(`### ${bp.answerFirstHeading}`, '', bp.answerFirstParagraph, '');
    if (bp.keyTakeaways.length > 0) {
      chunks.push(...bp.keyTakeaways.map((t) => `- ${t}`), '');
    }
    for (const sec of bp.sections) {
      chunks.push(`### ${sec.questionHeading}`, '', sec.introParagraph, '');
      chunks.push(...sec.bullets.map((b) => `- ${b}`), '');
    }
    if (bp.faqs.length > 0) {
      chunks.push('### Frequently Asked Questions', '');
      for (const f of bp.faqs) {
        chunks.push(`**${f.question}**`, f.answer, '');
      }
    }
  }

  return chunks.join('\n');
}
