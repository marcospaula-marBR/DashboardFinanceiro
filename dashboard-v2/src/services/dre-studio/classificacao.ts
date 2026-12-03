import type { DreStudioClasse, DreStudioFclRole, DreStudioOrigem } from '@/types/dre-studio';
import { normalizeCompanyName } from './cutover.config';

export interface ClassifyInput {
  origem: DreStudioOrigem;
  empresa: string;
  categoria?: string | null;
  categoriaCodigo?: string | null;
  contaDre?: string | null;
  sinalDre?: string | null;
  naoExibirDre?: boolean | null;
  departamento?: string | null;
  projeto?: string | null;
  fornecedor?: string | null;
  valor?: number;
  tipoRegistro?: string | null;
  sinalRaw?: number | null;
}

export interface ClassificationResult {
  classe: DreStudioClasse;
  dreBucket: string;
  contaDreCanonica: string;
  categoriaCanonica: string;
  sinal: 1 | -1;
  fclRole?: DreStudioFclRole;
}

export function normalizeCompare(text?: string | null): string {
  const base = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  return base;
}

function normalizeSingular(text?: string | null): string {
  const norm = normalizeCompare(text);
  return norm.endsWith('s') && norm.length > 3 ? norm.slice(0, -1) : norm;
}

export function isCmcIgnored(categoria?: string | null, contaDre?: string | null): boolean {
  for (const raw of [categoria, contaDre]) {
    const norm = normalizeCompare(raw);
    if (!norm) continue;
    if (/\bcmc\b/.test(norm) || norm.includes('custo medio')) {
      return true;
    }
  }
  return false;
}

export function isDespesaRecorrente(categoria?: string | null, contaDre?: string | null): boolean {
  const combined = `${normalizeCompare(categoria)} ${normalizeCompare(contaDre)}`;
  if (!combined.trim()) return false;
  const keywords = [
    'aluguel',
    'condominio',
    'energia',
    'agua',
    'internet',
    'telefonia',
    'software',
    'licenca',
    'contabilidade',
    'folha',
    'salario',
    'pessoal',
    'clt',
    'plano de saude',
    'seguro',
    'credenciado',
    'pro-labore',
    'prolabore',
    'vigilancia',
    'limpeza',
    'manutencao preventiva',
    'preventiva - b2g',
  ];
  return keywords.some((kw) => combined.includes(kw));
}

function resolveDzm647Exception(input: ClassifyInput): boolean {
  const emp = normalizeCompanyName(input.empresa);
  if (emp !== 'DZM') return false;

  const catNorm = normalizeCompare(input.categoria);
  const deptNorm = normalizeCompare(input.departamento);
  const projNorm = normalizeCompare(input.projeto);
  const fornNorm = normalizeCompare(input.fornecedor);

  if (
    catNorm === 'distribuicao de lucro' ||
    catNorm === 'distribuicao de lucros' ||
    catNorm === 'divisao de lucro' ||
    catNorm === 'divisao de lucros'
  ) {
    return true;
  }

  if (
    (catNorm === 'distribuicao de dividendos' || catNorm === 'distribuicao dividendos' || catNorm === 'dividendos') &&
    (deptNorm.includes('647') || projNorm.includes('647') || fornNorm.includes('alumax'))
  ) {
    return true;
  }

  return false;
}

function isDividendosRecebidos(catNorm: string, cod?: string | null): boolean {
  return catNorm.includes('dividendos recebido') || catNorm.includes('dividendo recebido') || String(cod || '').trim() === '1.02.01';
}

