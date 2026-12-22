import type { WorkbenchTab } from '../types/workbench';

interface TopBarProps {
  activeTab: WorkbenchTab;
  onSelectTab: (tab: WorkbenchTab) => void;
}

const NAV_ITEMS: Array<{ id: WorkbenchTab; label: string }> = [
  { id: 'simulator', label: 'Simulador' },
  { id: 'adapter', label: 'Adaptador' },
  { id: 'door', label: 'Puerta' },
  { id: 'files', label: 'Archivos' },
];

export function TopBar({ activeTab, onSelectTab }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0E14]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:gap-6 sm:px-6 lg:gap-8">
        <button
          type="button"
          onClick={() => onSelectTab('simulator')}
          className="flex shrink-0 items-center gap-2 rounded-md text-left whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0E14]"
        >
          <img
            src="/icon.png"
            alt="Icono de Cuentas de Manga"
            className="h-7 w-7 rounded-lg border border-white/10 object-cover"
          />
          <span className="hidden font-display text-[15px] font-semibold tracking-tight text-slate-100 sm:inline">
            Cuentas de Manga
          </span>
        </button>

        <nav
          aria-label="Secciones del banco de pruebas"
          className="flex min-w-0 items-center gap-1 overflow-x-auto sm:gap-6"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative shrink-0 whitespace-nowrap rounded-sm px-2 py-4 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] sm:px-2.5 sm:text-sm ${
                  active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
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
      </div>
    </header>
  );
}
