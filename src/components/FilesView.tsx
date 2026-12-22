import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FileText,
} from 'lucide-react';
import { SDK_VALIDATION_CHECKS } from '../data/mockScenarios';
import {
  PLUGIN_FILES,
  downloadSingleFile,
  formatBytes,
  type PluginFileEntry,
} from '../data/pluginBundle';

const INSTALL_STEPS = [
  'Descarga el paquete ZIP con el botón "Descargar plugin" de arriba y descomprímelo.',
  'Abre kino-plugin.json y cambia "tu-usuario" en author y homepage por tu usuario real de GitHub.',
  'En github.com haz clic en "+" → New repository, nómbralo kino-plugin-manga-accounts, déjalo en Public y presiona Create repository.',
  'Haz clic en "uploading an existing file", arrastra kino-plugin.json, plugin.js, icon.png, README.md y la carpeta test/, luego presiona Commit changes.',
  'En Kino (celular o TV), ve a Ajustes → Plugins → Instalar desde GitHub y escribe tu-usuario/kino-plugin-manga-accounts.',
];

function getFileIcon(language: PluginFileEntry['language']) {
  if (language === 'json') return FileJson;
  if (language === 'md') return FileText;
  return FileCode2;
}

export function FilesView() {
  const [selectedPath, setSelectedPath] = useState(PLUGIN_FILES[0].path);
  const [copied, setCopied] = useState(false);

  const selectedFile =
    PLUGIN_FILES.find((f) => f.path === selectedPath) ?? PLUGIN_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-white/[0.08] pb-5">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
          Archivos del plugin y publicación
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Estos son los archivos reales de <code className="font-mono text-xs text-slate-200">kino-plugin/</code> validados con el SDK oficial de Kino y listos para subir a GitHub.
        </p>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {SDK_VALIDATION_CHECKS.map((check) => (
          <div
            key={check.command}
            className="rounded-xl border border-white/[0.08] bg-[#131720] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span className="font-mono text-xs font-semibold text-emerald-300 tabular-nums">
                {check.result}
              </span>
            </div>
            <p className="mt-2.5 truncate font-mono text-[11px] text-slate-200">
              {check.command}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              {check.summary}
            </p>
          </div>
        ))}
      </section>

      <section className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-4">
          {PLUGIN_FILES.map((file) => {
            const Icon = getFileIcon(file.language);
            const active = file.path === selectedFile.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                  active
                    ? 'border-[#3B82F6] bg-[#2563EB]/10'
                    : 'border-white/[0.08] bg-[#131720] hover:border-white/[0.16]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-mono text-xs font-semibold text-white">
                    <Icon className="h-3.5 w-3.5 text-[#60A5FA]" aria-hidden="true" />
                    {file.label}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {formatBytes(file.bytes)}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  {file.description}
                </p>
              </button>
            );
          })}

          <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#131720] p-3.5">
            <img
              src="/icon.png"
              alt="icon.png del plugin"
              className="h-10 w-10 rounded-lg border border-white/10"
            />
            <div className="min-w-0">
              <p className="font-mono text-xs font-semibold text-white">icon.png</p>
              <p className="text-xs text-slate-400">256×256 PNG · Incluido en el ZIP</p>
            </div>
          </div>
        </div>

        <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#131720] lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0F131B] px-4 py-3">
            <span className="font-mono text-xs font-medium text-slate-200">
              {selectedFile.path}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.08]"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copied ? 'Copiado' : 'Copiar'}
              </button>
              <button
                type="button"
                onClick={() => downloadSingleFile(selectedFile)}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.08]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Bajar archivo
              </button>
            </div>
          </div>

          <pre className="max-h-[460px] flex-1 overflow-auto bg-[#0B0E14] p-4 font-mono text-[11.5px] leading-relaxed text-slate-200">
            {selectedFile.content}
          </pre>
        </div>
      </section>

      <section className="rounded-xl border border-white/[0.08] bg-[#131720] p-5">
        <h2 className="font-display text-base font-semibold text-white">
          Pasos exactos para subirlo a GitHub e instalarlo en Kino
        </h2>
        <ol className="mt-4 space-y-2.5">
          {INSTALL_STEPS.map((step, index) => (
            <li key={step} className="flex items-start gap-3 text-xs leading-relaxed text-slate-300">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#2563EB]/20 font-mono text-[11px] font-semibold text-blue-200 tabular-nums">
                {index + 1}
              </span>
              <span className="pt-0.5">{step}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
