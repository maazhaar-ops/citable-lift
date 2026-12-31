import { useEffect, useMemo, useState } from 'react';
import { Columns2, ExternalLink, Monitor, Smartphone, Tablet } from 'lucide-react';
import type {
  ProjectAsset,
  ProjectFile,
  ProjectSnapshot,
  UpgradeProject,
} from '../../../shared/types';
import { apiBlob } from '../../lib/api';

interface BeforeAfterPreviewProps {
  project: UpgradeProject;
  files: ProjectFile[];
  snapshots: ProjectSnapshot[];
  assets: ProjectAsset[];
}

type ViewMode = 'after' | 'split' | 'before';
type ViewportSize = 'desktop' | 'tablet' | 'mobile';

function injectPreviewBridge(html: string, cssContent: string, assetUrlMap: Record<string, string>): string {
  let out = html;

  // Inline site CSS so preview updates live with edits
  out = out.replace(
    /<link\s+[^>]*href=["'][^"']*assets\/styles\.css["'][^>]*\/?>/gi,
    `<style>${cssContent}</style>`
  );

  // Replace relative assets/images/... references with authenticated blob URLs or fallback SVGs
  for (const [localPath, resolvedUrl] of Object.entries(assetUrlMap)) {
    const escaped = localPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(?:\\.\\.\\/|\\.\\/)*${escaped}`, 'g'), resolvedUrl);
  }

  // Intercept internal page navigation inside the preview iframe
  const navBridge = `<script>
document.addEventListener('click', function (ev) {
  var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
  if (!a) return;
  var href = a.getAttribute('href') || '';
  if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
  if (/^https?:\\/\\//i.test(href)) {
    a.setAttribute('target', '_blank');
    return;
  }
  ev.preventDefault();
  window.parent.postMessage({ type: 'citable-lift-preview-nav', href: href }, '*');
});
</script>`;

  if (out.includes('</body>')) {
    out = out.replace('</body>', `${navBridge}\n</body>`);
  } else {
    out += navBridge;
  }
  return out;
}

function buildBeforeSnapshotDoc(snapshot: ProjectSnapshot | undefined): string {
  if (!snapshot || !snapshot.html) {
    return `<!doctype html><html><body style="font-family:system-ui,sans-serif;padding:2rem;color:#57534e;background:#faf8f5;">
      <p>No original HTML snapshot captured for this page.</p>
    </body></html>`;
  }
  const baseTag = `<base href="${snapshot.url.replace(/"/g, '&quot;')}" target="_blank" />`;
  if (/<head[^>]*>/i.test(snapshot.html)) {
    return snapshot.html.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
  }
  return `<!doctype html><html><head>${baseTag}</head><body>${snapshot.html}</body></html>`;
}

