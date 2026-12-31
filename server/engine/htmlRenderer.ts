import type { BrandProfile, UpgradedPageBlueprint } from '../../shared/types.js';
import { extractCleanHttpUrl, formatPhoneDisplay, trimToCompleteSentence } from './brandExtractor.js';
import { LEGAL_PATH_RE } from './crawler.js';
import { buildGoogleFontsLink } from './designSystem.js';

function formatSocialLinkLabel(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    const handle = u.pathname.replace(/^\/+|\/+$/g, '').split('/').pop() || '';
    if (host.includes('instagram.com')) return handle ? `Instagram (@${handle})` : 'Instagram';
    if (host.includes('linkedin.com')) return 'LinkedIn';
    if (host.includes('facebook.com')) return 'Facebook';
    if (host === 'x.com' || host.includes('twitter.com')) return handle ? `X (@${handle})` : 'X (Twitter)';
    if (host.includes('youtube.com')) return 'YouTube';
    if (host.includes('tiktok.com')) return handle ? `TikTok (${handle})` : 'TikTok';
    if (host.includes('github.com')) return 'GitHub';
    if (host.includes('trustpilot.com')) return 'Trustpilot Reviews';
    if (host.includes('yelp.com')) return 'Yelp Reviews';
    if (host.includes('g.page') || host.includes('google.com')) return 'Google Business Profile';
    return host;
  } catch {
    return rawUrl;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRichBulletHtml(bullet: string): string {
  const colonIdx = bullet.indexOf(':');
  if (colonIdx >= 3 && colonIdx <= 42 && !/^https?:/i.test(bullet)) {
    const lead = bullet.slice(0, colonIdx).trim();
    const rest = bullet.slice(colonIdx + 1).trim();
    if (lead && rest) {
      return `<strong>${escapeHtml(lead)}:</strong> ${escapeHtml(rest)}`;
    }
  }
  return escapeHtml(bullet);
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
  if (!t) t = `${brandName} — Official Services & Guide`;
  if (t.length < 28) {
    t = `${t} | ${brandName}`;
  }
  if (t.length < 28) {
    t = `${t} — Local Specialist`;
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
    d = `${d} ${extra} Explore transparent details, services, and answers from ${brandName}.`.replace(/\s+/g, ' ').trim();
  }
  if (d.length > 158) {
    d = trimToCompleteSentence(d, 158);
  }
  return d;
}

export function clampAnswerFirstParagraph(rawText: string, brandName: string, summary: string): string {
  let cleaned = rawText
    .replace(/^(welcome to|in today'?s|have you ever wondered|cookie|we use cookies)[^.]*\.\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  let words = cleaned.split(/\s+/).filter(Boolean);

  if (words.length < 26) {
    cleaned = `${cleaned} ${summary} ${brandName} focuses on fast response, clear pricing, and dependable local service.`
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

function isPlaceholderLike(text: string): boolean {
  return /\[Insert\s+/i.test(text);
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

  const cleanSameAs = Array.from(
    new Set(
      brand.sameAsUrls
        .map((u) => extractCleanHttpUrl(u))
        .filter((u): u is string => Boolean(u))
    )
  );
  const sameAs =
    cleanSameAs.length > 0
      ? cleanSameAs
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
      cssSelector: ['.overview-band', 'h1'],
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

  // Keep top header nav super clean: max 5 primary links, zero privacy/terms clutter
  const headerNavPages = navPages.filter((n) => !LEGAL_PATH_RE.test(n.path)).slice(0, 5);

  const desktopNavHtml = headerNavPages
    .map((item) => {
      const href = resolveHrefFromFile(blueprint.filePath, item.filePath);
      const isCurrent = item.path === blueprint.path;
      return `<a href="${escapeHtml(href)}"${isCurrent ? ' aria-current="page"' : ''}>${escapeHtml(item.label)}</a>`;
    })
    .join('\n          ');

  const mobileNavHtml = navPages
    .filter((n) => !LEGAL_PATH_RE.test(n.path))
    .map((item) => {
      const href = resolveHrefFromFile(blueprint.filePath, item.filePath);
      const isCurrent = item.path === blueprint.path;
      return `<a href="${escapeHtml(href)}"${isCurrent ? ' aria-current="page"' : ''}>${escapeHtml(item.label)}</a>`;
    })
    .join('\n            ');

  const homeHref = resolveHrefFromFile(blueprint.filePath, 'index.html');
  const llmsHref = `${prefix}llms.txt`;
  const sitemapHref = `${prefix}sitemap.xml`;
  const robotsHref = `${prefix}robots.txt`;
  const cssHref = `${prefix}assets/styles.css`;

  const initials =
    brand.brandName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'C';

  const logoHtml = logoAssetLocalPath
    ? `<img src="${escapeHtml(`${prefix}${logoAssetLocalPath}`)}" alt="${escapeHtml(`${brand.brandName} logo`)}" width="120" height="34" loading="eager" />`
    : `<span class="brand-badge-icon" aria-hidden="true">${escapeHtml(initials)}</span>`;

  const formattedPhone = brand.contactPhone ? formatPhoneDisplay(brand.contactPhone) : '';
  const phoneDial = brand.contactPhone ? brand.contactPhone.replace(/[^+\d]/g, '') : '';

  const headerCtaHref = phoneDial
    ? `tel:${phoneDial}`
    : brand.contactEmail
      ? `mailto:${brand.contactEmail}`
      : '#faq';
  const headerCtaLabel = formattedPhone
    ? `Call ${formattedPhone}`
    : brand.contactEmail
      ? 'Get a Quote'
      : 'Common Questions';

  const heroImgSrc = heroAssetLocalPath ? `${prefix}${heroAssetLocalPath}` : null;

  const breadcrumbsHtml =
    blueprint.path !== '/'
      ? `<nav class="breadcrumbs" aria-label="Breadcrumb">
          <a href="${escapeHtml(homeHref)}">Home</a>
          <span aria-hidden="true">/</span>
          <span aria-current="page">${escapeHtml(blueprint.navLabel)}</span>
        </nav>`
      : '';

  const resolveCtaHref = (raw: string): string => {
    if (!raw || raw.startsWith('#') || raw.startsWith('mailto:') || raw.startsWith('tel:') || /^https?:\/\//i.test(raw)) {
      return raw || '#overview';
    }
    const matched = navPages.find((n) => n.path === raw || n.path === raw.replace(/\/$/, ''));
    return matched ? resolveHrefFromFile(blueprint.filePath, matched.filePath) : '#overview';
  };

  // Hero right column: verified real photo (homepage) OR sleek direct-help & core services card (subpages / photo-less sites)
  const quickServices = navPages.filter((n) => n.path !== '/' && n.path !== blueprint.path && !LEGAL_PATH_RE.test(n.path)).slice(0, 4);
  const heroRightHtml = heroImgSrc
    ? `<figure class="hero-media" style="margin:0">
              <img src="${escapeHtml(heroImgSrc)}" alt="${escapeHtml(blueprint.heroImageAlt || `${brand.brandName} service overview`)}" width="960" height="720" loading="eager" />
              ${blueprint.heroImageAlt ? `<figcaption class="hero-media-caption">${escapeHtml(blueprint.heroImageAlt)}</figcaption>` : ''}
            </figure>`
    : `<div class="hero-summary-panel">
              <div class="hero-summary-title">${quickServices.length >= 2 ? (blueprint.path === '/' ? 'Core Services' : 'Other Services We Cover') : `Why Choose ${escapeHtml(brand.brandName)}`}</div>
              <ul class="hero-summary-list">
                ${
                  quickServices.length >= 2
                    ? quickServices
                        .map(
                          (item) =>
                            `<li><a class="hero-service-link" href="${escapeHtml(resolveHrefFromFile(blueprint.filePath, item.filePath))}"><span>${escapeHtml(item.label)}</span><span aria-hidden="true">→</span></a></li>`
                        )
                        .join('\n                ')
                    : blueprint.keyTakeaways
                        .slice(0, 3)
                        .map(
                          (t) =>
                            `<li><span class="trust-check" aria-hidden="true">✓</span><span>${escapeHtml(t)}</span></li>`
                        )
                        .join('\n                ')
                }
              </ul>
              ${
                formattedPhone || brand.contactEmail
                  ? `<div class="hero-contact-box">
                ${formattedPhone ? `<a href="tel:${escapeHtml(phoneDial)}">Direct Line: ${escapeHtml(formattedPhone)}</a>` : ''}
                ${brand.contactEmail ? `<a href="mailto:${escapeHtml(brand.contactEmail)}">${escapeHtml(brand.contactEmail)}</a>` : ''}
              </div>`
                  : ''
              }
            </div>`;

  // Filter out raw ugly [Insert ...] cards from the visual proof metrics strip
  const cleanMetrics = blueprint.proofMetrics.filter(
    (m) => m.value && !isPlaceholderLike(m.value) && !/mobile & ai-search ready/i.test(m.label)
  );

  const metricsHtml =
    cleanMetrics.length > 0
      ? `<section aria-label="Key highlights">
          <div class="metrics-grid">
            ${cleanMetrics
              .map(
                (m) => `
            <div class="metric-card">
              <div class="metric-value">${escapeHtml(m.value)}</div>
              <div class="metric-label">${escapeHtml(m.label)}</div>
              ${m.context && !isPlaceholderLike(m.context) ? `<div class="metric-context">${escapeHtml(m.context)}</div>` : ''}
            </div>`
              )
              .join('\n')}
          </div>
        </section>`
      : '';

  const sectionsHtml = blueprint.sections
    .map(
      (sec, idx) => `
          <div class="info-card">
            <span class="info-card-step" aria-hidden="true">0${idx + 1}</span>
            <h2>${escapeHtml(sec.questionHeading)}</h2>
            ${sec.introParagraph ? `<p>${escapeHtml(sec.introParagraph)}</p>` : ''}
            <ul>
              ${sec.bullets.map((b) => `<li>${formatRichBulletHtml(b)}</li>`).join('\n              ')}
            </ul>
            ${sec.calloutStat && !isPlaceholderLike(sec.calloutStat) ? `<div class="stat-callout">${escapeHtml(sec.calloutStat)}</div>` : ''}
          </div>`
    )
    .join('\n');

  // Avoid echoing identical 2-word hero trust chips in the At a Glance Key Takeaways box right underneath
  const allShortHeroPills = blueprint.keyTakeaways.every((k) => k.length <= 34);
  const overviewTakeaways =
    allShortHeroPills && blueprint.sections.length > 0
      ? blueprint.sections
          .flatMap((s) => s.bullets.slice(0, 2))
          .map((b) => trimToCompleteSentence(b, 160))
          .filter(Boolean)
          .slice(0, 3)
      : blueprint.keyTakeaways;
  const resolvedOverviewTakeaways = overviewTakeaways.length >= 2 ? overviewTakeaways : blueprint.keyTakeaways;

  const tableCols =
    blueprint.comparisonTable.columns.length >= 2
      ? blueprint.comparisonTable.columns
      : ['Feature', brand.brandName, 'What to Expect'];
  const tableRows =
    blueprint.comparisonTable.rows.length > 0
      ? blueprint.comparisonTable.rows
      : [
          ['Response & Clarity', 'Direct communication and clear scope', 'Transparent timelines'],
          ['Quality Assurance', 'Verified workmanship & support', 'Dependable follow-through'],
        ];

  const validQuote =
    blueprint.quote?.text &&
    !isPlaceholderLike(blueprint.quote.text) &&
    !isPlaceholderLike(blueprint.quote.author);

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
            <summary><h3 class="faq-q">${escapeHtml(faq.question)}</h3></summary>
            <p class="faq-answer">${escapeHtml(faq.answer)}</p>
          </details>`
    )
    .join('\n');

  const socialFooterLinks = cleanSameAs
    .slice(0, 5)
    .map(
      (u) =>
        `<li><a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer">${escapeHtml(formatSocialLinkLabel(u))}</a></li>`
    )
    .join('\n            ');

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
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230f172a'/%3E%3Ccircle cx='22' cy='10' r='5' fill='%23f59e0b'/%3E%3C/svg%3E" />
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

      <nav class="desktop-nav" aria-label="Primary navigation">
        ${desktopNavHtml}
      </nav>

      <a class="header-cta" href="${escapeHtml(headerCtaHref)}">${escapeHtml(headerCtaLabel)}</a>

      <details class="mobile-menu">
        <summary aria-label="Toggle navigation menu">Menu ☰</summary>
        <nav class="mobile-menu-panel" aria-label="Mobile navigation">
          ${mobileNavHtml}
          <a class="mobile-cta" href="${escapeHtml(headerCtaHref)}">${escapeHtml(headerCtaLabel)}</a>
        </nav>
      </details>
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
              <div class="hero-trust-strip">
                ${blueprint.keyTakeaways
                  .slice(0, 3)
                  .map(
                    (t) =>
                      `<span class="hero-trust-item"><span class="trust-check" aria-hidden="true">✓</span> ${escapeHtml(t.length > 56 ? t.slice(0, 56).replace(/\s+\S*$/, '') : t)}</span>`
                  )
                  .join('\n                ')}
              </div>
            </div>
            ${heroRightHtml}
          </div>
        </div>
      </section>

      <div class="container">
        <section id="overview" class="overview-band" aria-labelledby="overview-heading">
          <div>
            <span class="section-kicker">At a Glance</span>
            <h2 id="overview-heading">${escapeHtml(blueprint.answerFirstHeading)}</h2>
            <p class="answer-first-copy">${escapeHtml(safeAnswerFirst)}</p>
          </div>
          <div class="overview-highlights">
            <div class="overview-highlights-title">What to Expect</div>
            <ul class="takeaway-list">
              ${resolvedOverviewTakeaways.map((item) => `<li>${formatRichBulletHtml(item)}</li>`).join('\n              ')}
            </ul>
          </div>
        </section>

        ${metricsHtml}

        <section id="services" class="content-section" aria-label="Services and process">
          <div class="section-card-grid">
            ${sectionsHtml}
          </div>
        </section>

        <section id="comparison" class="content-section" aria-labelledby="comparison-heading">
          <span class="section-kicker">Side-by-Side Overview</span>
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
                      `<tr>${tableCols.map((col, i) => `<td data-label="${escapeHtml(col)}">${escapeHtml(row[i] || '—')}</td>`).join('')}</tr>`
                  )
                  .join('\n                ')}
              </tbody>
            </table>
          </div>
        </section>

        ${
          validQuote || citationsHtml
            ? `<section class="content-section" aria-labelledby="trust-heading">
          <span class="section-kicker">Trust &amp; Standards</span>
          <h2 id="trust-heading">${validQuote ? `What customers say about ${escapeHtml(brand.brandName)}` : `Quality standards &amp; helpful resources`}</h2>
          ${
            validQuote
              ? `<blockquote class="quote-block">
            <p>“${escapeHtml(blueprint.quote.text.replace(/^["“]|["”]$/g, ''))}”</p>
            <footer>— ${escapeHtml(blueprint.quote.author)}${blueprint.quote.role ? `, ${escapeHtml(blueprint.quote.role)}` : ''}</footer>
          </blockquote>`
              : ''
          }
          ${
            citationsHtml
              ? `<div class="citations-box">
            <h3>Standards &amp; Official Resources</h3>
            <ul class="citations-list">
              ${citationsHtml}
            </ul>
          </div>`
              : ''
          }
        </section>`
            : ''
        }

        <section id="faq" class="content-section" aria-labelledby="faq-heading">
          <span class="section-kicker">Common Questions</span>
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
          ${formattedPhone ? `<p>Phone: <a href="tel:${escapeHtml(phoneDial)}">${escapeHtml(formattedPhone)}</a></p>` : ''}
          ${brand.contactEmail ? `<p>Email: <a href="mailto:${escapeHtml(brand.contactEmail)}">${escapeHtml(brand.contactEmail)}</a></p>` : ''}
        </div>
        <div>
          <strong>Navigation</strong>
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
          <strong>Connect</strong>
          <ul class="footer-links">
            ${socialFooterLinks || `<li><a href="${escapeHtml(homeHref)}">${escapeHtml(domain)}</a></li>`}
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© ${new Date().getFullYear()} ${escapeHtml(brand.brandName)} · Updated <time datetime="${escapeHtml(dateOnly)}">${escapeHtml(dateOnly)}</time></span>
        <div class="footer-utility-links">
          <a href="${escapeHtml(sitemapHref)}">Sitemap</a>
          <a href="${escapeHtml(llmsHref)}">AI Index (llms.txt)</a>
          <a href="${escapeHtml(robotsHref)}">Robots</a>
        </div>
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
