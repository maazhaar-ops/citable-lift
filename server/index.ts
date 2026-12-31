import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { z } from 'zod';
import type {
  BrandProfile,
  DesignPreset,
  DiscoveredPage,
  ProjectAsset,
  ProjectFile,
  ProjectSnapshot,
  SseProgressEvent,
  UpgradeProject,
} from '../shared/types.js';
import { auditInMemoryStaticSite } from './engine/auditScorer.js';
import {
  createBrandFallbackSvg,
  extractBrandAndAssets,
  extractCleanHttpUrl,
} from './engine/brandExtractor.js';
import {
  crawlWebsiteForUpgrade,
  pathToSlug,
  sanitizeSnapshotHtml,
  scoreCandidatePath,
} from './engine/crawler.js';
import { detectHostPlatform } from './engine/hostDetector.js';
import {
  applyPlaceholderReplacements,
  countPlaceholders,
  extractPlaceholders,
  refineFileWithAi,
} from './engine/refiner.js';
import { runFullWebsiteUpgrade } from './engine/siteUpgrader.js';
import { normalizeSiteUrl } from './engine/ssrfGuard.js';
import { parseUploadedWebsite } from './engine/uploadParser.js';
import { buildDeployReadyZip, resolveAssetBytes } from './engine/zipPackager.js';
import { adminDb } from './lib/firebaseAdmin.js';
import { hasGeminiKey } from './lib/gemini.js';
import {
  type AuthedRequest,
  createRateLimiter,
  extractByok,
  requireAuth,
} from './middleware/auth.js';

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  })
);
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(extractByok);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
});

const ingestLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 25 });

