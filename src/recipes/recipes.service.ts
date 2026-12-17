import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import {
  BadRequestError,
  PayloadTooLargeError,
  assertConfinedPath,
  resolveUniqueFilePath,
  sanitizeFileName,
  validateUploadedFileOnDisk,
} from '../files/file-validator';
import {
  DEFAULT_RECIPE_MARGINS,
  recipeMarginsSchema,
  type CreatePatientRecipeInput,
  type RecipeMargins,
  type UpdateRecipeTemplateInput,
} from './recipes.schemas';

export const MAX_TEMPLATE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

const PDF_MIME = 'application/pdf';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export class NotFoundError extends Error {
  public readonly statusCode = 404;
  public readonly code: string;

  constructor(message: string, code = 'NOT_FOUND') {
    super(message);
    this.name = 'NotFoundError';
    this.code = code;
  }
}

export interface RecipeTemplateDTO {
  id: number;
  doctor_id: number;
  name: string;
  file_type: 'pdf' | 'docx';
  original_name: string;
  relative_path: string;
  margins: RecipeMargins;
  is_active: boolean;
  created_at: string;
}

export interface PatientRecipeDTO {
  id: number;
  doctor_id: number;
  patient_id: number;
  appointment_id: number | null;
  template_id: number | null;
  patient_name: string;
  recipe_text: string;
  medications_text?: string | null;
  instructions_text?: string | null;
  issue_date: string;
  file_type: 'pdf' | 'docx';
  original_name: string;
  relative_path: string;
  created_at: string;
}

interface RecipeTemplateRow {
  id: number;
  doctor_id: number;
  name: string;
  file_type: 'pdf' | 'docx';
  original_name: string;
  relative_path: string;
  margins_json: string;
  is_active: number;
  created_at: string;
}

interface PatientRecipeRow {
  id: number;
  doctor_id: number;
  patient_id: number;
  appointment_id: number | null;
  template_id: number | null;
  patient_name: string;
  recipe_text: string;
  medications_text?: string | null;
  instructions_text?: string | null;
  issue_date?: string | null;
  file_type: 'pdf' | 'docx';
  original_name: string;
  relative_path: string;
  created_at: string;
}

interface PatientRow {
  id: number;
  full_name: string;
}

interface DoctorRow {
  id: number;
  name: string;
  role_title: string | null;
}

function parseMarginsJson(raw: string): RecipeMargins {
  try {
    const parsed = JSON.parse(raw) as unknown;
    const validated = recipeMarginsSchema.safeParse(parsed);
    return validated.success ? validated.data : { ...DEFAULT_RECIPE_MARGINS };
  } catch {
    return { ...DEFAULT_RECIPE_MARGINS };
  }
}

function mapTemplateRow(row: RecipeTemplateRow): RecipeTemplateDTO {
  return {
    id: Number(row.id),
    doctor_id: Number(row.doctor_id),
    name: row.name,
    file_type: row.file_type,
    original_name: row.original_name,
    relative_path: row.relative_path,
    margins: parseMarginsJson(row.margins_json),
    is_active: Number(row.is_active) === 1,
    created_at: row.created_at,
  };
}

function mapPatientRecipeRow(row: PatientRecipeRow): PatientRecipeDTO {
  const issueDate =
    row.issue_date && row.issue_date.trim().length > 0
      ? row.issue_date.trim()
      : (row.created_at || '').slice(0, 10);

  return {
    id: Number(row.id),
    doctor_id: Number(row.doctor_id),
    patient_id: Number(row.patient_id),
    appointment_id: row.appointment_id === null ? null : Number(row.appointment_id),
    template_id: row.template_id === null ? null : Number(row.template_id),
    patient_name: row.patient_name,
    recipe_text: row.recipe_text,
    medications_text: row.medications_text ?? null,
    instructions_text: row.instructions_text ?? null,
    issue_date: issueDate,
    file_type: row.file_type,
    original_name: row.original_name,
    relative_path: row.relative_path,
    created_at: row.created_at,
  };
}

function mimeForFileType(fileType: 'pdf' | 'docx'): string {
  return fileType === 'docx' ? DOCX_MIME : PDF_MIME;
}

function assertActivePatientForDoctor(
  db: DatabaseSync,
  doctorId: number,
  patientId: number
): PatientRow {
  const patient = db
    .prepare(
      'SELECT id, full_name FROM patients WHERE id = ? AND assigned_doctor_id = ? AND deleted_at IS NULL'
    )
    .get(patientId, doctorId) as unknown as PatientRow | undefined;

  if (!patient) {
    throw new NotFoundError('Paciente no encontrado.', 'PATIENT_NOT_FOUND');
  }

  return patient;
}

