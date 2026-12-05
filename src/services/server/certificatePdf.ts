import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PDFDocument, rgb, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import {
  CERTIFICATE_TYPE_META,
  GOVERNMENT_ACCREDITATION_NOTICE_AR,
  GOVERNMENT_ACCREDITATION_NOTICE_EN,
  type AcademicCertificateType,
} from '../domain/certificates.ts';

const FONTS_DIR = path.resolve(process.cwd(), 'assets/fonts');
const LOGO_PATH = path.resolve(process.cwd(), 'public/pwa-192x192.png');

let cachedFonts: {
  arabicRegular: Buffer;
  arabicBold: Buffer;
  latinRegular: Buffer;
  latinBold: Buffer;
} | null = null;

function loadFontBuffers() {
  if (cachedFonts) return cachedFonts;
  const resolveFont = (filename: string, fallbackSystemPath: string): Buffer => {
    const local = path.join(FONTS_DIR, filename);
    if (fs.existsSync(local)) return fs.readFileSync(local);
    if (fs.existsSync(fallbackSystemPath)) return fs.readFileSync(fallbackSystemPath);
    throw new Error(`Required certificate font missing: ${filename}`);
  };

  cachedFonts = {
    arabicRegular: resolveFont(
      'NotoSansArabic-Regular.ttf',
      '/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf'
    ),
    arabicBold: resolveFont(
      'NotoSansArabic-Bold.ttf',
      '/usr/share/fonts/truetype/noto/NotoSansArabic-Bold.ttf'
    ),
    latinRegular: resolveFont(
      'DejaVuSans.ttf',
      '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
    ),
    latinBold: resolveFont(
      'DejaVuSans-Bold.ttf',
      '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
    ),
  };
  return cachedFonts;
}

export interface MasterCertificatePdfInput {
  certificateNumber: string;
  studentCode: string;
  arabicFullName: string;
  englishFullName: string;
  gradeName: string;
  academicYear: string;
  certificateType: AcademicCertificateType;
  overallAveragePct: number;
  lessonCompletionPct: number;
  issuedAt: Date;
  policyVersion: number;
  templateVersion: string;
  verificationUrl: string;
}

export interface GeneratedCertificatePdfResult {
  buffer: Buffer;
  sha256: string;
  sizeBytes: number;
  templateVersion: string;
}

const ASCII_LATIN_RUN_RE = /([A-Za-z0-9][A-Za-z0-9._%:/+\- ]*[A-Za-z0-9%]|[A-Za-z0-9%]+|[()[\]|/])/g;

interface TextSegment {
  text: string;
  isLatin: boolean;
}

/**
 * Splits an Arabic RTL line into logical runs so pure Arabic runs are rendered
 * natively by fontkit + NotoSansArabic (preserving true OpenType ligatures & RTL shaping),
 * while Latin words, numbers, parentheses, and ASCII symbols use DejaVuSans (zero missing glyphs).
 */
function splitArabicBidiSegments(raw: string): TextSegment[] {
  const clean = String(raw || '').trim();
  if (!clean) return [];

  const segments: TextSegment[] = [];
  let lastIndex = 0;
  ASCII_LATIN_RUN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = ASCII_LATIN_RUN_RE.exec(clean)) !== null) {
    if (match.index > lastIndex) {
      const arPart = clean.slice(lastIndex, match.index);
      if (arPart) segments.push({ text: arPart, isLatin: false });
    }
    const latinPart = match[0];
    if (latinPart) {
      // Mirror parentheses visually in RTL context so "(text)" wraps properly
      let rendered = latinPart;
      if (latinPart === '(') rendered = ')';
      else if (latinPart === ')') rendered = '(';
      segments.push({ text: rendered, isLatin: true });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < clean.length) {
    const tail = clean.slice(lastIndex);
    if (tail) segments.push({ text: tail, isLatin: false });
  }

  return segments;
}

