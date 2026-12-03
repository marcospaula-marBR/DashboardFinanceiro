import Papa from 'papaparse';
import {
  DreRow,
  DreFilters,
  DreSimulationParams,
  DreCalculatedResult,
  DreMetadata,
  DreStructureItem
} from '@/types/dre';

const MESES_ORDEM = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

/** Períodos anteriores à integração com o Omie (jan/24 a mai/25) já consolidados no snapshot mestre */
export const PRE_JUN25_PERIODS = new Set([
  'Jan/24', 'Fev/24', 'Mar/24', 'Abr/24', 'Mai/24', 'Jun/24',
  'Jul/24', 'Ago/24', 'Set/24', 'Out/24', 'Nov/24', 'Dez/24',
  'Jan/25', 'Fev/25', 'Mar/25', 'Abr/25', 'Mai/25'
]);

/** Períodos históricos de Conectius já consolidados na base mestre (Jan/24 a Jun/26) */
export const CONECTIUS_HISTORICAL_PERIODS = new Set([
  ...PRE_JUN25_PERIODS,
  'Jun/25', 'Jul/25', 'Ago/25', 'Set/25', 'Out/25', 'Nov/25', 'Dez/25',
  'Jan/26', 'Fev/26', 'Mar/26', 'Abr/26', 'Mai/26', 'Jun/26'
]);

// Estrutura DRE inlinada — elimina dependência de fetch em produção
export const DEFAULT_DRE_ESTRUTURA: DreStructureItem[] = [
  { titulo: 'Receita Bruta de Vendas', tipo: 'linha', categorias: ['Receita Bruta de Vendas'] },
  { titulo: 'Receitas Indiretas', tipo: 'linha', categorias: ['Receitas Indiretas'] },
  { titulo: 'Total Entradas Operacionais', tipo: 'card', var: 'total_entradas' },
  { titulo: '', tipo: 'divisor' },
  { titulo: 'Outras Receitas', tipo: 'linha', categorias: ['Outras Receitas'] },
  { titulo: 'Receitas Financeiras', tipo: 'linha', categorias: ['Receitas Financeiras'] },
  { titulo: 'Honorários', tipo: 'linha', categorias: ['Honorários'] },
  { titulo: 'Juros e Devoluções', tipo: 'linha', categorias: ['Juros e devoluções'] },
  { titulo: 'Recuperação de Despesas Variáveis', tipo: 'linha', categorias: ['Recuperação de Despesas Variáveis'] },
  { titulo: 'Outras Entradas', tipo: 'card', var: 'outras_entradas' },
  { titulo: '', tipo: 'divisor' },
  { titulo: 'Impostos', tipo: 'linha', categorias: ['Impostos'] },
  { titulo: 'Provisão IRPJ e CSSL Trimestral', tipo: 'linha', categorias: ['Provisão - IRPJ e CSSL Trimestral'] },
  { titulo: 'Total de Impostos', tipo: 'card', var: 'total_impostos' },
  { titulo: '', tipo: 'divisor' },
  { titulo: 'Credenciado Operacional', tipo: 'linha', categorias: ['Credenciado Operacional', 'Adiantamento - Credenciado Operacional'] },
  { titulo: 'Terceirização de Mão de Obra', tipo: 'linha', categorias: ['Terceirização de Mão de Obra'] },
  { titulo: 'CLTs', tipo: 'linha', categorias: ['Despesas com Pessoal'] },
  { titulo: 'Custo dos Serviços Prestados', tipo: 'linha', categorias: ['Custo dos Serviços Prestados', 'Divisão de Lucro'] },
  { titulo: 'Deduções de Receita', tipo: 'linha', categorias: ['Deduções de Receita', 'Deduções de Receitas'] },
  { titulo: 'Preventiva - B2G', tipo: 'linha', categorias: ['Preventiva - B2G', 'Manutenção Preventiva'] },
  { titulo: 'Corretiva - B2G', tipo: 'linha', categorias: ['Corretiva - B2G', 'Manutenção Corretiva'] },
  { titulo: 'Outros Custos', tipo: 'linha', categorias: ['Outros Custos'] },
  { titulo: 'Total Custos Operacionais', tipo: 'card', var: 'total_custos' },
  { titulo: '', tipo: 'divisor' },
  { titulo: 'Credenciado Administrativo', tipo: 'linha', categorias: ['Credenciado Administrativo', 'Adiantamento - Credenciado Administrativo'] },
  { titulo: 'Adiantamentos - Parcelados', tipo: 'linha', categorias: ['Adiantamentos - Parcelados'] },
  { titulo: 'Credenciado TI', tipo: 'linha', categorias: ['Credenciado TI', 'Adiantamento - Credenciado TI'] },
  { titulo: 'Despesas Administrativas', tipo: 'linha', categorias: ['Despesas Administrativas'] },
  { titulo: 'Despesas de Vendas e Marketing', tipo: 'linha', categorias: ['Despesas de Vendas e Marketing'] },
  { titulo: 'Despesas Financeiras', tipo: 'linha', categorias: ['Despesas Financeiras'] },
  { titulo: 'Outros Tributos', tipo: 'linha', categorias: ['Outros Tributos'] },
  { titulo: 'Despesas Eventuais', tipo: 'linha', categorias: ['Jurídico'] },
  { titulo: 'Despesas Variáveis', tipo: 'linha', categorias: ['Despesas Variáveis'] },
  { titulo: 'Intermediação de Negócios', tipo: 'hidden', categorias: ['Intermediação de Negócios'] },
  { titulo: 'Total Despesas Rateadas', tipo: 'card', var: 'total_despesas' },
  { titulo: '', tipo: 'divisor' },
  { titulo: 'Consórcios a contemplar', tipo: 'linha', categorias: ['Consórcios - a contemplar'] },
  { titulo: 'Serviços', tipo: 'linha', categorias: ['Serviços'] },
  { titulo: 'Ativos', tipo: 'linha', categorias: ['Ativos'] },
  { titulo: 'Aplicações Financeiras', tipo: 'linha', categorias: ['Renda Fixa'] },
  { titulo: 'Total Investimentos', tipo: 'card', var: 'total_investimentos' },
  { titulo: '', tipo: 'divisor' },
  { titulo: 'Total Saídas', tipo: 'card', var: 'total_saidas' },
  { titulo: 'Lucro antes do FCL', tipo: 'card', var: 'resultado' },
  { titulo: 'Fluxo de Caixa Livre FCL', tipo: 'card', var: 'fcl' },
  { titulo: 'Lucro s/ Receita Operacional', tipo: 'card_percentual', var: 'perc_lucro' },
  { titulo: 'FCL s/ Receita Operacional', tipo: 'card_percentual', var: 'perc_fcl' },
  { titulo: 'Distribuição de Dividendos', tipo: 'hidden', var: 'dividendos', categorias: ['Distribuição de Dividendos', 'Dividendos'] },
  { titulo: 'Mútuo - Saídas', tipo: 'hidden', categorias: ['Mútuo - Saídas'] },
  { titulo: 'Mútuo - Entradas', tipo: 'hidden', categorias: ['Mútuo - Entradas'] },
  { titulo: 'Intermediação de Negócios - Receitas', tipo: 'hidden', categorias: ['Intermediação de Negócios - Receitas'] },
  { titulo: 'Pessoal', tipo: 'card', var: 'pessoal', categorias: ['Despesas com Pessoal', 'Credenciado Administrativo', 'Adiantamento - Credenciado Administrativo', 'Credenciado TI', 'Adiantamento - Credenciado TI', 'Credenciado Operacional', 'Adiantamento - Credenciado Operacional'] },
  { titulo: 'Corretiva', tipo: 'card', var: 'corretiva', categorias: ['Corretiva - B2G', 'Manutenção Corretiva'] },
  { titulo: 'Preventiva', tipo: 'card', var: 'preventiva', categorias: ['Preventiva - B2G', 'Manutenção Preventiva'] },
];