function toWinAnsiSafe(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\n\x20-\x7E\xA1-\xFF]/g, '');
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safeMaxWidth = Math.max(40, maxWidth);
  const paragraphs = toWinAnsiSafe(text).split('\n');
  const wrapped: string[] = [];

  for (const paragraph of paragraphs) {
    if (!paragraph.trim()) {
      wrapped.push('');
      continue;
    }

    const words = paragraph.split(/\s+/).filter(Boolean);
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= safeMaxWidth) {
        currentLine = candidate;
        continue;
      }

      if (currentLine) {
        wrapped.push(currentLine);
        currentLine = '';
      }

      if (font.widthOfTextAtSize(word, fontSize) <= safeMaxWidth) {
        currentLine = word;
      } else {
        // Split oversized tokens without spaces cleanly so text never overflows margins.
        let chunk = '';
        for (const ch of word) {
          const nextChunk = chunk + ch;
          if (font.widthOfTextAtSize(nextChunk, fontSize) <= safeMaxWidth) {
            chunk = nextChunk;
          } else {
            if (chunk) {
              wrapped.push(chunk);
            }
            chunk = ch;
          }
        }
        currentLine = chunk;
      }
    }

    if (currentLine) {
      wrapped.push(currentLine);
    }
  }

  return wrapped.length > 0 ? wrapped : [''];
}

async function renderPdfFromTemplate(
  templateBytes: Buffer,
  margins: RecipeMargins,
  patientName: string,
  issueDate: string,
  recipeText: string,
  medicationsText: string,
  instructionsText: string
): Promise<Buffer> {
  const pdfDoc = await PDFDocument.load(templateBytes);
  const blankTemplateDoc = await PDFDocument.load(templateBytes);

  if (pdfDoc.getPageCount() === 0) {
    throw new BadRequestError('La plantilla PDF no contiene páginas.', 'CORRUPT_TEMPLATE');
  }

  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const textColor = rgb(0.1, 0.12, 0.16);

  let page = pdfDoc.getPage(0);
  let { width, height } = page.getSize();

  const headerSize = Math.max(8, margins.fontSize - 0.5);
  const headerLineHeight = headerSize * 1.35;
  const bodyLineHeight = margins.fontSize * 1.4;

  if (width > height) {
    const drawLandscapeHeaders = (
      targetPage: typeof page,
      pageWidth: number,
      pageHeight: number
    ): void => {
      const half = pageWidth / 2;
      const leftMargin = Math.min(margins.left, Math.max(15, half - 80));
      const patientY = Math.max(margins.bottom + bodyLineHeight, pageHeight - margins.top - 6);
      const dateY = pageHeight - margins.top - 31;
      const leftPatientX = leftMargin + 66;
      const rightPatientX = half + 76;
      const rightDateX = half + 58;

      const leftNameMaxWidth = Math.max(40, half - leftPatientX - 12);
      const rightNameMaxWidth = Math.max(40, pageWidth - margins.right - rightPatientX);
      const leftName = wrapTextLines(patientName, fontBold, headerSize, leftNameMaxWidth)[0] ?? '';
      const rightName = wrapTextLines(patientName, fontBold, headerSize, rightNameMaxWidth)[0] ?? '';
      const safeDate = toWinAnsiSafe(issueDate);

      if (leftName) {
        targetPage.drawText(leftName, {
          x: leftPatientX,
          y: patientY,
          size: headerSize,
          font: fontBold,
          color: textColor,
        });
      }
      if (rightName) {
        targetPage.drawText(rightName, {
          x: rightPatientX,
          y: patientY,
          size: headerSize,
          font: fontBold,
          color: textColor,
        });
      }
      if (safeDate) {
        targetPage.drawText(safeDate, {
          x: leftMargin + 48,
          y: dateY,
          size: headerSize,
          font: fontBold,
          color: textColor,
        });
        targetPage.drawText(safeDate, {
          x: rightDateX,
          y: dateY,
          size: headerSize,
          font: fontBold,
          color: textColor,
        });
      }
    };

    drawLandscapeHeaders(page, width, height);

    const halfWidth = width / 2;
    const safeLeft = Math.min(margins.left, Math.max(15, halfWidth - 80));
    const leftColX = safeLeft;
    const leftColMaxWidth = Math.max(60, halfWidth - safeLeft - 18);
    const rightColX = halfWidth + 16;
    const rightColMaxWidth = Math.max(60, halfWidth - margins.right - 18);

    const effectiveMedications = medicationsText || (!instructionsText ? recipeText : '');
    const effectiveInstructions = instructionsText;

    const leftLines = effectiveMedications
      ? wrapTextLines(effectiveMedications, fontBold, margins.fontSize, leftColMaxWidth)
      : [];
    const rightLines = effectiveInstructions
      ? wrapTextLines(effectiveInstructions, fontBold, margins.fontSize, rightColMaxWidth)
      : [];

    let cursorY = height - margins.top - 72;
    const totalLines = Math.max(leftLines.length, rightLines.length);

    for (let i = 0; i < totalLines; i += 1) {
      if (cursorY - bodyLineHeight < margins.bottom) {
        const [copiedPage] = await pdfDoc.copyPages(blankTemplateDoc, [0]);
        page = pdfDoc.addPage(copiedPage);
        ({ width, height } = page.getSize());
        drawLandscapeHeaders(page, width, height);
        cursorY = height - margins.top - 72;
      }

      const leftLine = i < leftLines.length ? leftLines[i] : '';
      const rightLine = i < rightLines.length ? rightLines[i] : '';

      if (leftLine) {
        page.drawText(leftLine, {
          x: leftColX,
          y: cursorY,
          size: margins.fontSize,
          font: fontBold,
          color: textColor,
        });
      }
      if (rightLine) {
        page.drawText(rightLine, {
          x: rightColX,
          y: cursorY,
          size: margins.fontSize,
          font: fontBold,
          color: textColor,
        });
      }

      cursorY -= bodyLineHeight;
    }

    const saved = await pdfDoc.save();
    return Buffer.from(saved);
  }

  const safeLeft = Math.min(margins.left, Math.max(15, width - 80));
  const maxWidth = Math.max(60, width - safeLeft - margins.right);
  let cursorY = Math.max(margins.bottom + bodyLineHeight, height - margins.top);

  const ensureSpace = async (needed: number): Promise<void> => {
    if (cursorY - needed >= margins.bottom) {
      return;
    }
    const [copiedPage] = await pdfDoc.copyPages(blankTemplateDoc, [0]);
    page = pdfDoc.addPage(copiedPage);
    ({ width, height } = page.getSize());
    cursorY = Math.max(margins.bottom + bodyLineHeight, height - margins.top);
  };

  const metaLines = wrapTextLines(`${patientName}   |   ${issueDate}`, fontBold, headerSize, maxWidth);
  for (const line of metaLines) {
    await ensureSpace(headerLineHeight);
    if (line) {
      page.drawText(line, {
        x: safeLeft,
        y: cursorY,
        size: headerSize,
        font: fontBold,
        color: textColor,
      });
    }
    cursorY -= headerLineHeight;
  }

  cursorY -= bodyLineHeight * 0.45;

  const drawBodyBlock = async (title: string | null, content: string): Promise<void> => {
    if (title) {
      await ensureSpace(bodyLineHeight);
      page.drawText(toWinAnsiSafe(title), {
        x: safeLeft,
        y: cursorY,
        size: margins.fontSize,
        font: fontBold,
        color: textColor,
      });
      cursorY -= bodyLineHeight;
    }
    const lines = wrapTextLines(content, fontBold, margins.fontSize, maxWidth);
    for (const line of lines) {
      await ensureSpace(bodyLineHeight);
      if (line) {
        page.drawText(line, {
          x: safeLeft,
          y: cursorY,
          size: margins.fontSize,
          font: fontBold,
          color: textColor,
        });
      }
      cursorY -= bodyLineHeight;
    }
  };

  if (medicationsText || instructionsText) {
    if (medicationsText) {
      await drawBodyBlock('Medicamentos recetados:', medicationsText);
    }
    if (instructionsText) {
      if (medicationsText) {
        cursorY -= bodyLineHeight * 0.4;
      }
      await drawBodyBlock('Indicaciones de uso:', instructionsText);
    }
  } else {
    await drawBodyBlock(null, recipeText);
  }

  const saved = await pdfDoc.save();
  return Buffer.from(saved);
}