export function classifyLancamento(input: ClassifyInput): ClassificationResult {
  const rawCat = String(input.categoria || '').trim();
  const rawConta = String(input.contaDre || '').trim();
  const catCod = String(input.categoriaCodigo || '').trim();

  if (isCmcIgnored(rawCat, rawConta)) {
    return {
      classe: 'EXCLUIDO',
      dreBucket: 'EXCLUIDO',
      contaDreCanonica: rawConta || 'EXCLUIDO',
      categoriaCanonica: rawCat || 'CMC Ignorado',
      sinal: -1,
    };
  }

  if (resolveDzm647Exception(input)) {
    return {
      classe: 'OPERACIONAL',
      dreBucket: 'Custo dos Serviços Prestados',
      contaDreCanonica: 'Custo dos Serviços Prestados',
      categoriaCanonica: 'Divisão de Lucro',
      sinal: -1,
    };
  }

  const catNorm = normalizeCompare(rawCat);
  const contaNorm = normalizeCompare(rawConta);
  const catSing = normalizeSingular(rawCat);
  const contaSing = normalizeSingular(rawConta);

  // 1. Regras especiais FCL (verificadas antes de contaDre null porque Dividendos em DZM 2.03.93 tem contaDre=null)
  if (!isDividendosRecebidos(catNorm, catCod)) {
    if (
      catNorm.includes('intermediacao de negocio') &&
      (catNorm.includes('receita') || (catNorm.includes('provis') && Boolean(rawConta) && !input.naoExibirDre))
    ) {
      return {
        classe: 'NAO_OPERACIONAL_FCL',
        fclRole: 'INTERMEDIACAO_RECEITA',
        dreBucket: 'Intermediação de Negócios - Receitas',
        contaDreCanonica: rawConta || 'Outras Receitas',
        categoriaCanonica: 'Intermediação de Negócios - Receitas',
        sinal: 1,
      };
    }

    if (
      catNorm === 'mutuo - entradas' ||
      catNorm === 'mutuo - entrada' ||
      catNorm === 'mutuo entradas' ||
      catNorm === 'mutuo entrada'
    ) {
      return {
        classe: 'NAO_OPERACIONAL_FCL',
        fclRole: 'MUTUO_ENTRADA',
        dreBucket: 'Mútuo - Entradas',
        contaDreCanonica: rawConta || 'Outras Receitas',
        categoriaCanonica: 'Mútuo - Entradas',
        sinal: 1,
      };
    }

    if (
      catNorm === 'distribuicao de dividendos' ||
      catNorm === 'distribuicao de dividendo' ||
      catNorm === 'distribuicao dividendos' ||
      catNorm === 'dividendos' ||
      catNorm === 'dividendo' ||
      catNorm === 'distribuicao lucro' ||
      catNorm === 'distribuicao de lucro' ||
      catNorm === 'distribuicao de lucros' ||
      contaNorm === 'distribuicao lucro' ||
      contaNorm === 'distribuicao de dividendos'
    ) {
      return {
        classe: 'NAO_OPERACIONAL_FCL',
        fclRole: 'DIVIDENDOS',
        dreBucket: 'Distribuição de Dividendos',
        contaDreCanonica: rawConta || 'Não Operacional (FCL)',
        categoriaCanonica: 'Distribuição de Dividendos',
        sinal: -1,
      };
    }

    if (
      (catNorm === 'intermediacao de negocios' || catNorm === 'intermediacao de negocio') ||
      (contaNorm === 'intermediacao de negocios' && !catNorm.includes('receita'))
    ) {
      return {
        classe: 'NAO_OPERACIONAL_FCL',
        fclRole: 'INTERMEDIACAO_SAIDA',
        dreBucket: 'Intermediação de Negócios',
        contaDreCanonica: rawConta || 'Despesas Variáveis',
        categoriaCanonica: 'Intermediação de Negócios',
        sinal: -1,
      };
    }

    if (
      catNorm === 'mutuo - saidas' ||
      catNorm === 'mutuo - saida' ||
      catNorm === 'mutuo saidas' ||
      catNorm === 'mutuo saida'
    ) {
      return {
        classe: 'NAO_OPERACIONAL_FCL',
        fclRole: 'MUTUO_SAIDA',
        dreBucket: 'Mútuo - Saídas',
        contaDreCanonica: rawConta || 'Despesas Variáveis',
        categoriaCanonica: 'Mútuo - Saídas',
        sinal: -1,
      };
    }
  }

  // 2. Exclusão oficial do Omie (dadosDRE): sem conta_dre ou marcado naoExibirDRE
  if (input.origem === 'OMIE' && (input.naoExibirDre || !rawConta)) {
    return {
      classe: 'EXCLUIDO',
      dreBucket: 'EXCLUIDO',
      contaDreCanonica: rawConta || 'Fora da DRE',
      categoriaCanonica: rawCat || 'Sem categoria',
      sinal: input.sinalRaw === 1 ? 1 : -1,
    };
  }

  // 3. Subcategorias específicas do DRE Gerencial (prioridade sobre ContaDRE genérica)
  const subRules: Array<{
    match: () => boolean;
    classe: DreStudioClasse;
    bucket: string;
    sinal: 1 | -1;
  }> = [
    {
      match: () =>
        catNorm.includes('provisao - irpj') ||
        catNorm.includes('provisao irpj') ||
        contaNorm.includes('provisao - irpj') ||
        contaNorm.includes('provisao irpj'),
      classe: 'OPERACIONAL',
      bucket: 'Provisão IRPJ e CSSL Trimestral',
      sinal: -1,
    },
    {
      match: () =>
        catNorm === 'credenciado operacional' || catNorm === 'adiantamento - credenciado operacional',
      classe: 'OPERACIONAL',
      bucket: 'Credenciado Operacional',
      sinal: -1,
    },
    {
      match: () => catNorm === 'terceirizacao de mao de obra',
      classe: 'OPERACIONAL',
      bucket: 'Terceirização de Mão de Obra',
      sinal: -1,
    },
    {
      match: () => catNorm === 'preventiva - b2g' || catNorm === 'manutencao preventiva',
      classe: 'OPERACIONAL',
      bucket: 'Preventiva - B2G',
      sinal: -1,
    },
    {
      match: () => catNorm === 'corretiva - b2g' || catNorm === 'manutencao corretiva',
      classe: 'OPERACIONAL',
      bucket: 'Corretiva - B2G',
      sinal: -1,
    },
    {
      match: () =>
        catNorm === 'credenciado administrativo' || catNorm === 'adiantamento - credenciado administrativo',
      classe: 'OPERACIONAL',
      bucket: 'Credenciado Administrativo',
      sinal: -1,
    },
    {
      match: () =>
        catNorm === 'adiantamentos - parcelados' ||
        catNorm === 'adiantamento - parcelados' ||
        catNorm === 'adiantamentos - parcelado' ||
        catNorm === 'adiantamento - parcelado' ||
        catNorm === 'adiantamentos parcelados' ||
        catNorm === 'adiantamento parcelado',
      classe: 'OPERACIONAL',
      bucket: 'Adiantamentos - Parcelados',
      sinal: -1,
    },
    {
      match: () => catNorm === 'credenciado ti' || catNorm === 'adiantamento - credenciado ti',
      classe: 'OPERACIONAL',
      bucket: 'Credenciado TI',
      sinal: -1,
    },
    {
      match: () => catNorm === 'juridico',
      classe: 'OPERACIONAL',
      bucket: 'Despesas Eventuais',
      sinal: -1,
    },
    {
      match: () => catNorm === 'consorcios - a contemplar' || catNorm === 'consorcio - a contemplar',
      classe: 'INVESTIMENTO',
      bucket: 'Consórcios a contemplar',
      sinal: -1,
    },
    {
      match: () => catNorm === 'renda fixa',
      classe: 'INVESTIMENTO',
      bucket: 'Aplicações Financeiras',
      sinal: -1,
    },
    {
      match: () => catNorm === 'ativos' || catNorm === 'ativo',
      classe: 'INVESTIMENTO',
      bucket: 'Ativos',
      sinal: -1,
    },
  ];

  for (const rule of subRules) {
    if (rule.match()) {
      return {
        classe: rule.classe,
        dreBucket: rule.bucket,
        contaDreCanonica: rawConta || rule.bucket,
        categoriaCanonica: rawCat || rule.bucket,
        sinal: rule.sinal,
      };
    }
  }

  // 4. Mapeamento direto via contaDre
  const contaMap: Record<string, { classe: DreStudioClasse; bucket: string; sinal: 1 | -1 }> = {
    'receita bruta de venda': { classe: 'OPERACIONAL', bucket: 'Receita Bruta de Vendas', sinal: 1 },
    'receitas indireta': { classe: 'OPERACIONAL', bucket: 'Receitas Indiretas', sinal: 1 },
    'receita indireta': { classe: 'OPERACIONAL', bucket: 'Receitas Indiretas', sinal: 1 },
    'outras receita': { classe: 'OUTRAS_ENTRADAS', bucket: 'Outras Receitas', sinal: 1 },
    'outra receita': { classe: 'OUTRAS_ENTRADAS', bucket: 'Outras Receitas', sinal: 1 },
    'receitas financeira': { classe: 'OUTRAS_ENTRADAS', bucket: 'Receitas Financeiras', sinal: 1 },
    'receita financeira': { classe: 'OUTRAS_ENTRADAS', bucket: 'Receitas Financeiras', sinal: 1 },
    honorario: { classe: 'OUTRAS_ENTRADAS', bucket: 'Honorários', sinal: 1 },
    'juros e devolucoe': { classe: 'OUTRAS_ENTRADAS', bucket: 'Juros e Devoluções', sinal: 1 },
    'juros e devolucao': { classe: 'OUTRAS_ENTRADAS', bucket: 'Juros e Devoluções', sinal: 1 },
    'recuperacao de despesas variavei': { classe: 'OUTRAS_ENTRADAS', bucket: 'Recuperação de Despesas Variáveis', sinal: 1 },
    'recuperacao de despesa variavel': { classe: 'OUTRAS_ENTRADAS', bucket: 'Recuperação de Despesas Variáveis', sinal: 1 },
    imposto: { classe: 'OPERACIONAL', bucket: 'Impostos', sinal: -1 },
    'despesas com pessoal': { classe: 'OPERACIONAL', bucket: 'CLTs', sinal: -1 },
    'despesa com pessoal': { classe: 'OPERACIONAL', bucket: 'CLTs', sinal: -1 },
    'custo dos servicos prestado': { classe: 'OPERACIONAL', bucket: 'Custo dos Serviços Prestados', sinal: -1 },
    'deducoes de receita': { classe: 'OPERACIONAL', bucket: 'Deduções de Receita', sinal: -1 },
    'deducao de receita': { classe: 'OPERACIONAL', bucket: 'Deduções de Receita', sinal: -1 },
    'outros custo': { classe: 'OPERACIONAL', bucket: 'Outros Custos', sinal: -1 },
    'despesas administrativa': { classe: 'OPERACIONAL', bucket: 'Despesas Administrativas', sinal: -1 },
    'despesa administrativa': { classe: 'OPERACIONAL', bucket: 'Despesas Administrativas', sinal: -1 },
    'despesas de vendas e marketing': { classe: 'OPERACIONAL', bucket: 'Despesas de Vendas e Marketing', sinal: -1 },
    'despesa de vendas e marketing': { classe: 'OPERACIONAL', bucket: 'Despesas de Vendas e Marketing', sinal: -1 },
    'despesas financeira': { classe: 'OPERACIONAL', bucket: 'Despesas Financeiras', sinal: -1 },
    'despesa financeira': { classe: 'OPERACIONAL', bucket: 'Despesas Financeiras', sinal: -1 },
    'outros tributo': { classe: 'OPERACIONAL', bucket: 'Outros Tributos', sinal: -1 },
    'despesas eventuai': { classe: 'OPERACIONAL', bucket: 'Despesas Eventuais', sinal: -1 },
    'despesa eventual': { classe: 'OPERACIONAL', bucket: 'Despesas Eventuais', sinal: -1 },
    'despesas variavei': { classe: 'OPERACIONAL', bucket: 'Despesas Variáveis', sinal: -1 },
    'despesa variavel': { classe: 'OPERACIONAL', bucket: 'Despesas Variáveis', sinal: -1 },
    servico: { classe: 'INVESTIMENTO', bucket: 'Serviços', sinal: -1 },
    ativo: { classe: 'INVESTIMENTO', bucket: 'Ativos', sinal: -1 },
    'aplicacoes financeira': { classe: 'INVESTIMENTO', bucket: 'Aplicações Financeiras', sinal: -1 },
  };

  const mappedByConta = contaMap[contaSing] || contaMap[catSing];
  if (mappedByConta) {
    return {
      classe: mappedByConta.classe,
      dreBucket: mappedByConta.bucket,
      contaDreCanonica: rawConta || mappedByConta.bucket,
      categoriaCanonica: rawCat || mappedByConta.bucket,
      sinal: mappedByConta.sinal,
    };
  }

  // Fallback para entradas manuais históricas ou novas contas mapeadas pelo sinalDRE do Omie
  const isReceita =
    input.sinalDre === '+' ||
    input.sinalRaw === 1 ||
    String(input.tipoRegistro || '').toUpperCase() === 'RECEBER';

  if (isReceita) {
    return {
      classe: 'OUTRAS_ENTRADAS',
      dreBucket: rawConta || 'Outras Receitas',
      contaDreCanonica: rawConta || 'Outras Receitas',
      categoriaCanonica: rawCat || rawConta || 'Outras Receitas',
      sinal: 1,
    };
  }

  return {
    classe: 'OPERACIONAL',
    dreBucket: rawConta || 'Despesas Administrativas',
    contaDreCanonica: rawConta || 'Despesas Administrativas',
    categoriaCanonica: rawCat || rawConta || 'Despesas Administrativas',
    sinal: -1,
  };
}
