import manifestRaw from '../../kino-plugin.json?raw';
import pluginJsRaw from '../../plugin.js?raw';
import pluginTestRaw from '../../kino-plugin/test/plugin.test.mjs?raw';
import readmeRaw from '../../README.md?raw';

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
    description: 'Manifiesto de Kino en la raíz (apiVersion 20, hosts mínimos, visualBrowser y puerta mangaAccounts).',
    content: manifestRaw,
    bytes: byteLength(manifestRaw),
  },
  {
    path: 'plugin.js',
    label: 'plugin.js',
    language: 'js',
    description: 'Módulo ES en la raíz compatible con QuickJS: aislamiento de cuentas, adaptador OlympusScan, UI y puerta.',
    content: pluginJsRaw,
    bytes: byteLength(pluginJsRaw),
  },
  {
    path: 'kino-plugin/test/plugin.test.mjs',
    label: 'kino-plugin/test/plugin.test.mjs',
    language: 'js',
    description: '8 pruebas fuera de línea para AppBar, historial comic/novel-chapters, pestaña Me gusta, screenEvent(event) real, visualBrowser, login {data:{name}}, paginación y TV.',
    content: pluginTestRaw,
    bytes: byteLength(pluginTestRaw),
  },
  {
    path: 'README.md',
    label: 'README.md',
    language: 'md',
    description: 'Guía en español con la estructura en raíz y pasos para sincronizar directamente con GitHub.',
    content: readmeRaw,
    bytes: byteLength(readmeRaw),
  },
];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
