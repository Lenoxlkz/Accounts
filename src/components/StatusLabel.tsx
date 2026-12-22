import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  MinusCircle,
  ShieldAlert,
} from 'lucide-react';
import type { AccountStatus, LocaleMode } from '../types/workbench';

interface StatusLabelProps {
  status: AccountStatus;
  locale?: LocaleMode;
}

const STATUS_META: Record<
  AccountStatus,
  {
    es: string;
    en: string;
    className: string;
    Icon: typeof CheckCircle2;
  }
> = {
  connected: {
    es: 'Conectada',
    en: 'Connected',
    className: 'text-emerald-300',
    Icon: CheckCircle2,
  },
  needs_verification: {
    es: 'Necesita verificación',
    en: 'Needs verification',
    className: 'text-amber-300',
    Icon: ShieldAlert,
  },
  needs_login: {
    es: 'Necesita iniciar sesión',
    en: 'Sign in required',
    className: 'text-orange-300',
    Icon: KeyRound,
  },
  site_error: {
    es: 'Error del sitio',
    en: 'Site error',
    className: 'text-rose-300',
    Icon: AlertTriangle,
  },
  disconnected: {
    es: 'Sin conectar',
    en: 'Not connected',
    className: 'text-slate-400',
    Icon: MinusCircle,
  },
};

export function getStatusLabel(status: AccountStatus, locale: LocaleMode = 'es'): string {
  const entry = STATUS_META[status];
  return locale === 'en-US' ? entry.en : entry.es;
}

export function StatusLabel({ status, locale = 'es' }: StatusLabelProps) {
  const { es, en, className, Icon } = STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${className}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{locale === 'en-US' ? en : es}</span>
    </span>
  );
}
