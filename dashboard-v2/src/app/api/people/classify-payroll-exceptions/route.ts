import { NextResponse } from 'next/server';
import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type { PayrollExceptionBlock } from '@/services/people-clt-batch-parser.service';

export const dynamic = 'force-dynamic';

type AllowedBlock = Exclude<PayrollExceptionBlock, 'UNCLASSIFIED'>;

interface RequestExceptionRubrica {
  codigo: string;
  descricao: string;
  valor: number;
  mirrorProvento?: { codigo: string; descricao: string; valor: number } | null;
}

interface RequestItem {
  rowId: string;
  employeeName?: string;
  situation?: string;
  competencia?: string;
  rubricasProventos?: Array<{ codigo: string; descricao: string; valor: number }>;
  exceptionRubricas: RequestExceptionRubrica[];
}

interface ClassificationSuggestion {
  rowId: string;
  codigo: string;
  descricao: string;
  suggestedBlock: AllowedBlock;
  confidence: 'alta' | 'media' | 'baixa';
  explanation: string;
}

const ALLOWED_BLOCKS = new Set<AllowedBlock>([
  'BLOCO_1_TERCEIROS',
  'BLOCO_2_ABATIMENTO_CUSTO',
  'BLOCO_3_CIRCULACAO_PAGO_MES',
  'BLOCO_3_CIRCULACAO_MES_ANTERIOR',
]);

const CLASSIFICATION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    suggestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          rowId: { type: Type.STRING },
          codigo: { type: Type.STRING },
          descricao: { type: Type.STRING },
          suggestedBlock: {
            type: Type.STRING,
            enum: [
              'BLOCO_1_TERCEIROS',
              'BLOCO_2_ABATIMENTO_CUSTO',
              'BLOCO_3_CIRCULACAO_PAGO_MES',
              'BLOCO_3_CIRCULACAO_MES_ANTERIOR',
            ],
          },
          confidence: {
            type: Type.STRING,
            enum: ['alta', 'media', 'baixa'],
          },
          explanation: { type: Type.STRING },
        },
        required: ['rowId', 'codigo', 'descricao', 'suggestedBlock', 'confidence', 'explanation'],
      },
    },
  },
  required: ['suggestions'],
};