export function BeforeAfterPreview({
  project,
  files,
  snapshots,
  assets,
}: BeforeAfterPreviewProps) {
  const htmlFiles = useMemo(
    () =>
      files
        .filter((f) => f.kind === 'html')
        .sort((a, b) => (a.filePath === 'index.html' ? -1 : b.filePath === 'index.html' ? 1 : a.filePath.localeCompare(b.filePath))),
    [files]
  );

  const cssFile = useMemo(() => files.find((f) => f.filePath === 'assets/styles.css'), [files]);

  const [activeFilePath, setActiveFilePath] = useState<string>(htmlFiles[0]?.filePath || 'index.html');
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [viewport, setViewport] = useState<ViewportSize>('desktop');
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    if (htmlFiles.length > 0 && !htmlFiles.some((f) => f.filePath === activeFilePath)) {
      setActiveFilePath(htmlFiles[0].filePath);
    }
  }, [htmlFiles, activeFilePath]);

  // Load authenticated blob URLs for site assets (falling back immediately to SVG data URIs)
  useEffect(() => {
    let cancelled = false;
    const createdObjectUrls: string[] = [];

    const initialMap: Record<string, string> = {};
    for (const asset of assets) {
      if (asset.inlineDataBase64) {
        initialMap[asset.localPath] = `data:${asset.mimeType};base64,${asset.inlineDataBase64}`;
      } else {
        initialMap[asset.localPath] = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(asset.fallbackSvg)}`;
      }
    }
    setAssetUrls(initialMap);

    // Fetch remote image binaries via authenticated proxy for URL-crawled assets
    (async () => {
      const updates: Record<string, string> = {};
      for (const asset of assets) {
        if (asset.inlineDataBase64 || !asset.originalUrl) continue;
        try {
          const blob = await apiBlob(`/api/projects/${project.id}/assets/${asset.id}`);
          if (cancelled) return;
          const objUrl = URL.createObjectURL(blob);
          createdObjectUrls.push(objUrl);
          updates[asset.localPath] = objUrl;
        } catch {
          // keep clean SVG fallback already set
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        setAssetUrls((prev) => ({ ...prev, ...updates }));
      }
    })();

    return () => {
      cancelled = true;
      for (const u of createdObjectUrls) URL.revokeObjectURL(u);
    };
  }, [project.id, assets]);

  // Listen for clicks inside the After preview iframe to navigate between rebuilt pages
  useEffect(() => {
    function handleMessage(ev: MessageEvent) {
      if (ev.data?.type !== 'citable-lift-preview-nav') return;
      const rawHref = String(ev.data.href || '');
      const clean = rawHref
        .replace(/^(\.\.\/|\.\/)+/, '')
        .replace(/^\/+|\/+$/g, '')
        .replace(/\/index\.html$/i, '');

      if (!clean || clean === 'index.html') {
        setActiveFilePath('index.html');
        return;
      }

      const match = htmlFiles.find(
        (f) =>
          f.filePath === clean ||
          f.filePath === `${clean}/index.html` ||
          f.filePath.replace(/\/index\.html$/i, '') === clean
      );
      if (match) {
        setActiveFilePath(match.filePath);
      }
    }

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [htmlFiles]);

  const activeFile = htmlFiles.find((f) => f.filePath === activeFilePath) || htmlFiles[0];

  const matchingSnapshot = useMemo(() => {
    if (!activeFile) return snapshots[0];
    const targetSlug = activeFile.filePath === 'index.html' ? '/' : `/${activeFile.filePath.replace(/\/index\.html$/i, '')}`;
    return (
      snapshots.find((s) => s.path === targetSlug || s.path.replace(/\/$/, '') === targetSlug.replace(/\/$/, '')) ||
      snapshots[0]
    );
  }, [activeFile, snapshots]);

  const afterSrcDoc = useMemo(() => {
    if (!activeFile) return '';
    return injectPreviewBridge(activeFile.content, cssFile?.content || '', assetUrls);
  }, [activeFile, cssFile?.content, assetUrls]);

  const beforeSrcDoc = useMemo(() => buildBeforeSnapshotDoc(matchingSnapshot), [matchingSnapshot]);

  const frameWidth =
    viewport === 'mobile' ? '390px' : viewport === 'tablet' ? '768px' : '100%';

  return (
    <div className="space-y-4">
      {/* Preview Toolbar */}
      <div className="studio-card flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {htmlFiles.map((file) => {
            const active = file.filePath === activeFile?.filePath;
            return (
              <button
                key={file.id}
                type="button"
                onClick={() => setActiveFilePath(file.filePath)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-stone-900 text-white'
                    : 'bg-[#FAF8F5] text-stone-700 hover:bg-stone-200/70'
                }`}
              >
                {file.pageTitle || file.filePath}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode */}
          <div className="flex rounded-lg border border-stone-200 bg-[#FAF8F5] p-0.5">
            {(
              [
                { id: 'split', label: 'Before / After', icon: Columns2 },
                { id: 'after', label: 'Upgraded', icon: Monitor },
                { id: 'before', label: 'Original', icon: Monitor },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setViewMode(opt.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  viewMode === opt.id
                    ? 'bg-white text-stone-900 shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Viewport Switcher */}
          <div className="flex rounded-lg border border-stone-200 bg-[#FAF8F5] p-0.5">
            {(
              [
                { id: 'desktop', icon: Monitor, label: 'Desktop' },
                { id: 'tablet', icon: Tablet, label: 'Tablet' },
                { id: 'mobile', icon: Smartphone, label: 'Mobile' },
              ] as const
            ).map((vp) => {
              const Icon = vp.icon;
              return (
                <button
                  key={vp.id}
                  type="button"
                  title={vp.label}
                  aria-label={vp.label}
                  onClick={() => setViewport(vp.id)}
                  className={`rounded-md p-1.5 transition ${
                    viewport === vp.id
                      ? 'bg-white text-stone-900 shadow-2xs'
                      : 'text-stone-500 hover:text-stone-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>

          {project.sourceType === 'url' && (
            <a
              href={matchingSnapshot?.url || project.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
            >
              Open Live Original
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>

      {/* Preview Canvases */}
      <div
        className={`grid gap-4 ${viewMode === 'split' ? 'lg:grid-cols-2' : 'grid-cols-1'}`}
      >
        {(viewMode === 'split' || viewMode === 'before') && (
          <div className="studio-card flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-stone-200 bg-[#F4F0E8]/70 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-stone-700">
                  Before
                </span>
                <span className="truncate font-mono text-[11px] text-stone-600">
                  {matchingSnapshot?.path || '/'} (Sandboxed Snapshot)
                </span>
              </div>
              {project.beforeAudit && (
                <span className="text-xs font-bold text-stone-600">
                  Score: {project.beforeAudit.scores.overall}/100
                </span>
              )}
            </div>
            <div className="flex flex-1 justify-center bg-stone-100 p-3">
              <iframe
                title="Before website snapshot preview"
                sandbox=""
                srcDoc={beforeSrcDoc}
                style={{ width: frameWidth, maxWidth: '100%' }}
                className="h-[680px] rounded-xl border border-stone-300 bg-white shadow-sm transition-all"
              />
            </div>
          </div>
        )}

        {(viewMode === 'split' || viewMode === 'after') && (
          <div className="studio-card flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-stone-200 bg-emerald-50/70 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                  After
                </span>
                <span className="truncate font-mono text-[11px] text-emerald-950">
                  {activeFile?.filePath} (Interactive Rebuild)
                </span>
              </div>
              {project.afterAudit && (
                <span className="text-xs font-bold text-emerald-800">
                  Score: {project.afterAudit.scores.overall}/100
                </span>
              )}
            </div>
            <div className="flex flex-1 justify-center bg-stone-100 p-3">
              <iframe
                title="After upgraded website preview"
                sandbox="allow-scripts"
                srcDoc={afterSrcDoc}
                style={{ width: frameWidth, maxWidth: '100%' }}
                className="h-[680px] rounded-xl border border-emerald-200 bg-white shadow-sm transition-all"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
