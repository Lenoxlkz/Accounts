import { Download, Loader2 } from 'lucide-react';
import type { WorkbenchTab } from '../types/workbench';

interface TopBarProps {
  activeTab: WorkbenchTab;
  onSelectTab: (tab: WorkbenchTab) => void;
  onDownloadZip: () => void;
  downloading: boolean;
}

const NAV_ITEMS: Array<{ id: WorkbenchTab; label: string }> = [
  { id: 'simulator', label: 'Simulador' },
  { id: 'adapter', label: 'Adaptador' },
  { id: 'door', label: 'Puerta' },
  { id: 'files', label: 'Archivos' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onDownloadZip,
  downloading,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0E14]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-6 px-4 sm:px-6 lg:gap-8">
        <button
          type="button"
          onClick={() => onSelectTab('simulator')}
          className="flex shrink-0 items-center gap-2.5 text-left whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0E14] rounded-md"
        >
          <img
            src="/icon.png"
            alt="Icono de Cuentas de Manga"
            className="h-7 w-7 rounded-lg border border-white/10 object-cover"
          />
          <span className="font-display text-[15px] font-semibold tracking-tight text-slate-100">
            Cuentas de Manga
          </span>
        </button>

        <nav
          aria-label="Secciones del banco de pruebas"
          className="flex items-center gap-1 overflow-x-auto sm:gap-6"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative shrink-0 whitespace-nowrap px-2.5 py-4 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] rounded-sm ${
                  active
                    ? 'text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#2563EB]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onDownloadZip}
          disabled={downloading}
          className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#3B82F6] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0E14] sm:text-sm"
        >
          {downloading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{downloading ? 'Generando...' : 'Descargar plugin'}</span>
        </button>
      </div>
    </header>
  );
}
