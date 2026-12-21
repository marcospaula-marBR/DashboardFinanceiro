import { NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import type { Part } from '@google/generative-ai';
import * as XLSX from 'xlsx';
import {
  OUTSOURCING_BANK_OPTIONS,
  type RawAiRepassCandidate,
} from '@/services/outsourcing-repass-ai.service';

const MAX_FILES = 10;
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB por arquivo
const MAX_TOTAL_BYTES = 20 * 1024 * 1024; // 20 MB no total
const MAX_TEXT_CHARS_PER_FILE = 40000;

const ALLOWED_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.xlsx',
  '.xls',
  '.csv',
  '.txt',
];

function getFileExtension(name: string): string {
  const lower = (name || '').toLowerCase();
  const idx = lower.lastIndexOf('.');
  return idx >= 0 ? lower.slice(idx) : '';
}

function resolveBinaryMimeType(file: File, ext: string): string | null {
  const mime = (file.type || '').toLowerCase();
  if (ext === '.pdf' || mime === 'application/pdf') return 'application/pdf';
  if (ext === '.png' || mime === 'image/png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg' || mime === 'image/jpeg') return 'image/jpeg';
  if (ext === '.webp' || mime === 'image/webp') return 'image/webp';
  return null;
}

function decodeTextBuffer(buffer: Buffer): string {
  const utf8 = buffer.toString('utf8');
  if (utf8.includes('\uFFFD')) {
    return buffer.toString('latin1');
  }
  return utf8;
}

function extractSpreadsheetAsText(buffer: Buffer, fileName: string): string {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const sections: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
    const trimmed = csv.trim();
    if (!trimmed) continue;
    const safeCsv =
      trimmed.length > MAX_TEXT_CHARS_PER_FILE
        ? `${trimmed.slice(0, MAX_TEXT_CHARS_PER_FILE)}\n[...conteúdo truncado por limite de tamanho...]`
        : trimmed;
    sections.push(`--- Arquivo: ${fileName} | Aba: ${sheetName} ---\n${safeCsv}`);
  }

  return sections.join('\n\n');
}

