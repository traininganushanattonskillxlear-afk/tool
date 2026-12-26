import { Award, CheckCircle2, Download, Printer } from 'lucide-react';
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

  // White background
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, w, h, 'F');

  // 5-color brand stripe along top & bottom
  const stripes: Array<[number, number, number]> = [
    [11, 27, 74],
    [0, 168, 232],
    [241, 90, 41],
    [124, 181, 24],
    [251, 176, 59],
  ];
  const sw = w / stripes.length;
  stripes.forEach((rgb, i) => {
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    doc.rect(i * sw, 0, sw + 0.5, 4, 'F');
    doc.rect(i * sw, h - 4, sw + 0.5, 4, 'F');
  });

  // Outer navy border & inner subtle gold border
  doc.setDrawColor(11, 27, 74);
  doc.setLineWidth(1.2);
  doc.rect(10, 10, w - 20, h - 20);
  doc.setDrawColor(217, 160, 40);
  doc.setLineWidth(0.5);
  doc.rect(14, 14, w - 28, h - 28);

  // Watermark behind the certificate ("nattonskillxjunior")
  doc.saveGraphicsState();
  doc.setTextColor(232, 239, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(48);
  doc.text(INSTITUTION_NAME, w / 2, h / 2 + 10, { align: 'center', angle: 24 });
  doc.setFontSize(24);
  doc.setTextColor(240, 245, 251);
  doc.text(INSTITUTION_NAME, w * 0.25, h * 0.34, { align: 'center', angle: 24 });
  doc.text(INSTITUTION_NAME, w * 0.78, h * 0.72, { align: 'center', angle: 24 });
  doc.restoreGraphicsState();

  // Larger Brand Logo centered at top
  const logo = await loadLogoDataUrl();
  let cursorY = 30;
  if (logo) {
    const logoH = 22;
    const logoW = Math.min(92, logoH * logo.aspect);
    doc.addImage(logo.dataUrl, 'PNG', (w - logoW) / 2, 18, logoW, logoH);
    cursorY = 47;
  }

  // Fixed Institution Name Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(2, 132, 199);
  doc.text(INSTITUTION_NAME.toUpperCase(), w / 2, cursorY, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(34);
  doc.setTextColor(11, 27, 74);
  doc.text('CERTIFICATE', w / 2, cursorY + 15, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11.5);
  doc.setTextColor(100, 116, 139);
  doc.text('OF ACHIEVEMENT & PARTICIPATION', w / 2, cursorY + 23, { align: 'center' });

  // Accent divider
  doc.setDrawColor(0, 168, 232);
  doc.setLineWidth(0.7);
  doc.line(w / 2 - 38, cursorY + 28, w / 2 + 38, cursorY + 28);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12.5);
  doc.setTextColor(71, 85, 105);
  doc.text('This certificate is proudly presented to', w / 2, cursorY + 40, { align: 'center' });

  // Student Name (filled by Admin)
  doc.setFont('times', 'bolditalic');
  doc.setFontSize(36);
  doc.setTextColor(11, 27, 74);
  doc.text(displayName, w / 2, cursorY + 58, { align: 'center' });

  // Line beneath student name
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.4);
  doc.line(62, cursorY + 62.5, w - 62, cursorY + 62.5);

  // Class & optional register/school metadata
  const metaParts: string[] = [displayClass];
  if (data.registerNumber?.trim()) metaParts.push(`Reg. No.: ${data.registerNumber.trim()}`);
  if (data.schoolName?.trim()) metaParts.push(data.schoolName.trim());
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(51, 65, 85);
  doc.text(metaParts.join('   •   '), w / 2, cursorY + 72, { align: 'center' });

  // Subject line (defaults to AI Courses or blank line if left empty)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Subject: ${subjectText || '____________________________'}`,
    w / 2,
    cursorY + 82,
    { align: 'center' }
  );

  // Body line
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `for successful participation and learning achievement at ${INSTITUTION_NAME}.`,
    w / 2,
    cursorY + 93,
    { align: 'center', maxWidth: 215 }
  );

  // BLANK Signatures Row (no pre-drawn signatures)
  const leftX = 68;
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.5);
  doc.line(leftX - 38, 174, leftX + 38, 174);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(11, 27, 74);
  doc.text('Teacher Signature', leftX, 181, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`${INSTITUTION_NAME} Faculty`, leftX, 186.5, { align: 'center' });

  // Center Seal
  doc.setFillColor(11, 27, 74);
  doc.circle(w / 2, 170, 12, 'F');
  doc.setDrawColor(251, 176, 59);
  doc.setLineWidth(0.8);
  doc.circle(w / 2, 170, 10, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(255, 255, 255);
  doc.text('VERIFIED', w / 2, 169, { align: 'center' });
  doc.setFontSize(5.5);
  doc.setTextColor(251, 176, 59);
  doc.text('CERTIFIED', w / 2, 173.5, { align: 'center' });

  // Right Side: Institute Owner Signature (blank)
  const rightX = w - 68;
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.5);
  doc.line(rightX - 38, 174, rightX + 38, 174);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(11, 27, 74);
  doc.text('Institute Owner Signature', rightX, 181, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Owner, ${INSTITUTION_NAME}`, rightX, 186.5, { align: 'center' });

  // Footer: Issue Date & Certificate ID
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Issued: ${issueDate}`, 22, 198);
  doc.text(`Certificate ID: ${certId}`, w - 22, 198, { align: 'right' });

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

      {/* Certificate Preview Sheet */}
      <div className="relative bg-white border-2 border-[#0B1B4A] rounded-2xl overflow-hidden shadow-lg print:shadow-none print:rounded-none">
        {/* Top 5-color stripe */}
        <div className="h-2 w-full flex">
          <div className="flex-1 bg-[#0B1B4A]" />
          <div className="flex-1 bg-[#00A8E8]" />
          <div className="flex-1 bg-[#F15A29]" />
          <div className="flex-1 bg-[#7CB518]" />
          <div className="flex-1 bg-[#FBB03B]" />
        </div>

        {/* Inner gold frame */}
        <div className="m-3 sm:m-4 border border-amber-400/90 rounded-xl relative overflow-hidden px-5 sm:px-10 py-8 sm:py-10">
          {/* Background Watermark: nattonskillxjunior */}
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 flex flex-col items-center justify-center overflow-hidden"
          >
            <div className="-rotate-24 text-[#0B1B4A]/[0.05] font-display font-black tracking-widest text-4xl sm:text-6xl whitespace-nowrap mb-10">
              {INSTITUTION_NAME}
            </div>
            <div className="-rotate-24 text-[#0284C7]/[0.06] font-display font-black tracking-widest text-5xl sm:text-7xl whitespace-nowrap">
              {INSTITUTION_NAME}
            </div>
            <div className="-rotate-24 text-[#0B1B4A]/[0.05] font-display font-black tracking-widest text-4xl sm:text-6xl whitespace-nowrap mt-10">
              {INSTITUTION_NAME}
            </div>
          </div>

          {/* Foreground Certificate Content */}
          <div className="relative z-10 text-center space-y-5">
            <div className="flex flex-col items-center gap-2">
              <img
                src={CERTIFICATE_LOGO_PATH}
                alt={INSTITUTION_NAME}
                referrerPolicy="no-referrer"
                className="h-20 sm:h-24 md:h-28 w-auto object-contain"
              />
              <div className="text-xs sm:text-sm font-bold tracking-[0.22em] text-[#0284C7] uppercase">
                {INSTITUTION_NAME}
              </div>
            </div>

            <div>
              <h3 className="font-display text-3xl sm:text-4xl font-extrabold tracking-wide text-[#0B1B4A]">
                CERTIFICATE
              </h3>
              <p className="text-[11px] sm:text-xs font-semibold tracking-[0.25em] text-slate-500 uppercase mt-1">
                of Achievement &amp; Participation
              </p>
              <div className="w-24 h-0.5 bg-[#00A8E8] mx-auto mt-3" />
            </div>

            <div className="space-y-2 pt-1">
              <p className="text-xs sm:text-sm text-slate-600">
                This certificate is proudly presented to
              </p>
              <div className="font-serif italic font-bold text-3xl sm:text-4xl text-[#0B1B4A] px-4 min-h-[2.75rem] break-words">
                {displayName || (
                  <span className="text-slate-300 font-sans not-italic text-xl font-normal">
                    Enter student name
                  </span>
                )}
              </div>
              <div className="w-3/4 max-w-md h-px bg-slate-400 mx-auto" />
              <p className="text-xs sm:text-sm font-semibold text-slate-700 pt-1">
                {[displayClass, data.registerNumber?.trim() ? `Reg. No.: ${data.registerNumber.trim()}` : '', data.schoolName?.trim() || '']
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p className="text-xs sm:text-sm text-slate-700 pt-0.5">
                <span className="font-semibold text-[#0B1B4A]">Subject: </span>
                {subjectText ? (
                  <span className="font-semibold text-[#0284C7]">{subjectText}</span>
                ) : (
                  <span className="inline-block w-48 border-b border-slate-400 align-baseline" />
                )}
              </p>
            </div>

            <p className="text-xs sm:text-sm text-slate-700 max-w-2xl mx-auto leading-relaxed">
              for successful participation and learning achievement at{' '}
              <strong className="text-[#0B1B4A]">{INSTITUTION_NAME}</strong>.
            </p>

            {/* BLANK Signatures Row: Teacher (LEFT) | Certified Seal | Institute Owner (RIGHT) */}
            <div className="grid grid-cols-3 items-end gap-3 sm:gap-6 pt-12 sm:pt-14 max-w-2xl mx-auto">
              {/* LEFT: Teacher Signature (Blank) */}
              <div className="text-center">
                <div className="h-12 sm:h-14" aria-hidden="true" />
                <div className="border-t border-slate-600 pt-2">
                  <div className="text-xs font-bold text-[#0B1B4A]">Teacher Signature</div>
                  <div className="text-[10px] text-slate-500">{INSTITUTION_NAME} Faculty</div>
                </div>
              </div>

              {/* CENTER: Seal */}
              <div className="flex flex-col items-center justify-center pb-1">
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#0B1B4A] border-4 border-[#FBB03B] flex flex-col items-center justify-center text-white shadow-sm">
                  <CheckCircle2 className="w-5 h-5 text-[#FBB03B] mb-0.5" />
                  <span className="text-[8px] font-bold tracking-wider uppercase">Certified</span>
                </div>
              </div>

              {/* RIGHT: Institute Owner Signature (Blank) */}
              <div className="text-center">
                <div className="h-12 sm:h-14" aria-hidden="true" />
                <div className="border-t border-slate-600 pt-2">
                  <div className="text-xs font-bold text-[#0B1B4A]">Institute Owner Signature</div>
                  <div className="text-[10px] text-slate-500">Owner, {INSTITUTION_NAME}</div>
                </div>
              </div>
            </div>

            {/* Footer line */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-5 border-t border-slate-100 text-[11px] text-slate-500 font-mono">
              <span>Issued: {issueDate}</span>
              <span className="text-[#0284C7] font-semibold">{INSTITUTION_NAME}</span>
              <span>ID: {certId}</span>
            </div>
          </div>
        </div>

        {/* Bottom 5-color stripe */}
        <div className="h-2 w-full flex">
          <div className="flex-1 bg-[#0B1B4A]" />
          <div className="flex-1 bg-[#00A8E8]" />
          <div className="flex-1 bg-[#F15A29]" />
          <div className="flex-1 bg-[#7CB518]" />
          <div className="flex-1 bg-[#FBB03B]" />
        </div>
      </div>
    </div>
  );
}