function drawCenteredLatinText(params: {
  page: ReturnType<PDFDocument['addPage']>;
  text: string;
  y: number;
  font: PDFFont;
  size: number;
  color: ReturnType<typeof rgb>;
  centerX: number;
  maxWidth?: number;
}) {
  let effectiveSize = params.size;
  let width = params.font.widthOfTextAtSize(params.text, effectiveSize);
  if (params.maxWidth && width > params.maxWidth) {
    effectiveSize = Math.max(7.5, (effectiveSize * params.maxWidth) / width);
    width = params.font.widthOfTextAtSize(params.text, effectiveSize);
  }
  params.page.drawText(params.text, {
    x: params.centerX - width / 2,
    y: params.y,
    size: effectiveSize,
    font: params.font,
    color: params.color,
  });
}

function drawCenteredArabicRtlText(params: {
  page: ReturnType<PDFDocument['addPage']>;
  text: string;
  y: number;
  arFont: PDFFont;
  enFont: PDFFont;
  size: number;
  color: ReturnType<typeof rgb>;
  centerX: number;
  maxWidth?: number;
}) {
  const segments = splitArabicBidiSegments(params.text);
  if (segments.length === 0) return;

  const measureAt = (sz: number) =>
    segments.map((seg) => {
      const font = seg.isLatin ? params.enFont : params.arFont;
      const segSize = seg.isLatin ? sz * 0.88 : sz;
      const width = font.widthOfTextAtSize(seg.text, segSize);
      return { ...seg, font, segSize, width };
    });

  let effectiveSize = params.size;
  let measured = measureAt(effectiveSize);
  let totalWidth = measured.reduce((sum, s) => sum + s.width, 0);

  if (params.maxWidth && totalWidth > params.maxWidth) {
    effectiveSize = Math.max(7.5, (effectiveSize * params.maxWidth) / totalWidth);
    measured = measureAt(effectiveSize);
    totalWidth = measured.reduce((sum, s) => sum + s.width, 0);
  }

  // In an RTL base line, logical segment[0] goes on the RIGHT, moving leftward
  let cursorRightX = params.centerX + totalWidth / 2;
  for (const seg of measured) {
    cursorRightX -= seg.width;
    params.page.drawText(seg.text, {
      x: cursorRightX,
      y: params.y,
      size: seg.segSize,
      font: seg.font,
      color: params.color,
    });
  }
}