const normalizeMes = (mes: string) => mes.trim().charAt(0).toUpperCase() + mes.trim().slice(1).toLowerCase();
const toTitleCase = (str: string) => str.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
// Normaliza string para comparação: remove acentos (NFD), converte para minúsculas e remove sufixo 's' no final da string.
// Resolve incompatibilidades de acentos/encodings e variações de singular/plural (ex: receita/receitas, entrada/entradas).
export const normalizeForCompare = (s: string): string => {
  let norm = (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (norm.endsWith('s')) norm = norm.slice(0, -1);
  return norm;
};

export const DEPARTAMENTOS_MAP: Record<string, string> = {
  "Capina Eltrica / MAM / Crestani / Zasso": "Capina Elétrica / Mam / Crestani / Zasso",
  "Capina Elétrica / MAM / Crestani / Zasso": "Capina Elétrica / Mam / Crestani / Zasso",
  "Capina Eltrica / Mam / Crestani / Zasso": "Capina Elétrica / Mam / Crestani / Zasso",
  "Capina Eletrica / Mam / Crestani / Zasso": "Capina Elétrica / Mam / Crestani / Zasso",
  "Capina Elétrica / Mam / Crestani / Zasso": "Capina Elétrica / Mam / Crestani / Zasso",
  "DZM - Imveis Guilhermina": "DZM - Imóveis Guilhermina",
  "Dzm - Imveis Guilhermina": "DZM - Imóveis Guilhermina",
  "DZM - Imóveis Guilhermina": "DZM - Imóveis Guilhermina",
  "DZM - Terceirizao": "DZM - Terceirização",
  "Dzm - Terceirizao": "DZM - Terceirização",
  "DZM - Terceirização": "DZM - Terceirização",
  "DZM - Locao 647": "DZM - Locação 647",
  "Dzm - Locao 647": "DZM - Locação 647",
  "DZM - Mar Brasil - Climatizao": "DZM - Mar Brasil - Climatização",
  "Dzm - Mar Brasil - Climatizao": "DZM - Mar Brasil - Climatização",
  "DZM - Ribeirpolis - Galpo 0643": "DZM - Ribeirópolis - Galpão 0643",
  "Dzm - Ribeirpolis - Galpo 0643": "DZM - Ribeirópolis - Galpão 0643",
  "So Paulo CMSP CSP 274/2024 03/2025": "São Paulo Cmsp Csp 274/2024 03/2025",
  "So Paulo Cmsp Csp 274/2024 03/2025": "São Paulo Cmsp Csp 274/2024 03/2025",
  "São Paulo CMSP CSP 274/2024 03/2025": "São Paulo Cmsp Csp 274/2024 03/2025",
  "São Paulo Cmsp Csp 274/2024 03/2025": "São Paulo Cmsp Csp 274/2024 03/2025",
  "So Paulo Crsn Psp 6018/2025": "São Paulo Crsn Psp 6018/2025"
};

export const PROJETOS_MAP: Record<string, string> = {
  "Bertioga Seduc 378/2024 (Inativo)": "Bertioga Seduc 378/2024 54/2024",
  "Bertioga Seduc 378/2024 54/2024 (Inativo)": "Bertioga Seduc 378/2024 54/2024",
  "Bertioga Seduc 378/2024": "Bertioga Seduc 378/2024 54/2024",
  "Bertioga SEDUC 378/2024 54/2024 (Inativo)": "Bertioga Seduc 378/2024 54/2024",
  "Bertioga Seduc 378/2024 54/2024": "Bertioga Seduc 378/2024 54/2024",
  "Bertioga Sesap 1390/2024 71/2024 (Inativo)": "Bertioga Sesap 1390/2024 71/2024",
  "Bertioga Sesap 1390/2024 71/2024": "Bertioga Sesap 1390/2024 71/2024",
  "Capina Eltrica / Mam / Crestani / Zasso": "Capina Elétrica / Mam / Crestani / Zasso",
  "Dzm - Imveis Guilhermina": "Dzm - Imóveis Guilhermina",
  "Dzm - Terceirizao": "Dzm - Terceirização",
  "So Paulo Cmsp Csp 274/2024 03/2025": "São Paulo Cmsp Csp 274/2024 03/2025"
};

export const CATEGORIAS_MAP: Record<string, string> = {
  "Cursos e treinamentos (inativo)": "Cursos e treinamentos",
  "Cursos e treinamentos (inativa)": "Cursos e treinamentos",
  "Cursos e Treinamentos (inativa)": "Cursos e treinamentos",
  "Cursos e Treinamentos": "Cursos e treinamentos",
  "Custo dos Servios Prestados": "Custo dos Serviços Prestados",
  "Honorários Jurídico": "Honorários advocatícios",
  "Honorórios advocatícios": "Honorários advocatícios",
  "Manutenção de Veículos": "Manutenção de veículos",
  "Manutenção de veiculos": "Manutenção de veículos",
  "Pedágio": "Pedágio e/ou Cobrança automática (TAG)",
  "Pedágio / TAG": "Pedágio e/ou Cobrança automática (TAG)",
  "Pedágio e/ou Cobrança automática (TAG)": "Pedágio e/ou Cobrança automática (TAG)",
  "Proviso - IRPJ e CSSL Trimestral": "Provisão - IRPJ e CSSL Trimestral",
  "Recuperao de Despesas Variveis": "Recuperação de Despesas Variáveis",
  "Despesas Variveis": "Despesas Variáveis",
  "Dedues de Receita": "Deduções de Receita",
  "Consrcios - a contemplar": "Consórcios - a contemplar",
  "Plano de Sade": "Plano de Saúde",
  "Telefonia Móvel e/ou Fixa": "Telefonia móvel e/ou fixa",
  "Telefonia móvel e/ou fixa": "Telefonia móvel e/ou fixa",
  "Táxi e/ou Aplicativos de transporte": "Táxi e/ou aplicativos de transporte",
  "Táxi e/ou aplicativos de transporte": "Táxi e/ou aplicativos de transporte"
};

const CORRUPTED_TEXT_PATTERNS: Array<[RegExp, string | ((substring: string) => string)]> = [
  [/Alimenta[\uFFFDçcãa]{0,5}o\s*\/\s*Refei[\uFFFDçcãa]{0,5}o/gi, 'Alimentação/Refeição'],
  [/\bLicen(?:\uFFFD+|c)?a\b/gi, (m) => (m[0] === 'l' ? 'licença' : 'Licença')],
  [/Capina\s+El(?:\uFFFD+|e)?trica/gi, 'Capina Elétrica'],
  [/\bS(?:\uFFFD+)?o\s+Paulo\b/gi, 'São Paulo'],
  [/Im(?:\uFFFD+)?veis\s+Guilhermina/gi, 'Imóveis Guilhermina'],
  [/Terceiriza(?:\uFFFD+)?o/gi, 'Terceirização'],
  [/Custo\s+dos\s+Servi(?:\uFFFD+)?os\s+Prestados/gi, 'Custo dos Serviços Prestados'],
  [/Provis(?:\uFFFD+)?o(?=\s*-\s*IRPJ)/gi, 'Provisão'],
  [/Recupera(?:\uFFFD+)?o\s+de\s+Despesas\s+Vari(?:\uFFFD+)?veis/gi, 'Recuperação de Despesas Variáveis'],
  [/Despesas\s+Vari(?:\uFFFD+)?veis/gi, 'Despesas Variáveis'],
  [/Dedu(?:\uFFFD+)?es\s+de\s+Receita/gi, 'Deduções de Receita'],
  [/Cons(?:\uFFFD+)?rcios\s*-\s*a\s+contemplar/gi, 'Consórcios - a contemplar'],
  [/Plano\s+de\s+Sa(?:\uFFFD+)?de/gi, 'Plano de Saúde'],
  [/Loca(?:\uFFFD+)?o\s+647/gi, 'Locação 647'],
  [/Loca(?:\uFFFD+)?o\s+Oftalmol(?:\uFFFD+)?gico/gi, 'Locação Oftalmológico'],
  [/Climatiza(?:\uFFFD+)?o/gi, 'Climatização'],
  [/Ribeir(?:\uFFFD+)?polis/gi, 'Ribeirópolis'],
  [/\bGalp(?:\uFFFD+)?o\b/gi, 'Galpão'],
  [/\bJur(?:\uFFFD+)?dico\b/gi, (m) => (m[0] === 'j' ? 'jurídico' : 'Jurídico')],
  [/Juros\s+e\s+devolu(?:\uFFFD+)?es/gi, 'Juros e devoluções'],
  [/M(?:\uFFFD+)?o\s+de\s+Obra/gi, 'Mão de Obra'],
  [/\bServi(?:\uFFFD+)?os\b/gi, (m) => (m[0] === 's' ? 'serviços' : 'Serviços')],
  [/Servi\uFFFD+os?/gi, (m) => (m.endsWith('s') || m.endsWith('S') ? 'Serviços' : 'Serviço')],
  [/Manuten\uFFFD+o/gi, 'Manutenção'],
  [/Inform\uFFFD+tica/gi, 'Informática'],
  [/M\uFFFD+quinas/gi, 'Máquinas'],
  [/Acess\uFFFD+rios/gi, 'Acessórios'],
  [/Ve\uFFFD+culos/gi, (m) => (m[0] === 'v' ? 'veículos' : 'Veículos')],
  [/Loca\uFFFD+o/gi, 'Locação'],
  [/Provis\uFFFD+o/gi, 'Provisão'],
  [/Distribui\uFFFD+o/gi, 'Distribuição'],
  [/Intermedia\uFFFD+o/gi, 'Intermediação'],
  [/Neg\uFFFD+cios/gi, 'Negócios'],
  [/Divis\uFFFD+o/gi, 'Divisão'],
  [/Honor\uFFFD+rios/gi, 'Honorários'],
  [/Devolu\uFFFD+es/gi, 'Devoluções'],
  [/M\uFFFD+tuo/gi, 'Mútuo'],
  [/Sa\uFFFD+das/gi, 'Saídas'],
  [/Participa\uFFFD+es/gi, 'Participações'],
  [/Tribut\uFFFD+rias?/gi, (m) => (m.endsWith('s') || m.endsWith('S') ? 'Tributárias' : 'Tributária')],
  [/A\uFFFD+ucar/gi, 'Açúcar'],
  [/P\uFFFD+o/gi, 'Pão'],
];

const EXTRA_MOJIBAKE_C1_REPLACEMENTS: Record<string, string> = {
  '\u00C3\u0081': 'Á', '\u00C3\u0083': 'Ã', '\u00C3\u0087': 'Ç',
  '\u00C3\u008A': 'Ê', '\u00C3\u008D': 'Í', '\u00C3\u0093': 'Ó',
  '\u00C3\u009A': 'Ú', '\u00C3\u00A0': 'à', '\u00C3\u00AD': 'í'
};

export const fixMojibake = (str: string): string => {
  if (!str) return '';
  let result = String(str).trim();
  try {
    if (/[\u00C2\u00C3][\u0080-\u00BF]/.test(result)) {
      const decoded = decodeURIComponent(escape(result));
      if (decoded && !/[\u00C2\u00C3][\u0080-\u00BF]/.test(decoded)) {
        result = decoded.trim();
      }
    }
  } catch {}

  const replacements: Record<string, string> = {
    'Ã£': 'ã', 'Ã¡': 'á', 'Ã ': 'à', 'Ã¢': 'â', 'Ã¤': 'ä',
    'Ã©': 'é', 'Ã¨': 'è', 'Ãª': 'ê', 'Ã«': 'ë',
    'Ã­': 'í', 'Ã¬': 'ì', 'Ã®': 'î', 'Ã¯': 'ï',
    'Ã³': 'ó', 'Ã²': 'ò', 'Ã´': 'ô', 'Ãµ': 'õ', 'Ã¶': 'ö',
    'Ãº': 'ú', 'Ã¹': 'ù', 'Ã»': 'û', 'Ã¼': 'ü',
    'Ã§': 'ç', 'Ã±': 'ñ',
    'Ãƒ': 'Ã', 'Ã': 'Á', 'Ã€': 'À', 'Ã‚': 'Â',
    'Ã‰': 'É', 'Ãˆ': 'È', 'ÃŠ': 'Ê',
    'Ã': 'Í', 'ÃŒ': 'Ì', 'ÃŽ': 'Î',
    'Ã“': 'Ó', 'Ã’': 'Ò', 'Ã”': 'Ô', 'Ã•': 'Õ',
    'Ãš': 'Ú', 'Ã™': 'Ù', 'Ã›': 'Û',
    'Ã‡': 'Ç',
    'Âº': 'º', 'Âª': 'ª', 'Â§': '§', 'Â°': '°'
  };

  for (const [bad, good] of Object.entries({ ...replacements, ...EXTRA_MOJIBAKE_C1_REPLACEMENTS })) {
    if (result.includes(bad)) {
      result = result.split(bad).join(good);
    }
  }

  for (const [pattern, replacement] of CORRUPTED_TEXT_PATTERNS) {
    result = typeof replacement === 'string'
      ? result.replace(pattern, replacement)
      : result.replace(pattern, replacement);
  }

  return result.trim();
};

/**
 * Identifica lançamentos de Custo Médio (CMC) das Vendas para exclusão determinística
 * dos cálculos da DRE, alinhado à regra oficial do DRE Studio (isCmcIgnored).
 */
export const isCmcDreItem = (categoria?: string | null, contaDre?: string | null): boolean => {
  for (const raw of [categoria, contaDre]) {
    const norm = fixMojibake(String(raw || ''))
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    if (!norm) continue;
    if (/\bcmc\b/.test(norm) || norm.includes('custo medio')) {
      return true;
    }
  }
  return false;
};

export interface DreComposicaoItem {
  name: string;
  value: number;
}

/**
 * Monta os dados de composição de custos e despesas para os gráficos da DRE (/dre e impressão),
 * mantendo 'Adiantamentos - Parcelados' separado de 'Credenciados' e 'Pessoal (CLTs)'.
 */
export const buildDreComposicaoData = (totais: Record<string, number>): DreComposicaoItem[] => {
  return [
    {
      name: 'Credenciados',
      value:
        (totais['Credenciado Operacional'] || 0) +
        (totais['Credenciado Administrativo'] || 0) +
        (totais['Credenciado TI'] || 0),
    },
    { name: 'Adiantamentos - Parcelados', value: totais['Adiantamentos - Parcelados'] || 0 },
    { name: 'Pessoal (CLTs)', value: totais['CLTs'] || 0 },
    { name: 'Terceirização', value: totais['Terceirização de Mão de Obra'] || 0 },
    { name: 'Desp. Admin.', value: totais['Despesas Administrativas'] || 0 },
    { name: 'Desp. Variáveis', value: totais['Despesas Variáveis'] || 0 },
    { name: 'Preventiva', value: totais['Preventiva - B2G'] || 0 },
    { name: 'Corretiva', value: totais['Corretiva - B2G'] || 0 },
  ]
    .filter((d) => Number.isFinite(d.value) && d.value > 0)
    .sort((a, b) => b.value - a.value);
};

export const normalizeEmpresa = (empresa: string): string => {
  const clean = fixMojibake(empresa);
  const norm = clean.trim().toUpperCase();
  if (norm.includes('CONECTIUS')) return 'Conectius';
  if (norm.includes('MAR BRASIL') || norm.includes('MARBR') || norm.includes('MAR BR') || norm === 'MAR_BR') return 'MarBR';
  if (norm.includes('DZM') || norm.includes('D.Z.M') || norm.includes('D Z M')) return 'DZM';
  if (norm.includes('YBOX') || norm.includes('Y BOX')) return 'Ybox';
  if (norm.includes('G2') || norm.includes('G 2')) return 'G2';
  return clean || 'Geral';
};

export const normalizeDepartamento = (raw?: string, applyTitleCase = true): string => {
  const clean = fixMojibake(raw || '');
  if (!clean) return '';
  const mapped = DEPARTAMENTOS_MAP[clean] || DEPARTAMENTOS_MAP[toTitleCase(clean)] || clean;
  const fixedMapped = fixMojibake(mapped);
  return applyTitleCase ? toTitleCase(fixedMapped) : fixedMapped;
};

export const normalizeProjeto = (raw?: string, applyTitleCase = true): string => {
  const clean = fixMojibake(raw || '');
  if (!clean) return '';
  const mapped = PROJETOS_MAP[clean] || PROJETOS_MAP[toTitleCase(clean)] || clean;
  const fixedMapped = fixMojibake(mapped);
  return applyTitleCase ? toTitleCase(fixedMapped) : fixedMapped;
};

export const normalizeContaDre = (raw?: string): string => {
  return fixMojibake(raw || '').replace(/^[\d.]+\s*/, '').trim();
};

export const normalizeCategoria = (raw?: string, fallbackContaDre?: string): string => {
  const clean = fixMojibake(raw || '');
  const normalized = fixMojibake(CATEGORIAS_MAP[clean] || clean);
  const upper = normalized.trim().toUpperCase();
  if (!upper || upper === 'N/D' || upper === 'ND' || upper === 'SEM CATEGORIA') {
    return fallbackContaDre ? normalizeContaDre(fallbackContaDre) : normalized;
  }
  return normalized;
};

export const sanitizeDreRow = (row: DreRow): DreRow => {
  const empresa = normalizeEmpresa(row.Empresa ? String(row.Empresa) : 'Geral');
  const contaDre = normalizeContaDre(row.ContaDRE ? String(row.ContaDRE) : 'Sem Conta DRE') || 'Sem Conta DRE';
  const departamento = normalizeDepartamento(row.Departamento ? String(row.Departamento) : 'Sem Departamento') || 'Sem Departamento';
  const projeto = normalizeProjeto(row.Projeto ? String(row.Projeto) : 'Sem Projeto') || 'Sem Projeto';
  const categoria = normalizeCategoria(row.Categoria ? String(row.Categoria) : '', contaDre) || contaDre;
  const fornecedor = fixMojibake(row.Fornecedor ? String(row.Fornecedor) : 'Sem Fornecedor') || 'Sem Fornecedor';
  const contaCorrente = fixMojibake(row.ContaCorrente ? String(row.ContaCorrente) : 'Sem Conta Corrente') || 'Sem Conta Corrente';

  return {
    ...row,
    Empresa: empresa,
    Departamento: departamento,
    ContaDRE: contaDre,
    Projeto: projeto,
    Categoria: categoria,
    Fornecedor: fornecedor,
    ContaCorrente: contaCorrente
  };
};

const sanitizeFilterValues = (arr: string[] | undefined, normalizer: (v: string) => string): string[] =>
  Array.from(new Set((arr || []).map(v => normalizer(v)).filter(Boolean)));

export const sanitizeDreFilters = (filters: DreFilters): DreFilters => ({
  ...filters,
  empresas: sanitizeFilterValues(filters.empresas, normalizeEmpresa),
  departamentos: sanitizeFilterValues(filters.departamentos, v => normalizeDepartamento(v)),
  contasDre: sanitizeFilterValues(filters.contasDre, normalizeContaDre),
  projetos: sanitizeFilterValues(filters.projetos, v => normalizeProjeto(v)),
  categorias: sanitizeFilterValues(filters.categorias, v => normalizeCategoria(v)),
  fornecedores: sanitizeFilterValues(filters.fornecedores, fixMojibake),
  contasCorrentes: sanitizeFilterValues(filters.contasCorrentes, fixMojibake)
});

export class DreService {
  static hasEncodingCorruption(results: Papa.ParseResult<any>): boolean {
    const isBadText = (v: unknown): boolean =>
      typeof v === 'string' &&
      (v.includes('\uFFFD') || /[\u00C2\u00C3][\u0080-\u00BF\u0192\u201A-\u203A]/.test(v));

    if (results.meta.fields?.some(isBadText)) {
      return true;
    }

    const rows = Array.isArray(results.data) ? results.data : [];
    const sampleLimit = Math.min(rows.length, 200);
    for (let i = 0; i < sampleLimit; i++) {
      const row = rows[i];
      if (!row || typeof row !== 'object') continue;
      for (const val of Object.values(row)) {
        if (isBadText(val)) return true;
      }
    }
    return false;
  }

  /**
   * LAYER 1: PARSING
   * Realiza a leitura e conversão robusta do CSV (ISO-8859-1 -> UTF-8 fallback)
   */
  static parseCSV(file: File): Promise<any[]> {
    return new Promise((resolve, reject) => {
      // 1. Tentar ler como UTF-8 primeiro (padrão de arquivos modernos)
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        encoding: "UTF-8",
        delimiter: ";",
        complete: (results) => {
          const headerCount = results.meta.fields ? results.meta.fields.length : 0;
          const hasCorrupted = DreService.hasEncodingCorruption(results);

          if (headerCount >= 3 && !hasCorrupted) {
            resolve(results.data);
            return;
          }

          // Fallback 1: Tentar UTF-8 com vírgula
          Papa.parse(file, {
            header: true,
            skipEmptyLines: true,
            encoding: "UTF-8",
            delimiter: ",",
            complete: (commaResults) => {
              const commaHeaderCount = commaResults.meta.fields ? commaResults.meta.fields.length : 0;
              const commaHasCorrupted = DreService.hasEncodingCorruption(commaResults);
              if (commaHeaderCount >= 3 && !commaHasCorrupted) {
                resolve(commaResults.data);
                return;
              }
              
              // Fallback 2: Tentar ISO-8859-1 com ponto e vírgula
              Papa.parse(file, {
                header: true,
                skipEmptyLines: true,
                encoding: "ISO-8859-1",
                delimiter: ";",
                complete: (isoResults) => {
                  const isoHeaderCount = isoResults.meta.fields ? isoResults.meta.fields.length : 0;
                  if (isoHeaderCount >= 3) {
                    resolve(isoResults.data);
                    return;
                  }
                  
                  // Fallback 3: Tentar ISO-8859-1 com vírgula
                  Papa.parse(file, {
                    header: true,
                    skipEmptyLines: true,
                    encoding: "ISO-8859-1",
                    delimiter: ",",
                    complete: (isoCommaResults) => resolve(isoCommaResults.data),
                    error: (err) => reject(err)
                  });
                },
                error: (err) => reject(err)
              });
            },
            error: (err) => reject(err)
          });
        },
        error: (err) => reject(err)
      });
    });
  }

  /**
   * LAYER 2: NORMALIZATION
   * Padroniza colunas, filtra linhas vazias e extrai metadados estruturais
   */
  static normalizeData(rawData: any[]): { data: DreRow[], metadata: DreMetadata } {
    // 1. Detectar se o arquivo é transacional bruto (possui colunas de Data e Valor)
    const firstRow = rawData[0] || {};
    const keys = Object.keys(firstRow).map(k => k.trim().toLowerCase());
    const isTransactional = keys.some(k => k.includes('data')) && keys.some(k => k.includes('valor'));

    if (isTransactional) {
      let colEmpresa = '';
      let colDept = '';
      let colContaDRE = '';
      let colProjeto = '';
      let colCategoria = '';
      let colData = '';
      let colValor = '';
      let colFornecedor = '';
      let colContaCorrente = '';

      const allHeaderKeys = Object.keys(firstRow);

      // 1. Detecção posicional de alta precisão (Layout padrão Omie: Col U / índice 20 = Conta Corrente, Col X / índice 23 = Cliente ou Fornecedor)
      if (allHeaderKeys.length >= 24) {
        const kU = allHeaderKeys[20]; // Coluna U
        const kX = allHeaderKeys[23]; // Coluna X
        if (kU && (kU.toLowerCase().includes('conta') || kU.toLowerCase().includes('banco')) && !kU.toLowerCase().includes('tipo')) {
          colContaCorrente = kU;
        }
        if (kX && (kX.toLowerCase().includes('fornecedor') || kX.toLowerCase().includes('cliente')) && !kX.toLowerCase().startsWith('tag')) {
          colFornecedor = kX;
        }
      }

      // 2. Mapeamento por nome de cabeçalho
      allHeaderKeys.forEach(key => {
        const cleanKey = key.trim().replace(/["']/g, '');
        const lowerKey = cleanKey.toLowerCase();
        
        // Ignora tags binárias e tipos de conta
        if (lowerKey.startsWith('tag') || lowerKey.includes('tag -') || lowerKey.includes('tag_') || lowerKey.includes('tipo da conta') || lowerKey.includes('tipo de conta') || lowerKey.includes('tipo conta')) {
          return;
        }

        // Mapeamento flexível das colunas transacionais com prioridade precisa
        if (lowerKey.includes('empresa') || lowerKey.includes('fantasia') || lowerKey.includes('razão') || lowerKey === 'empresa') {
          if (!colEmpresa || lowerKey.includes('fantasia')) {
            colEmpresa = key;
          }
        } else if (lowerKey === 'departamento' || lowerKey === 'departamento_dre' || lowerKey === 'departamento dre' || lowerKey.includes('departamento')) {
          if (!colDept) colDept = key;
        } else if (lowerKey === 'conta do dre' || lowerKey === 'conta dre' || lowerKey === 'contadre' || lowerKey === 'conta_dre' || lowerKey.includes('conta do dre')) {
          if (!colContaDRE || lowerKey === 'conta do dre' || lowerKey === 'conta dre') colContaDRE = key;
        } else if (lowerKey === 'projeto' || lowerKey.includes('projeto')) {
          if (!colProjeto || lowerKey === 'projeto') colProjeto = key;
        } else if (lowerKey === 'categoria' || lowerKey.includes('categoria')) {
          if (!colCategoria || lowerKey === 'categoria') colCategoria = key;
        } else if (lowerKey === 'data' || lowerKey === 'data (completa)' || lowerKey.includes('data')) {
          if (!colData || lowerKey === 'data' || lowerKey === 'data (completa)') colData = key;
        } else if (lowerKey === 'valor' || lowerKey.includes('valor')) {
          if (!colValor || lowerKey === 'valor') colValor = key;
        }
        
        // Fornecedor / Cliente (Coluna X)
        if (!colFornecedor && (lowerKey === 'cliente ou fornecedor' || lowerKey === 'cliente/fornecedor' || lowerKey === 'cliente_fornecedor' || lowerKey === 'fornecedor' || lowerKey.includes('cliente ou fornecedor'))) {
          colFornecedor = key;
        }
        
        // Conta Corrente / Banco (Coluna U - NUNCA Coluna V / Tipo da Conta)
        if (!colContaCorrente && (lowerKey === 'conta corrente' || lowerKey === 'conta_corrente' || lowerKey === 'banco' || lowerKey === 'conta bancaria')) {
          colContaCorrente = key;
        }
      });

      // Detecção inteligente do formato de data predominante (MM/DD/YYYY vs DD/MM/YYYY)
      let detectedFormat: 'MM/DD' | 'DD/MM' | 'UNKNOWN' = 'UNKNOWN';
      for (let i = 0; i < Math.min(rawData.length, 200); i++) {
        const dStr = colData ? rawData[i][colData]?.toString().trim() : '';
        if (dStr) {
          const parts = dStr.split('/');
          if (parts.length === 3) {
            const p0 = parseInt(parts[0], 10);
            const p1 = parseInt(parts[1], 10);
            if (p0 > 12 && p1 <= 12) {
              detectedFormat = 'DD/MM';
              break;
            } else if (p1 > 12 && p0 <= 12) {
              detectedFormat = 'MM/DD';
              break;
            }
          }
        }
      }

      // Agrupar as transações e pivotear
      const pivotMap = new Map<string, {
        Empresa: string;
        Departamento: string;
        ContaDRE: string;
        Projeto: string;
        Categoria: string;
        Fornecedor: string;
        ContaCorrente: string;
        valores: Record<string, number>;
      }>();

      const MESES_ORDEM = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

      rawData.forEach(row => {
        const dataStr = colData ? row[colData]?.toString().trim() : '';
        const valorStr = colValor ? row[colValor]?.toString().trim() : '0';
        if (!dataStr) return;

        // Parse do valor (converte formato brasileiro ex: -1065,5 ou -1.065,50 para float)
        const valor = Math.abs(parseFloat(valorStr.replace(/\./g, '').replace(',', '.')));
        if (isNaN(valor)) return;

        // Parse da data (Suporta MM/DD/YYYY padrão Omie ou DD/MM/YYYY padrão brasileiro)
        let mesLabel = '';
        const partes = dataStr.split('/');
        if (partes.length === 3) {
          let num1 = parseInt(partes[0], 10);
          let num2 = parseInt(partes[1], 10);
          let anoCompleto = partes[2].trim().split(' ')[0]; // Remove qualquer componente de hora (ex: "2026 00:00" -> "2026")
          
          let mes = num1;
          if (detectedFormat === 'MM/DD') {
            mes = num1;
          } else if (detectedFormat === 'DD/MM') {
            mes = num2;
          } else {
            if (num1 > 12 && num2 <= 12) mes = num2;
            else if (num2 > 12 && num1 <= 12) mes = num1;
            else mes = num1;
          }
          
          if (mes >= 1 && mes <= 12) {
            const mesNome = MESES_ORDEM[mes - 1];
            // Garante ano de 2 dígitos (ex: "2026" -> "26", ou se já for "26", mantém "26")
            const anoCurto = anoCompleto.length === 4 ? anoCompleto.slice(-2) : anoCompleto;
            mesLabel = `${mesNome}/${anoCurto}`;
          }
        } else {
          const d = new Date(dataStr);
          if (!isNaN(d.getTime())) {
            const mesNome = MESES_ORDEM[d.getMonth()];
            const anoCurto = d.getFullYear().toString().slice(-2);
            mesLabel = `${mesNome}/${anoCurto}`;
          }
        }

        if (!mesLabel) return;

        const emp = colEmpresa ? fixMojibake(row[colEmpresa]?.toString().trim()) : 'Geral';
        const dep = colDept ? fixMojibake(row[colDept]?.toString().trim()) : 'Sem Departamento';
        const cDre = colContaDRE ? fixMojibake(row[colContaDRE]?.toString().trim()) : 'Sem Conta DRE';
        const proj = colProjeto ? fixMojibake(row[colProjeto]?.toString().trim()) : 'Sem Projeto';
        const cat = colCategoria ? fixMojibake(row[colCategoria]?.toString().trim()) : 'Sem Categoria';
        const forn = colFornecedor ? fixMojibake(row[colFornecedor]?.toString().trim()) : 'Sem Fornecedor';
        const cCorr = colContaCorrente ? fixMojibake(row[colContaCorrente]?.toString().trim()) : 'Sem Conta Corrente';

        const groupKey = `${emp || 'Geral'}|${dep || 'Sem Departamento'}|${cDre || 'Sem Conta DRE'}|${proj || 'Sem Projeto'}|${cat || 'Sem Categoria'}|${forn || 'Sem Fornecedor'}|${cCorr || 'Sem Conta Corrente'}`;

        if (!pivotMap.has(groupKey)) {
          pivotMap.set(groupKey, {
            Empresa: emp || 'Geral',
            Departamento: dep || 'Sem Departamento',
            ContaDRE: cDre || 'Sem Conta DRE',
            Projeto: proj || 'Sem Projeto',
            Categoria: cat || 'Sem Categoria',
            Fornecedor: forn || 'Sem Fornecedor',
            ContaCorrente: cCorr || 'Sem Conta Corrente',
            valores: {}
          });
        }

        const item = pivotMap.get(groupKey)!;
        item.valores[mesLabel] = (item.valores[mesLabel] || 0) + valor;
      });

      const dataPivoteada: any[] = [];
      pivotMap.forEach(item => {
        const rowObj: any = {
          Empresa: item.Empresa,
          Departamento: item.Departamento,
          ContaDRE: item.ContaDRE,
          Projeto: item.Projeto,
          Categoria: item.Categoria,
          Fornecedor: item.Fornecedor,
          ContaCorrente: item.ContaCorrente
        };
        Object.keys(item.valores).forEach(mes => {
          rowObj[mes] = Math.round(item.valores[mes] * 100) / 100;
        });
        dataPivoteada.push(rowObj);
      });

      rawData = dataPivoteada;
    }

    let data = rawData.map(row => {
      const newRow: any = {};
      Object.keys(row).forEach(key => {
        const cleanKey = key.trim().replace(/["']/g, '');
        if (!cleanKey) return;

        const lowerKey = cleanKey.toLowerCase();
        let finalKey = cleanKey;

        // Mapeamento flexível com prioridade
        if (lowerKey === 'empresa' || lowerKey.includes('minha empresa (nome fantasia)') || lowerKey.includes('minha empresa (razão social)')) {
          finalKey = 'Empresa';
        } else if (lowerKey === 'departamento' || lowerKey === 'departamento_dre' || lowerKey === 'departamento dre') {
          finalKey = 'Departamento';
        } else if (lowerKey === 'conta do dre' || lowerKey === 'conta dre' || lowerKey === 'contadre' || lowerKey === 'conta_dre') {
          finalKey = 'ContaDRE';
        } else if (lowerKey === 'projeto') {
          finalKey = 'Projeto';
        } else if (lowerKey === 'categoria') {
          finalKey = 'Categoria';
        } else if (lowerKey === 'fornecedor' || lowerKey.includes('cliente ou fornecedor') || (lowerKey.includes('fornecedor') && !lowerKey.includes('tag'))) {
          finalKey = 'Fornecedor';
        } else if (lowerKey === 'contacorrente' || lowerKey === 'conta corrente' || lowerKey === 'conta_corrente' || (lowerKey.includes('conta corrente') && !lowerKey.includes('tipo'))) {
          finalKey = 'ContaCorrente';
        }

        newRow[finalKey] = row[key];
      });
      return newRow;
    });

    // Retrocompatibilidade: Se vier planilha antiga com 'Projeto' e 'Categoria' originais,
    // nós os movemos para 'Departamento' e 'ContaDRE' para não quebrar.
    data.forEach(row => {
      if (!row.Departamento && row.Projeto) {
        row.Departamento = row.Projeto;
        row.Projeto = 'Sem Projeto';
      }
      if (!row.ContaDRE && row.Categoria) {
        row.ContaDRE = row.Categoria;
        row.Categoria = 'Sem Categoria';
      }

      // Preenchimento de valores padrões caso venham nulos
      if (!row.Empresa) row.Empresa = 'Geral';
      if (!row.Departamento) row.Departamento = 'Sem Departamento';
      if (!row.ContaDRE) row.ContaDRE = 'Sem Conta DRE';
      if (!row.Projeto) row.Projeto = 'Sem Projeto';
      if (!row.Categoria) row.Categoria = 'Sem Categoria';
      if (!row.Fornecedor) row.Fornecedor = 'Sem Fornecedor';
      if (!row.ContaCorrente) row.ContaCorrente = 'Sem Conta Corrente';
    });

    // Filtrar apenas linhas que possuem dados válidos de Departamento e ContaDRE (Empresa é opcional)
    data = data.filter(row =>
      row['Departamento'] && row['Departamento'].toString().trim() !== '' && 
      row['ContaDRE'] && row['ContaDRE'].toString().trim() !== ''
    );

    data.forEach(row => {
      Object.assign(row, sanitizeDreRow(row));
    });

    // Coleta todas as chaves de meses únicas existentes em todas as linhas da tabela
    const allKeysSet = new Set<string>();
    data.forEach(row => {
      Object.keys(row).forEach(key => {
        if (key.includes('/')) {
          allKeysSet.add(key);
        }
      });
    });
    const validCols = Array.from(allKeysSet);

    const periodos: { col: string, mes: string, ano: string, full: string }[] = [];
    const mapaMeses: Record<string, string> = {};

    validCols.forEach(col => {
      const partes = col.split('/');
      if (partes.length === 2) {
        const mesNormalizado = normalizeMes(partes[0].trim());
        mapaMeses[col] = mesNormalizado;
        periodos.push({ col, mes: mesNormalizado, ano: partes[1].trim(), full: col });
      }
    });

    periodos.sort((a, b) => {
      const yA = parseInt(a.ano) < 100 ? 2000 + parseInt(a.ano) : parseInt(a.ano);
      const yB = parseInt(b.ano) < 100 ? 2000 + parseInt(b.ano) : parseInt(b.ano);
      if (yA !== yB) return yA - yB;
      return MESES_ORDEM.indexOf(a.mes) - MESES_ORDEM.indexOf(b.mes);
    });

    const empresas = Array.from(new Set(data.map(d => d.Empresa).filter(Boolean))).sort() as string[];
    const departamentos = Array.from(new Set(data.map(d => d.Departamento).filter(Boolean))).sort() as string[];
    const contasDre = Array.from(new Set(data.map(d => d.ContaDRE).filter(Boolean))).sort() as string[];
    const projetos = Array.from(new Set(data.map(d => d.Projeto).filter(Boolean))).sort() as string[];
    const categorias = Array.from(new Set(data.map(d => d.Categoria).filter(Boolean))).sort() as string[];
    const invalidForn = new Set(['', 'Sem Fornecedor', 'N/D', 'ND', 'Não', 'Sim', 'nao', 'sim']);
    const fornecedores = Array.from(new Set(data.map(d => fixMojibake(d.Fornecedor || '')).filter(f => f && !invalidForn.has(f)))).sort((a, b) => a.localeCompare(b, 'pt-BR')) as string[];
    const invalidContas = new Set(['', 'Sem Conta Corrente', 'N/D', 'ND']);
    const contasCorrentes = Array.from(new Set(data.map(d => fixMojibake(d.ContaCorrente || '')).filter(c => c && !invalidContas.has(c)))).sort((a, b) => a.localeCompare(b, 'pt-BR')) as string[];
    const periodosList = periodos.map(p => `${p.mes}/${p.ano}`);

    return {
      data: data as DreRow[],
      metadata: { empresas, departamentos, contasDre, projetos, categorias, fornecedores, contasCorrentes, periodos: periodosList, mapaMeses }
    };
  }

  private static getSanitizedGroupKey(r: DreRow): { key: string; sanitized: DreRow } {
    const sanitized = sanitizeDreRow(r);
    const key = `${sanitized.Empresa}|${sanitized.Departamento}|${sanitized.ContaDRE}|${sanitized.Projeto}|${sanitized.Categoria}|${sanitized.Fornecedor}|${sanitized.ContaCorrente}`;
    return { key, sanitized };
  }

  /**
   * Mescla linhas de um novo upload do Omie com as linhas históricas existentes (ex: Jan/24 a Mai/25)
   * garantindo que nenhum período anterior seja descartado.
   */
  static mergeWithHistoricalRows(existingRows: DreRow[], newRows: DreRow[]): DreRow[] {
    const pivotMap = new Map<string, any>();

    // Identificar quais empresas e quais períodos foram enviados no novo upload
    const newCompanies = new Set<string>();
    const newPeriods = new Set<string>();
    newRows.forEach(r => {
      if (r.Empresa) newCompanies.add(normalizeEmpresa(r.Empresa));
      Object.keys(r).forEach(k => {
        if (k.includes('/') && r[k] !== undefined && r[k] !== null && r[k] !== 0) {
          newPeriods.add(k);
        }
      });
    });

    // 1. Inserir dados históricos existentes
    existingRows.forEach(r => {
      const { key: k, sanitized } = DreService.getSanitizedGroupKey(r);
      const emp = sanitized.Empresa;
      const cloned: any = { ...sanitized };

      // Se a linha pertence a uma das empresas enviadas no novo upload,
      // limpa nela apenas os períodos que estão sendo substituídos pelo novo arquivo.
      // Todas as outras empresas e todos os outros períodos permanecem 100% intactos.
      if (newCompanies.has(emp)) {
        newPeriods.forEach(p => {
          if (cloned[p] !== undefined) {
            delete cloned[p];
          }
        });
      }

      if (!Object.keys(cloned).some(col => col.includes('/'))) {
        return;
      }

      if (!pivotMap.has(k)) {
        pivotMap.set(k, cloned);
      } else {
        const item = pivotMap.get(k);
        Object.keys(cloned).forEach(col => {
          if (col.includes('/') && cloned[col] !== undefined && cloned[col] !== null) {
            item[col] = (Number(item[col]) || 0) + (Number(cloned[col]) || 0);
          }
        });
      }
    });

    // 2. Mesclar/Sobrescrever com novos dados do upload
    newRows.forEach(r => {
      const { key: k, sanitized } = DreService.getSanitizedGroupKey(r);
      if (!pivotMap.has(k)) {
        pivotMap.set(k, { ...sanitized });
      } else {
        const item = pivotMap.get(k);
        Object.keys(sanitized).forEach(col => {
          if (col.includes('/') && sanitized[col] !== undefined && sanitized[col] !== null) {
            item[col] = sanitized[col];
          }
        });
      }
    });

    return Array.from(pivotMap.values());
  }

  /**
   * Mescla lançamentos manuais adicionais (ex: MarBR, DZM) cirurgicamente sobre as linhas existentes,
   * SEM apagar períodos ou empresas. Se a linha existir na mesma combinação dimensional, soma o valor no período;
   * se não existir, adiciona como nova linha individual.
   */
  static mergeManualRows(baseRows: DreRow[], manualRows: DreRow[]): DreRow[] {
    const pivotMap = new Map<string, any>();

    // 1. Inserir todas as linhas base existentes (100% intactas)
    baseRows.forEach(r => {
      const { key: k, sanitized } = DreService.getSanitizedGroupKey(r);
      if (!pivotMap.has(k)) {
        pivotMap.set(k, { ...sanitized });
      } else {
        const item = pivotMap.get(k);
        Object.keys(sanitized).forEach(col => {
          if (col.includes('/') && sanitized[col] !== undefined && sanitized[col] !== null) {
            item[col] = (Number(item[col]) || 0) + (Number(sanitized[col]) || 0);
          }
        });
      }
    });

    // 2. Sobrepor cirurgicamente os lançamentos manuais: somar os valores nos períodos correspondentes
    manualRows.forEach(m => {
      const { key: k, sanitized } = DreService.getSanitizedGroupKey(m);
      if (pivotMap.has(k)) {
        const item = pivotMap.get(k);
        Object.keys(sanitized).forEach(col => {
          if (col.includes('/') && sanitized[col] !== undefined && sanitized[col] !== null) {
            const manualVal = Number(sanitized[col]) || 0;
            if (manualVal !== 0) {
              item[col] = Math.round(((Number(item[col]) || 0) + manualVal) * 100) / 100;
            }
          }
        });
      } else {
        pivotMap.set(k, { ...sanitized });
      }
    });

    return Array.from(pivotMap.values());
  }

  /**
   * Gera metadados completos combinados a partir de um conjunto de linhas
   */
  static generateCombinedMetadata(rows: DreRow[]): DreMetadata {
    const allKeysSet = new Set<string>();
    rows.forEach(row => {
      Object.keys(row).forEach(key => {
        if (key.includes('/')) {
          allKeysSet.add(key);
        }
      });
    });
    const validCols = Array.from(allKeysSet);

    const periodos: { col: string, mes: string, ano: string, full: string }[] = [];
    const mapaMeses: Record<string, string> = {};

    validCols.forEach(col => {
      const partes = col.split('/');
      if (partes.length === 2) {
        const mesNormalizado = normalizeMes(partes[0].trim());
        mapaMeses[col] = mesNormalizado;
        periodos.push({ col, mes: mesNormalizado, ano: partes[1].trim(), full: col });
      }
    });

    periodos.sort((a, b) => {
      const yA = parseInt(a.ano) < 100 ? 2000 + parseInt(a.ano) : parseInt(a.ano);
      const yB = parseInt(b.ano) < 100 ? 2000 + parseInt(b.ano) : parseInt(b.ano);
      if (yA !== yB) return yA - yB;
      return MESES_ORDEM.indexOf(a.mes) - MESES_ORDEM.indexOf(b.mes);
    });

    const empresas = Array.from(new Set(rows.map(d => normalizeEmpresa(d.Empresa)).filter(Boolean))).sort() as string[];
    const departamentos = Array.from(new Set(rows.map(d => normalizeDepartamento(d.Departamento)).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')) as string[];
    const contasDre = Array.from(new Set(rows.map(d => normalizeContaDre(d.ContaDRE)).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')) as string[];
    const projetos = Array.from(new Set(rows.map(d => normalizeProjeto(d.Projeto)).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')) as string[];
    const categorias = Array.from(new Set(rows.map(d => normalizeCategoria(d.Categoria, d.ContaDRE)).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')) as string[];
    const invalidForn = new Set(['', 'Sem Fornecedor', 'N/D', 'ND', 'Não', 'Sim', 'nao', 'sim']);
    const fornecedores = Array.from(new Set(rows.map(d => fixMojibake(d.Fornecedor || '')).filter(f => f && !invalidForn.has(f)))).sort((a, b) => a.localeCompare(b, 'pt-BR')) as string[];
    const invalidContas = new Set(['', 'Sem Conta Corrente', 'N/D', 'ND']);
    const contasCorrentes = Array.from(new Set(rows.map(d => fixMojibake(d.ContaCorrente || '')).filter(c => c && !invalidContas.has(c)))).sort((a, b) => a.localeCompare(b, 'pt-BR')) as string[];
    const periodosList = periodos.map(p => `${p.mes}/${p.ano}`);

    return { empresas, departamentos, contasDre, projetos, categorias, fornecedores, contasCorrentes, periodos: periodosList, mapaMeses };
  }

  /**
   * LAYER 3: CALCULATION
   * Processa os filtros, totaliza as categorias e executa a DRE estrutural baseada no legado
   */
  static calculate(
    data: DreRow[],
    metadata: DreMetadata,
    estrutura: DreStructureItem[],
    filters: DreFilters,
    simulationParams?: DreSimulationParams,
    equipamentoCounts?: Record<string, Record<string, number>>
  ): DreCalculatedResult {
    let df = [...data];

    if (filters.empresas.length > 0) {
      df = df.filter(row => filters.empresas.includes(normalizeEmpresa(row.Empresa)) || filters.empresas.includes(row.Empresa));
    }
    if (filters.departamentos.length > 0) {
      df = df.filter(row => filters.departamentos.includes(normalizeDepartamento(row.Departamento)) || filters.departamentos.includes(fixMojibake(row.Departamento || '')) || filters.departamentos.includes(row.Departamento));
    }
    if (filters.contasDre.length > 0) {
      df = df.filter(row => filters.contasDre.includes(normalizeContaDre(row.ContaDRE)) || filters.contasDre.includes(row.ContaDRE));
    }
    if (filters.projetos.length > 0) {
      df = df.filter(row => filters.projetos.includes(normalizeProjeto(row.Projeto)) || filters.projetos.includes(fixMojibake(row.Projeto || '')) || filters.projetos.includes(row.Projeto));
    }
    if (filters.categorias.length > 0) {
      df = df.filter(row => filters.categorias.includes(normalizeCategoria(row.Categoria, row.ContaDRE)) || filters.categorias.includes(fixMojibake(row.Categoria || '')) || filters.categorias.includes(row.Categoria));
    }
    if (filters.fornecedores && filters.fornecedores.length > 0) {
      df = df.filter(row => filters.fornecedores!.includes(fixMojibake(row.Fornecedor || 'Sem Fornecedor')) || filters.fornecedores!.includes(row.Fornecedor || 'Sem Fornecedor'));
    }
    if (filters.contasCorrentes && filters.contasCorrentes.length > 0) {
      df = df.filter(row => filters.contasCorrentes!.includes(fixMojibake(row.ContaCorrente || 'Sem Conta Corrente')) || filters.contasCorrentes!.includes(row.ContaCorrente || 'Sem Conta Corrente'));
    }

    const sortColumns = (cols: string[]) => {
      return [...cols].sort((a, b) => {
        const partesA = a.split('/');
        const partesB = b.split('/');
        if (partesA.length !== 2 || partesB.length !== 2) return 0;
        const mesA = partesA[0].trim().charAt(0).toUpperCase() + partesA[0].trim().slice(1).toLowerCase();
        const mesB = partesB[0].trim().charAt(0).toUpperCase() + partesB[0].trim().slice(1).toLowerCase();
        const anoA = parseInt(partesA[1].trim());
        const anoB = parseInt(partesB[1].trim());
        const yA = anoA < 100 ? 2000 + anoA : anoA;
        const yB = anoB < 100 ? 2000 + anoB : anoB;
        if (yA !== yB) return yA - yB;
        return MESES_ORDEM.indexOf(mesA) - MESES_ORDEM.indexOf(mesB);
      });
    };

    const allCols = sortColumns(Object.keys(metadata.mapaMeses));
    let validColumns = allCols;

    if (filters.periodos.length > 0) {
      validColumns = allCols.filter(col => {
        const mes = metadata.mapaMeses[col];
        const ano = col.split('/')[1]?.trim();
        return filters.periodos.includes(`${mes}/${ano}`);
      });
    }

    const catTotals: Record<string, number> = {};
    const catMonthly: Record<string, Record<string, number>> = {};
    const catSourceRows: Record<string, Record<string, DreRow[]>> = {};

    const getCatSourceRowsSafe = (cat: string, col: string) => {
      const normCat = normalizeForCompare(cat);
      const key = Object.keys(catSourceRows).find(k =>
        k.trim().toLowerCase() === cat.trim().toLowerCase() ||
        normalizeForCompare(k) === normCat
      );
      return key && catSourceRows[key] && catSourceRows[key][col] ? catSourceRows[key][col] : [];
    };

    const canonicalSpecialMap: Record<string, string> = {
      'intermediacao de negocios - receita': 'Intermediação de Negócios - Receitas',
      'intermediacao de negocio - receita': 'Intermediação de Negócios - Receitas',
      'intermediacao de negocios - receitas': 'Intermediação de Negócios - Receitas',
      'intermediacao de negocio - receitas': 'Intermediação de Negócios - Receitas',
      
      'mutuo - entrada': 'Mútuo - Entradas',
      'mutuo - entradas': 'Mútuo - Entradas',
      
      'distribuicao de dividendos': 'Distribuição de Dividendos',
      'distribuicao de dividendo': 'Distribuição de Dividendos',
      'dividendos': 'Distribuição de Dividendos',
      'dividendo': 'Distribuição de Dividendos',
      'distribuicao lucro': 'Distribuição de Dividendos',
      'distribuicao de lucro': 'Distribuição de Dividendos',
      'distribuicao de lucros': 'Distribuição de Dividendos',
      'distribuicao lucros': 'Distribuição de Dividendos',
      
      'divisao de lucro': 'Divisão de Lucro',
      'divisao de lucros': 'Divisão de Lucro',
      'divisao lucro': 'Divisão de Lucro',
      'divisao lucros': 'Divisão de Lucro',
      
      'intermediacao de negocios': 'Intermediação de Negócios',
      'intermediacao de negocio': 'Intermediação de Negócios',
      
      'mutuo - saida': 'Mútuo - Saídas',
      'mutuo - saidas': 'Mútuo - Saídas',
      
      'provisao - irpj e cssl trimestral': 'Provisão - IRPJ e CSSL Trimestral',
      'provisao - irpj e csll trimestral': 'Provisão - IRPJ e CSSL Trimestral',
      'provisao irpj e cssl trimestral': 'Provisão - IRPJ e CSSL Trimestral',
      'provisao irpj e csll trimestral': 'Provisão - IRPJ e CSSL Trimestral',

      'adiantamentos - parcelado': 'Adiantamentos - Parcelados',
      'adiantamentos - parcelados': 'Adiantamentos - Parcelados',
      'adiantamento - parcelado': 'Adiantamentos - Parcelados',
      'adiantamento - parcelados': 'Adiantamentos - Parcelados',
      'adiantamentos parcelado': 'Adiantamentos - Parcelados',
      'adiantamentos parcelados': 'Adiantamentos - Parcelados',
      'adiantamento parcelado': 'Adiantamentos - Parcelados',
      'adiantamento parcelados': 'Adiantamentos - Parcelados'
    };

    const subCategoriasEspecificas = [
      'Terceirização de Mão de Obra', 'Credenciado Operacional', 'Adiantamento - Credenciado Operacional',
      'Despesas com Pessoal', 'Custo dos Serviços Prestados', 'Divisão de Lucro', 'Manutenção Preventiva', 'Preventiva - B2G', 'Manutenção Corretiva',
      'Corretiva - B2G', 'Credenciado Administrativo', 'Adiantamento - Credenciado Administrativo',
      'Adiantamentos - Parcelados',
      'Credenciado TI', 'Adiantamento - Credenciado TI', 'Distribuição de Dividendos', 'Dividendos',
      'Consórcios - a contemplar', 'Ativos', 'Mútuo - Entradas', 'Mútuo - Saídas',
      'Jurídico', 'Intermediação de Negócios', 'Intermediação de Negócios - Receitas', 'Renda Fixa',
      'Intermediação de Negócios - Receita', 'Intermediação de Negócio - Receita', 'Intermediação de Negócio - Receitas',
      'Mútuo - Entrada', 'Mútuo - Saída', 'Distribuição de Dividendo', 'Dividendo',
      'Distribuição Lucro', 'Distribuição de Lucro', 'Distribuição de Lucros', 'Intermediação de Negócio',
      'Provisão - IRPJ e CSSL Trimestral', 'Provisão - IRPJ e CSLL Trimestral', 'Provisão IRPJ e CSSL Trimestral', 'Provisão IRPJ e CSLL Trimestral'
    ];

    df.forEach(row => {
      if (isCmcDreItem(row.Categoria, row.ContaDRE)) return;
      let cat = row.ContaDRE;
      const empNorm = normalizeEmpresa(row.Empresa || '');
      const catNorm = normalizeForCompare(row.Categoria?.toString() || '');
      const deptNorm = normalizeForCompare(row.Departamento?.toString() || '');
      const projNorm = normalizeForCompare(row.Projeto?.toString() || '');
      const fornNorm = normalizeForCompare(row.Fornecedor?.toString() || '');

      // Caso especial DZM / Locação 647: 'Distribuição de Lucro' (ou 'Distribuição de Dividendos' para ALUMAX) é operacional (Divisão de Lucro / CSP)
      if (
        (empNorm === 'DZM' || empNorm === 'Dzm') &&
        (catNorm === 'distribuicao de lucro' || catNorm === 'distribuicao de lucros' || catNorm === 'divisao de lucro' || catNorm === 'divisao de lucros' || (catNorm === 'distribuicao de dividendos' && (deptNorm.includes('647') || projNorm.includes('647') || fornNorm.includes('alumax'))))
      ) {
        row.Categoria = 'Divisão de Lucro';
        row.ContaDRE = 'Custo dos Serviços Prestados';
        cat = 'Custo dos Serviços Prestados';
      } else {
        const canonicalTarget = canonicalSpecialMap[catNorm];
        if (canonicalTarget) {
          cat = canonicalTarget;
          row.Categoria = canonicalTarget; // Atualiza a categoria na própria linha para auditoria correta no modal
        } else {
          const matchedSpecial = row.Categoria
            ? subCategoriasEspecificas.find(sub => normalizeForCompare(sub) === catNorm)
            : undefined;
          if (matchedSpecial) {
            cat = matchedSpecial;
          }
        }
      }

      if (!cat) return;
      if (!catTotals[cat]) {
        catTotals[cat] = 0;
        catMonthly[cat] = {};
        catSourceRows[cat] = {};
        validColumns.forEach(c => {
          catMonthly[cat][c] = 0;
          catSourceRows[cat][c] = [];
        });
      }

      let multiplier = 1;
      if (simulationParams) {
        if (['Receita Bruta de Vendas', 'Receitas Indiretas', 'Outras Receitas', 'Receitas Financeiras', 'Honorários', 'Juros e devoluções', 'Recuperação de Despesas Variáveis'].includes(cat)) {
          multiplier = simulationParams.revenueMultiplier;
        } else if (['Credenciado Operacional', 'Adiantamento - Credenciado Operacional', 'Terceirização de Mão de Obra', 'Despesas com Pessoal', 'Custo dos Serviços Prestados', 'Divisão de Lucro', 'Preventiva - B2G', 'Manutenção Preventiva', 'Corretiva - B2G', 'Manutenção Corretiva', 'Outros Custos'].includes(cat)) {
          multiplier = simulationParams.costsMultiplier;
        } else if (['Credenciado Administrativo', 'Adiantamento - Credenciado Administrativo', 'Adiantamentos - Parcelados', 'Credenciado TI', 'Adiantamento - Credenciado TI', 'Despesas Administrativas', 'Despesas de Vendas e Marketing', 'Despesas Financeiras', 'Outros Tributos', 'Jurídico', 'Despesas Variáveis', 'Intermediação de Negócios'].includes(cat)) {
          multiplier = simulationParams.expensesMultiplier;
        } else if (['Impostos', 'Provisão IRPJ e CSSL Trimestral'].includes(cat)) {
          multiplier = simulationParams.taxesMultiplier ?? 1.0;
        } else if (['Consórcios - a contemplar', 'Serviços', 'Ativos'].includes(cat)) {
          multiplier = simulationParams.investmentsMultiplier ?? 1.0;
        }
      }

      validColumns.forEach(col => {
        const val = parseFloat(row[col]?.toString().replace(',', '.') || '0');
        if (!isNaN(val)) {
          const simVal = val * multiplier;
          catTotals[cat] += simVal;
          catMonthly[cat][col] += simVal;
          if (val !== 0) catSourceRows[cat][col].push(row);
        }
      });
    });

    // ══════════════════════════════════════════════════════════════════════
    // PÓS-COLETA: Extração de categorias especiais que caíram no bucket errado
    // Acontece quando ContaDRE ≠ Categoria (ex: ContaDRE="Outras Receitas",
    // Categoria="Intermediação de Negócios - Receitas"). Movemos esses rows
    // para o bucket canônico correto usando normalizeForCompare.
    // ══════════════════════════════════════════════════════════════════════
    const SPECIAL_EXTRACTIONS: { target: string; norm: string }[] = Object.entries(canonicalSpecialMap).map(([norm, target]) => ({
      target,
      norm
    }));

    Object.keys(catSourceRows).forEach(catKey => {
      const catKeyNorm = normalizeForCompare(catKey);
      // Pular buckets que já são categorias especiais (já estão no lugar certo)
      if (Object.values(canonicalSpecialMap).map(normalizeForCompare).includes(catKeyNorm)) return;

      validColumns.forEach(col => {
        const rows = catSourceRows[catKey]?.[col] || [];
        if (rows.length === 0) return;

        const toKeep: DreRow[] = [];

        rows.forEach(r => {
          const rowCatNorm = normalizeForCompare(r.Categoria?.toString() || '');
          const matched = SPECIAL_EXTRACTIONS.find(s => s.norm === rowCatNorm);

          if (matched) {
            const val = parseFloat(r[col]?.toString().replace(',', '.') || '0');
            if (!isNaN(val) && val !== 0) {
              const targetCanonical = matched.target;
              r.Categoria = targetCanonical; // Atualiza a categoria na própria linha para exibição no modal

              // Inicializar bucket especial se ainda não existir
              if (!catMonthly[targetCanonical]) {
                catMonthly[targetCanonical] = {};
                catSourceRows[targetCanonical] = {};
                catTotals[targetCanonical] = 0;
                validColumns.forEach(c => {
                  catMonthly[targetCanonical][c] = 0;
                  catSourceRows[targetCanonical][c] = [];
                });
              }
              // Mover valor para o bucket correto
              catMonthly[catKey][col] = (catMonthly[catKey][col] || 0) - val;
              catMonthly[targetCanonical][col] = (catMonthly[targetCanonical][col] || 0) + val;
              catSourceRows[targetCanonical][col].push(r);
              // NÃO adicionar ao toKeep (extraído)
            } else {
              toKeep.push(r);
            }
          } else {
            toKeep.push(r);
          }
        });

        catSourceRows[catKey][col] = toKeep;
      });
    });

    // Reconstruir catTotals a partir de catMonthly após extração
    Object.keys(catMonthly).forEach(cat => {
      catTotals[cat] = validColumns.reduce((sum, col) => sum + (catMonthly[cat][col] || 0), 0);
    });

    const getCatTotal = (targetCat: string) => {
      if (!targetCat) return 0;
      const exact = catTotals[targetCat];
      if (exact !== undefined) return exact;
      const normTarget = normalizeForCompare(targetCat);
      const key = Object.keys(catTotals).find(k =>
        k.trim().toLowerCase() === targetCat.trim().toLowerCase() ||
        normalizeForCompare(k) === normTarget
      );
      return key ? catTotals[key] : 0;
    };

    const getCatMonthly = (targetCat: string, col: string) => {
      if (!targetCat) return 0;
      const exact = catMonthly[targetCat]?.[col];
      if (exact !== undefined) return exact;
      const normTarget = normalizeForCompare(targetCat);
      const key = Object.keys(catMonthly).find(k =>
        k.trim().toLowerCase() === targetCat.trim().toLowerCase() ||
        normalizeForCompare(k) === normTarget
      );
      return key ? (catMonthly[key][col] || 0) : 0;
    };

    const valoresTotal: Record<string, number> = {};
    const valoresMensal: Record<string, Record<string, number>> = {};
    const sourceRows: Record<string, Record<string, DreRow[]>> = {};

    const servicosBaseTotal = getCatTotal('Serviços');
    const consorciosTotal = getCatTotal('Consórcios - a contemplar');

    const getMatchingBucketKeys = (catList?: string[]): string[] => {
      if (!catList || catList.length === 0) return [];
      const matched = new Set<string>();
      catList.forEach(targetCat => {
        if (!targetCat) return;
        const normTarget = normalizeForCompare(targetCat);
        Object.keys(catMonthly).forEach(k => {
          if (k.trim().toLowerCase() === targetCat.trim().toLowerCase() || normalizeForCompare(k) === normTarget) {
            matched.add(k);
          }
        });
      });
      return Array.from(matched);
    };

    estrutura.forEach(item => {
      const isSharedExpense = filters.excludeSharedExpenses && [
        'Credenciado Administrativo',
        'Adiantamentos - Parcelados',
        'Credenciado TI',
        'Despesas Administrativas',
        'Despesas de Vendas e Marketing',
        'Despesas Financeiras',
        'Outros Tributos',
        'Despesas Eventuais',
        'Despesas Variáveis',
        'Total Despesas Rateadas'
      ].includes(item.titulo);

      if (item.tipo === 'linha' || item.tipo === 'hidden' || (item.tipo === 'card' && item.categorias)) {
        let total = 0;
        const matchingKeys = getMatchingBucketKeys(item.categorias);
        if (!isSharedExpense) {
          matchingKeys.forEach(key => total += (catTotals[key] || 0));
        }
        valoresTotal[item.titulo] = total;

        valoresMensal[item.titulo] = {};
        sourceRows[item.titulo] = {};
        validColumns.forEach(col => {
          let mesTotal = 0;
          let rowsForMonth: DreRow[] = [];
          if (!isSharedExpense) {
            matchingKeys.forEach(key => {
              mesTotal += (catMonthly[key]?.[col] || 0);
              if (catSourceRows[key]?.[col]) {
                rowsForMonth.push(...catSourceRows[key][col]);
              }
            });
          }
          valoresMensal[item.titulo][col] = mesTotal;
          sourceRows[item.titulo][col] = rowsForMonth;
        });
      }
    });



    const getVal = (key: string) => valoresTotal[key] || 0;

    const receitaOperacional = getVal("Receita Bruta de Vendas");
    const receitaIndireta = getVal("Receitas Indiretas");
    const totalEntradas = receitaOperacional + receitaIndireta;

    // Opção B: Distribuição de Dividendos entra nas retiradas de sócios exclusivamente no Consolidado (Todas as Empresas)
    const isConsolidado = !filters.empresas || filters.empresas.length === 0 || filters.empresas.length > 1;

    // Categorias especiais FCL: mapear direto do catTotals para valoresTotal
    const totalIntermediReceitas = getCatTotal("Intermediação de Negócios - Receitas");
    const totalMutuoEntradas = getCatTotal("Mútuo - Entradas");
    const totalDividendos = getCatTotal("Distribuição de Dividendos") + getCatTotal("Dividendos");
    const totalDividendosRetiradas = isConsolidado ? totalDividendos : 0;
    const totalIntermedioSaidas = getCatTotal("Intermediação de Negócios");
    const totalMutuoSaidas = getCatTotal("Mútuo - Saídas");
    const totalRetiradas = totalDividendosRetiradas + totalIntermedioSaidas + totalMutuoSaidas;

    const outrasEntradas = getVal("Outras Receitas") + getVal("Receitas Financeiras") + getVal("Honorários") + getVal("Juros e Devoluções") + getVal("Recuperação de Despesas Variáveis") + totalIntermediReceitas + totalMutuoEntradas;
    const totalImpostos = getVal("Impostos") + getVal("Provisão IRPJ e CSSL Trimestral");

    const totalCustos = getCatTotal("Credenciado Operacional") + getCatTotal("Adiantamento - Credenciado Operacional") +
      getVal("Terceirização de Mão de Obra") + getVal("CLTs") + getVal("Custo dos Serviços Prestados") +
      getVal("Preventiva - B2G") + getVal("Corretiva - B2G") + getVal("Outros Custos") + getVal("Deduções de Receita");

    const adiantParceladosTotal = filters.excludeSharedExpenses
      ? 0
      : (valoresTotal["Adiantamentos - Parcelados"] !== undefined
          ? getVal("Adiantamentos - Parcelados")
          : getCatTotal("Adiantamentos - Parcelados"));
    if (valoresTotal["Adiantamentos - Parcelados"] === undefined) {
      valoresTotal["Adiantamentos - Parcelados"] = adiantParceladosTotal;
    }

    const totalDespesas = filters.excludeSharedExpenses
      ? 0
      : (getVal("Credenciado Administrativo") + adiantParceladosTotal + getVal("Credenciado TI") +
         getVal("Despesas Administrativas") + getVal("Despesas de Vendas e Marketing") + getVal("Despesas Financeiras") +
         getVal("Outros Tributos") + getVal("Despesas Eventuais") + getVal("Despesas Variáveis"));

    const totalInvestimentos = getCatTotal("Consórcios - a contemplar") + getVal("Serviços") + getCatTotal("Ativos") + getVal("Aplicações Financeiras");
    const totalSaidas = totalImpostos + totalCustos + totalDespesas + totalInvestimentos;

    const resultado = totalEntradas - totalImpostos - totalCustos - totalDespesas;
    const fcl = resultado + outrasEntradas - totalInvestimentos;

    // Novo: Equipamentos
    const totalEquipamentos = getCatTotal("Equipamentos");
    valoresTotal["Equipamentos"] = totalEquipamentos;

    valoresTotal["Total Entradas Operacionais"] = totalEntradas;
    valoresTotal["Outras Entradas"] = outrasEntradas;
    valoresTotal["Total de Impostos"] = totalImpostos;
    valoresTotal["Total Custos Operacionais"] = totalCustos;
    valoresTotal["Total Despesas Rateadas"] = totalDespesas;
    valoresTotal["Total Investimentos"] = totalInvestimentos;
    valoresTotal["Total Saídas"] = totalSaidas;
    valoresTotal["Lucro antes do FCL"] = resultado;
    valoresTotal["Fluxo de Caixa Livre FCL"] = fcl;
    valoresTotal["Resultado Liquido Final"] = resultado;
    valoresTotal["Impostos Gerais"] = totalImpostos;

    // Mapear categorias FCL especiais para valoresTotal (acesso pelo modal)
    valoresTotal["Intermediação de Negócios - Receitas"] = totalIntermediReceitas;
    valoresTotal["Mútuo - Entradas"] = totalMutuoEntradas;
    valoresTotal["Distribuição de Dividendos"] = totalDividendos;
    valoresTotal["Intermediação de Negócios"] = totalIntermedioSaidas;
    valoresTotal["Mútuo - Saídas"] = totalMutuoSaidas;
    valoresTotal["Total Retiradas dos Sócios"] = totalRetiradas;
    valoresTotal["FCL após Retiradas dos Sócios"] = fcl - totalRetiradas;


    const percLucro = totalEntradas !== 0 ? (resultado / totalEntradas * 100) : 0;
    const percFcl = totalEntradas !== 0 ? (fcl / totalEntradas * 100) : 0;

    valoresTotal["Lucro s/ Receita Operacional"] = percLucro;
    valoresTotal["FCL s/ Receita Operacional"] = percFcl;

    const getValMensal = (key: string, col: string) => (valoresMensal[key] && valoresMensal[key][col]) ? valoresMensal[key][col] : 0;
    const getSourceRowsMensal = (key: string, col: string) => (sourceRows[key] && sourceRows[key][col]) ? sourceRows[key][col] : [];

    valoresMensal["Total Entradas Operacionais"] = {};
    valoresMensal["Outras Entradas"] = {};
    valoresMensal["Total de Impostos"] = {};
    valoresMensal["Total Custos Operacionais"] = {};
    valoresMensal["Total Despesas Rateadas"] = {};
    valoresMensal["Total Investimentos"] = {};
    valoresMensal["Total Saídas"] = {};
    valoresMensal["Lucro antes do FCL"] = {};
    valoresMensal["Fluxo de Caixa Livre FCL"] = {};
    valoresMensal["Lucro s/ Receita Operacional"] = {};
    valoresMensal["FCL s/ Receita Operacional"] = {};
    valoresMensal["Equipamentos"] = {};
    valoresMensal["Intermediação de Negócios - Receitas"] = {};
    valoresMensal["Mútuo - Entradas"] = {};
    valoresMensal["Distribuição de Dividendos"] = {};
    valoresMensal["Intermediação de Negócios"] = {};
    valoresMensal["Mútuo - Saídas"] = {};
    valoresMensal["Total Retiradas dos Sócios"] = {};
    valoresMensal["FCL após Retiradas dos Sócios"] = {};

    sourceRows["Total Entradas Operacionais"] = {};
    sourceRows["Outras Entradas"] = {};
    sourceRows["Total de Impostos"] = {};
    sourceRows["Total Custos Operacionais"] = {};
    sourceRows["Total Despesas Rateadas"] = {};
    sourceRows["Total Investimentos"] = {};
    sourceRows["Total Saídas"] = {};
    sourceRows["Lucro antes do FCL"] = {};
    sourceRows["Fluxo de Caixa Livre FCL"] = {};
    sourceRows["Equipamentos"] = {};
    sourceRows["Intermediação de Negócios - Receitas"] = {};
    sourceRows["Mútuo - Entradas"] = {};
    sourceRows["Distribuição de Dividendos"] = {};
    sourceRows["Intermediação de Negócios"] = {};
    sourceRows["Mútuo - Saídas"] = {};
    sourceRows["Total Retiradas dos Sócios"] = {};

    if (!valoresMensal["Adiantamentos - Parcelados"]) valoresMensal["Adiantamentos - Parcelados"] = {};
    if (!sourceRows["Adiantamentos - Parcelados"]) sourceRows["Adiantamentos - Parcelados"] = {};

    validColumns.forEach(col => {
      const recOp = getValMensal("Receita Bruta de Vendas", col);
      const recInd = getValMensal("Receitas Indiretas", col);
      const totEnt = recOp + recInd;
      valoresMensal["Total Entradas Operacionais"][col] = totEnt;
      sourceRows["Total Entradas Operacionais"][col] = [...getSourceRowsMensal("Receita Bruta de Vendas", col), ...getSourceRowsMensal("Receitas Indiretas", col)];

      const intermReceitasCol = getCatMonthly("Intermediação de Negócios - Receitas", col);
      const mutuoEntradasCol = getCatMonthly("Mútuo - Entradas", col);

      const outrasEnt = getValMensal("Outras Receitas", col) + getValMensal("Receitas Financeiras", col) + getValMensal("Honorários", col) + getValMensal("Juros e Devoluções", col) + getValMensal("Recuperação de Despesas Variáveis", col) + intermReceitasCol + mutuoEntradasCol;
      valoresMensal["Outras Entradas"][col] = outrasEnt;
      sourceRows["Outras Entradas"][col] = [
        ...getSourceRowsMensal("Outras Receitas", col), ...getSourceRowsMensal("Receitas Financeiras", col),
        ...getSourceRowsMensal("Honorários", col), ...getSourceRowsMensal("Juros e Devoluções", col), ...getSourceRowsMensal("Recuperação de Despesas Variáveis", col),
        ...getCatSourceRowsSafe("Intermediação de Negócios - Receitas", col), ...getCatSourceRowsSafe("Mútuo - Entradas", col)
      ];

      const totImp = getValMensal("Impostos", col) + getValMensal("Provisão IRPJ e CSSL Trimestral", col);
      valoresMensal["Total de Impostos"][col] = totImp;
      sourceRows["Total de Impostos"][col] = [...getSourceRowsMensal("Impostos", col), ...getSourceRowsMensal("Provisão IRPJ e CSSL Trimestral", col)];

      const totCust = getCatMonthly("Credenciado Operacional", col) + getCatMonthly("Adiantamento - Credenciado Operacional", col) +
        getValMensal("Terceirização de Mão de Obra", col) + getValMensal("CLTs", col) + getValMensal("Custo dos Serviços Prestados", col) +
        getValMensal("Preventiva - B2G", col) + getValMensal("Corretiva - B2G", col) + getValMensal("Outros Custos", col) + getValMensal("Deduções de Receita", col);
      valoresMensal["Total Custos Operacionais"][col] = totCust;
      sourceRows["Total Custos Operacionais"][col] = [
        ...getCatSourceRowsSafe("Credenciado Operacional", col), ...getCatSourceRowsSafe("Adiantamento - Credenciado Operacional", col),
        ...getSourceRowsMensal("Terceirização de Mão de Obra", col), ...getSourceRowsMensal("CLTs", col), ...getSourceRowsMensal("Custo dos Serviços Prestados", col),
        ...getSourceRowsMensal("Preventiva - B2G", col), ...getSourceRowsMensal("Corretiva - B2G", col), ...getSourceRowsMensal("Outros Custos", col),
        ...getSourceRowsMensal("Deduções de Receita", col)
      ];

      const adiantParceladosCol = filters.excludeSharedExpenses
        ? 0
        : (valoresMensal["Adiantamentos - Parcelados"][col] !== undefined
            ? getValMensal("Adiantamentos - Parcelados", col)
            : getCatMonthly("Adiantamentos - Parcelados", col));
      const adiantParceladosRows = filters.excludeSharedExpenses
        ? []
        : (sourceRows["Adiantamentos - Parcelados"][col] !== undefined
            ? getSourceRowsMensal("Adiantamentos - Parcelados", col)
            : getCatSourceRowsSafe("Adiantamentos - Parcelados", col));
      if (valoresMensal["Adiantamentos - Parcelados"][col] === undefined) {
        valoresMensal["Adiantamentos - Parcelados"][col] = adiantParceladosCol;
      }
      if (sourceRows["Adiantamentos - Parcelados"][col] === undefined) {
        sourceRows["Adiantamentos - Parcelados"][col] = adiantParceladosRows;
      }

      const totDesp = filters.excludeSharedExpenses
        ? 0
        : (getValMensal("Credenciado Administrativo", col) + adiantParceladosCol + getValMensal("Credenciado TI", col) +
           getValMensal("Despesas Administrativas", col) + getValMensal("Despesas de Vendas e Marketing", col) + getValMensal("Despesas Financeiras", col) +
           getValMensal("Outros Tributos", col) + getValMensal("Despesas Eventuais", col) + getValMensal("Despesas Variáveis", col));
      valoresMensal["Total Despesas Rateadas"][col] = totDesp;
      sourceRows["Total Despesas Rateadas"][col] = [
        ...getSourceRowsMensal("Credenciado Administrativo", col), ...adiantParceladosRows, ...getSourceRowsMensal("Credenciado TI", col),
        ...getSourceRowsMensal("Despesas Administrativas", col), ...getSourceRowsMensal("Despesas de Vendas e Marketing", col), ...getSourceRowsMensal("Despesas Financeiras", col),
        ...getSourceRowsMensal("Outros Tributos", col), ...getSourceRowsMensal("Despesas Eventuais", col), ...getSourceRowsMensal("Despesas Variáveis", col)
      ];

      const totInv = getCatMonthly("Consórcios - a contemplar", col) + getValMensal("Serviços", col) + getCatMonthly("Ativos", col) + getValMensal("Aplicações Financeiras", col);
      valoresMensal["Total Investimentos"][col] = totInv;
      sourceRows["Total Investimentos"][col] = [
        ...getCatSourceRowsSafe("Consórcios - a contemplar", col), ...getSourceRowsMensal("Serviços", col), ...getCatSourceRowsSafe("Ativos", col), ...getSourceRowsMensal("Aplicações Financeiras", col)
      ];

      const totSai = totImp + totCust + totDesp + totInv;
      valoresMensal["Total Saídas"][col] = totSai;
      sourceRows["Total Saídas"][col] = [
        ...sourceRows["Total de Impostos"][col],
        ...sourceRows["Total Custos Operacionais"][col],
        ...sourceRows["Total Despesas Rateadas"][col],
        ...sourceRows["Total Investimentos"][col]
      ];

      // Categorias especiais FCL - popular por coluna via catMonthly
      const dividendosCol = getCatMonthly("Distribuição de Dividendos", col) + getCatMonthly("Dividendos", col);
      const dividendosRetiradasCol = isConsolidado ? dividendosCol : 0;
      const intermedioSaidasCol = getCatMonthly("Intermediação de Negócios", col);
      const mutuoSaidasCol = getCatMonthly("Mútuo - Saídas", col);
      const retiradasCol = dividendosRetiradasCol + intermedioSaidasCol + mutuoSaidasCol;
      
      valoresMensal["Intermediação de Negócios - Receitas"][col] = intermReceitasCol;
      sourceRows["Intermediação de Negócios - Receitas"][col] = getCatSourceRowsSafe("Intermediação de Negócios - Receitas", col);
      valoresMensal["Mútuo - Entradas"][col] = mutuoEntradasCol;
      sourceRows["Mútuo - Entradas"][col] = getCatSourceRowsSafe("Mútuo - Entradas", col);
      valoresMensal["Distribuição de Dividendos"][col] = dividendosCol;
      sourceRows["Distribuição de Dividendos"][col] = [...getCatSourceRowsSafe("Distribuição de Dividendos", col), ...getCatSourceRowsSafe("Dividendos", col)];
      valoresMensal["Intermediação de Negócios"][col] = intermedioSaidasCol;
      sourceRows["Intermediação de Negócios"][col] = getCatSourceRowsSafe("Intermediação de Negócios", col);
      valoresMensal["Mútuo - Saídas"][col] = mutuoSaidasCol;
      sourceRows["Mútuo - Saídas"][col] = getCatSourceRowsSafe("Mútuo - Saídas", col);
      valoresMensal["Total Retiradas dos Sócios"][col] = retiradasCol;
      sourceRows["Total Retiradas dos Sócios"][col] = [
        ...(isConsolidado ? sourceRows["Distribuição de Dividendos"][col] : []),
        ...sourceRows["Intermediação de Negócios"][col],
        ...sourceRows["Mútuo - Saídas"][col]
      ];
      
      const resCol = totEnt - totImp - totCust - totDesp;
      const fclCol = resCol + outrasEnt - totInv;

      valoresMensal["Lucro antes do FCL"][col] = resCol;
      sourceRows["Lucro antes do FCL"][col] = [
        ...sourceRows["Total Entradas Operacionais"][col],
        ...sourceRows["Outras Entradas"][col],
        ...sourceRows["Total Saídas"][col]
      ];

      valoresMensal["Fluxo de Caixa Livre FCL"][col] = fclCol;
      sourceRows["Fluxo de Caixa Livre FCL"][col] = [
        ...sourceRows["Total Entradas Operacionais"][col],
        ...sourceRows["Outras Entradas"][col],
        ...sourceRows["Total Saídas"][col]
      ];

      valoresMensal["FCL após Retiradas dos Sócios"][col] = fclCol - retiradasCol;


      valoresMensal["Lucro s/ Receita Operacional"][col] = totEnt !== 0 ? (resCol / totEnt * 100) : 0;
      valoresMensal["FCL s/ Receita Operacional"][col] = totEnt !== 0 ? (fclCol / totEnt * 100) : 0;
      
      valoresMensal["Equipamentos"][col] = getCatMonthly("Equipamentos", col);
      sourceRows["Equipamentos"][col] = getCatSourceRowsSafe("Equipamentos", col);
    });


    const activeMachinesList = validColumns.map(col => {
      const monthCounts = equipamentoCounts?.[col] || {};
      const activeDepts = filters.departamentos.length > 0 
        ? filters.departamentos 
        : Object.keys(monthCounts);

      let sum = 0;
      activeDepts.forEach(dept => {
        sum += monthCounts[dept] || 0;
      });
      return sum;
    });
    const machinesSum = activeMachinesList.reduce((a, b) => a + b, 0);
    const averageMachines = validColumns.length > 0 ? (machinesSum / validColumns.length) : 0;

    return {
      totais: valoresTotal,
      mensal: valoresMensal,
      estrutura: estrutura,
      validColumns,
      sourceRows,
      kpis: {
        receitaOperacional,
        receitaIndireta,
        totalEntradas,
        outrasEntradas,
        totalImpostos,
        totalCustos,
        totalDespesas,
        totalInvestimentos,
        totalSaidas,
        resultado,
        fcl,
        percLucro,
        percFcl,
        totalEquipamentos,
        averageMachines
      }
    };
  }
}