async function renderStandardCleanPdf(
  patientName: string,
  issueDate: string,
  recipeText: string,
  medicationsText: string,
  instructionsText: string
): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 612;
  const pageHeight = 792;
  const marginX = 52;
  const marginTop = 56;
  const marginBottom = 56;
  const maxWidth = pageWidth - marginX * 2;
  const bodyFontSize = 11;
  const bodyLineHeight = bodyFontSize * 1.45;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - marginTop;

  page.drawText(toWinAnsiSafe('RÉCIPE MÉDICO'), {
    x: marginX,
    y: cursorY,
    size: 16,
    font: fontBold,
    color: rgb(0.06, 0.25, 0.42),
  });
  cursorY -= 22;

  const headerLines = wrapTextLines(
    `Paciente: ${patientName}   |   Fecha: ${issueDate}`,
    fontBold,
    10.5,
    maxWidth
  );

  for (const line of headerLines) {
    page.drawText(line, {
      x: marginX,
      y: cursorY,
      size: 10.5,
      font: fontBold,
      color: rgb(0.15, 0.18, 0.22),
    });
    cursorY -= 15;
  }

  cursorY -= 4;
  page.drawLine({
    start: { x: marginX, y: cursorY },
    end: { x: pageWidth - marginX, y: cursorY },
    thickness: 1,
    color: rgb(0.75, 0.8, 0.86),
  });
  cursorY -= 22;

  const ensureStandardSpace = (): void => {
    if (cursorY - bodyLineHeight < marginBottom) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      cursorY = pageHeight - marginTop;
    }
  };

  const drawStandardBlock = (title: string | null, content: string): void => {
    if (title) {
      ensureStandardSpace();
      page.drawText(toWinAnsiSafe(title), {
        x: marginX,
        y: cursorY,
        size: bodyFontSize,
        font: fontBold,
        color: rgb(0.06, 0.25, 0.42),
      });
      cursorY -= bodyLineHeight;
    }
    const bodyLines = wrapTextLines(content, font, bodyFontSize, maxWidth);
    for (const line of bodyLines) {
      ensureStandardSpace();
      if (line) {
        page.drawText(line, {
          x: marginX,
          y: cursorY,
          size: bodyFontSize,
          font,
          color: rgb(0.1, 0.12, 0.16),
        });
      }
      cursorY -= bodyLineHeight;
    }
  };

  if (medicationsText || instructionsText) {
    if (medicationsText) {
      drawStandardBlock('Medicamentos recetados', medicationsText);
    }
    if (instructionsText) {
      if (medicationsText) {
        cursorY -= bodyLineHeight * 0.5;
      }
      drawStandardBlock('Indicaciones de uso', instructionsText);
    }
  } else {
    drawStandardBlock(null, recipeText);
  }

  const saved = await pdfDoc.save();
  return Buffer.from(saved);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeBasicXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function encodeDocxRunContent(value: string): string {
  const lines = value.replace(/\r/g, '').split('\n');
  if (lines.length <= 1) {
    return escapeXml(lines[0] ?? '');
  }
  return lines
    .map((line) => escapeXml(line))
    .join('</w:t><w:br/><w:t xml:space="preserve">');
}