function formatIsoDateForCertificate(date: Date): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export async function generateMasterCertificatePdf(
  input: MasterCertificatePdfInput
): Promise<GeneratedCertificatePdfResult> {
  const fonts = loadFontBuffers();
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  pdfDoc.setTitle(`FAHEEM AI Certificate ${input.certificateNumber}`);
  pdfDoc.setAuthor('FAHEEM AI Platform');
  pdfDoc.setSubject(CERTIFICATE_TYPE_META[input.certificateType].titleEn);
  pdfDoc.setCreator(`FAHEEM AI Academic Certificates (${input.templateVersion})`);

  const arRegular = await pdfDoc.embedFont(fonts.arabicRegular, { subset: false });
  const arBold = await pdfDoc.embedFont(fonts.arabicBold, { subset: false });
  const enRegular = await pdfDoc.embedFont(fonts.latinRegular, { subset: false });
  const enBold = await pdfDoc.embedFont(fonts.latinBold, { subset: false });

  // A4 Landscape: 842 x 595 pt
  const W = 842;
  const H = 595;
  const CX = W / 2;
  const page = pdfDoc.addPage([W, H]);

  // FAHEEM AI Brand Palette
  const bgIvory = rgb(0.988, 0.992, 0.992); // #FCFDFD
  const tealDark = rgb(0.059, 0.463, 0.431); // #0F766E
  const tealDeep = rgb(0.043, 0.31, 0.294); // #0B4F4B
  const tealSoftBg = rgb(0.941, 0.976, 0.973); // #F0F9F8
  const goldAccent = rgb(0.706, 0.494, 0.149); // #B47E26
  const slateInk = rgb(0.059, 0.09, 0.165); // #0F172A
  const slateMuted = rgb(0.392, 0.455, 0.545); // #64748B
  const borderLight = rgb(0.84, 0.88, 0.89);

  // Full background
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: bgIvory });

  // Subtle top & bottom institutional accent bands
  page.drawRectangle({ x: 24, y: H - 30, width: W - 48, height: 6, color: tealDark });
  page.drawRectangle({ x: 24, y: 24, width: W - 48, height: 6, color: tealDark });

  // Outer & inner institutional borders
  page.drawRectangle({
    x: 24,
    y: 24,
    width: W - 48,
    height: H - 48,
    borderColor: tealDark,
    borderWidth: 2,
  });
  page.drawRectangle({
    x: 33,
    y: 33,
    width: W - 66,
    height: H - 66,
    borderColor: goldAccent,
    borderWidth: 0.9,
  });

  // Architectural corner accents
  const corners = [
    { x: 33, y: H - 33, dx: 18, dy: -18 },
    { x: W - 33, y: H - 33, dx: -18, dy: -18 },
    { x: 33, y: 33, dx: 18, dy: 18 },
    { x: W - 33, y: 33, dx: -18, dy: 18 },
  ];
  for (const c of corners) {
    page.drawLine({
      start: { x: c.x, y: c.y },
      end: { x: c.x + c.dx, y: c.y },
      thickness: 2.5,
      color: tealDark,
    });
    page.drawLine({
      start: { x: c.x, y: c.y },
      end: { x: c.x, y: c.y + c.dy },
      thickness: 2.5,
      color: tealDark,
    });
  }

  // Embed Official FAHEEM AI Brand Logo (top center)
  if (fs.existsSync(LOGO_PATH)) {
    try {
      const logoBytes = fs.readFileSync(LOGO_PATH);
      const logoImg = await pdfDoc.embedPng(logoBytes);
      const logoSize = 46;
      page.drawImage(logoImg, {
        x: CX - logoSize / 2,
        y: H - 96,
        width: logoSize,
        height: logoSize,
      });
    } catch {
      // Non-fatal if logo asset cannot be embedded
    }
  }

  // Platform Title (Bilingual)
  drawCenteredArabicRtlText({
    page,
    text: 'منصة فَهيم التعليمية الذكية',
    y: H - 118,
    arFont: arBold,
    enFont: enBold,
    size: 13.5,
    color: tealDeep,
    centerX: CX,
  });
  drawCenteredLatinText({
    page,
    text: 'FAHEEM AI EDUCATIONAL PLATFORM',
    y: H - 133,
    font: enBold,
    size: 8.5,
    color: goldAccent,
    centerX: CX,
  });

  // Certificate Main Title (Dynamic per certificate type)
  const certMeta = CERTIFICATE_TYPE_META[input.certificateType];
  drawCenteredArabicRtlText({
    page,
    text: certMeta.titleAr,
    y: H - 168,
    arFont: arBold,
    enFont: enBold,
    size: 23,
    color: slateInk,
    centerX: CX,
    maxWidth: 680,
  });
  drawCenteredLatinText({
    page,
    text: certMeta.titleEn.toUpperCase(),
    y: H - 194,
    font: enBold,
    size: 10.2,
    color: tealDark,
    centerX: CX,
    maxWidth: 620,
  });

  // Thin ornamental divider
  page.drawLine({
    start: { x: CX - 130, y: H - 207 },
    end: { x: CX + 130, y: H - 207 },
    thickness: 1,
    color: goldAccent,
  });

  // Formal Attestation Text
  drawCenteredArabicRtlText({
    page,
    text: 'تشهد منصة فَهيم التعليمية بأن الطالب / الطالبة',
    y: H - 228,
    arFont: arRegular,
    enFont: enRegular,
    size: 12.5,
    color: slateMuted,
    centerX: CX,
  });

  // Bilingual Student Name Highlight Panel
  const nameBoxW = 560;
  const nameBoxH = 74;
  const nameBoxX = CX - nameBoxW / 2;
  const nameBoxY = H - 314;
  page.drawRectangle({
    x: nameBoxX,
    y: nameBoxY,
    width: nameBoxW,
    height: nameBoxH,
    color: tealSoftBg,
    borderColor: borderLight,
    borderWidth: 1,
  });

  drawCenteredArabicRtlText({
    page,
    text: input.arabicFullName,
    y: nameBoxY + 41,
    arFont: arBold,
    enFont: enBold,
    size: 21,
    color: tealDeep,
    centerX: CX,
    maxWidth: nameBoxW - 36,
  });
  drawCenteredLatinText({
    page,
    text: input.englishFullName.toUpperCase(),
    y: nameBoxY + 15,
    font: enBold,
    size: 12.5,
    color: slateInk,
    centerX: CX,
    maxWidth: nameBoxW - 36,
  });

  // Academic Achievement Body Copy
  const termPhraseAr = certMeta.shortLabelAr.startsWith('ال')
    ? `ل${certMeta.shortLabelAr.slice(1)}`
    : `لـ${certMeta.shortLabelAr}`;
  const achievementAr = `قد أتمّ بنجاح جميع المتطلبات الأكاديمية المعتمدة ${termPhraseAr} في ${input.gradeName} للعام الدراسي ${input.academicYear}`;
  drawCenteredArabicRtlText({
    page,
    text: achievementAr,
    y: H - 344,
    arFont: arRegular,
    enFont: enRegular,
    size: 12,
    color: slateInk,
    centerX: CX,
    maxWidth: 720,
  });
  const achievementEn = `Has successfully fulfilled all approved academic requirements for ${certMeta.titleEn} (${input.academicYear}) with an overall average of ${input.overallAveragePct}%.`;
  drawCenteredLatinText({
    page,
    text: achievementEn,
    y: H - 362,
    font: enRegular,
    size: 9.2,
    color: slateMuted,
    centerX: CX,
    maxWidth: 720,
  });

  // 4-Column Academic Summary Strip (Consistent positions across all certificates)
  const gridY = H - 424;
  const gridW = 700;
  const gridH = 48;
  const gridX = CX - gridW / 2;
  const colW = gridW / 4;

  page.drawRectangle({
    x: gridX,
    y: gridY,
    width: gridW,
    height: gridH,
    color: rgb(1, 1, 1),
    borderColor: borderLight,
    borderWidth: 0.9,
  });

  const statsColumns = [
    {
      labelAr: 'المعدل العام',
      value: `${input.overallAveragePct}%`,
      isArabicValue: false,
    },
    {
      labelAr: 'العام الدراسي',
      value: input.academicYear,
      isArabicValue: false,
    },
    {
      labelAr: 'الصف الدراسي',
      value: input.gradeName,
      isArabicValue: true,
    },
    {
      labelAr: 'الرقم الأكاديمي للطالب',
      value: input.studentCode,
      isArabicValue: false,
    },
  ];

  for (let i = 0; i < statsColumns.length; i += 1) {
    const col = statsColumns[i];
    const cellCenterX = gridX + colW * i + colW / 2;
    if (i > 0) {
      page.drawLine({
        start: { x: gridX + colW * i, y: gridY + 6 },
        end: { x: gridX + colW * i, y: gridY + gridH - 6 },
        thickness: 0.7,
        color: borderLight,
      });
    }
    drawCenteredArabicRtlText({
      page,
      text: col.labelAr,
      y: gridY + 30,
      arFont: arRegular,
      enFont: enRegular,
      size: 9,
      color: slateMuted,
      centerX: cellCenterX,
      maxWidth: colW - 14,
    });
    if (col.isArabicValue) {
      drawCenteredArabicRtlText({
        page,
        text: col.value,
        y: gridY + 11,
        arFont: arBold,
        enFont: enBold,
        size: 11,
        color: slateInk,
        centerX: cellCenterX,
        maxWidth: colW - 14,
      });
    } else {
      drawCenteredLatinText({
        page,
        text: col.value,
        y: gridY + 11,
        font: enBold,
        size: 11.5,
        color: slateInk,
        centerX: cellCenterX,
        maxWidth: colW - 14,
      });
    }
  }

  // Bottom Verification & Official Seal Strip
  const bottomBaseY = 66;

  // Left: Real Scannable QR Code pointing to permanent public verification URL
  const qrPngBuffer = await QRCode.toBuffer(input.verificationUrl, {
    type: 'png',
    width: 220,
    margin: 1,
    color: {
      dark: '#0B4F4B',
      light: '#FFFFFF',
    },
  });
  const qrImage = await pdfDoc.embedPng(qrPngBuffer);
  const qrSize = 76;
  const qrX = 68;
  const qrY = bottomBaseY + 14;
  page.drawRectangle({
    x: qrX - 4,
    y: qrY - 4,
    width: qrSize + 8,
    height: qrSize + 8,
    color: rgb(1, 1, 1),
    borderColor: borderLight,
    borderWidth: 0.8,
  });
  page.drawImage(qrImage, {
    x: qrX,
    y: qrY,
    width: qrSize,
    height: qrSize,
  });
  drawCenteredArabicRtlText({
    page,
    text: 'امسح للتحقق الرقمي',
    y: bottomBaseY + 1,
    arFont: arRegular,
    enFont: enRegular,
    size: 8,
    color: slateMuted,
    centerX: qrX + qrSize / 2,
  });

  // Center: Certificate Number, Issue Date, Policy & Template Version
  const issueDateStr = formatIsoDateForCertificate(input.issuedAt);
  drawCenteredArabicRtlText({
    page,
    text: 'رقم الشهادة الفريد | Certificate Number',
    y: bottomBaseY + 74,
    arFont: arRegular,
    enFont: enRegular,
    size: 8.5,
    color: slateMuted,
    centerX: CX,
  });
  drawCenteredLatinText({
    page,
    text: input.certificateNumber,
    y: bottomBaseY + 57,
    font: enBold,
    size: 12,
    color: tealDeep,
    centerX: CX,
  });
  drawCenteredLatinText({
    page,
    text: `Issue Date: ${issueDateStr}  |  Policy v${input.policyVersion}  |  Template ${input.templateVersion}`,
    y: bottomBaseY + 40,
    font: enRegular,
    size: 8,
    color: slateMuted,
    centerX: CX,
  });
  drawCenteredLatinText({
    page,
    text: input.verificationUrl,
    y: bottomBaseY + 25,
    font: enRegular,
    size: 7.4,
    color: tealDark,
    centerX: CX,
    maxWidth: 420,
  });

  // Right: Vector Digital Verification Seal
  const sealX = W - 114;
  const sealY = bottomBaseY + 52;
  page.drawCircle({
    x: sealX,
    y: sealY,
    size: 38,
    borderColor: tealDark,
    borderWidth: 2,
    color: tealSoftBg,
  });
  page.drawCircle({
    x: sealX,
    y: sealY,
    size: 32,
    borderColor: goldAccent,
    borderWidth: 0.9,
  });
  drawCenteredLatinText({
    page,
    text: 'FAHEEM AI',
    y: sealY + 7,
    font: enBold,
    size: 8.5,
    color: tealDeep,
    centerX: sealX,
  });
  drawCenteredArabicRtlText({
    page,
    text: 'توثيق رقمي',
    y: sealY - 7,
    arFont: arBold,
    enFont: enBold,
    size: 9,
    color: goldAccent,
    centerX: sealX,
  });
  drawCenteredLatinText({
    page,
    text: 'VERIFIED',
    y: sealY - 19,
    font: enBold,
    size: 6.5,
    color: tealDark,
    centerX: sealX,
  });

  // Mandatory Footer Disclaimer distinguishing FAHEEM AI verification from Ministry of Education accreditation
  page.drawLine({
    start: { x: 52, y: 60 },
    end: { x: W - 52, y: 60 },
    thickness: 0.6,
    color: borderLight,
  });
  drawCenteredArabicRtlText({
    page,
    text: GOVERNMENT_ACCREDITATION_NOTICE_AR,
    y: 48,
    arFont: arRegular,
    enFont: enRegular,
    size: 7.6,
    color: slateMuted,
    centerX: CX,
    maxWidth: 740,
  });
  drawCenteredLatinText({
    page,
    text: GOVERNMENT_ACCREDITATION_NOTICE_EN,
    y: 38,
    font: enRegular,
    size: 6.8,
    color: slateMuted,
    centerX: CX,
    maxWidth: 740,
  });

  const savedBytes = await pdfDoc.save();
  const buffer = Buffer.from(savedBytes);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    buffer,
    sha256,
    sizeBytes: buffer.length,
    templateVersion: input.templateVersion,
  };
}