function parseJsonResponse(rawText: string): {
  repasses: RawAiRepassCandidate[];
  summary: string;
  ignoredLinesNote: string | null;
} {
  let cleaned = (rawText || '').trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }

  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  const repassesRaw = parsed?.repasses;
  const repasses: RawAiRepassCandidate[] = Array.isArray(repassesRaw)
    ? repassesRaw.filter((item): item is RawAiRepassCandidate => Boolean(item && typeof item === 'object'))
    : [];

  const summary =
    typeof parsed?.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : `${repasses.length} pagamento(s) identificado(s) nas fontes enviadas.`;

  const ignoredLinesNote =
    typeof parsed?.ignoredLinesNote === 'string' && parsed.ignoredLinesNote.trim()
      ? parsed.ignoredLinesNote.trim()
      : null;

  return { repasses, summary, ignoredLinesNote };
}

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const rawTextField = formData.get('text');
    const rawCompetenciaField = formData.get('competencia');

    const userText = typeof rawTextField === 'string' ? rawTextField.trim() : '';
    const competencia =
      typeof rawCompetenciaField === 'string' && /^\d{4}-\d{2}/.test(rawCompetenciaField.trim())
        ? rawCompetenciaField.trim().slice(0, 7)
        : '';

    const files = formData
      .getAll('files')
      .filter((entry): entry is File => entry instanceof File && entry.size > 0);

    if (!userText && files.length === 0) {
      return NextResponse.json(
        { error: 'Envie pelo menos um arquivo ou cole a lista de pagamentos.' },
        { status: 400 }
      );
    }

    if (files.length > MAX_FILES) {
      return NextResponse.json(
        { error: `Limite máximo de ${MAX_FILES} arquivos por importação.` },
        { status: 400 }
      );
    }

    let totalBytes = 0;
    for (const file of files) {
      const ext = getFileExtension(file.name);
      if (!ALLOWED_EXTENSIONS.includes(ext)) {
        return NextResponse.json(
          {
            error: `Formato não suportado (${file.name}). Envie PDF, imagem (PNG/JPG/WEBP), Excel (XLSX/XLS), CSV ou TXT.`,
          },
          { status: 400 }
        );
      }
      if (file.size > MAX_FILE_BYTES) {
        return NextResponse.json(
          { error: `O arquivo "${file.name}" excede o limite de 10 MB.` },
          { status: 400 }
        );
      }
      totalBytes += file.size;
    }

    if (totalBytes > MAX_TOTAL_BYTES) {
      return NextResponse.json(
        { error: 'O tamanho total dos arquivos excede o limite de 20 MB.' },
        { status: 400 }
      );
    }

    const apiKey =
      process.env.GEMINI_API_KEY ||
      process.env.Gemini_API_Key ||
      process.env.gemini_api_key;

    if (!apiKey) {
      return NextResponse.json(
        { error: 'A chave de API do Gemini (GEMINI_API_KEY) não está configurada no servidor.' },
        { status: 503 }
      );
    }

    const compYear = competencia ? competencia.slice(0, 4) : String(new Date().getFullYear());
    const bankOptionsList = OUTSOURCING_BANK_OPTIONS.join(', ');

    const systemPrompt = `
Você é um analista financeiro sênior especializado em conciliação de pagamentos e repasses de terceirização (Brasil).
Sua tarefa é ler TODAS as fontes enviadas (texto livre de WhatsApp/e-mail, PDFs, prints/imagens de comprovantes, planilhas CSV/Excel ou TXT) e extrair TODOS os pagamentos/repasses individuais em JSON estrito.

REGRAS OBRIGATÓRIAS:
1. Extraia TODOS os pagamentos/repasses individuais presentes nas fontes, INDEPENDENTEMENTE do mês ou ano da data. NUNCA filtre nem descarte lançamentos por estarem em outro mês diferente de "${competencia || 'competência atual'}".
2. Use o ano "${compYear}" SOMENTE quando uma data aparecer explícita sem ano (ex.: "15/11"). Se não houver data alguma para um pagamento, retorne "date": null.
3. NUNCA invente valores, datas ou bancos. Se algum dado não constar na fonte, retorne null.
4. IGNORE linhas de cabeçalho, "TOTAL", "SUBTOTAL", "TOTAL GERAL", "SALDO INICIAL/FINAL" ou resumos acumulados para evitar dupla contagem. Se ignorar linhas desse tipo, mencione brevemente em "ignoredLinesNote".
5. Para "amount", retorne sempre número decimal positivo (ex.: 15230.45), representando o valor pago/repassado.
6. Para "bank", prefira exatamente um dos nomes padronizados quando corresponder: ${bankOptionsList}. Se for outro banco não listado (ex.: Nubank, Sicredi, Sicoob, C6), retorne o nome exato do banco como aparece na fonte. Se não houver menção a banco, retorne null.
7. Para "notes", preserve descrição curta e objetiva (referência, favorecido, parcela, adiantamento, NF, "Folha", "VA", "VT", etc.).
8. Para "confidence", use "high" quando data e valor estão claros, "medium" se algum campo exigiu interpretação ou "low" se o trecho está parcialmente legível/ambíguo.
9. Para "sourceLabel", indique resumidamente a origem (ex.: "Texto colado" ou nome do arquivo).

FORMATO JSON DE SAÍDA (estrito):
{
  "repasses": [
    {
      "date": "YYYY-MM-DD" | null,
      "bank": string | null,
      "amount": number,
      "notes": string,
      "confidence": "high" | "medium" | "low",
      "sourceLabel": string
    }
  ],
  "summary": "Resumo curto em português do que foi extraído",
  "ignoredLinesNote": "Observação sobre totais/linhas ignoradas ou null"
}
    `.trim();

    const parts: Array<string | Part> = [systemPrompt];

    if (userText) {
      const safeUserText =
        userText.length > MAX_TEXT_CHARS_PER_FILE
          ? `${userText.slice(0, MAX_TEXT_CHARS_PER_FILE)}\n[...texto truncado...]`
          : userText;
      parts.push(`\n=== FONTE: Texto colado pelo usuário ===\n${safeUserText}`);
    }

    for (const file of files) {
      const ext = getFileExtension(file.name);
      const buffer = Buffer.from(await file.arrayBuffer());
      const binaryMime = resolveBinaryMimeType(file, ext);

      if (binaryMime) {
        parts.push(`\n=== FONTE (arquivo anexo): ${file.name} ===`);
        parts.push({
          inlineData: {
            mimeType: binaryMime,
            data: buffer.toString('base64'),
          },
        });
        continue;
      }

      if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') {
        const sheetText = extractSpreadsheetAsText(buffer, file.name);
        if (sheetText) {
          parts.push(`\n=== FONTE (planilha): ${file.name} ===\n${sheetText}`);
        }
        continue;
      }

      if (ext === '.txt') {
        const rawTxt = decodeTextBuffer(buffer).trim();
        if (rawTxt) {
          const safeTxt =
            rawTxt.length > MAX_TEXT_CHARS_PER_FILE
              ? `${rawTxt.slice(0, MAX_TEXT_CHARS_PER_FILE)}\n[...conteúdo truncado...]`
              : rawTxt;
          parts.push(`\n=== FONTE (texto): ${file.name} ===\n${safeTxt}`);
        }
      }
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    const candidateModels = ['gemini-2.5-flash', 'gemini-2.0-flash'];
    let lastErrorMessage = '';
    let modelUsed = '';
    let aiText = '';

    for (const modelName of candidateModels) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            responseMimeType: 'application/json',
          },
        });
        const response = await model.generateContent(parts);
        aiText = response.response.text();
        modelUsed = modelName;
        if (aiText) break;
      } catch (err: unknown) {
        lastErrorMessage = err instanceof Error ? err.message : 'Erro desconhecido';
        console.warn(`[parse-repasses] Falha no modelo ${modelName}`);
      }
    }

    if (!aiText) {
      return NextResponse.json(
        {
          error: `Não foi possível processar a lista com a IA no momento. ${
            lastErrorMessage ? 'Verifique os arquivos e tente novamente.' : ''
          }`.trim(),
        },
        { status: 502 }
      );
    }

    let parsed: {
      repasses: RawAiRepassCandidate[];
      summary: string;
      ignoredLinesNote: string | null;
    };
    try {
      parsed = parseJsonResponse(aiText);
    } catch {
      return NextResponse.json(
        { error: 'A IA retornou um formato inesperado. Tente novamente ou envie os dados de forma mais clara.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      modelUsed,
      summary: parsed.summary,
      ignoredLinesNote: parsed.ignoredLinesNote,
      rawItems: parsed.repasses,
    });
  } catch {
    console.error('[parse-repasses] Erro interno ao processar requisição.');
    return NextResponse.json(
      { error: 'Erro interno ao processar a lista de pagamentos.' },
      { status: 500 }
    );
  }
}
