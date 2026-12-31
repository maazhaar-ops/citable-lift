import type { HostPlatform } from './types.js';

export interface DeployPlatformGuide {
  id: HostPlatform;
  name: string;
  headline: string;
  estimatedMinutes: number;
  steps: string[];
  dashboardUrl: string;
  dashboardLabel: string;
}

export const DEPLOY_PLATFORM_GUIDES: Record<HostPlatform, DeployPlatformGuide> = {
  netlify: {
    id: 'netlify',
    name: 'Netlify',
    headline: 'Drag-and-drop the unzipped folder directly into Netlify Deploys',
    estimatedMinutes: 3,
    steps: [
      'Unzip the downloaded Citable Lift package on your computer.',
      'Open your site in the Netlify Dashboard and click the Deploys tab.',
      'Drag the unzipped folder onto the manual deploy dropzone (or commit its files to your connected Git repo).',
      'Verify your root files (/robots.txt, /sitemap.xml, /llms.txt) load cleanly over HTTPS.',
    ],
    dashboardUrl: 'https://app.netlify.com/',
    dashboardLabel: 'Open Netlify Dashboard',
  },
  vercel: {
    id: 'vercel',
    name: 'Vercel',
    headline: 'Deploy the static output directly via Vercel CLI or connected Git repository',
    estimatedMinutes: 4,
    steps: [
      'Unzip the downloaded Citable Lift bundle into your project folder.',
      'Run `npx vercel --prod` inside the unzipped folder, or push the files to your Vercel-connected Git branch.',
      'Confirm your custom domain points to the new production deployment.',
      'Verify /robots.txt, /sitemap.xml, and /llms.txt resolve at the root.',
    ],
    dashboardUrl: 'https://vercel.com/dashboard',
    dashboardLabel: 'Open Vercel Dashboard',
  },
  cloudflare: {
    id: 'cloudflare',
    name: 'Cloudflare Pages',
    headline: 'Upload the unzipped folder directly in Cloudflare Pages Direct Upload',
    estimatedMinutes: 3,
    steps: [
      'Unzip the downloaded Citable Lift bundle.',
      'Open Cloudflare Dashboard -> Workers & Pages -> your Pages project -> Create deployment.',
      'Upload the unzipped folder (index.html, subpage folders, assets/, robots.txt, sitemap.xml, llms.txt).',
      'Check that Cloudflare Bot Fight Mode is not blocking OAI-SearchBot, PerplexityBot, or ClaudeBot.',
    ],
    dashboardUrl: 'https://dash.cloudflare.com/',
    dashboardLabel: 'Open Cloudflare Dashboard',
  },
  github_pages: {
    id: 'github_pages',
    name: 'GitHub Pages',
    headline: 'Commit the unzipped files to your repository root or docs/ folder',
    estimatedMinutes: 4,
    steps: [
      'Unzip the downloaded package and replace the static files in your GitHub Pages branch.',
      'Keep your CNAME file intact if you use a custom domain.',
      'Commit and push; GitHub Pages will publish automatically within 1–2 minutes.',
      'Verify HTTPS is enforced in Repository Settings -> Pages.',
    ],
    dashboardUrl: 'https://github.com/',
    dashboardLabel: 'Open GitHub',
  },
  wordpress: {
    id: 'wordpress',
    name: 'WordPress',
    headline: 'Host the static rebuild on fast static hosting or migrate copy, schema & root files',
    estimatedMinutes: 10,
    steps: [
      'Fastest option: deploy the entire unzipped folder to Cloudflare Pages or Netlify (free) and point your domain DNS there for instant Core Web Vitals.',
      'Or stay on WordPress: upload robots.txt, sitemap.xml, llms.txt, and llms-full.txt to your site root (public_html via cPanel/SFTP).',
      'Paste each page’s upgraded Answer-First block, FAQ section, and JSON-LD <script> block into your page editor / Yoast or Rank Math.',
    ],
    dashboardUrl: 'https://wordpress.com/',
    dashboardLabel: 'WordPress Admin',
  },
  wix: {
    id: 'wix',
    name: 'Wix',
    headline: 'Move to clean static hosting for maximum speed, or copy upgraded sections into Wix',
    estimatedMinutes: 10,
    steps: [
      'Best performance: upload the unzipped folder to Netlify or Cloudflare Pages and connect your domain.',
      'If staying on Wix: update SEO Title, Meta Description, and Structured Data Markup in Wix SEO Settings using the upgraded HTML <head> values.',
      'Add the upgraded Answer-First block, comparison table, and FAQ Q&As directly on each page.',
    ],
    dashboardUrl: 'https://manage.wix.com/dashboard',
    dashboardLabel: 'Open Wix Dashboard',
  },
  squarespace: {
    id: 'squarespace',
    name: 'Squarespace',
    headline: 'Publish statically on Netlify/Cloudflare Pages or apply upgraded blocks in Squarespace',
    estimatedMinutes: 10,
    steps: [
      'Best performance: deploy the unzipped static bundle to Netlify or Cloudflare Pages and update your domain DNS.',
      'If staying on Squarespace: paste each page’s JSON-LD <script> block into Page Settings -> Advanced -> Page Header Code Injection.',
      'Update page titles, meta descriptions, Answer-First opening copy, and FAQ blocks from the exported HTML files.',
    ],
    dashboardUrl: 'https://account.squarespace.com/',
    dashboardLabel: 'Open Squarespace',
  },
  shopify: {
    id: 'shopify',
    name: 'Shopify',
    headline: 'Apply upgraded SEO/AEO/GEO sections & schema into your Shopify theme and pages',
    estimatedMinutes: 12,
    steps: [
      'For marketing landing pages, deploy the unzipped bundle directly on a static host or copy the upgraded HTML sections into your theme templates.',
      'Update Search Engine Listing title and meta description on each Shopify page.',
      'Add the JSON-LD script from index.html into theme.liquid and publish robots.txt.liquid allowing AI search crawlers.',
    ],
    dashboardUrl: 'https://admin.shopify.com/',
    dashboardLabel: 'Open Shopify Admin',
  },
  webflow: {
    id: 'webflow',
    name: 'Webflow',
    headline: 'Export to static hosting or paste upgraded schema, llms.txt & Answer-First blocks',
    estimatedMinutes: 8,
    steps: [
      'Fastest option: deploy the unzipped static bundle to Cloudflare Pages or Netlify.',
      'If staying on Webflow: upload llms.txt in Site Settings -> SEO -> LLMs.txt, update robots.txt, and paste page JSON-LD into Custom Code <head>.',
    ],
    dashboardUrl: 'https://webflow.com/dashboard',
    dashboardLabel: 'Open Webflow Dashboard',
  },
  framer: {
    id: 'framer',
    name: 'Framer',
    headline: 'Deploy the static bundle directly or mirror meta, schema, and Answer-First copy in Framer',
    estimatedMinutes: 8,
    steps: [
      'Fastest option: drag-and-drop the unzipped bundle onto Netlify or Cloudflare Pages.',
      'If staying on Framer: copy the optimized Title, Description, and JSON-LD script into each page’s Site Settings -> Custom Code.',
    ],
    dashboardUrl: 'https://framer.com/projects',
    dashboardLabel: 'Open Framer Projects',
  },
  godaddy: {
    id: 'godaddy',
    name: 'GoDaddy',
    headline: 'Upload via cPanel File Manager or point your GoDaddy domain to Cloudflare Pages / Netlify',
    estimatedMinutes: 6,
    steps: [
      'Unzip the downloaded Citable Lift bundle.',
      'Upload all files (preserving the assets/ and page folders) to public_html in cPanel, OR deploy to Netlify / Cloudflare Pages and point your GoDaddy DNS.',
      'Confirm HTTPS SSL certificate is active and check /robots.txt, /sitemap.xml, and /llms.txt.',
    ],
    dashboardUrl: 'https://dashboard.godaddy.com/',
    dashboardLabel: 'Open GoDaddy Dashboard',
  },
  custom: {
    id: 'custom',
    name: 'Static / Custom Hosting',
    headline: 'Upload the unzipped bundle directly to your web root (Nginx, Apache, S3, Netlify, or Cloudflare)',
    estimatedMinutes: 5,
    steps: [
      'Unzip the downloaded Citable Lift package.',
      'Sync all files (`index.html`, page subdirectories, `assets/`, `robots.txt`, `sitemap.xml`, `llms.txt`, `llms-full.txt`) to your web server root.',
      'Ensure clean URLs serve directory `index.html` files and HTTPS redirects are active.',
      'Submit your new /sitemap.xml in Google Search Console.',
    ],
    dashboardUrl: 'https://search.google.com/search-console',
    dashboardLabel: 'Open Google Search Console',
  },
  unsure: {
    id: 'unsure',
    name: 'Any Static Host (Netlify / Cloudflare Pages)',
    headline: 'Go live in under 3 minutes by dragging the unzipped folder into Netlify or Cloudflare Pages',
    estimatedMinutes: 4,
    steps: [
      'Unzip the downloaded Citable Lift package on your computer.',
      'Drop the unzipped folder into Netlify Drop (https://app.netlify.com/drop) or Cloudflare Pages Direct Upload.',
      'Connect your custom domain with automatic free HTTPS.',
      'Verify /robots.txt, /sitemap.xml, and /llms.txt load cleanly, then submit /sitemap.xml to Google Search Console.',
    ],
    dashboardUrl: 'https://app.netlify.com/drop',
    dashboardLabel: 'Open Netlify Drop',
  },
};

