import JSZip from 'jszip';
import type { ProjectAsset, ProjectFile } from '../../shared/types.js';
import { runWithConcurrency, safeFetchImageBinary } from './fetcher.js';

export async function resolveAssetBytes(asset: ProjectAsset): Promise<{ buffer: Buffer; mimeType: string }> {
  // 1. Uploaded inline image data stored on the asset
  if (asset.inlineDataBase64) {
    return {
      buffer: Buffer.from(asset.inlineDataBase64, 'base64'),
      mimeType: asset.mimeType || 'image/png',
    };
  }

  // 2. Remote URL sourced image — fetch safely with SSRF guard
  if (asset.originalUrl && /^https?:\/\//i.test(asset.originalUrl)) {
    const fetched = await safeFetchImageBinary(asset.originalUrl, { timeoutMs: 6500, maxBytes: 2_000_000 });
    if (fetched.ok && fetched.buffer.byteLength > 0) {
      return {
        buffer: fetched.buffer,
        mimeType: fetched.contentType || asset.mimeType || 'image/png',
      };
    }
  }

  // 3. Clean deterministic brand-tinted SVG fallback
  return {
    buffer: Buffer.from(asset.fallbackSvg, 'utf8'),
    mimeType: 'image/svg+xml',
  };
}

export async function buildDeployReadyZip(params: {
  files: ProjectFile[];
  assets: ProjectAsset[];
}): Promise<Buffer> {
  const zip = new JSZip();

  // Resolve and bundle all image assets in parallel (bounded concurrency)
  const resolvedAssets = await runWithConcurrency(params.assets.slice(0, 12), 4, async (asset) => {
    const resolved = await resolveAssetBytes(asset);
    const isFallbackSvg = resolved.mimeType === 'image/svg+xml' && !asset.localPath.endsWith('.svg');
    const finalPath = isFallbackSvg
      ? asset.localPath.replace(/\.[a-z0-9]+$/i, '.svg')
      : asset.localPath;
    return {
      originalLocalPath: asset.localPath,
      finalPath,
      buffer: resolved.buffer,
    };
  });

  // Track any path remaps when a blocked raster image fell back to .svg
  const pathRemaps = new Map<string, string>();
  for (const item of resolvedAssets) {
    zip.file(item.finalPath, item.buffer);
    if (item.originalLocalPath !== item.finalPath) {
      pathRemaps.set(item.originalLocalPath, item.finalPath);
    }
  }

  for (const file of params.files) {
    let content = file.content;
    if (pathRemaps.size > 0 && (file.kind === 'html' || file.kind === 'css')) {
      for (const [oldPath, newPath] of pathRemaps.entries()) {
        content = content.split(oldPath).join(newPath);
      }
    }
    zip.file(file.filePath, content);
  }

  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