function startSse(res: Response) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  return {
    sendProgress(event: SseProgressEvent) {
      res.write(`event: progress\ndata: ${JSON.stringify(event)}\n\n`);
    },
    sendComplete(payload: unknown) {
      res.write(`event: complete\ndata: ${JSON.stringify(payload)}\n\n`);
      res.end();
    },
    sendError(message: string) {
      res.write(`event: error\ndata: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    },
  };
}

async function loadOwnedProject(projectId: string, uid: string): Promise<UpgradeProject | null> {
  const snap = await adminDb.collection('upgradeProjects').doc(projectId).get();
  if (!snap.exists) return null;
  const data = snap.data() as Omit<UpgradeProject, 'id'>;
  if (data.ownerId !== uid) return null;
  return { id: snap.id, ...data };
}

async function loadOwnedCollection<T extends { ownerId: string; projectId: string }>(
  collectionName: 'projectSnapshots' | 'projectFiles' | 'projectAssets',
  projectId: string,
  uid: string
): Promise<(T & { id: string })[]> {
  const snap = await adminDb.collection(collectionName).where('projectId', '==', projectId).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as T) }))
    .filter((item) => item.ownerId === uid);
}

async function deleteDocsInBatches(refs: FirebaseFirestore.DocumentReference[]): Promise<void> {
  const chunkSize = 400;
  for (let i = 0; i < refs.length; i += chunkSize) {
    const batch = adminDb.batch();
    for (const ref of refs.slice(i, i + chunkSize)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

async function rescoreProjectFiles(project: UpgradeProject, files: ProjectFile[]): Promise<{
  afterAudit: NonNullable<UpgradeProject['afterAudit']>;
  placeholderCount: number;
}> {
  const origin = new URL(project.sourceUrl).origin;
  const htmlFiles = files.filter((f) => f.kind === 'html');
  const findContent = (p: string) => files.find((f) => f.filePath === p)?.content || null;

  const afterAudit = await auditInMemoryStaticSite({
    origin,
    domain: project.domain,
    htmlPages: htmlFiles.map((f) => ({
      url: f.pageUrl || `${origin}/${f.filePath === 'index.html' ? '' : f.filePath}`,
      html: f.content,
    })),
    robotsTxt: findContent('robots.txt'),
    sitemapXml: findContent('sitemap.xml'),
    llmsTxt: findContent('llms.txt'),
    llmsFullTxt: findContent('llms-full.txt'),
    runAiRubric: false,
  });

  // Preserve previous AI rubric summary if available so live deterministic re-scoring stays instant
  if (project.afterAudit?.aiRubricSummary?.available) {
    afterAudit.aiRubricSummary = project.afterAudit.aiRubricSummary;
    const ai = afterAudit.aiRubricSummary;
    const blend = (det: number, aiVal: number) => Math.max(0, Math.min(100, Math.round(det * 0.72 + aiVal * 0.28)));
    afterAudit.scores.seo = blend(afterAudit.scores.deterministicSeo, ai.semanticClarityScore);
    afterAudit.scores.aeo = blend(afterAudit.scores.deterministicAeo, ai.answerReadinessScore);
    afterAudit.scores.geo = blend(
      afterAudit.scores.deterministicGeo,
      Math.round((ai.informationGainScore + ai.entityTrustScore) / 2)
    );
    afterAudit.scores.overall = Math.round(
      afterAudit.scores.seo * 0.35 + afterAudit.scores.aeo * 0.30 + afterAudit.scores.geo * 0.35
    );
    afterAudit.scores.aiRubricScore = ai.overallRubricScore;
  }

  return {
    afterAudit,
    placeholderCount: countPlaceholders(files),
  };
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'citable-lift',
    aiConfigured: hasGeminiKey(),
    timestamp: new Date().toISOString(),
  });
});

// 1. Ingest live website URL (SSE streaming crawl + baseline Citable audit + brand extraction)
const ingestUrlSchema = z.object({
  url: z.string().min(3).max(500),
});

app.post('/api/projects/ingest-url', requireAuth, ingestLimiter, async (req: AuthedRequest, res) => {
  const parsed = ingestUrlSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid public website URL.' });
    return;
  }

  const uid = req.user!.uid;
  const wantsSse = (req.headers.accept || '').includes('text/event-stream');
  const sse = wantsSse ? startSse(res) : null;

  try {
    const crawled = await crawlWebsiteForUpgrade({
      rawUrl: parsed.data.url,
      geminiApiKey: req.byok?.gemini,
      onProgress: (ev) => sse?.sendProgress(ev),
    });

    const now = new Date().toISOString();
    const projectPayload: Omit<UpgradeProject, 'id'> = {
      ownerId: uid,
      name: crawled.brandProfile.brandName || crawled.domain,
      sourceType: 'url',
      sourceUrl: crawled.origin,
      domain: crawled.domain,
      detectedPlatform: crawled.detectedPlatform,
      status: 'crawled',
      brandProfile: crawled.brandProfile,
      designPreset:
        crawled.brandProfile.businessType === 'saas'
          ? 'modern_saas'
          : crawled.brandProfile.businessType === 'local_service'
            ? 'local_trust'
            : 'clean_editorial',
      allowTrainingBots: true,
      discoveredPages: crawled.discoveredPages,
      selectedPagePaths: crawled.recommendedPagePaths,
      beforeAudit: crawled.beforeAudit,
      afterAudit: null,
      changelog: [],
      autoRepairApplied: false,
      autoRepairNotes: [],
      placeholderCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const projectRef = await adminDb.collection('upgradeProjects').add(projectPayload);
    const projectId = projectRef.id;

    // Persist snapshots and image asset manifest in batches
    const batch = adminDb.batch();
    for (const snap of crawled.snapshots) {
      const ref = adminDb.collection('projectSnapshots').doc();
      batch.set(ref, {
        ownerId: uid,
        projectId,
        path: snap.path,
        url: snap.url,
        title: snap.title.slice(0, 280),
        html: snap.html,
        createdAt: now,
      });
    }

    for (const img of crawled.images.slice(0, 12)) {
      const ref = adminDb.collection('projectAssets').doc();
      const fallbackSvg = createBrandFallbackSvg({
        brandName: crawled.brandProfile.brandName,
        label: img.alt || crawled.brandProfile.tagline,
        primaryColor: crawled.brandProfile.primaryColor,
        accentColor: crawled.brandProfile.accentColor,
        role: img.role,
      });
      batch.set(ref, {
        ownerId: uid,
        projectId,
        localPath: img.localPath,
        originalUrl: img.originalUrl,
        mimeType: img.mimeType || (img.localPath.endsWith('.svg') ? 'image/svg+xml' : 'image/png'),
        role: img.role,
        alt: img.alt.slice(0, 280),
        width: img.width,
        height: img.height,
        ...(img.inlineDataBase64 ? { inlineDataBase64: img.inlineDataBase64 } : {}),
        fallbackSvg,
        createdAt: now,
      });
    }

    await batch.commit();

    const savedProject: UpgradeProject = { id: projectId, ...projectPayload };
    if (sse) sse.sendComplete(savedProject);
    else res.json(savedProject);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to crawl website.';
    if (sse) sse.sendError(msg);
    else res.status(400).json({ error: msg });
  }
});

// 2. Ingest uploaded HTML file or static site ZIP
app.post('/api/projects/ingest-upload', requireAuth, ingestLimiter, upload.single('file'), async (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'Please select an .html file or .zip static website archive to upload.' });
    return;
  }

  try {
    const rawTargetDomain = typeof req.body?.targetDomain === 'string' ? req.body.targetDomain.trim() : '';
    let origin = 'https://example.com';
    let domain = 'example.com';
    if (rawTargetDomain) {
      const normalized = normalizeSiteUrl(rawTargetDomain);
      origin = normalized.origin;
      domain = normalized.hostname;
    }

    const parsedUpload = await parseUploadedWebsite({
      fileName: file.originalname || 'site.zip',
      buffer: file.buffer,
      targetOrigin: origin,
    });

    const beforeAudit = await auditInMemoryStaticSite({
      origin,
      domain,
      htmlPages: parsedUpload.pages.map((p) => ({ url: p.url, html: p.html })),
      robotsTxt: parsedUpload.robotsTxt,
      sitemapXml: parsedUpload.sitemapXml,
      llmsTxt: parsedUpload.llmsTxt,
      llmsFullTxt: parsedUpload.llmsFullTxt,
      runAiRubric: true,
      geminiApiKey: req.byok?.gemini,
    });

    const homepageHtml = parsedUpload.pages[0].html;
    const detectedPlatform = detectHostPlatform(homepageHtml, {}, domain);
    const { brandProfile } = await extractBrandAndAssets({
      origin,
      domain,
      homepageHtml,
      extraCssText: parsedUpload.cssCorpus,
      inferredBrandName: beforeAudit.aiRubricSummary.inferredBrandName,
      inferredIndustry: beforeAudit.aiRubricSummary.inferredIndustry,
      inferredSummary: beforeAudit.aiRubricSummary.inferredSummary,
      fetchExternalCss: false,
    });

    const discoveredPages: DiscoveredPage[] = beforeAudit.pages.map((p, idx) => ({
      url: p.url,
      path: p.path || '/',
      slug: pathToSlug(p.path || '/'),
      title: p.title || p.h1Text || p.path || '/',
      h1Text: p.h1Text,
      wordCount: p.wordCount,
      overallScore: p.overallScore,
      seoScore: p.seoScore,
      aeoScore: p.aeoScore,
      geoScore: p.geoScore,
      priority: scoreCandidatePath(p.path || '/'),
      recommended: idx < 6,
    }));

    const recommendedPagePaths = discoveredPages.filter((p) => p.recommended).map((p) => p.path);
    const now = new Date().toISOString();

    const projectPayload: Omit<UpgradeProject, 'id'> = {
      ownerId: uid,
      name: brandProfile.brandName || file.originalname.replace(/\.(zip|html?)$/i, ''),
      sourceType: 'upload',
      sourceUrl: origin,
      domain,
      detectedPlatform,
      status: 'crawled',
      brandProfile,
      designPreset:
        brandProfile.businessType === 'saas'
          ? 'modern_saas'
          : brandProfile.businessType === 'local_service'
            ? 'local_trust'
            : 'clean_editorial',
      allowTrainingBots: true,
      discoveredPages,
      selectedPagePaths: recommendedPagePaths,
      beforeAudit,
      afterAudit: null,
      changelog: [],
      autoRepairApplied: false,
      autoRepairNotes: [],
      placeholderCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const projectRef = await adminDb.collection('upgradeProjects').add(projectPayload);
    const projectId = projectRef.id;

    const batch = adminDb.batch();
    for (const p of parsedUpload.pages) {
      const ref = adminDb.collection('projectSnapshots').doc();
      batch.set(ref, {
        ownerId: uid,
        projectId,
        path: p.path,
        url: p.url,
        title: (beforeAudit.pages.find((bp) => bp.path === p.path)?.title || p.path).slice(0, 280),
        html: sanitizeSnapshotHtml(p.html),
        createdAt: now,
      });
    }

    if (parsedUpload.inlineImages.length > 0) {
      parsedUpload.inlineImages.forEach((img, idx) => {
        const role: 'logo' | 'hero' | 'content' =
          /logo/i.test(img.fileName) ? 'logo' : idx === 0 ? 'hero' : 'content';
        const ext = img.fileName.split('.').pop()?.toLowerCase() || 'png';
        const localPath = `assets/images/${role}-${idx + 1}.${ext}`;
        const ref = adminDb.collection('projectAssets').doc();
        batch.set(ref, {
          ownerId: uid,
          projectId,
          localPath,
          originalUrl: '',
          mimeType: img.mimeType,
          role,
          alt: `${brandProfile.brandName} ${role === 'logo' ? 'logo' : 'visual'}`,
          width: role === 'logo' ? 160 : 960,
          height: role === 'logo' ? 44 : 540,
          inlineDataBase64: img.base64,
          fallbackSvg: createBrandFallbackSvg({
            brandName: brandProfile.brandName,
            label: brandProfile.tagline,
            primaryColor: brandProfile.primaryColor,
            accentColor: brandProfile.accentColor,
            role,
          }),
          createdAt: now,
        });
      });
    } else {
      const ref = adminDb.collection('projectAssets').doc();
      batch.set(ref, {
        ownerId: uid,
        projectId,
        localPath: 'assets/images/hero-1.svg',
        originalUrl: '',
        mimeType: 'image/svg+xml',
        role: 'hero',
        alt: `${brandProfile.brandName} featured overview`,
        width: 960,
        height: 540,
        fallbackSvg: createBrandFallbackSvg({
          brandName: brandProfile.brandName,
          label: brandProfile.tagline,
          primaryColor: brandProfile.primaryColor,
          accentColor: brandProfile.accentColor,
          role: 'hero',
        }),
        createdAt: now,
      });
    }

    await batch.commit();
    res.json({ id: projectId, ...projectPayload });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to parse uploaded website.' });
  }
});

// 3. Run full multi-page SEO/AEO/GEO rebuild + verification + 1-pass auto-repair (SSE)
const upgradeSchema = z.object({
  selectedPagePaths: z.array(z.string().min(1)).min(1).max(8),
  designPreset: z.enum(['clean_editorial', 'modern_saas', 'local_trust', 'bold_studio']),
  allowTrainingBots: z.boolean(),
  brandProfile: z.object({
    brandName: z.string().min(1).max(120),
    tagline: z.string().max(240),
    summary: z.string().max(600),
    industry: z.string().max(120),
    businessType: z.enum(['saas', 'local_service', 'ecommerce', 'agency', 'creator', 'organization']),
    primaryColor: z.string().max(20),
    accentColor: z.string().max(20),
    backgroundColor: z.string().max(20).optional(),
    textColor: z.string().max(20).optional(),
    headingFont: z.string().max(60),
    bodyFont: z.string().max(60),
    logoAssetPath: z.string().nullable().optional(),
    logoOriginalUrl: z.string().nullable().optional(),
    contactEmail: z.string().max(160),
    contactPhone: z.string().max(60),
    location: z.string().max(160).optional(),
    sameAsUrls: z.array(z.string().max(400)).max(12),
    proofPoints: z.array(z.string().max(240)).max(10),
    testimonials: z
      .array(
        z.object({
          quote: z.string().max(400),
          author: z.string().max(100),
          role: z.string().max(100),
        })
      )
      .max(6),
    navLinks: z
      .array(
        z.object({
          label: z.string().max(40),
          path: z.string().max(200),
        })
      )
      .max(12)
      .optional(),
  }),
});

app.post('/api/projects/:id/upgrade', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const projectId = String(req.params.id || '');
  const project = await loadOwnedProject(projectId, uid);
  if (!project) {
    res.status(404).json({ error: 'Upgrade project not found.' });
    return;
  }

  const parsed = upgradeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid upgrade configuration payload.' });
    return;
  }

  const wantsSse = (req.headers.accept || '').includes('text/event-stream');
  const sse = wantsSse ? startSse(res) : null;

  try {
    const cleanSameAs = Array.from(
      new Set(
        (parsed.data.brandProfile.sameAsUrls || [])
          .map((u) => extractCleanHttpUrl(u))
          .filter((u): u is string => Boolean(u))
      )
    );

    const mergedBrand: BrandProfile = {
      ...project.brandProfile,
      ...parsed.data.brandProfile,
      sameAsUrls: cleanSameAs,
      backgroundColor: parsed.data.brandProfile.backgroundColor || project.brandProfile.backgroundColor || '#faf8f5',
      textColor: parsed.data.brandProfile.textColor || project.brandProfile.textColor || '#1c1917',
      logoAssetPath: parsed.data.brandProfile.logoAssetPath ?? project.brandProfile.logoAssetPath ?? null,
      logoOriginalUrl: parsed.data.brandProfile.logoOriginalUrl ?? project.brandProfile.logoOriginalUrl ?? null,
      location: parsed.data.brandProfile.location ?? project.brandProfile.location ?? '',
      navLinks: parsed.data.brandProfile.navLinks ?? project.brandProfile.navLinks ?? [],
    };

    await adminDb.collection('upgradeProjects').doc(projectId).update({
      status: 'generating',
      brandProfile: mergedBrand,
      designPreset: parsed.data.designPreset as DesignPreset,
      allowTrainingBots: parsed.data.allowTrainingBots,
      selectedPagePaths: parsed.data.selectedPagePaths,
      updatedAt: new Date().toISOString(),
    });

    const [snapshots, assets, existingFiles] = await Promise.all([
      loadOwnedCollection<ProjectSnapshot>('projectSnapshots', projectId, uid),
      loadOwnedCollection<ProjectAsset>('projectAssets', projectId, uid),
      loadOwnedCollection<ProjectFile>('projectFiles', projectId, uid),
    ]);

    const snapshotMap = new Map(snapshots.map((s) => [s.path, s]));
    const selectedPages = parsed.data.selectedPagePaths
      .map((p) => snapshotMap.get(p))
      .filter((s): s is ProjectSnapshot => Boolean(s))
      .map((s) => ({ path: s.path, url: s.url, html: s.html }));

    if (selectedPages.length === 0 && snapshots[0]) {
      selectedPages.push({ path: snapshots[0].path, url: snapshots[0].url, html: snapshots[0].html });
    }

    const logoAsset =
      assets.find((a) => a.role === 'logo' && Boolean(a.inlineDataBase64 || a.originalUrl)) || null;
    const heroAsset =
      assets.find(
        (a) => (a.role === 'hero' || a.role === 'content') && Boolean(a.inlineDataBase64 || a.originalUrl)
      ) || null;

    const result = await runFullWebsiteUpgrade({
      origin: project.sourceUrl,
      domain: project.domain,
      detectedPlatform: project.detectedPlatform,
      brandProfile: mergedBrand,
      designPreset: parsed.data.designPreset,
      allowTrainingBots: parsed.data.allowTrainingBots,
      selectedPages,
      heroAssetLocalPath: heroAsset?.localPath || null,
      logoAssetLocalPath: logoAsset?.localPath || null,
      beforeAudit: project.beforeAudit,
      geminiApiKey: req.byok?.gemini,
      onProgress: (ev) => sse?.sendProgress(ev),
    });

    // Replace existing projectFiles cleanly
    if (existingFiles.length > 0) {
      await deleteDocsInBatches(existingFiles.map((f) => adminDb.collection('projectFiles').doc(f.id)));
    }

    const now = new Date().toISOString();
    const batch = adminDb.batch();
    for (const file of result.files) {
      const ref = adminDb.collection('projectFiles').doc();
      batch.set(ref, {
        ownerId: uid,
        projectId,
        filePath: file.filePath,
        kind: file.kind,
        pageUrl: file.pageUrl,
        pageTitle: file.pageTitle,
        content: file.content,
        version: 1,
        updatedAt: now,
      });
    }
    await batch.commit();

    const updates = {
      name: mergedBrand.brandName || project.domain,
      status: 'ready' as const,
      brandProfile: mergedBrand,
      designPreset: parsed.data.designPreset,
      allowTrainingBots: parsed.data.allowTrainingBots,
      selectedPagePaths: parsed.data.selectedPagePaths,
      afterAudit: result.afterAudit,
      changelog: result.changelog,
      autoRepairApplied: result.autoRepairApplied,
      autoRepairNotes: result.autoRepairNotes,
      placeholderCount: result.placeholderCount,
      updatedAt: now,
    };

    await adminDb.collection('upgradeProjects').doc(projectId).update(updates);

    const updatedProject: UpgradeProject = { ...project, ...updates };
    if (sse) sse.sendComplete(updatedProject);
    else res.json(updatedProject);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Website rebuild failed.';
    await adminDb.collection('upgradeProjects').doc(projectId).update({
      status: 'failed',
      errorMessage: msg,
      updatedAt: new Date().toISOString(),
    });
    if (sse) sse.sendError(msg);
    else res.status(500).json({ error: msg });
  }
});

// 4. Direct code/content edit with instant live Citable re-scoring
const editFileSchema = z.object({
  content: z.string().min(1).max(380_000),
});

app.put('/api/projects/:id/files/:fileId', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const projectId = String(req.params.id || '');
  const fileId = String(req.params.fileId || '');

  const parsed = editFileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid file content.' });
    return;
  }

  const project = await loadOwnedProject(projectId, uid);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const files = await loadOwnedCollection<ProjectFile>('projectFiles', projectId, uid);
  const target = files.find((f) => f.id === fileId);
  if (!target) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }

  try {
    const now = new Date().toISOString();
    const nextVersion = target.version + 1;
    await adminDb.collection('projectFiles').doc(fileId).update({
      content: parsed.data.content,
      version: nextVersion,
      updatedAt: now,
    });

    const nextFiles = files.map((f) =>
      f.id === fileId ? { ...f, content: parsed.data.content, version: nextVersion, updatedAt: now } : f
    );

    const { afterAudit, placeholderCount } = await rescoreProjectFiles(project, nextFiles);
    await adminDb.collection('upgradeProjects').doc(projectId).update({
      afterAudit,
      placeholderCount,
      updatedAt: now,
    });

    res.json({
      fileId,
      version: nextVersion,
      afterAudit,
      placeholderCount,
      placeholders: extractPlaceholders(nextFiles),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Could not save file edits.' });
  }
});

// 5. Targeted AI refinement of a file with instant live Citable re-scoring
const refineSchema = z.object({
  fileId: z.string().min(1),
  instruction: z.string().min(4).max(1200),
});

app.post('/api/projects/:id/refine', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const projectId = String(req.params.id || '');
  const parsed = refineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a clear refinement instruction.' });
    return;
  }

  const project = await loadOwnedProject(projectId, uid);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const files = await loadOwnedCollection<ProjectFile>('projectFiles', projectId, uid);
  const target = files.find((f) => f.id === parsed.data.fileId);
  if (!target) {
    res.status(404).json({ error: 'Target file not found.' });
    return;
  }

  try {
    const refined = await refineFileWithAi({
      file: target,
      instruction: parsed.data.instruction,
      brandName: project.brandProfile.brandName,
      geminiApiKey: req.byok?.gemini,
    });

    const now = new Date().toISOString();
    const nextVersion = target.version + 1;
    await adminDb.collection('projectFiles').doc(target.id).update({
      content: refined.updatedContent,
      version: nextVersion,
      updatedAt: now,
    });

    const nextFiles = files.map((f) =>
      f.id === target.id ? { ...f, content: refined.updatedContent, version: nextVersion, updatedAt: now } : f
    );

    const { afterAudit, placeholderCount } = await rescoreProjectFiles(project, nextFiles);
    await adminDb.collection('upgradeProjects').doc(projectId).update({
      afterAudit,
      placeholderCount,
      updatedAt: now,
    });

    res.json({
      fileId: target.id,
      updatedContent: refined.updatedContent,
      summary: refined.summary,
      version: nextVersion,
      afterAudit,
      placeholderCount,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'AI refinement failed.' });
  }
});

// 6. Batch Quick-Fill Placeholders across HTML, JSON-LD, and llms-full.txt
const fillPlaceholdersSchema = z.object({
  replacements: z.record(z.string(), z.string().max(400)),
});

app.post('/api/projects/:id/fill-placeholders', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const projectId = String(req.params.id || '');
  const parsed = fillPlaceholdersSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid placeholder replacements.' });
    return;
  }

  const project = await loadOwnedProject(projectId, uid);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const files = await loadOwnedCollection<ProjectFile>('projectFiles', projectId, uid);
  const { updatedFiles, changedCount } = applyPlaceholderReplacements(files, parsed.data.replacements);

  if (changedCount === 0) {
    res.json({ changedCount: 0, afterAudit: project.afterAudit, placeholderCount: project.placeholderCount });
    return;
  }

  const batch = adminDb.batch();
  for (const uf of updatedFiles) {
    batch.update(adminDb.collection('projectFiles').doc(uf.id), {
      content: uf.content,
      version: uf.version,
      updatedAt: uf.updatedAt,
    });
  }
  await batch.commit();

  const updatedMap = new Map(updatedFiles.map((f) => [f.id, f]));
  const mergedFiles = files.map((f) => updatedMap.get(f.id) || f);

  const { afterAudit, placeholderCount } = await rescoreProjectFiles(project, mergedFiles);
  await adminDb.collection('upgradeProjects').doc(projectId).update({
    afterAudit,
    placeholderCount,
    updatedAt: new Date().toISOString(),
  });

  res.json({ changedCount, afterAudit, placeholderCount });
});

// 7. Authenticated safe image proxy for live preview (never leaks tokens in URLs)
app.get('/api/projects/:id/assets/:assetId', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const projectId = String(req.params.id || '');
  const assetId = String(req.params.assetId || '');

  const snap = await adminDb.collection('projectAssets').doc(assetId).get();
  if (!snap.exists) {
    res.status(404).json({ error: 'Asset not found.' });
    return;
  }
  const asset = { id: snap.id, ...(snap.data() as Omit<ProjectAsset, 'id'>) };
  if (asset.ownerId !== uid || asset.projectId !== projectId) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  try {
    const resolved = await resolveAssetBytes(asset);
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.send(resolved.buffer);
  } catch {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(asset.fallbackSvg);
  }
});

// 8. Download complete deploy-ready static website ZIP
app.get('/api/projects/:id/download.zip', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const projectId = String(req.params.id || '');
  const project = await loadOwnedProject(projectId, uid);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  try {
    const [files, assets] = await Promise.all([
      loadOwnedCollection<ProjectFile>('projectFiles', projectId, uid),
      loadOwnedCollection<ProjectAsset>('projectAssets', projectId, uid),
    ]);

    if (files.length === 0) {
      res.status(400).json({ error: 'Run the website upgrade first before downloading the ZIP.' });
      return;
    }

    const zipBuffer = await buildDeployReadyZip({ files, assets });
    const safeSlug = project.domain.replace(/[^a-z0-9.-]+/gi, '-').toLowerCase() || 'upgraded-site';
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-citable-lift.zip"`);
    res.send(zipBuffer);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Could not package website ZIP.' });
  }
});

// 9. Delete project and all owned child records
app.delete('/api/projects/:id', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const projectId = String(req.params.id || '');
  const project = await loadOwnedProject(projectId, uid);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const [snapshots, files, assets] = await Promise.all([
    loadOwnedCollection<ProjectSnapshot>('projectSnapshots', projectId, uid),
    loadOwnedCollection<ProjectFile>('projectFiles', projectId, uid),
    loadOwnedCollection<ProjectAsset>('projectAssets', projectId, uid),
  ]);

  const refs: FirebaseFirestore.DocumentReference[] = [
    adminDb.collection('upgradeProjects').doc(projectId),
    ...snapshots.map((d) => adminDb.collection('projectSnapshots').doc(d.id)),
    ...files.map((d) => adminDb.collection('projectFiles').doc(d.id)),
    ...assets.map((d) => adminDb.collection('projectAssets').doc(d.id)),
  ];

  await deleteDocsInBatches(refs);
  res.json({ deleted: true });
});

// Serve built Vite client in production
const clientDistDir = path.resolve(process.cwd(), 'dist/client');
if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(PORT, HOST, () => {
  console.log(`Citable Lift server running at http://localhost:${PORT}`);
});
