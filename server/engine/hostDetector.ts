import type { HostPlatform } from '../../shared/types.js';

export function detectHostPlatform(html: string, headers: Record<string, string>, hostname = ''): HostPlatform {
  const lowerHeaders = Object.entries(headers)
    .map(([k, v]) => `${k.toLowerCase()}:${v.toLowerCase()}`)
    .join('\n');
  const lowerHtml = html.slice(0, 60_000).toLowerCase();
  const lowerHost = hostname.toLowerCase();

  if (lowerHeaders.includes('x-nf-request-id') || lowerHeaders.includes('server:netlify') || lowerHost.endsWith('.netlify.app')) {
    return 'netlify';
  }
  if (lowerHeaders.includes('x-vercel-id') || lowerHeaders.includes('server:vercel') || lowerHost.endsWith('.vercel.app')) {
    return 'vercel';
  }
  if (lowerHeaders.includes('cf-pages') || lowerHost.endsWith('.pages.dev')) {
    return 'cloudflare';
  }
  if (lowerHost.endsWith('.github.io') || lowerHeaders.includes('server:github.com')) {
    return 'github_pages';
  }
  if (lowerHtml.includes('wp-content/') || lowerHtml.includes('wp-includes/') || lowerHtml.includes('name="generator" content="wordpress')) {
    return 'wordpress';
  }
  if (lowerHeaders.includes('x-shopify') || lowerHtml.includes('cdn.shopify.com') || lowerHtml.includes('shopify.theme')) {
    return 'shopify';
  }
  if (lowerHeaders.includes('x-wix-request-id') || lowerHtml.includes('wixstatic.com') || lowerHtml.includes('wix.com')) {
    return 'wix';
  }
  if (lowerHtml.includes('static1.squarespace.com') || lowerHtml.includes('squarespace-cdn')) {
    return 'squarespace';
  }
  if (lowerHtml.includes('webflow.com') || lowerHtml.includes('data-wf-site') || lowerHtml.includes('website-files.com')) {
    return 'webflow';
  }
  if (lowerHtml.includes('framerusercontent.com') || lowerHtml.includes('name="generator" content="framer')) {
    return 'framer';
  }
  if (lowerHtml.includes('godaddy') || lowerHtml.includes('wsimg.com')) {
    return 'godaddy';
  }
  if (lowerHeaders.includes('cf-ray') || lowerHeaders.includes('server:cloudflare')) {
    return 'cloudflare';
  }
  return 'unsure';
}
