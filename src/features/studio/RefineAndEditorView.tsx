import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Code2,
  Copy,
  FileCode2,
  FileText,
  Loader2,
  Save,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { ProjectFile, UpgradeProject } from '../../../shared/types';
import { apiJson } from '../../lib/api';

interface RefineAndEditorViewProps {
  project: UpgradeProject;
  files: ProjectFile[];
}

const PLACEHOLDER_RE = /\[Insert [^\]]{3,100}\]/gi;

const QUICK_PROMPTS = [
  'Tighten the Answer-First summary to 48 crisp words',
  'Make the hero headline and CTA warmer and clearer',
  'Add a more detailed row to the comparison table',
  'Expand the FAQ section with 1 more buyer pricing question',
];

export function RefineAndEditorView({ project, files }: RefineAndEditorViewProps) {
  const sortedFiles = useMemo(() => {
    const order = { html: 0, css: 1, root: 2, doc: 3 };
    return [...files].sort(
      (a, b) =>
        order[a.kind] - order[b.kind] ||
        (a.filePath === 'index.html' ? -1 : b.filePath === 'index.html' ? 1 : a.filePath.localeCompare(b.filePath))
    );
  }, [files]);

  const [selectedFileId, setSelectedFileId] = useState<string>(sortedFiles[0]?.id || '');
  const [draftContent, setDraftContent] = useState<string>('');
  const [aiInstruction, setAiInstruction] = useState<string>('');
  const [refining, setRefining] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fillingPlaceholders, setFillingPlaceholders] = useState(false);
  const [placeholderInputs, setPlaceholderInputs] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const activeFile = sortedFiles.find((f) => f.id === selectedFileId) || sortedFiles[0] || null;

  useEffect(() => {
    if (!activeFile && sortedFiles[0]) {
      setSelectedFileId(sortedFiles[0].id);
    }
  }, [activeFile, sortedFiles]);

  useEffect(() => {
    if (activeFile) {
      setDraftContent(activeFile.content);
    }
  }, [activeFile?.id, activeFile?.version]);

  // Detect all [Insert ...] placeholders across HTML + root files
  const placeholders = useMemo(() => {
    const seen = new Map<string, number>();
    for (const file of files) {
      if (file.kind === 'css' || file.kind === 'doc') continue;
      const matches = file.content.match(PLACEHOLDER_RE) || [];
      for (const m of matches) {
        seen.set(m, (seen.get(m) || 0) + 1);
      }
    }
    return Array.from(seen.entries()).map(([token, count]) => ({
      token,
      label: token.replace(/^\[Insert\s+/i, '').replace(/\]$/, '').trim(),
      count,
    }));
  }, [files]);

  const isDirty = activeFile ? draftContent !== activeFile.content : false;

  async function handleSaveDirect() {
    if (!activeFile) return;
    setSaving(true);
    setError(null);
    setStatusMessage(null);
    try {
      await apiJson(`/api/projects/${project.id}/files/${activeFile.id}`, {
        method: 'PUT',
        body: { content: draftContent },
      });
      setStatusMessage(`Saved ${activeFile.filePath} and updated live SEO/AEO/GEO scores.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAiRefine(e: FormEvent) {
    e.preventDefault();
    if (!activeFile || !aiInstruction.trim()) return;
    setRefining(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await apiJson<{ updatedContent: string; summary: string }>(
        `/api/projects/${project.id}/refine`,
        {
          method: 'POST',
          body: {
            fileId: activeFile.id,
            instruction: aiInstruction.trim(),
          },
        }
      );
      setDraftContent(res.updatedContent);
      setAiInstruction('');
      setStatusMessage(`AI Refinement applied & re-scored: ${res.summary}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI refinement failed.');
    } finally {
      setRefining(false);
    }
  }

  async function handleFillPlaceholders(e: FormEvent) {
    e.preventDefault();
    const nonEmpty: Record<string, string> = {};
    for (const [token, val] of Object.entries(placeholderInputs)) {
      if (val.trim()) nonEmpty[token] = val.trim();
    }
    if (Object.keys(nonEmpty).length === 0) return;

    setFillingPlaceholders(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await apiJson<{ changedCount: number }>(
        `/api/projects/${project.id}/fill-placeholders`,
        {
          method: 'POST',
          body: { replacements: nonEmpty },
        }
      );
      setPlaceholderInputs({});
      setStatusMessage(
        `Replaced real facts across ${res.changedCount} file${res.changedCount === 1 ? '' : 's'} and re-scored your website.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not replace placeholders.');
    } finally {
      setFillingPlaceholders(false);
    }
  }

  function handleCopy() {
    navigator.clipboard.writeText(draftContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="space-y-5">
      {/* Honest Placeholder Quick-Fill Banner */}
      {placeholders.length > 0 && (
        <form
          onSubmit={handleFillPlaceholders}
          className="studio-card border-amber-200 bg-amber-50/50 p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-amber-950">
                Quick-Fill Honest Placeholders ({placeholders.length})
              </h3>
              <p className="mt-0.5 text-xs text-amber-900/80">
                We never invent business metrics or quotes. Enter your real numbers below to replace
                placeholders across HTML, JSON-LD, and <code className="font-mono">llms-full.txt</code>{' '}
                simultaneously and lift your GEO Citation Density score.
              </p>
            </div>
            <button
              type="submit"
              disabled={
                fillingPlaceholders ||
                Object.values(placeholderInputs).every((v) => !v.trim())
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-800 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-900 disabled:opacity-50"
            >
              {fillingPlaceholders ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Apply &amp; Re-Score
            </button>
          </div>

          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {placeholders.slice(0, 6).map((p) => (
              <div key={p.token} className="rounded-lg border border-amber-200/80 bg-white p-2.5">
                <label className="block text-[11px] font-bold text-stone-700">
                  {p.label}{' '}
                  <span className="font-normal text-stone-400">({p.count}×)</span>
                </label>
                <input
                  type="text"
                  value={placeholderInputs[p.token] || ''}
                  onChange={(e) =>
                    setPlaceholderInputs((prev) => ({ ...prev, [p.token]: e.target.value }))
                  }
                  placeholder={`Replace ${p.token}`}
                  className="mt-1 w-full rounded-md border border-stone-200 bg-[#FAF8F5] px-2.5 py-1.5 text-xs text-stone-900 focus:border-stone-900 focus:bg-white focus:outline-none"
                />
              </div>
            ))}
          </div>
        </form>
      )}

      {statusMessage && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
          {statusMessage}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        {/* File Tree */}
        <div className="studio-card p-3 lg:col-span-3">
          <p className="px-2 pb-2 text-[11px] font-bold uppercase tracking-wider text-stone-400">
            Upgraded Bundle ({sortedFiles.length} files)
          </p>
          <div className="space-y-1">
            {sortedFiles.map((file) => {
              const active = file.id === activeFile?.id;
              const Icon = file.kind === 'html' || file.kind === 'css' ? FileCode2 : FileText;
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setSelectedFileId(file.id)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                    active
                      ? 'bg-stone-900 text-white'
                      : 'text-stone-700 hover:bg-[#FAF8F5]'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-amber-400' : 'text-stone-400'}`} />
                  <span className="truncate font-mono text-[11px]">{file.filePath}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* AI Refinement + Direct Code Editor */}
        <div className="space-y-4 lg:col-span-9">
          {activeFile && (
            <>
              <form onSubmit={handleAiRefine} className="studio-card p-4">
                <label className="flex items-center gap-1.5 text-xs font-bold text-stone-900">
                  <Wand2 className="h-3.5 w-3.5 text-amber-700" />
                  Targeted AI Refinement for <code className="font-mono text-amber-800">{activeFile.filePath}</code>
                </label>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    disabled={refining}
                    value={aiInstruction}
                    onChange={(e) => setAiInstruction(e.target.value)}
                    placeholder="e.g. Swap placeholder stats for '1,400+ projects delivered', make tone friendlier..."
                    className="flex-1 rounded-xl border border-stone-300 bg-[#FAF8F5] px-3.5 py-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={refining || !aiInstruction.trim()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
                  >
                    {refining ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-amber-400" />}
                    Refine &amp; Re-Score
                  </button>
                </div>
                {activeFile.kind === 'html' && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {QUICK_PROMPTS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setAiInstruction(chip)}
                        className="rounded-full border border-stone-200 bg-[#FAF8F5] px-2.5 py-1 text-[11px] text-stone-600 hover:border-stone-400 hover:text-stone-900"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                )}
              </form>

              <div className="studio-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-[#F4F0E8]/70 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <Code2 className="h-4 w-4 text-amber-700" />
                    <span className="font-mono text-xs font-bold text-stone-900">
                      {activeFile.filePath}
                    </span>
                    <span className="rounded bg-stone-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600">
                      v{activeFile.version}
                    </span>
                    {isDirty && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                        Unsaved edits
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      disabled={!isDirty || saving}
                      onClick={handleSaveDirect}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                      Save &amp; Live Re-Score
                    </button>
                  </div>
                </div>
                <textarea
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  spellCheck={false}
                  className="h-[540px] w-full resize-y bg-[#1c1917] p-4 font-mono text-xs leading-relaxed text-stone-100 focus:outline-none"
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
