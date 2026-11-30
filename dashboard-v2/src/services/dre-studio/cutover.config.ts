export interface CompanyCutoverConfig {
  nome: string;
  empresaId: string;
  cutoverIso: string | null;
  hasFixedBase: boolean;
}

export const COMPANY_CONFIGS: CompanyCutoverConfig[] = [
  { nome: 'Mar Brasil', empresaId: '8w7sxfya', cutoverIso: '2025-06-01', hasFixedBase: true },
  { nome: 'DZM', empresaId: '8w7t3s0f', cutoverIso: '2025-06-01', hasFixedBase: true },
  { nome: 'G2', empresaId: 'g2', cutoverIso: '2026-05-01', hasFixedBase: false },
  { nome: 'Conectius', empresaId: 'conectius', cutoverIso: '2026-07-01', hasFixedBase: true },
  { nome: 'Ybox', empresaId: 'ybox', cutoverIso: null, hasFixedBase: true },
];

const MESES_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const MES_MAP: Record<string, string> = {
  jan: '01',
  fev: '02',
  mar: '03',
  abr: '04',
  mai: '05',
  jun: '06',
  jul: '07',
  ago: '08',
  set: '09',
  out: '10',
  nov: '11',
  dez: '12',
};

export function normalizeCompanyName(raw?: string | null): string {
  const s = String(raw || '').trim();
  const low = s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!low) return '';
  if (low === 'marbr' || low === 'mar br' || low === 'mar brasil' || low === 'marbrasil') {
    return 'Mar Brasil';
  }
  if (low === 'dzm') return 'DZM';
  if (low === 'g2' || low === 'grupo 2') return 'G2';
  if (low === 'conectius') return 'Conectius';
  if (low === 'ybox') return 'Ybox';
  return s;
}

export function getCompanyConfig(empresa?: string | null): CompanyCutoverConfig | undefined {
  const norm = normalizeCompanyName(empresa);
  return COMPANY_CONFIGS.find((c) => c.nome === norm);
}

export function getCompanyCutoverIso(empresa?: string | null): string | null {
  return getCompanyConfig(empresa)?.cutoverIso ?? null;
}

export function getCompanyId(empresa?: string | null): string {
  const cfg = getCompanyConfig(empresa);
  if (cfg) return cfg.empresaId;
  return normalizeCompanyName(empresa)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function periodoLabelToIsoStart(periodo?: string | null): string | null {
  const raw = String(periodo || '').trim();
  if (!raw) return null;

  const isoMatch = /^(\d{4})-(\d{2})/.exec(raw);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    if (year >= 2000 && month >= 1 && month <= 12) {
      return `${isoMatch[1]}-${isoMatch[2]}-01`;
    }
    return null;
  }

  const parts = raw.split('/');
  if (parts.length !== 2) return null;
  const mesKey = parts[0]
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .slice(0, 3);
  const mm = MES_MAP[mesKey];
  if (!mm) return null;

  const rawYear = parts[1].trim();
  if (!/^\d{2,4}$/.test(rawYear)) return null;
  const yearNum = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear);
  if (!Number.isFinite(yearNum) || yearNum < 2000 || yearNum > 2100) return null;
  return `${String(yearNum)}-${mm}-01`;
}

export function isoToPeriodoLabel(iso?: string | null): string | null {
  const raw = String(iso || '').trim();
  const match = /^(\d{4})-(\d{2})/.exec(raw);
  if (!match) return null;
  const yearNum = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11 || !Number.isFinite(yearNum)) return null;
  const yy = String(yearNum).slice(-2);
  return `${MESES_PT[monthIdx]}/${yy}`;
}

export function comparePeriodoLabels(a: string, b: string): number {
  const isoA = periodoLabelToIsoStart(a) || a;
  const isoB = periodoLabelToIsoStart(b) || b;
  return isoA.localeCompare(isoB);
}

export function isBeforeCompanyCutover(empresa?: string | null, isoDate?: string | null): boolean {
  const norm = normalizeCompanyName(empresa);
  const iso = String(isoDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;

  const cutover = getCompanyCutoverIso(norm);
  if (norm === 'Ybox') return true;
  if (!cutover) return false;
  return iso < cutover;
}

export function isAtOrAfterCompanyCutover(empresa?: string | null, isoDate?: string | null): boolean {
  const norm = normalizeCompanyName(empresa);
  const iso = String(isoDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;

  const cutover = getCompanyCutoverIso(norm);
  if (!cutover) return false;
  return iso >= cutover;
}