function buildDocxParagraph(text: string, bold = false): string {
  const rPr = bold ? '<w:rPr><w:b/></w:rPr>' : '';
  return `<w:p><w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function replacePlaceholdersInParagraph(
  paragraphXml: string,
  replacements: Record<string, string>
): { xml: string; replacedCount: number } {
  const wtRegex = /(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/g;
  const segments: Array<{
    start: number;
    end: number;
    openTag: string;
    closeTag: string;
    text: string;
  }> = [];

  let match: RegExpExecArray | null;
  while ((match = wtRegex.exec(paragraphXml)) !== null) {
    segments.push({
      start: match.index,
      end: match.index + match[0].length,
      openTag: match[1],
      closeTag: match[3],
      text: unescapeBasicXml(match[2]),
    });
  }

  if (segments.length === 0) {
    return { xml: paragraphXml, replacedCount: 0 };
  }

  const keys = Object.keys(replacements);
  const initialCombined = segments.map((s) => s.text).join('');
  if (!keys.some((key) => initialCombined.includes(key))) {
    return { xml: paragraphXml, replacedCount: 0 };
  }

  const tokenValues = new Map<string, string>();
  let replacedCount = 0;

  for (const key of keys) {
    let combined = segments.map((s) => s.text).join('');
    let foundAt = combined.indexOf(key);

    while (foundAt !== -1) {
      replacedCount += 1;
      const token = `__LD_TOK_${crypto.randomUUID()}__`;
      tokenValues.set(token, replacements[key]);

      const matchStart = foundAt;
      const matchEnd = foundAt + key.length;
      let cursor = 0;
      let insertedToken = false;

      for (const seg of segments) {
        const segStart = cursor;
        const segEnd = cursor + seg.text.length;
        cursor = segEnd;

        if (segEnd <= matchStart || segStart >= matchEnd) {
          continue;
        }

        const prefix = seg.text.slice(0, Math.max(0, matchStart - segStart));
        const suffix = seg.text.slice(Math.max(0, matchEnd - segStart));

        if (!insertedToken) {
          seg.text = `${prefix}${token}${suffix}`;
          insertedToken = true;
        } else {
          seg.text = suffix;
        }
      }

      combined = segments.map((s) => s.text).join('');
      foundAt = combined.indexOf(key);
    }
  }

  let rebuilt = '';
  let lastIndex = 0;

  for (const seg of segments) {
    rebuilt += paragraphXml.slice(lastIndex, seg.start);

    let serializedText = escapeXml(seg.text);
    for (const [token, rawValue] of tokenValues.entries()) {
      if (serializedText.includes(token)) {
        serializedText = serializedText.split(token).join(encodeDocxRunContent(rawValue));
      }
    }

    const openTag = seg.openTag.includes('xml:space=')
      ? seg.openTag
      : seg.openTag.replace(/^<w:t\b/, '<w:t xml:space="preserve"');

    rebuilt += `${openTag}${serializedText}${seg.closeTag}`;
    lastIndex = seg.end;
  }

  rebuilt += paragraphXml.slice(lastIndex);
  return { xml: rebuilt, replacedCount };
}

async function readZipEntryStringWithLimit(
  entry: JSZip.JSZipObject,
  maxBytes = 10 * 1024 * 1024
): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const stream = entry.nodeStream();
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      if ('destroy' in stream && typeof (stream as { destroy?: () => void }).destroy === 'function') {
        (stream as { destroy: () => void }).destroy();
      }
      reject(err);
    };

    stream.on('data', (chunk: Buffer | string) => {
      if (settled) {
        return;
      }
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        fail(
          new BadRequestError(
            'La plantilla DOCX excede el tamaño descomprimido permitido.',
            'DOCX_ZIP_BOMB'
          )
        );
        return;
      }
      chunks.push(buf);
    });

    stream.on('end', () => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(Buffer.concat(chunks, totalBytes).toString('utf8'));
    });

    stream.on('error', (err: unknown) => {
      fail(err instanceof Error ? err : new Error(String(err)));
    });
  });
}

async function validateAndReadDocxDocumentXml(zip: JSZip): Promise<string> {
  const docFile = zip.file('word/document.xml');
  if (!docFile || docFile.dir) {
    throw new BadRequestError(
      'La plantilla DOCX no contiene word/document.xml.',
      'CORRUPT_TEMPLATE'
    );
  }

  const documentXml = await readZipEntryStringWithLimit(docFile);
  if (/<!DOCTYPE/i.test(documentXml) || /<!ENTITY/i.test(documentXml)) {
    throw new BadRequestError(
      'La plantilla DOCX contiene declaraciones XML no permitidas.',
      'UNSAFE_DOCX_XML'
    );
  }

  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !/\.rels$/i.test(entry.name)) {
      continue;
    }
    const relsContent = await readZipEntryStringWithLimit(entry);
    if (/<!DOCTYPE/i.test(relsContent) || /<!ENTITY/i.test(relsContent)) {
      throw new BadRequestError(
        'La plantilla DOCX contiene declaraciones XML no permitidas.',
        'UNSAFE_DOCX_XML'
      );
    }
    if (/TargetMode\s*=\s*["']External["']/i.test(relsContent)) {
      throw new BadRequestError(
        'La plantilla DOCX contiene referencias externas no permitidas.',
        'UNSAFE_DOCX_EXTERNAL_REL'
      );
    }
  }

  return documentXml;
}

async function renderDocxFromTemplate(
  templateBytes: Buffer,
  patientName: string,
  doctorLabel: string,
  issueDate: string,
  recipeText: string,
  medicationsText: string,
  instructionsText: string
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(templateBytes);
  const documentXml = await validateAndReadDocxDocumentXml(zip);
  const replacements: Record<string, string> = {
    '{{PACIENTE}}': patientName,
    '{{FECHA}}': issueDate,
    '{{RECETA}}': recipeText,
    '{{MEDICAMENTOS}}': medicationsText || (!instructionsText ? recipeText : ''),
    '{{INDICACIONES}}': instructionsText,
    '{{DOCTOR}}': doctorLabel,
  };

  let totalReplacements = 0;
  let updatedXml = documentXml.replace(/<w:p\b[\s\S]*?<\/w:p>/g, (paragraphXml) => {
    const result = replacePlaceholdersInParagraph(paragraphXml, replacements);
    totalReplacements += result.replacedCount;
    return result.xml;
  });

  if (totalReplacements === 0) {
    const bodyParagraphs: string[] = [];
    if (medicationsText || instructionsText) {
      if (medicationsText) {
        bodyParagraphs.push(buildDocxParagraph('Medicamentos recetados', true));
        bodyParagraphs.push(
          ...medicationsText
            .replace(/\r/g, '')
            .split('\n')
            .map((line) => buildDocxParagraph(line, false))
        );
      }
      if (instructionsText) {
        if (medicationsText) {
          bodyParagraphs.push(buildDocxParagraph('', false));
        }
        bodyParagraphs.push(buildDocxParagraph('Indicaciones de uso', true));
        bodyParagraphs.push(
          ...instructionsText
            .replace(/\r/g, '')
            .split('\n')
            .map((line) => buildDocxParagraph(line, false))
        );
      }
    } else {
      bodyParagraphs.push(
        ...recipeText
          .replace(/\r/g, '')
          .split('\n')
          .map((line) => buildDocxParagraph(line, false))
      );
    }

    const injectedParagraphs = [
      buildDocxParagraph(`Paciente: ${patientName}   |   Fecha: ${issueDate}`, true),
      buildDocxParagraph('', false),
      ...bodyParagraphs,
    ].join('');

    const bodyEndIdx = updatedXml.lastIndexOf('</w:body>');
    if (bodyEndIdx === -1) {
      throw new BadRequestError(
        'Estructura inválida en word/document.xml (falta </w:body>).',
        'CORRUPT_TEMPLATE'
      );
    }

    const bodyStartIdx = updatedXml.indexOf('<w:body');
    const sectPrIdx = updatedXml.lastIndexOf('<w:sectPr', bodyEndIdx);
    const insertIdx = sectPrIdx > bodyStartIdx ? sectPrIdx : bodyEndIdx;

    updatedXml =
      updatedXml.slice(0, insertIdx) + injectedParagraphs + updatedXml.slice(insertIdx);
  }

  zip.file('word/document.xml', updatedXml);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/**
 * Lists all recipe templates belonging to the authenticated doctor.
 */
export function listRecipeTemplates(db: DatabaseSync, doctorId: number): RecipeTemplateDTO[] {
  const rows = db
    .prepare(
      'SELECT * FROM recipe_templates WHERE doctor_id = ? ORDER BY is_active DESC, id DESC'
    )
    .all(doctorId) as unknown as RecipeTemplateRow[];

  return rows.map(mapTemplateRow);
}

/**
 * Validates and persists a `.pdf` or `.docx` recipe template for the doctor.
 */
export async function saveRecipeTemplate(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  file: Express.Multer.File,
  meta: { name?: string; margins?: Partial<RecipeMargins>; activate?: boolean }
): Promise<RecipeTemplateDTO> {
  if (!file || !file.path) {
    throw new BadRequestError('Debe adjuntar una plantilla en el campo "file".', 'MISSING_FILE');
  }

  if (file.size <= 0) {
    throw new BadRequestError('El archivo de plantilla no puede estar vacío.', 'EMPTY_FILE');
  }

  if (file.size > MAX_TEMPLATE_SIZE_BYTES) {
    throw new PayloadTooLargeError(
      'La plantilla excede el tamaño máximo permitido de 25 MB.',
      'FILE_TOO_LARGE'
    );
  }

  const validated = validateUploadedFileOnDisk(
    file.path,
    file.originalname,
    file.size,
    file.mimetype
  );

  if (validated.extension !== '.pdf' && validated.extension !== '.docx') {
    throw new BadRequestError(
      'Solo se permiten plantillas en formato .pdf o .docx.',
      'INVALID_TEMPLATE_EXTENSION'
    );
  }

  const fileType: 'pdf' | 'docx' = validated.extension === '.docx' ? 'docx' : 'pdf';
  const fileBytes = await fs.promises.readFile(file.path);

  if (fileType === 'pdf') {
    try {
      const pdfDoc = await PDFDocument.load(fileBytes);
      if (pdfDoc.getPageCount() === 0) {
        throw new Error('PDF sin páginas');
      }
    } catch {
      throw new BadRequestError(
        'La plantilla PDF está corrupta o no se puede procesar.',
        'CORRUPT_TEMPLATE'
      );
    }
  } else {
    try {
      const zip = await JSZip.loadAsync(fileBytes);
      await validateAndReadDocxDocumentXml(zip);
    } catch (err) {
      if (err instanceof BadRequestError) {
        throw err;
      }
      throw new BadRequestError(
        'La plantilla DOCX está corrupta o no es un documento Word válido.',
        'CORRUPT_TEMPLATE'
      );
    }
  }

  const mergedMarginsInput = {
    ...DEFAULT_RECIPE_MARGINS,
    ...(meta.margins ?? {}),
  };
  const parsedMargins = recipeMarginsSchema.safeParse(mergedMarginsInput);
  if (!parsedMargins.success) {
    throw new BadRequestError(
      parsedMargins.error.issues[0]?.message || 'Márgenes de plantilla inválidos.',
      'INVALID_MARGINS'
    );
  }

  const defaultName = path.parse(validated.safeOriginalName).name || 'Plantilla de récipe';
  const templateName = (meta.name?.trim() || defaultName).slice(0, 120);
  const activate = meta.activate !== false;

  const targetDir = path.join(storageDir, `doctor_${doctorId}`, 'recipe_templates');
  assertConfinedPath(storageDir, targetDir);
  await fs.promises.mkdir(targetDir, { recursive: true });

  const { storedName, fullPath } = resolveUniqueFilePath(targetDir, validated.safeOriginalName);
  const relativePath = path.posix.join(`doctor_${doctorId}`, 'recipe_templates', storedName);

  await fs.promises.writeFile(fullPath, fileBytes);

  try {
    db.exec('BEGIN');
    if (activate) {
      db.prepare('UPDATE recipe_templates SET is_active = 0 WHERE doctor_id = ?').run(doctorId);
    }

    const result = db
      .prepare(
        `INSERT INTO recipe_templates (
          doctor_id, name, file_type, original_name, relative_path, margins_json, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        doctorId,
        templateName,
        fileType,
        validated.safeOriginalName,
        relativePath,
        JSON.stringify(parsedMargins.data),
        activate ? 1 : 0
      );

    db.exec('COMMIT');

    const inserted = db
      .prepare('SELECT * FROM recipe_templates WHERE id = ? AND doctor_id = ?')
      .get(Number(result.lastInsertRowid), doctorId) as unknown as RecipeTemplateRow;

    return mapTemplateRow(inserted);
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure when no active transaction exists.
    }
    fs.rmSync(fullPath, { force: true });
    throw err;
  }
}

