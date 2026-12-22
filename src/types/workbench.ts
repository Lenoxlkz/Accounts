export type WorkbenchTab = 'simulator' | 'adapter' | 'door' | 'files';

export type DeviceMode = 'phone' | 'tv';
export type LocaleMode = 'es' | 'en-US';

export type AccountStatus =
  | 'connected'
  | 'needs_verification'
  | 'needs_login'
  | 'site_error'
  | 'disconnected';

export interface SimLibraryItem {
  id: number;
  slug: string;
  title: string;
  type: 'comic' | 'novel';
  coverUrl: string;
  updatedAt: string;
  bookmarked: boolean;
}

export interface SimHistoryItem {
  chapterId: number;
  seriesId: number;
  seriesSlug: string;
  seriesTitle: string;
  chapterName: string;
  type: 'comic' | 'novel';
  readAt: string;
  markedRead: boolean;
}

export interface SimAccount {
  id: string;
  siteId: 'olympusscan';
  displayName: string;
  status: AccountStatus;
  lastValidatedAt: string | null;
  lastErrorCode: string | null;
  /** Simulated private flag indicating session exists in session_v1:<id> */
  hasPrivateSession: boolean;
  /** Simulated private cookie count (never exposes real values) */
  cookieHosts: string[];
  library: SimLibraryItem[];
  history: SimHistoryItem[];
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  action: string;
  target: string;
  result: string;
  kind: 'info' | 'warning' | 'error' | 'ok';
}

export interface WorkbenchState {
  accounts: SimAccount[];
  auditLog: AuditEntry[];
  device: DeviceMode;
  locale: LocaleMode;
}

export interface EndpointSpec {
  id: string;
  method: 'GET' | 'POST';
  host: string;
  path: string;
  purpose: string;
  auth: 'Requerida' | 'Pública' | 'Opcional';
  liveCheck: string;
}

export interface ClassifierScenario {
  id: string;
  label: string;
  httpStatus: number;
  headers: string;
  bodyPreview: string;
  resultingStatus: AccountStatus;
  errorCode: string | null;
  actionButton: string;
  explanation: string;
  keepsSession: boolean;
}
