import JSZip from 'jszip';
import manifestRaw from '../../kino-plugin/kino-plugin.json?raw';
import pluginJsRaw from '../../kino-plugin/plugin.js?raw';
import pluginTestRaw from '../../kino-plugin/test/plugin.test.mjs?raw';
import readmeRaw from '../../kino-plugin/README.md?raw';

export interface PluginFileEntry {
  path: string;
  label: string;
  language: 'json' | 'js' | 'md';
  description: string;
  content: string;
  bytes: number;
}

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

export const PLUGIN_FILES: PluginFileEntry[] = [
  {
    path: 'kino-plugin.json',
    label: 'kino-plugin.json',
    language: 'json',
    description: 'Manifiesto de Kino (apiVersion 20, hosts mínimos, visualBrowser y puerta mangaAccounts).',
    content: manifestRaw,
    bytes: byteLength(manifestRaw),
  },
  {
    path: 'plugin.js',
    label: 'plugin.js',
    language: 'js',
    description: 'Módulo ES compatible con QuickJS: aislamiento de cuentas, adaptador OlympusScan, UI y puerta.',
    content: pluginJsRaw,
    bytes: byteLength(pluginJsRaw),
  },
  {
    path: 'test/plugin.test.mjs',
    label: 'test/plugin.test.mjs',
    language: 'js',
    description: '4 pruebas fuera de línea para AppBar, aislamiento SSO, 401/Cloudflare/502, en-US y TV.',
    content: pluginTestRaw,
    bytes: byteLength(pluginTestRaw),
  },
  {
    path: 'README.md',
    label: 'README.md',
    language: 'md',
    description: 'Guía en español con pasos exactos para subir a GitHub e instalar en Kino.',
    content: readmeRaw,
    bytes: byteLength(readmeRaw),
  },
];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function downloadSingleFile(file: PluginFileEntry): void {
  const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.path.split('/').pop() ?? file.label;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export async function downloadPluginZip(): Promise<void> {
  const zip = new JSZip();

  for (const file of PLUGIN_FILES) {
    zip.file(file.path, file.content);
  }

  try {
    const iconRes = await fetch('/icon.png');
    if (iconRes.ok) {
      const iconBuf = await iconRes.arrayBuffer();
      zip.file('icon.png', iconBuf);
    }
  } catch {
    // Icon fetch failure should not block bundling the text files.
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'kino-plugin-manga-accounts.zip';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