/**
 * Updates name, margins, or active flag of a doctor's recipe template.
 */
export function updateRecipeTemplate(
  db: DatabaseSync,
  doctorId: number,
  templateId: number,
  input: UpdateRecipeTemplateInput
): RecipeTemplateDTO {
  const existing = db
    .prepare('SELECT * FROM recipe_templates WHERE id = ? AND doctor_id = ?')
    .get(templateId, doctorId) as unknown as RecipeTemplateRow | undefined;

  if (!existing) {
    throw new NotFoundError('Plantilla de récipe no encontrada.', 'TEMPLATE_NOT_FOUND');
  }

  const nextName = input.name !== undefined ? input.name : existing.name;
  const nextMarginsJson =
    input.margins !== undefined ? JSON.stringify(input.margins) : existing.margins_json;
  const nextActive =
    input.is_active !== undefined ? (input.is_active ? 1 : 0) : Number(existing.is_active);

  db.exec('BEGIN');
  try {
    if (input.is_active === true) {
      db.prepare('UPDATE recipe_templates SET is_active = 0 WHERE doctor_id = ?').run(doctorId);
    }

    db.prepare(
      `UPDATE recipe_templates
       SET name = ?, margins_json = ?, is_active = ?
       WHERE id = ? AND doctor_id = ?`
    ).run(nextName, nextMarginsJson, nextActive, templateId, doctorId);

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure.
    }
    throw err;
  }

  const updated = db
    .prepare('SELECT * FROM recipe_templates WHERE id = ? AND doctor_id = ?')
    .get(templateId, doctorId) as unknown as RecipeTemplateRow;

  return mapTemplateRow(updated);
}

