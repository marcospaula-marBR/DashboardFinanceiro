/**
 * Construtor PKZIP 2.0 puro (zero dependências externas) usando método STORE (sem compressão)
 * — ideal para arquivos PDF gerados pelo jsPDF cujos fluxos internos já são comprimidos.
 */

export interface ZipEntryInput {
  filename: string;
  data: Uint8Array;
  modifiedAt?: Date;
}

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/**
 * Calcula CRC-32 (IEEE 802.3) sem sinal para um Uint8Array.
 */
export function crc32Uint8Array(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Sanitiza caminho/nome de arquivo e garante unicidade no diretório do ZIP (`_2`, `_3`...).
 */
export function deduplicateZipFilename(filename: string, usedLowerNames: Set<string>): string {
  const sanitizedSegments = String(filename || '')
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');

  const safePath = sanitizedSegments.length > 0 ? sanitizedSegments.join('/') : 'arquivo.bin';

  if (!usedLowerNames.has(safePath.toLowerCase())) {
    usedLowerNames.add(safePath.toLowerCase());
    return safePath;
  }

  const lastSlashIdx = safePath.lastIndexOf('/');
  const dirPrefix = lastSlashIdx >= 0 ? safePath.slice(0, lastSlashIdx + 1) : '';
  const baseName = lastSlashIdx >= 0 ? safePath.slice(lastSlashIdx + 1) : safePath;
  const dotIdx = baseName.lastIndexOf('.');
  const stem = dotIdx > 0 ? baseName.slice(0, dotIdx) : baseName;
  const ext = dotIdx > 0 ? baseName.slice(dotIdx) : '';

  let counter = 2;
  while (true) {
    const candidate = `${dirPrefix}${stem}_${counter}${ext}`;
    if (!usedLowerNames.has(candidate.toLowerCase())) {
      usedLowerNames.add(candidate.toLowerCase());
      return candidate;
    }
    counter += 1;
  }
}

function toDosDateTime(date?: Date): { dosTime: number; dosDate: number } {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const year = Math.max(1980, Math.min(2107, safeDate.getFullYear()));
  const dosTime =
    ((safeDate.getHours() & 0x1f) << 11) |
    ((safeDate.getMinutes() & 0x3f) << 5) |
    (Math.floor(safeDate.getSeconds() / 2) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((safeDate.getMonth() + 1) & 0x0f) << 5) |
    (safeDate.getDate() & 0x1f);
  return { dosTime, dosDate };
}

interface PreparedZipRecord {
  nameBytes: Uint8Array;
  data: Uint8Array;
  crc32: number;
  dosTime: number;
  dosDate: number;
  localHeaderOffset: number;
}

/**
 * Monta os bytes completos de um arquivo `.zip` padrão PKZIP 2.0 (STORE + UTF-8 flags).
 */
export function buildZipArchiveBytes(entries: ZipEntryInput[]): Uint8Array {
  const safeEntries = Array.isArray(entries) ? entries : [];
  const encoder = new TextEncoder();
  const usedLowerNames = new Set<string>();
  const records: PreparedZipRecord[] = [];

  let localSectionSize = 0;
  let centralSectionSize = 0;

  for (const entry of safeEntries) {
    const uniqueName = deduplicateZipFilename(entry.filename, usedLowerNames);
    const nameBytes = encoder.encode(uniqueName);
    const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(0);
    const crc32 = crc32Uint8Array(data);
    const { dosTime, dosDate } = toDosDateTime(entry.modifiedAt);

    records.push({
      nameBytes,
      data,
      crc32,
      dosTime,
      dosDate,
      localHeaderOffset: localSectionSize,
    });

    localSectionSize += 30 + nameBytes.length + data.length;
    centralSectionSize += 46 + nameBytes.length;
  }

  const totalSize = localSectionSize + centralSectionSize + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  // 1. Local File Headers + Payloads
  for (const rec of records) {
    const offset = rec.localHeaderOffset;
    view.setUint32(offset, 0x04034b50, true); // Local file header signature
    view.setUint16(offset + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(offset + 6, 0x0800, true); // General purpose bit flag (UTF-8 filename)
    view.setUint16(offset + 8, 0, true); // Compression method: 0 (STORE)
    view.setUint16(offset + 10, rec.dosTime, true);
    view.setUint16(offset + 12, rec.dosDate, true);
    view.setUint32(offset + 14, rec.crc32, true);
    view.setUint32(offset + 18, rec.data.length, true);
    view.setUint32(offset + 22, rec.data.length, true);
    view.setUint16(offset + 26, rec.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true); // Extra field length

    output.set(rec.nameBytes, offset + 30);
    output.set(rec.data, offset + 30 + rec.nameBytes.length);
  }

  // 2. Central Directory Headers
  let cdCursor = localSectionSize;
  for (const rec of records) {
    view.setUint32(cdCursor, 0x02014b50, true); // Central directory signature
    view.setUint16(cdCursor + 4, 20, true); // Version made by
    view.setUint16(cdCursor + 6, 20, true); // Version needed to extract
    view.setUint16(cdCursor + 8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(cdCursor + 10, 0, true); // Compression method: STORE
    view.setUint16(cdCursor + 12, rec.dosTime, true);
    view.setUint16(cdCursor + 14, rec.dosDate, true);
    view.setUint32(cdCursor + 16, rec.crc32, true);
    view.setUint32(cdCursor + 20, rec.data.length, true);
    view.setUint32(cdCursor + 24, rec.data.length, true);
    view.setUint16(cdCursor + 28, rec.nameBytes.length, true);
    view.setUint16(cdCursor + 30, 0, true); // Extra field length
    view.setUint16(cdCursor + 32, 0, true); // File comment length
    view.setUint16(cdCursor + 34, 0, true); // Disk number start
    view.setUint16(cdCursor + 36, 0, true); // Internal file attributes
    view.setUint32(cdCursor + 38, 0, true); // External file attributes
    view.setUint32(cdCursor + 42, rec.localHeaderOffset, true);

    output.set(rec.nameBytes, cdCursor + 46);
    cdCursor += 46 + rec.nameBytes.length;
  }

  // 3. End of Central Directory Record (EOCD)
  const eocdOffset = localSectionSize + centralSectionSize;
  view.setUint32(eocdOffset, 0x06054b50, true);
  view.setUint16(eocdOffset + 4, 0, true);
  view.setUint16(eocdOffset + 6, 0, true);
  view.setUint16(eocdOffset + 8, records.length, true);
  view.setUint16(eocdOffset + 10, records.length, true);
  view.setUint32(eocdOffset + 12, centralSectionSize, true);
  view.setUint32(eocdOffset + 16, localSectionSize, true);
  view.setUint16(eocdOffset + 20, 0, true);

  return output;
}

/**
 * Dispara o download de um arquivo `.zip` no navegador de forma segura.
 */
export function triggerZipBrowserDownload(zipBytes: Uint8Array, zipFilename: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const copiedBytes = new Uint8Array(zipBytes);
  const blob = new Blob([copiedBytes], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = zipFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
