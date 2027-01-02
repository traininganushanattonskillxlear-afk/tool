import { Award, Download, Printer } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { INSTITUTION_NAME } from '../lib/adminUserProvisioning.ts';

export interface CertificateData {
  studentName: string;
  className: string;
  subject?: string;
  registerNumber?: string;
  schoolName?: string;
  certificateId?: string;
  issueDate?: string;
}

const CERTIFICATE_LOGO_PATH = '/assets/aistudio/skillx_junior_aa8762b5.png';

function buildCertificateId(data: CertificateData): string {
  const custom = (data.certificateId || '').trim();
  if (custom) return custom;
  const year = new Date().getFullYear();
  const cleanReg = (data.registerNumber || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (cleanReg) return `NSXJ-${year}-${cleanReg}`;
  return `NSXJ-${year}`;
}

function formatIssueDate(isoOrLabel?: string): string {
  const trimmed = (isoOrLabel || '').trim();
  if (trimmed) return trimmed;
  return new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

function buildScallopPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  lobes: number
): string {
  const pts: string[] = [];
  const total = lobes * 2;
  for (let i = 0; i < total; i += 1) {
    const angle = (i * Math.PI) / lobes - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    pts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  pts.push('Z');
  return pts.join(' ');
}

const SEAL_SCALLOP_PATH = buildScallopPath(800, 888, 92, 81, 20);

/**
 * Shared SVG markup matching the Canva landscape certificate layout (1600×1131)
 * using the nattonskillxjunior brand color palette:
 * Navy #0B1B4A | Cyan #00A8E8 | Orange #F15A29 | Green #7CB518 | Gold #FBB03B
 */
function buildTemplateBackdropSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1131" width="1600" height="1131">
    <defs>
      <linearGradient id="bgWash" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#FFFFFF"/>
        <stop offset="48%" stop-color="#F8FBFE"/>
        <stop offset="100%" stop-color="#FFF6DF"/>
      </linearGradient>
      <linearGradient id="diagRibbonLight" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#00A8E8" stop-opacity="0.06"/>
        <stop offset="100%" stop-color="#FBB03B" stop-opacity="0.14"/>
      </linearGradient>
      <linearGradient id="navyWave" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#06102E"/>
        <stop offset="55%" stop-color="#0B1B4A"/>
        <stop offset="100%" stop-color="#17347A"/>
      </linearGradient>
      <linearGradient id="goldWave" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#E59A17"/>
        <stop offset="50%" stop-color="#FBB03B"/>
        <stop offset="100%" stop-color="#FDE39A"/>
      </linearGradient>
      <linearGradient id="cyanWave" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0082C3"/>
        <stop offset="100%" stop-color="#38BDF8"/>
      </linearGradient>
      <linearGradient id="greenFan" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#5B8F0E"/>
        <stop offset="100%" stop-color="#8FD12C"/>
      </linearGradient>
      <linearGradient id="sealMetal" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#C98310"/>
        <stop offset="28%" stop-color="#FFE69A"/>
        <stop offset="52%" stop-color="#FBB03B"/>
        <stop offset="76%" stop-color="#FFF2BE"/>
        <stop offset="100%" stop-color="#B9760B"/>
      </linearGradient>
      <linearGradient id="sealInner" x1="0.1" y1="0.1" x2="0.9" y2="0.9">
        <stop offset="0%" stop-color="#F9CF64"/>
        <stop offset="25%" stop-color="#FFF5CA"/>
        <stop offset="50%" stop-color="#D7921B"/>
        <stop offset="78%" stop-color="#FCE08E"/>
        <stop offset="100%" stop-color="#B4720A"/>
      </linearGradient>
      <linearGradient id="ribbonTail" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#D9941A"/>
        <stop offset="55%" stop-color="#FBB03B"/>
        <stop offset="100%" stop-color="#FDE49B"/>
      </linearGradient>
      <pattern id="goldDots" width="14" height="14" patternUnits="userSpaceOnUse">
        <circle cx="3.5" cy="3.5" r="2.1" fill="#FFF2BE" fill-opacity="0.72"/>
        <circle cx="10.5" cy="10.5" r="2.1" fill="#FFF2BE" fill-opacity="0.52"/>
      </pattern>
      <pattern id="navyDots" width="14" height="14" patternUnits="userSpaceOnUse">
        <circle cx="3.5" cy="3.5" r="2" fill="#00C2FF" fill-opacity="0.45"/>
        <circle cx="10.5" cy="10.5" r="1.8" fill="#FBB03B" fill-opacity="0.45"/>
      </pattern>
      <filter id="softShadow" x="-15%" y="-15%" width="130%" height="130%">
        <feDropShadow dx="0" dy="6" stdDeviation="10" flood-color="#0B1B4A" flood-opacity="0.16"/>
      </filter>
    </defs>

    <!-- Base Cream/White/Sky Gradient -->
    <rect width="1600" height="1131" fill="url(#bgWash)"/>

    <!-- Subtle Diagonal Light Bands (Canva background texture) -->
    <polygon points="0,0 440,0 0,400" fill="#FDECC0" fill-opacity="0.32"/>
    <polygon points="820,0 1600,0 1600,480 1120,0" fill="#FBB03B" fill-opacity="0.10"/>
    <polygon points="1600,260 1600,1131 640,1131" fill="url(#diagRibbonLight)"/>
    <rect x="-120" y="540" width="540" height="130" rx="65" transform="rotate(38 150 605)" fill="#00A8E8" fill-opacity="0.045"/>
    <rect x="1160" y="420" width="540" height="120" rx="60" transform="rotate(-38 1430 480)" fill="#FBB03B" fill-opacity="0.10"/>

    <!-- Single Crisp Gold Frame Border (runs behind corner artwork) -->
    <rect x="112" y="114" width="1376" height="903" fill="none" stroke="#FBB03B" stroke-width="5"/>

    <!-- Subtle Rotated Watermark -->
    <g transform="rotate(-24 800 565)" font-family="system-ui, -apple-system, sans-serif" font-weight="900" letter-spacing="10" text-anchor="middle">
      <text x="800" y="340" font-size="68" fill="#0B1B4A" fill-opacity="0.032">${INSTITUTION_NAME}</text>
      <text x="800" y="585" font-size="92" fill="#00A8E8" fill-opacity="0.038">${INSTITUTION_NAME}</text>
      <text x="800" y="830" font-size="68" fill="#0B1B4A" fill-opacity="0.032">${INSTITUTION_NAME}</text>
    </g>

    <!-- Top-Left Corner Filigree Flourish (tucked inside frame) -->
    <g stroke="#D9941A" stroke-width="2.6" fill="none" stroke-linecap="round" opacity="0.88">
      <path d="M 155 340 L 155 190 Q 155 152 195 152 L 345 152"/>
      <path d="M 155 215 Q 202 215 202 184 Q 202 162 182 162 Q 168 162 168 175"/>
      <path d="M 225 152 Q 225 196 254 196 Q 272 196 272 178 Q 272 164 259 164"/>
      <path d="M 176 238 C 202 238 214 260 198 274 C 186 284 170 274 178 262"/>
      <path d="M 250 170 C 266 196 286 206 298 188 C 306 176 294 164 285 173"/>
      <circle cx="195" cy="195" r="5" fill="#F15A29" stroke="none" opacity="0.75"/>
      <circle cx="290" cy="164" r="3.5" fill="#FBB03B" stroke="none"/>
      <circle cx="166" cy="296" r="3.5" fill="#FBB03B" stroke="none"/>
    </g>

    <!-- Bottom-Right Corner Filigree Flourish (mirror inside frame) -->
    <g transform="translate(1600 1131) rotate(180)" stroke="#D9941A" stroke-width="2.6" fill="none" stroke-linecap="round" opacity="0.88">
      <path d="M 155 340 L 155 190 Q 155 152 195 152 L 345 152"/>
      <path d="M 155 215 Q 202 215 202 184 Q 202 162 182 162 Q 168 162 168 175"/>
      <path d="M 225 152 Q 225 196 254 196 Q 272 196 272 178 Q 272 164 259 164"/>
      <path d="M 176 238 C 202 238 214 260 198 274 C 186 284 170 274 178 262"/>
      <path d="M 250 170 C 266 196 286 206 298 188 C 306 176 294 164 285 173"/>
      <circle cx="195" cy="195" r="5" fill="#F15A29" stroke="none" opacity="0.75"/>
      <circle cx="290" cy="164" r="3.5" fill="#FBB03B" stroke="none"/>
      <circle cx="166" cy="296" r="3.5" fill="#FBB03B" stroke="none"/>
    </g>

    <!-- TOP-LEFT: Layered Organic Wave Ribbons (Canva layout in Brand Colors) -->
    <g filter="url(#softShadow)">
      <path d="M 0 0 L 420 0 C 375 95 280 148 180 195 C 95 235 45 360 0 490 Z" fill="url(#goldWave)"/>
      <path d="M 0 0 L 365 0 C 325 80 232 118 145 162 C 68 200 32 325 0 445 Z" fill="url(#navyWave)"/>
      <path d="M 0 0 L 348 0 C 308 74 218 108 132 148 C 56 186 22 308 0 420 Z" fill="url(#navyDots)"/>
      <path d="M 0 0 L 235 0 C 185 88 110 132 0 185 Z" fill="url(#cyanWave)"/>
      <path d="M 0 0 L 220 0 C 170 78 98 122 0 170 Z" fill="url(#goldDots)"/>
      <path d="M 0 198 C 82 140 165 98 228 0" fill="none" stroke="#F15A29" stroke-width="6" opacity="0.9"/>
    </g>

    <!-- BOTTOM-RIGHT: Mirror Layered Organic Wave Ribbons -->
    <g transform="translate(1600 1131) rotate(180)" filter="url(#softShadow)">
      <path d="M 0 0 L 420 0 C 375 95 280 148 180 195 C 95 235 45 360 0 490 Z" fill="url(#goldWave)"/>
      <path d="M 0 0 L 365 0 C 325 80 232 118 145 162 C 68 200 32 325 0 445 Z" fill="url(#navyWave)"/>
      <path d="M 0 0 L 348 0 C 308 74 218 108 132 148 C 56 186 22 308 0 420 Z" fill="url(#navyDots)"/>
      <path d="M 0 0 L 235 0 C 185 88 110 132 0 185 Z" fill="url(#cyanWave)"/>
      <path d="M 0 0 L 220 0 C 170 78 98 122 0 170 Z" fill="url(#goldDots)"/>
      <path d="M 0 198 C 82 140 165 98 228 0" fill="none" stroke="#F15A29" stroke-width="6" opacity="0.9"/>
    </g>

    <!-- TOP-RIGHT: Layered Concentric-Arc Scalloped Fans (Brand Cyan, Green, Navy & Gold Rings) -->
    <g filter="url(#softShadow)">
      <path d="M 1245 0 C 1255 95 1330 165 1410 178 C 1438 255 1515 318 1600 335 L 1600 0 Z" fill="#FDE6A8"/>
      <path d="M 1272 0 C 1285 82 1352 145 1425 155 C 1455 232 1522 288 1600 302 L 1600 0 Z" fill="url(#goldWave)"/>

      <!-- Fan Circle 1 (left-upper) -->
      <circle cx="1430" cy="-22" r="142" fill="url(#cyanWave)"/>
      <circle cx="1430" cy="-22" r="118" fill="none" stroke="#FBB03B" stroke-width="8"/>
      <circle cx="1430" cy="-22" r="92" fill="none" stroke="#FDE39A" stroke-width="7"/>
      <circle cx="1430" cy="-22" r="66" fill="none" stroke="#FBB03B" stroke-width="6"/>

      <!-- Fan Circle 2 (mid) -->
      <circle cx="1478" cy="112" r="126" fill="url(#greenFan)"/>
      <circle cx="1478" cy="112" r="102" fill="none" stroke="#FBB03B" stroke-width="8"/>
      <circle cx="1478" cy="112" r="78" fill="none" stroke="#FFF2BE" stroke-width="7"/>
      <circle cx="1478" cy="112" r="54" fill="none" stroke="#FBB03B" stroke-width="6"/>

      <!-- Fan Circle 3 (outer edge accent) -->
      <circle cx="1610" cy="158" r="114" fill="url(#navyWave)"/>
      <circle cx="1610" cy="158" r="90" fill="none" stroke="#00A8E8" stroke-width="7"/>
      <circle cx="1610" cy="158" r="66" fill="none" stroke="#FBB03B" stroke-width="7"/>
      <circle cx="1610" cy="158" r="42" fill="none" stroke="#F15A29" stroke-width="6"/>
    </g>

    <!-- BOTTOM-LEFT: Mirror Layered Concentric-Arc Scalloped Fans -->
    <g transform="translate(1600 1131) rotate(180)" filter="url(#softShadow)">
      <path d="M 1245 0 C 1255 95 1330 165 1410 178 C 1438 255 1515 318 1600 335 L 1600 0 Z" fill="#FDE6A8"/>
      <path d="M 1272 0 C 1285 82 1352 145 1425 155 C 1455 232 1522 288 1600 302 L 1600 0 Z" fill="url(#goldWave)"/>

      <circle cx="1430" cy="-22" r="142" fill="url(#cyanWave)"/>
      <circle cx="1430" cy="-22" r="118" fill="none" stroke="#FBB03B" stroke-width="8"/>
      <circle cx="1430" cy="-22" r="92" fill="none" stroke="#FDE39A" stroke-width="7"/>
      <circle cx="1430" cy="-22" r="66" fill="none" stroke="#FBB03B" stroke-width="6"/>

      <circle cx="1478" cy="112" r="126" fill="url(#greenFan)"/>
      <circle cx="1478" cy="112" r="102" fill="none" stroke="#FBB03B" stroke-width="8"/>
      <circle cx="1478" cy="112" r="78" fill="none" stroke="#FFF2BE" stroke-width="7"/>
      <circle cx="1478" cy="112" r="54" fill="none" stroke="#FBB03B" stroke-width="6"/>

      <circle cx="1610" cy="158" r="114" fill="url(#navyWave)"/>
      <circle cx="1610" cy="158" r="90" fill="none" stroke="#00A8E8" stroke-width="7"/>
      <circle cx="1610" cy="158" r="66" fill="none" stroke="#FBB03B" stroke-width="7"/>
      <circle cx="1610" cy="158" r="42" fill="none" stroke="#F15A29" stroke-width="6"/>
    </g>

    <!-- CENTER: Gold Scalloped Rosette Ribbon Seal (matching Canva template) -->
    <g filter="url(#softShadow)">
      <!-- Ribbon Tails -->
      <polygon points="755,935 796,955 752,1068 729,1040 698,1048" fill="url(#ribbonTail)"/>
      <polygon points="845,935 804,955 848,1068 871,1040 902,1048" fill="url(#ribbonTail)"/>
      <!-- Scalloped Outer Rosette -->
      <path d="${SEAL_SCALLOP_PATH}" fill="url(#sealMetal)" stroke="#A56A07" stroke-width="2"/>
      <!-- Raised Gold Rings -->
      <circle cx="800" cy="888" r="71" fill="url(#sealInner)" stroke="#FFF5CA" stroke-width="3"/>
      <circle cx="800" cy="888" r="60" fill="#0B1B4A" stroke="#FBB03B" stroke-width="3"/>
      <text x="800" y="882" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="14.5" font-weight="800" letter-spacing="2.2" fill="#FFFFFF">VERIFIED</text>
      <text x="800" y="906" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="12.5" font-weight="700" letter-spacing="2.5" fill="#FBB03B">CERTIFIED</text>
    </g>
  </svg>`;
}

async function renderBackdropPngDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const svg = buildTemplateBackdropSvg();
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 1600;
        canvas.height = 1131;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, 1600, 1131);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        URL.revokeObjectURL(url);
        resolve(null);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

async function loadLogoDataUrl(): Promise<{ dataUrl: string; aspect: number } | null> {
  if (typeof window === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 400;
        canvas.height = img.naturalHeight || 160;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const aspect = canvas.width / Math.max(1, canvas.height);
        resolve({ dataUrl: canvas.toDataURL('image/png'), aspect });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = CERTIFICATE_LOGO_PATH;
  });
}

export async function downloadCertificatePdf(data: CertificateData): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const w = doc.internal.pageSize.getWidth(); // 297
  const h = doc.internal.pageSize.getHeight(); // 210
  const certId = buildCertificateId(data);
  const issueDate = formatIssueDate(data.issueDate);
  const displayName = (data.studentName || '').trim() || '________________________';
  const displayClass = (data.className || '').trim() || 'Class A';
  const subjectText = (data.subject ?? '').trim();

  // Base white fill + high-resolution Canva-layout vector backdrop in brand colors
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, w, h, 'F');
  const [backdropUrl, logo] = await Promise.all([
    renderBackdropPngDataUrl(),
    loadLogoDataUrl(),
  ]);
  if (backdropUrl) {
    doc.addImage(backdropUrl, 'PNG', 0, 0, w, h);
  }

  // Brand Logo centered near top (inside gold frame)
  let titleY = 56;
  if (logo) {
    const logoH = 19;
    const logoW = Math.min(82, logoH * logo.aspect);
    doc.addImage(logo.dataUrl, 'PNG', (w - logoW) / 2, 26, logoW, logoH);
    titleY = 63;
  }

  // Institution Name Sub-label
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(2, 132, 199);
  doc.text(INSTITUTION_NAME.toUpperCase(), w / 2, titleY - 11.5, { align: 'center' });

  // Main Serif Headline (exact Canva hierarchy)
  doc.setFont('times', 'bold');
  doc.setFontSize(46);
  doc.setTextColor(11, 27, 74);
  doc.text('CERTIFICATE', w / 2, titleY + 3, { align: 'center' });

  doc.setFont('times', 'normal');
  doc.setFontSize(17);
  doc.setTextColor(11, 27, 74);
  doc.text('OF ACHIEVEMENT & PARTICIPATION', w / 2, titleY + 13.5, { align: 'center' });

  // Presented-to Kicker
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(51, 65, 85);
  doc.text('THIS CERTIFICATE IS PROUDLY PRESENTED TO', w / 2, titleY + 26.5, { align: 'center' });

  // Student Name (script-style bold italic serif above crisp navy line)
  doc.setFont('times', 'bolditalic');
  doc.setFontSize(40);
  doc.setTextColor(11, 27, 74);
  doc.text(displayName, w / 2, titleY + 45.5, { align: 'center' });

  doc.setDrawColor(11, 27, 74);
  doc.setLineWidth(0.55);
  doc.line(58, titleY + 51, w - 58, titleY + 51);

  // Class / Register No. / School & Subject line
  const metaParts: string[] = [displayClass];
  if (data.registerNumber?.trim()) metaParts.push(`Reg. No.: ${data.registerNumber.trim()}`);
  if (data.schoolName?.trim()) metaParts.push(data.schoolName.trim());
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(11, 27, 74);
  doc.text(metaParts.join('   •   '), w / 2, titleY + 59.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Subject: ${subjectText || '____________________________'}   •   for successful participation and learning achievement at ${INSTITUTION_NAME}.`,
    w / 2,
    titleY + 69.5,
    { align: 'center', maxWidth: 196 }
  );

  // Blank Signature Row (aligned left & right flanking the center rosette seal)
  const leftX = 87;
  doc.setDrawColor(11, 27, 74);
  doc.setLineWidth(0.55);
  doc.line(leftX - 30, 162, leftX + 30, 162);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(11, 27, 74);
  doc.text('TEACHER SIGNATURE', leftX, 169.5, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(2, 132, 199);
  doc.text(`${INSTITUTION_NAME.toUpperCase()} FACULTY`, leftX, 175.5, { align: 'center' });

  const rightX = w - 87;
  doc.setDrawColor(11, 27, 74);
  doc.setLineWidth(0.55);
  doc.line(rightX - 30, 162, rightX + 30, 162);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(11, 27, 74);
  doc.text('INSTITUTE OWNER', rightX, 169.5, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(2, 132, 199);
  doc.text(`OWNER, ${INSTITUTION_NAME.toUpperCase()}`, rightX, 175.5, { align: 'center' });

  // Clean Issue Date & Certificate ID tucked inside bottom frame
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Issued: ${issueDate}`, 44, 185);
  doc.text(`Certificate ID: ${certId}`, w - 44, 185, { align: 'right' });

  const safeName = (data.registerNumber || data.studentName || 'certificate')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 40);
  doc.save(`${INSTITUTION_NAME}_certificate_${safeName}.pdf`);
}

interface CertificateCardProps {
  data: CertificateData;
  showActions?: boolean;
}

export function CertificateCard({ data, showActions = true }: CertificateCardProps) {
  const certId = buildCertificateId(data);
  const issueDate = formatIssueDate(data.issueDate);
  const displayName = (data.studentName || '').trim();
  const displayClass = (data.className || '').trim() || 'Class A';
  const subjectText = (data.subject ?? '').trim();

  return (
    <div className="space-y-4">
      {showActions && (
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-[#F15A29]" />
            <div>
              <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
                Student Certificate — {INSTITUTION_NAME}
              </h2>
              <p className="text-xs text-slate-500">
                Ready to print or download with blank signature lines.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-200 bg-white text-[#0B1B4A] rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={() => void downloadCertificatePdf(data)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#00C2FF]" />
              Download Certificate PDF
            </button>
          </div>
        </div>
      )}

      {/* Certificate Preview Sheet (Exact 1600:1131 Canva Landscape Layout in Brand Colors) */}
      <div className="relative w-full aspect-[1600/1131] bg-white rounded-2xl overflow-hidden shadow-xl border border-slate-200 print:shadow-none print:rounded-none print:border-0">
        {/* Vector Backdrop (waves, scalloped concentric fans, filigree corners, gold frame, watermark, gold ribbon seal) */}
        <img
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildTemplateBackdropSvg())}`}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
        />

        {/* Foreground Content Positioned Inside Frame Matching Canva Layout */}
        <div className="relative z-10 w-full h-full flex flex-col items-center justify-between text-center px-[11%] pt-[11%] pb-[10.5%]">
          {/* Top: Logo + Institution Wordmark */}
          <div className="flex flex-col items-center gap-0.5 sm:gap-1">
            <img
              src={CERTIFICATE_LOGO_PATH}
              alt={INSTITUTION_NAME}
              referrerPolicy="no-referrer"
              className="h-9 sm:h-14 md:h-16 w-auto object-contain"
            />
            <div className="text-[8px] sm:text-[10px] md:text-xs font-bold tracking-[0.26em] text-[#0284C7] uppercase">
              {INSTITUTION_NAME}
            </div>
          </div>

          {/* Center Main Title & Recipient Block */}
          <div className="w-full flex flex-col items-center space-y-1 sm:space-y-2 md:space-y-3 -mt-1">
            <div>
              <h3 className="font-serif text-2xl sm:text-4xl md:text-5xl lg:text-6xl font-extrabold tracking-[0.04em] text-[#0B1B4A] leading-none">
                CERTIFICATE
              </h3>
              <p className="font-serif text-[9px] sm:text-sm md:text-lg tracking-[0.18em] text-[#0B1B4A] uppercase mt-1">
                of Achievement &amp; Participation
              </p>
            </div>

            <p className="text-[7px] sm:text-[10px] md:text-xs font-bold tracking-[0.2em] text-slate-600 uppercase pt-0.5 sm:pt-1.5">
              This certificate is proudly presented to
            </p>

            <div className="w-full flex flex-col items-center">
              <div className="font-serif italic font-bold text-xl sm:text-3xl md:text-4xl lg:text-5xl text-[#0B1B4A] px-2 leading-tight truncate max-w-full">
                {displayName || (
                  <span className="text-slate-300 font-sans not-italic text-sm sm:text-lg font-normal">
                    Enter student name
                  </span>
                )}
              </div>
              <div className="w-[78%] h-[1.5px] bg-[#0B1B4A] mt-1 sm:mt-2" />
            </div>

            <p className="text-[8px] sm:text-[11px] md:text-xs font-bold text-[#0B1B4A] pt-0.5">
              {[
                displayClass,
                data.registerNumber?.trim() ? `Reg. No.: ${data.registerNumber.trim()}` : '',
                data.schoolName?.trim() || '',
              ]
                .filter(Boolean)
                .join('  •  ')}
            </p>

            <p className="text-[8px] sm:text-[11px] md:text-xs text-slate-700 max-w-[82%] leading-relaxed">
              <span className="font-semibold text-[#0B1B4A]">Subject: </span>
              {subjectText ? (
                <span className="font-semibold text-[#0284C7]">{subjectText}</span>
              ) : (
                <span className="inline-block w-24 sm:w-36 border-b border-slate-500 align-baseline" />
              )}{' '}
              — for successful participation and learning achievement at{' '}
              <strong className="text-[#0B1B4A]">{INSTITUTION_NAME}</strong>.
            </p>
          </div>

          {/* Bottom Signature Row Flanking the Center Scalloped Gold Ribbon Seal */}
          <div className="w-full grid grid-cols-3 items-end gap-2 sm:gap-4 pt-3 sm:pt-5">
            {/* LEFT: Blank Teacher Signature */}
            <div className="text-center pb-1 sm:pb-2">
              <div className="h-6 sm:h-10" aria-hidden="true" />
              <div className="w-[78%] mx-auto border-t-[1.5px] border-[#0B1B4A] pt-1 sm:pt-1.5">
                <div className="text-[7px] sm:text-[10px] md:text-xs font-normal tracking-[0.1em] text-[#0B1B4A] uppercase">
                  Teacher Signature
                </div>
                <div className="text-[6px] sm:text-[8px] md:text-[10px] font-bold tracking-[0.06em] text-[#0284C7] uppercase mt-0.5">
                  {INSTITUTION_NAME} Faculty
                </div>
              </div>
              <div className="text-[6px] sm:text-[8px] text-slate-500 font-mono mt-1 sm:mt-2">
                Issued: {issueDate}
              </div>
            </div>

            {/* CENTER spacer reserved for the SVG Gold Scalloped Ribbon Seal */}
            <div className="h-14 sm:h-24" aria-hidden="true" />

            {/* RIGHT: Blank Institute Owner Signature */}
            <div className="text-center pb-1 sm:pb-2">
              <div className="h-6 sm:h-10" aria-hidden="true" />
              <div className="w-[78%] mx-auto border-t-[1.5px] border-[#0B1B4A] pt-1 sm:pt-1.5">
                <div className="text-[7px] sm:text-[10px] md:text-xs font-normal tracking-[0.1em] text-[#0B1B4A] uppercase">
                  Institute Owner
                </div>
                <div className="text-[6px] sm:text-[8px] md:text-[10px] font-bold tracking-[0.06em] text-[#0284C7] uppercase mt-0.5">
                  Owner, {INSTITUTION_NAME}
                </div>
              </div>
              <div className="text-[6px] sm:text-[8px] text-slate-500 font-mono mt-1 sm:mt-2">
                ID: {certId}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