/**
 * Resolves a doctor's recipe template file path on disk with path confinement.
 */
export function getRecipeTemplateFile(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  templateId: number
): { fullPath: string; template: RecipeTemplateDTO; mimeType: string } {
  const row = db
    .prepare('SELECT * FROM recipe_templates WHERE id = ? AND doctor_id = ?')
    .get(templateId, doctorId) as unknown as RecipeTemplateRow | undefined;

  if (!row) {
    throw new NotFoundError('Plantilla de récipe no encontrada.', 'TEMPLATE_NOT_FOUND');
  }

  const fullPath = assertConfinedPath(storageDir, path.join(storageDir, row.relative_path));
  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError('El archivo de plantilla no existe en disco.', 'FILE_MISSING');
  }

  const template = mapTemplateRow(row);
  return {
    fullPath,
    template,
    mimeType: mimeForFileType(template.file_type),
  };
}

/**
 * Deletes a doctor's recipe template record and removes its local file if present.
 */
export function deleteRecipeTemplate(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  templateId: number
): void {
  const row = db
    .prepare('SELECT * FROM recipe_templates WHERE id = ? AND doctor_id = ?')
    .get(templateId, doctorId) as unknown as RecipeTemplateRow | undefined;

  if (!row) {
    throw new NotFoundError('Plantilla de récipe no encontrada.', 'TEMPLATE_NOT_FOUND');
  }

  const fullPath = assertConfinedPath(storageDir, path.join(storageDir, row.relative_path));
  db.prepare('DELETE FROM recipe_templates WHERE id = ? AND doctor_id = ?').run(
    templateId,
    doctorId
  );

  if (fs.existsSync(fullPath)) {
    fs.rmSync(fullPath, { force: true });
  }
}