export function generateDeployReadme(params: {
  brandName: string;
  domain: string;
  origin: string;
  platform: HostPlatform;
  pagePaths: string[];
  beforeOverall: number;
  afterOverall: number;
}): string {
  const guide = DEPLOY_PLATFORM_GUIDES[params.platform] || DEPLOY_PLATFORM_GUIDES.unsure;
  return [
    `# ${params.brandName} — Upgraded Website Deployment Guide`,
    '',
    `Generated by **Citable Lift** for \`${params.domain}\`.`,
    `- Verified Search Readiness Score Lift: **${params.beforeOverall}/100 -> ${params.afterOverall}/100**`,
    `- Detected Platform: **${guide.name}**`,
    '',
    '## Included Files',
    ...params.pagePaths.map((p) => `- \`${p}\``),
    '- `assets/styles.css` — Responsive, accessible, lightweight stylesheet with your brand tokens',
    '- `assets/images/*` — Bundled local images & clean SVG fallbacks',
    '- `robots.txt` — AI search crawler access + sitemap declaration',
    '- `sitemap.xml` — XML sitemap with `<lastmod>` timestamps for every page',
    '- `llms.txt` — Structured AI discovery index',
    '- `llms-full.txt` — Full machine-readable knowledge digest for LLMs',
    '',
    `## How to Deploy (${guide.name} — ~${guide.estimatedMinutes} min)`,
    ...guide.steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    '## Post-Launch Verification Checklist',
    `- [ ] Confirm \`${params.origin}/robots.txt\` returns 200 OK`,
    `- [ ] Confirm \`${params.origin}/sitemap.xml\` returns 200 OK and submit it in Google Search Console`,
    `- [ ] Confirm \`${params.origin}/llms.txt\` and \`${params.origin}/llms-full.txt\` return 200 OK`,
    `- [ ] Test your homepage in Google Rich Results Test: https://search.google.com/test/rich-results?url=${encodeURIComponent(params.origin)}`,
    '- [ ] Replace any remaining `[Insert ...]` placeholder metrics or quotes with your real business figures',
    '',
  ].join('\n');
}