function heuristicClassify(items: RequestItem[]): ClassificationSuggestion[] {
  const out: ClassificationSuggestion[] = [];
  for (const item of items) {
    for (const rub of item.exceptionRubricas || []) {
      const desc = String(rub.descricao || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const cod = String(rub.codigo || '').replace(/\D/g, '');
      let suggestedBlock: AllowedBlock = 'BLOCO_2_ABATIMENTO_CUSTO';
      let explanation = 'Desconto operacional/compensação tratado como abatimento real de custo.';

      if (
        cod === '51' ||
        desc.includes('LIQUIDO RESCIS') ||
        desc.includes('LIQUIDO FERIAS') ||
        desc.includes('ADIANTAMENTO 13') ||
        desc.includes('1A PARCELA 13')
      ) {
        suggestedBlock = 'BLOCO_3_CIRCULACAO_PAGO_MES';
        explanation = 'Valor líquido pago em recibo específico (TRCT/Férias/13º) circulando em folha na competência.';
      } else if (
        desc.includes('SINDICAL') ||
        desc.includes('ASSISTENCIAL') ||
        desc.includes('CONTRIBUIC') ||
        desc.includes('CONVENIO') ||
        desc.includes('FARMACIA') ||
        desc.includes('ODONTO') ||
        desc.includes('SEGURO VIDA') ||
        desc.includes('PENSAO')
      ) {
        suggestedBlock = 'BLOCO_1_TERCEIROS';
        explanation = 'Retenção em folha para repasse a terceiros/entidade ou convênio.';
      } else if (rub.mirrorProvento) {
        suggestedBlock = 'BLOCO_2_ABATIMENTO_CUSTO';
        explanation = `Espelha o provento ${rub.mirrorProvento.codigo} (${rub.mirrorProvento.descricao}) e anula custo não desembolsado.`;
      }

      out.push({
        rowId: item.rowId,
        codigo: rub.codigo,
        descricao: rub.descricao,
        suggestedBlock,
        confidence: rub.mirrorProvento ? 'alta' : 'media',
        explanation,
      });
    }
  }
  return out;
}

export async function POST(req: Request) {
  let items: RequestItem[] = [];
  try {
    const body = (await req.json()) as { items?: RequestItem[] };
    items = Array.isArray(body?.items) ? body.items.filter((i) => (i.exceptionRubricas || []).length > 0) : [];

    if (items.length === 0) {
      return NextResponse.json({ suggestions: [], engine: 'empty' });
    }

    const apiKey =
      process.env.GEMINI_API_KEY ||
      process.env.Gemini_API_Key ||
      process.env.gemini_api_key;

    if (!apiKey) {
      return NextResponse.json({
        suggestions: heuristicClassify(items),
        engine: 'heuristic_fallback',
        note: 'GEMINI_API_KEY ausente; aplicada classificação determinística de contingência.',
      });
    }

    const ai = new GoogleGenAI({ apiKey });
    const prompt = `Você é um especialista contábil de Departamento Pessoal (folha brasileira Domínio/eSocial).
Analise exclusivamente as rubricas de DESCONTO listadas abaixo e classifique cada uma em EXATAMENTE 1 dos 4 blocos contábeis:

1. BLOCO_1_TERCEIROS: Valores retidos do salário do colaborador para repasse a terceiros (INSS, IRRF, Pensão, Consignado, Contribuição Sindical/Assistencial, Convênio Médico/Odonto/Farmácia repassado a operadora). Compõe o Custo Empresa porque a empresa recolhe/repassa.
2. BLOCO_2_ABATIMENTO_CUSTO: Descontos reais que REDUZEM o desembolso da empresa na folha (VT 6%, Faltas/Atrasos, Desconto de VR/VA, Horas Afastadas/Cárcere que espelham provento lançado para eSocial, Estouro do Mês Anterior já pago em mês prévio, Aviso Prévio Descontado, Quebra de Caixa/Dano material, Licença s/ vencimento).
3. BLOCO_3_CIRCULACAO_PAGO_MES: Rubricas com sinal "D" que NÃO são desconto econômico — representam líquido efetivamente PAGO ao colaborador na própria competência via TRCT/recibo próprio e que apenas circulam na folha mensal para fechar líquido = 0,00 (ex.: Líquido Rescisão, Líquido de Férias do mês, 1ª Parcela 13º paga no mês).
4. BLOCO_3_CIRCULACAO_MES_ANTERIOR: Rubrica de circulação cujo pagamento comprovadamente saiu do caixa em competência anterior (eSocial/contábil) e não deve ser somada novamente nesta competência.

Regras:
- Nunca invente ou altere números.
- Se houver mirrorProvento com o mesmo valor na coluna de proventos (ex.: afastamento/cárcere), isso é forte indício de BLOCO_2_ABATIMENTO_CUSTO (ou BLOCO_3 se for líquido rescisão/férias).
- Seja direto na explicação em português (máximo 1 frase objetiva).

Dados para classificar:
${JSON.stringify(items, null, 2)}`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: CLASSIFICATION_SCHEMA,
        temperature: 0.1,
      },
    });

    const parsed = JSON.parse(response.text || '{}') as { suggestions?: ClassificationSuggestion[] };
    const sanitized: ClassificationSuggestion[] = (Array.isArray(parsed?.suggestions) ? parsed.suggestions : []).map(
      (s) => ({
        rowId: String(s.rowId || ''),
        codigo: String(s.codigo || ''),
        descricao: String(s.descricao || ''),
        suggestedBlock: ALLOWED_BLOCKS.has(s.suggestedBlock)
          ? s.suggestedBlock
          : 'BLOCO_2_ABATIMENTO_CUSTO',
        confidence:
          s.confidence === 'alta' || s.confidence === 'media' || s.confidence === 'baixa'
            ? s.confidence
            : 'media',
        explanation: String(s.explanation || '').slice(0, 240),
      })
    );

    return NextResponse.json({
      suggestions: sanitized.length > 0 ? sanitized : heuristicClassify(items),
      engine: sanitized.length > 0 ? 'gemini_2_5_flash' : 'heuristic_fallback',
    });
  } catch (err) {
    console.warn('[classify-payroll-exceptions] Fallback heurístico após erro:', err);
    if (items.length > 0) {
      return NextResponse.json({
        suggestions: heuristicClassify(items),
        engine: 'heuristic_fallback',
        note: 'IA indisponível no momento; aplicada classificação determinística de contingência.',
      });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao classificar exceções de folha.' },
      { status: 500 }
    );
  }
}