/**
 * Lists issued recipes for a patient belonging to the authenticated doctor.
 */
export function listPatientRecipes(
  db: DatabaseSync,
  doctorId: number,
  patientId: number
): PatientRecipeDTO[] {
  assertActivePatientForDoctor(db, doctorId, patientId);

  const rows = db
    .prepare(
      'SELECT * FROM patient_recipes WHERE patient_id = ? AND doctor_id = ? ORDER BY created_at DESC, id DESC'
    )
    .all(patientId, doctorId) as unknown as PatientRecipeRow[];

  return rows.map(mapPatientRecipeRow);
}

/**
 * Generates and stores a `.pdf` or `.docx` medical recipe for a patient, using the selected/active template or a clean PDF fallback.
 */
export async function emitPatientRecipe(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  patientId: number,
  input: CreatePatientRecipeInput
): Promise<PatientRecipeDTO> {
  const patient = assertActivePatientForDoctor(db, doctorId, patientId);

  const appointmentId = input.appointment_id ?? null;
  if (appointmentId !== null) {
    const appointment = db
      .prepare('SELECT id FROM appointments WHERE id = ? AND doctor_id = ? AND patient_id = ?')
      .get(appointmentId, doctorId, patientId) as { id: number } | undefined;

    if (!appointment) {
      throw new NotFoundError('Cita no encontrada para este paciente.', 'APPOINTMENT_NOT_FOUND');
    }
  }

  const doctorRow = db
    .prepare('SELECT id, name, role_title FROM users WHERE id = ?')
    .get(doctorId) as unknown as DoctorRow | undefined;

  if (!doctorRow) {
    throw new NotFoundError('Médico no encontrado.', 'DOCTOR_NOT_FOUND');
  }

  const doctorLabel = doctorRow.role_title?.trim()
    ? `${doctorRow.name} (${doctorRow.role_title.trim()})`
    : doctorRow.name;

  let templateRow: RecipeTemplateRow | undefined;
  if (input.template_id !== undefined && input.template_id !== null) {
    templateRow = db
      .prepare('SELECT * FROM recipe_templates WHERE id = ? AND doctor_id = ?')
      .get(input.template_id, doctorId) as unknown as RecipeTemplateRow | undefined;

    if (!templateRow) {
      throw new NotFoundError('Plantilla de récipe no encontrada.', 'TEMPLATE_NOT_FOUND');
    }
  } else if (input.template_id === undefined) {
    templateRow = db
      .prepare(
        'SELECT * FROM recipe_templates WHERE doctor_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1'
      )
      .get(doctorId) as unknown as RecipeTemplateRow | undefined;
  }

  const issueDate = input.issue_date || new Date().toISOString().slice(0, 10);
  const medicationsText = input.medications_text?.trim() || '';
  const instructionsText = input.instructions_text?.trim() || '';
  const rawRecipeText = input.recipe_text?.trim() || '';
  const combinedParts: string[] = [];
  if (medicationsText) {
    combinedParts.push(`Medicamentos:\n${medicationsText}`);
  }
  if (instructionsText) {
    combinedParts.push(`Indicaciones:\n${instructionsText}`);
  }
  const recipeText = rawRecipeText || combinedParts.join('\n\n');

  let outputBytes: Buffer;
  let outputType: 'pdf' | 'docx' = 'pdf';
  let usedTemplateId: number | null = null;

  if (!templateRow) {
    outputBytes = await renderStandardCleanPdf(
      patient.full_name,
      issueDate,
      recipeText,
      medicationsText,
      instructionsText
    );
  } else {
    usedTemplateId = Number(templateRow.id);
    const templatePath = assertConfinedPath(
      storageDir,
      path.join(storageDir, templateRow.relative_path)
    );
    if (!fs.existsSync(templatePath)) {
      throw new NotFoundError('El archivo de la plantilla seleccionada no existe en disco.', 'FILE_MISSING');
    }

    const templateBytes = await fs.promises.readFile(templatePath);
    if (templateRow.file_type === 'docx') {
      outputType = 'docx';
      outputBytes = await renderDocxFromTemplate(
        templateBytes,
        patient.full_name,
        doctorLabel,
        issueDate,
        recipeText,
        medicationsText,
        instructionsText
      );
    } else {
      outputType = 'pdf';
      const margins = parseMarginsJson(templateRow.margins_json);
      outputBytes = await renderPdfFromTemplate(
        templateBytes,
        margins,
        patient.full_name,
        issueDate,
        recipeText,
        medicationsText,
        instructionsText
      );
    }
  }

  const recipesDir = path.join(storageDir, `doctor_${doctorId}`, `patient_${patientId}`, 'recipes');
  assertConfinedPath(storageDir, recipesDir);
  await fs.promises.mkdir(recipesDir, { recursive: true });

  const ext = outputType === 'docx' ? '.docx' : '.pdf';
  const originalName = sanitizeFileName(`recipe_${patient.full_name}_${issueDate}${ext}`);
  const { storedName, fullPath } = resolveUniqueFilePath(recipesDir, originalName);
  const relativePath = path.posix.join(
    `doctor_${doctorId}`,
    `patient_${patientId}`,
    'recipes',
    storedName
  );

  await fs.promises.writeFile(fullPath, outputBytes);

  try {
    const result = db
      .prepare(
        `INSERT INTO patient_recipes (
          doctor_id, patient_id, appointment_id, template_id, patient_name,
          recipe_text, medications_text, instructions_text, issue_date,
          file_type, original_name, relative_path
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        doctorId,
        patientId,
        appointmentId,
        usedTemplateId,
        patient.full_name,
        recipeText,
        medicationsText || null,
        instructionsText || null,
        issueDate,
        outputType,
        originalName,
        relativePath
      );

    const inserted = db
      .prepare('SELECT * FROM patient_recipes WHERE id = ? AND doctor_id = ?')
      .get(Number(result.lastInsertRowid), doctorId) as unknown as PatientRecipeRow;

    return mapPatientRecipeRow(inserted);
  } catch (err) {
    fs.rmSync(fullPath, { force: true });
    throw err;
  }
}

/**
 * Resolves an issued patient recipe file on disk for download or inline PDF preview.
 */
export function getPatientRecipeForDownload(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  patientId: number,
  recipeId: number
): { fullPath: string; recipe: PatientRecipeDTO; mimeType: string } {
  assertActivePatientForDoctor(db, doctorId, patientId);

  const row = db
    .prepare(
      'SELECT * FROM patient_recipes WHERE id = ? AND patient_id = ? AND doctor_id = ?'
    )
    .get(recipeId, patientId, doctorId) as unknown as PatientRecipeRow | undefined;

  if (!row) {
    throw new NotFoundError('Récipe no encontrado.', 'RECIPE_NOT_FOUND');
  }

  const fullPath = assertConfinedPath(storageDir, path.join(storageDir, row.relative_path));
  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError('El archivo del récipe no existe en disco.', 'FILE_MISSING');
  }

  const recipe = mapPatientRecipeRow(row);
  return {
    fullPath,
    recipe,
    mimeType: mimeForFileType(recipe.file_type),
  };
}
