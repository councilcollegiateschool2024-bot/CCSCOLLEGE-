import type { CertificateRecord, FeeReceiptRecord, SchoolSettings, StudentRecord } from '../types';
import { fmtDigits, localizeClassName, type AppLang } from './i18n';
import {
  formatDateDMY,
  getLocalizedHeadteacherName,
  getOfficialPrintableMeta,
  resolveSchoolLogoUrl,
  toBanglaDigits,
} from './utils';

export interface CertificatePronouns {
  gender: 'Male' | 'Female';
  subject: 'he' | 'she';
  subjectCap: 'He' | 'She';
  object: 'him' | 'her';
  possessive: 'his' | 'her';
  possessiveCap: 'His' | 'Her';
  childOfEn: 'son of' | 'daughter of';
  childOfBn: 'পুত্র' | 'কন্যা';
  labelEn: 'Male' | 'Female';
  labelBn: 'ছেলে' | 'মেয়ে';
}

export function resolveCertificatePronouns(gender?: string): CertificatePronouns {
  const g = String(gender || '')
    .normalize('NFC')
    .trim()
    .toLowerCase();
  const isFemale =
    g === 'female' ||
    g === 'f' ||
    g === 'girl' ||
    g === 'woman' ||
    g === 'মেয়ে' ||
    g === 'মেয়ে' ||
    g === 'ছাত্রী' ||
    g === 'মহিলা' ||
    g === 'নারী' ||
    g.startsWith('female') ||
    g.includes('female') ||
    g.includes('ছাত্রী') ||
    g.includes('মেয়ে') ||
    g.includes('মেয়ে') ||
    g.includes('girl');

  if (isFemale) {
    return {
      gender: 'Female',
      subject: 'she',
      subjectCap: 'She',
      object: 'her',
      possessive: 'her',
      possessiveCap: 'Her',
      childOfEn: 'daughter of',
      childOfBn: 'কন্যা',
      labelEn: 'Female',
      labelBn: 'মেয়ে',
    };
  }

  return {
    gender: 'Male',
    subject: 'he',
    subjectCap: 'He',
    object: 'him',
    possessive: 'his',
    possessiveCap: 'His',
    childOfEn: 'son of',
    childOfBn: 'পুত্র',
    labelEn: 'Male',
    labelBn: 'ছেলে',
  };
}

/**
 * Normalizes both slash-pronouns (He/She, him/her, his/her) and standalone English pronouns
 * (He/him/his <-> She/her/her) to strictly match the student's detected gender.
 */
export function applyGenderPronounsToText(text: string, gender?: string): string {
  const p = resolveCertificatePronouns(gender);
  let out = String(text || '')
    .replace(/\bHe\/She\b/gi, (m) => (m[0] === 'H' ? p.subjectCap : p.subject))
    .replace(/\bShe\/He\b/gi, (m) => (m[0] === 'S' ? p.subjectCap : p.subject))
    .replace(/\bHim\/Her\b/gi, (m) => (m[0] === 'H' ? (p.object === 'him' ? 'Him' : 'Her') : p.object))
    .replace(/\bHer\/Him\b/gi, (m) => (m[0] === 'H' ? (p.object === 'him' ? 'Him' : 'Her') : p.object))
    .replace(/\bHis\/Her\b/gi, (m) => (m[0] === 'H' ? p.possessiveCap : p.possessive))
    .replace(/\bHer\/His\b/gi, (m) => (m[0] === 'H' ? p.possessiveCap : p.possessive))
    .replace(/\bSon\/Daughter\b/gi, (m) =>
      m[0] === 'S'
        ? p.gender === 'Female'
          ? 'Daughter'
          : 'Son'
        : p.gender === 'Female'
          ? 'daughter'
          : 'son'
    );

  if (p.gender === 'Female') {
    out = out
      .replace(/\bHe\b/g, 'She')
      .replace(/\bhe\b/g, 'she')
      .replace(/\bHim\b/g, 'Her')
      .replace(/\bhim\b/g, 'her')
      .replace(/\bHis\b/g, 'Her')
      .replace(/\bhis\b/g, 'her')
      .replace(/\bHimself\b/g, 'Herself')
      .replace(/\bhimself\b/g, 'herself')
      .replace(/\bSon of\b/g, 'Daughter of')
      .replace(/\bson of\b/g, 'daughter of');
  } else {
    out = out
      .replace(/\bShe\b/g, 'He')
      .replace(/\bshe\b/g, 'he')
      .replace(/\bHerself\b/g, 'Himself')
      .replace(/\bherself\b/g, 'himself')
      .replace(/\bDaughter of\b/g, 'Son of')
      .replace(/\bdaughter of\b/g, 'son of')
      // Object "her" (e.g., "wish her every success", "grant her", "with her.") -> "him"
      .replace(
        /\b(wish|grant|granted|award|awarded|give|given|assist|help|support|know|known|congratulate)\s+her\b/gi,
        (_m, verb: string) => `${verb} him`
      )
      .replace(/\bher(?=\s+(?:every|all|success|best|well|in\b|on\b|at\b|and\b|or\b)|[.,!?;:]|$)/g, 'him')
      // Remaining possessive "Her" / "her" -> "His" / "his"
      .replace(/\bHer\b/g, 'His')
      .replace(/\bher\b/g, 'his');
  }

  return out;
}

export function getCertificateHeading(
  _certType?: CertificateRecord['certType'],
  _language?: AppLang
): string {
  return 'Certificate';
}

export function getCertificateShortLabel(
  certType: CertificateRecord['certType'],
  language: AppLang
): string {
  switch (certType) {
    case 'transfer':
      return language === 'bn' ? 'ছাড়পত্র (টিসি)' : 'Transfer Certificate (TC)';
    case 'character':
      return language === 'bn' ? 'চারিত্রিক সনদপত্র' : 'Character Certificate';
    case 'study':
      return language === 'bn' ? 'অধ্যয়ন সনদপত্র' : 'Study Certificate';
    case 'testimonial':
    default:
      return language === 'bn' ? 'প্রশংসাপত্র' : 'Testimonial';
  }
}

export function buildDefaultCertificateRemarks(
  certType: CertificateRecord['certType'],
  gender: string | undefined,
  language: AppLang
): string {
  const p = resolveCertificatePronouns(gender);
  if (language === 'bn') {
    switch (certType) {
      case 'transfer':
        return 'শিক্ষার্থীর বিদ্যালয়ের সকল পাওনা পরিশোধিত হয়েছে এবং অভিভাবকের আবেদনের প্রেক্ষিতে ছাড়পত্র প্রদান করা হলো। তার স্বভাব ও চরিত্র অত্যন্ত ভালো।';
      case 'character':
        return 'আমার জানামতে সে অত্যন্ত ভদ্র, বিনয়ী ও উত্তম চরিত্রের অধিকারী। বিদ্যালয়ের শৃঙ্খলা ভঙ্গকারী কোনো কাজে সে কখনো জড়িত ছিল না।';
      case 'study':
        return 'সে অত্র বিদ্যালয়ের একজন নিয়মিত, মনোযোগী ও শৃঙ্খলাপরায়ণ শিক্ষার্থী হিসেবে অধ্যয়নরত আছে।';
      case 'testimonial':
      default:
        return 'সে উত্তম নৈতিক চরিত্রের অধিকারী এবং বিদ্যালয়ের একাডেমিক ও সহ-পাঠ্যক্রমিক কার্যক্রমে সক্রিয়ভাবে অংশগ্রহণ করেছে।';
    }
  }

  switch (certType) {
    case 'transfer':
      return `${p.subjectCap} has cleared all school dues up to date and is granted this Transfer Certificate upon guardian's request. ${p.subjectCap} bears a good moral character.`;
    case 'character':
      return `To the best of my knowledge, ${p.subject} bears a good moral character and never took part in any activity subversive to school discipline. ${p.subjectCap} was obedient and respectful to ${p.possessive} teachers.`;
    case 'study':
      return `${p.subjectCap} is a regular, punctual, and well-behaved student currently pursuing ${p.possessive} studies satisfactorily at this institution.`;
    case 'testimonial':
    default:
      return `${p.subjectCap} bears a good moral character and participated actively in ${p.possessive} academic and co-curricular activities throughout ${p.possessive} stay at this institution.`;
  }
}

export function getCertificateHeaderMetadata(
  settings: SchoolSettings
): {
  schoolCodeText: string;
  establishedText: string;
  emisCodeText: string;
} {
  const schoolCodeRaw = String(settings.schoolCode || '491957').trim();
  const estdRaw = String(settings.establishedYear || '2024').trim();
  const emisRaw = String(settings.emisCode || '00702040143').trim();
  return {
    schoolCodeText: `School Code: ${schoolCodeRaw}`,
    establishedText: `Established ${estdRaw}`,
    emisCodeText: `EMIS Code: ${toBanglaDigits(emisRaw)}`,
  };
}

export function getDualSchoolCodes(
  settings: SchoolSettings,
  language: AppLang
): {
  eiinValue: string;
  schoolCodeValue: string;
  eiinLabel: string;
  schoolCodeLabel: string;
} {
  const eiinRaw = String(settings.eiin || '108452').trim();
  const schoolCodeRaw = String(settings.schoolCode || '491957').trim();
  return {
    eiinValue: fmtDigits(eiinRaw, language),
    schoolCodeValue: fmtDigits(schoolCodeRaw, language),
    eiinLabel:
      language === 'bn'
        ? `ইআইআইএন (EIIN): ${fmtDigits(eiinRaw, 'bn')}`
        : `EIIN: ${eiinRaw}`,
    schoolCodeLabel:
      language === 'bn'
        ? `বিদ্যালয় কোড: ${fmtDigits(schoolCodeRaw, 'bn')}`
        : `School Code: ${schoolCodeRaw}`,
  };
}

export interface CertificateBodyContent {
  introParagraph: string;
  resultLine: string | null;
  remarksParagraph: string;
  closingParagraph: string;
  pronouns: CertificatePronouns;
}

export function buildCertificateBodyContent(
  cert: CertificateRecord,
  settings: SchoolSettings,
  language: AppLang
): CertificateBodyContent {
  const p = resolveCertificatePronouns(cert.studentGender);
  const meta = getOfficialPrintableMeta(settings);
  const session = cert.session || settings.academicSession || '2026';
  const fatherOrGuardian =
    cert.fatherName || cert.guardianName || (language === 'bn' ? 'নিবন্ধিত অভিভাবক' : 'Registered Guardian');
  const motherPartEn = cert.motherName ? ` and ${cert.motherName}` : '';
  const motherPartBn = cert.motherName ? ` ও মাতা: ${cert.motherName}` : '';
  const displayStudentName =
    language === 'bn' ? cert.studentNameBn || cert.studentName : cert.studentName;
  const rollText = cert.rollNumber ? fmtDigits(cert.rollNumber, language) : '—';
  const sessionText = fmtDigits(session, language);
  const classText = localizeClassName(cert.className, language);

  const hasResult = Boolean(cert.includeResult && String(cert.gpa || '').trim());
  const gpaClean = String(cert.gpa || '').trim();
  const examLabel = String(cert.examName || '').trim();

  let introParagraph = '';
  let resultLine: string | null = null;
  let closingParagraph = '';

  if (language === 'bn') {
    const parentIntro = cert.fatherName
      ? `পিতা: ${cert.fatherName}${motherPartBn}`
      : `অভিভাবক: ${fatherOrGuardian}`;
    if (cert.certType === 'study') {
      introParagraph = `এই মর্মে প্রত্যয়ন করা যাচ্ছে যে, ${displayStudentName} (${parentIntro}), ${meta.primaryName}-এর ${classText} শ্রেণির (রোল নং: ${rollText}, শিক্ষাবর্ষ: ${sessionText}) একজন নিয়মিত অধ্যয়নরত শিক্ষার্থী।`;
    } else if (cert.certType === 'transfer') {
      introParagraph = `এই মর্মে প্রত্যয়ন করা যাচ্ছে যে, ${displayStudentName} (${parentIntro}), ${meta.primaryName}-এর ${classText} শ্রেণির (রোল নং: ${rollText}, শিক্ষাবর্ষ: ${sessionText}) একজন নিয়মিত শিক্ষার্থী ছিল এবং অদ্য তাকে ছাড়পত্র প্রদান করা হলো।`;
    } else {
      introParagraph = `এই মর্মে প্রত্যয়ন করা যাচ্ছে যে, ${displayStudentName} (${parentIntro}), ${meta.primaryName}-এর ${classText} শ্রেণির (রোল নং: ${rollText}, শিক্ষাবর্ষ: ${sessionText}) একজন নিয়মিত শিক্ষার্থী।`;
    }

    if (hasResult) {
      resultLine = examLabel
        ? `সে ${fmtDigits(examLabel, 'bn')}-এ জিপিএ (GPA) ${fmtDigits(gpaClean, 'bn')} অর্জন করে কৃতিত্বের সাথে উত্তীর্ণ হয়েছে।`
        : `সে অত্র বিদ্যালয়ের পরীক্ষায় জিপিএ (GPA) ${fmtDigits(gpaClean, 'bn')} অর্জন করে কৃতিত্বের সাথে উত্তীর্ণ হয়েছে।`;
    }

    closingParagraph = `আমি তার উজ্জ্বল ভবিষ্যৎ ও জীবনের সর্বাঙ্গীণ সফলতা কামনা করছি।`;
  } else {
    const studyPhrase =
      cert.certType === 'study'
        ? `is a bonafide student currently studying in`
        : `was a bonafide student of`;

    introParagraph = `This is to certify that ${displayStudentName}, ${p.childOfEn} ${fatherOrGuardian}${motherPartEn}, ${studyPhrase} Class ${cert.className} (Class Roll: ${cert.rollNumber || '—'}, Academic Session: ${session}) at ${settings.schoolName}.`;

    if (hasResult) {
      resultLine = examLabel
        ? `${p.subjectCap} successfully passed the ${examLabel} and achieved a GPA of ${gpaClean} out of 5.00.`
        : `${p.subjectCap} achieved a GPA of ${gpaClean} out of 5.00 in ${p.possessive} academic examination.`;
    }

    closingParagraph = `I wish ${p.object} every success and prosperity in ${p.possessive} future academic and personal endeavors.`;
  }

  const remarksRaw = String(cert.remarks || '').trim();
  const remarksParagraph = remarksRaw
    ? applyGenderPronounsToText(remarksRaw, cert.studentGender)
    : buildDefaultCertificateRemarks(cert.certType, cert.studentGender, language);

  return {
    introParagraph,
    resultLine,
    remarksParagraph,
    closingParagraph,
    pronouns: p,
  };
}

function loadCanvasImage(src?: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = String(text || '')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawPassportPhotoBox(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  placeholderLabel: string
): void {
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();

  const pad = 4;
  const ix = x + pad;
  const iy = y + pad;
  const iw = w - pad * 2;
  const ih = h - pad * 2;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(ix, iy, iw, ih, 5);
  ctx.clip();

  if (img && img.width > 0 && img.height > 0) {
    // Cover-crop portrait with top bias so face/head is always framed cleanly
    const scale = Math.max(iw / img.width, ih / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    const dx = ix + (iw - dw) / 2;
    const dy = iy + (ih - dh) * 0.18;
    ctx.drawImage(img, dx, dy, dw, dh);
  } else {
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(ix, iy, iw, ih);
    // Subtle silhouette icon
    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.arc(ix + iw / 2, iy + ih * 0.36, Math.min(iw, ih) * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(
      ix + iw / 2,
      iy + ih * 0.78,
      iw * 0.32,
      ih * 0.22,
      0,
      Math.PI,
      Math.PI * 2
    );
    ctx.fill();
    ctx.fillStyle = '#64748B';
    ctx.font = '700 11px Inter, "Noto Sans Bengali", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(placeholderLabel, ix + iw / 2, iy + ih - 10);
  }
  ctx.restore();
  ctx.restore();
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Renders an official A4 Landscape (1754 x 1240 px) Certificate PNG
 * with ornamental institutional border, school logo, TWO distinct School Codes (EIIN & School Code),
 * automatic gender-matched pronouns, and optional GPA/Result callout.
 */
export async function renderLandscapeCertificateToPngDataUrl(params: {
  cert: CertificateRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<string> {
  const { cert, settings, schoolLogoUrl, language } = params;
  const meta = getOfficialPrintableMeta(settings);
  const headerMeta = getCertificateHeaderMetadata(settings);
  const heading = getCertificateHeading(cert.certType, language);
  const body = buildCertificateBodyContent(cert, settings, language);

  // Strict A4 Landscape ratio (297:210 -> 1754 x 1240 px)
  const W = 1754;
  const H = 1240;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Subtle parchment outer canvas + crisp white certificate field
  ctx.fillStyle = '#FFFDF7';
  ctx.fillRect(0, 0, W, H);

  // Outer Navy institutional border
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 10;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  // Middle Gold ornamental border
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 4;
  ctx.strokeRect(50, 50, W - 100, H - 100);

  // Fine inner Navy border
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(62, 62, W - 124, H - 124);

  // Ornamental Gold Corner Accents
  const drawCorner = (cx: number, cy: number, dx: number, dy: number) => {
    ctx.save();
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * 48);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * 48, cy);
    ctx.stroke();

    ctx.fillStyle = '#0B3B8C';
    ctx.beginPath();
    ctx.arc(cx + dx * 16, cy + dy * 16, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawCorner(74, 74, 1, 1);
  drawCorner(W - 74, 74, -1, 1);
  drawCorner(74, H - 74, 1, -1);
  drawCorner(W - 74, H - 74, -1, -1);

  const [logoImg, sigImg] = await Promise.all([
    loadCanvasImage(resolveSchoolLogoUrl(schoolLogoUrl)),
    loadCanvasImage(settings.headteacherSignature),
  ]);

  // Subtle central watermark emblem
  if (logoImg) {
    ctx.save();
    ctx.globalAlpha = 0.045;
    const wmSize = 440;
    ctx.drawImage(logoImg, W / 2 - wmSize / 2, H / 2 - wmSize / 2 + 40, wmSize, wmSize);
    ctx.restore();
  }

  // Top Header Section
  const logoCenterX = 185;
  const logoCenterY = 178;
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(logoCenterX, logoCenterY, 66, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.drawImage(logoImg, logoCenterX - 62, logoCenterY - 62, 124, 124);
    ctx.restore();

    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(logoCenterX, logoCenterY, 66, 0, Math.PI * 2);
    ctx.stroke();
  }

  // School Name & Address (centered)
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 42px Georgia, "Noto Sans Bengali", serif';
  ctx.fillText(meta.primaryName, W / 2, 146);

  if (language === 'en' && settings.schoolNameBn) {
    ctx.fillStyle = '#1E3A8A';
    ctx.font = '700 22px "Noto Sans Bengali", Inter, sans-serif';
    ctx.fillText(settings.schoolNameBn, W / 2, 180);
  }

  ctx.fillStyle = '#475569';
  ctx.font = '600 19px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.locationLine, W / 2, language === 'en' && settings.schoolNameBn ? 212 : 186);

  // Exact 3-Column Metadata Row directly below the School Header:
  // Left: School Code: 491957 | Center: Established 2024 | Right: EMIS Code: ০০৭০২০৪০১৪৩
  const metaBarY = language === 'en' && settings.schoolNameBn ? 242 : 218;
  const metaBarH = 42;
  ctx.fillStyle = '#EFF6FF';
  ctx.strokeStyle = '#BFD9FF';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(110, metaBarY, W - 220, metaBarH, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 18px Inter, "Noto Sans Bengali", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(headerMeta.schoolCodeText, 134, metaBarY + 27);
  ctx.textAlign = 'center';
  ctx.fillText(headerMeta.establishedText, W / 2, metaBarY + 27);
  ctx.textAlign = 'right';
  ctx.fillText(headerMeta.emisCodeText, W - 134, metaBarY + 27);

  // Gold horizontal divider
  const divY = metaBarY + metaBarH + 16;
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(110, divY);
  ctx.lineTo(W - 110, divY);
  ctx.stroke();

  // Certificate Title Banner — strictly "Certificate"
  const bannerW = 420;
  const bannerH = 54;
  const bannerX = W / 2 - bannerW / 2;
  const bannerY = divY + 18;
  ctx.fillStyle = '#0B3B8C';
  ctx.beginPath();
  ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 10);
  ctx.fill();
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 30px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(heading, W / 2, bannerY + 37);

  // Ref No & Date Bar
  const metaY = bannerY + 90;
  ctx.font = '700 19px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillStyle = '#334155';
  ctx.textAlign = 'left';
  ctx.fillText(
    `${language === 'bn' ? 'স্মারক নং:' : 'Ref No:'} ${fmtDigits(cert.certificateNo, language)}`,
    120,
    metaY
  );
  ctx.textAlign = 'right';
  ctx.fillText(
    `${language === 'bn' ? 'ইস্যুর তারিখ:' : 'Date of Issue:'} ${formatDateDMY(cert.issueDate, language)}`,
    W - 120,
    metaY
  );

  // Certificate Body Paragraphs
  const contentX = 128;
  const contentW = W - 256;
  let curY = metaY + 62;

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0F172A';
  ctx.font = '500 26px Georgia, "Noto Sans Bengali", serif';

  const drawParagraph = (text: string, lineHeight = 44, extraAfter = 24) => {
    const lines = wrapCanvasText(ctx, text, contentW);
    for (const line of lines) {
      ctx.fillText(line, contentX, curY);
      curY += lineHeight;
    }
    curY += extraAfter;
  };

  drawParagraph(body.introParagraph, 44, 18);

  // Optional Saved GPA / Result Highlight Box (ONLY when Add Result is enabled & GPA saved)
  if (body.resultLine) {
    ctx.font = 'bold 24px Georgia, "Noto Sans Bengali", serif';
    const resLines = wrapCanvasText(ctx, body.resultLine, contentW - 56);
    const boxH = Math.max(66, resLines.length * 36 + 28);
    ctx.fillStyle = '#FFFBEB';
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(contentX, curY - 26, contentW, boxH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0B3B8C';
    let ry = curY + 8;
    for (const rl of resLines) {
      ctx.fillText(rl, contentX + 28, ry);
      ry += 36;
    }
    curY += boxH + 14;
    ctx.fillStyle = '#0F172A';
    ctx.font = '500 26px Georgia, "Noto Sans Bengali", serif';
  }

  drawParagraph(body.remarksParagraph, 44, 18);
  drawParagraph(body.closingParagraph, 42, 10);

  // Footer Signature Area (Anchored near bottom)
  const sigLineY = H - 170;

  // Left: Office Seal & Date
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(150, sigLineY);
  ctx.lineTo(440, sigLineY);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = '700 19px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    language === 'bn' ? 'অফিস সিল ও তারিখ' : 'Office Seal & Date',
    295,
    sigLineY + 32
  );

  // Center: Institutional Verification Seal Stamp
  ctx.save();
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(W / 2, sigLineY - 22, 48, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(W / 2, sigLineY - 22, 40, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 14px Inter, sans-serif';
  ctx.fillText('OFFICIAL', W / 2, sigLineY - 26);
  ctx.font = '700 12px Inter, sans-serif';
  ctx.fillText('SEAL', W / 2, sigLineY - 8);
  ctx.restore();

  // Right: Headteacher Signature
  const htCenterX = W - 310;
  if (sigImg) {
    ctx.drawImage(sigImg, htCenterX - 105, sigLineY - 76, 210, 66);
  } else {
    ctx.fillStyle = '#0B3B8C';
    ctx.font = 'italic 24px Georgia, serif';
    ctx.fillText(getLocalizedHeadteacherName(settings), htCenterX, sigLineY - 18);
  }

  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(htCenterX - 165, sigLineY);
  ctx.lineTo(htCenterX + 165, sigLineY);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = '800 20px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'প্রধান শিক্ষক' : 'Headteacher'} · ${getLocalizedHeadteacherName(settings)}`,
    htCenterX,
    sigLineY + 32
  );
  ctx.fillStyle = '#475569';
  ctx.font = '600 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.primaryName, htCenterX, sigLineY + 58);

  return canvas.toDataURL('image/png');
}

export interface AdmitCardRoutineRow {
  id: string;
  examDate: string;
  dayName: string;
  timeLabel: string;
  subjectLabel: string;
}

/**
 * Renders a crisp high-resolution PNG of a Student's Official Admit Card.
 */
export async function renderAdmitCardToPngDataUrl(params: {
  student: StudentRecord;
  examName: string;
  routineRows: AdmitCardRoutineRow[];
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
  localizeDayNameFn: (dayEn: string, lang: AppLang) => string;
}): Promise<string> {
  const { student, examName, routineRows, settings, schoolLogoUrl, language, localizeDayNameFn } =
    params;
  const meta = getOfficialPrintableMeta(settings);
  const W = 1200;
  const margin = 52;
  const contentW = W - margin * 2;
  const rowH = 44;
  const tableRows = Math.max(1, routineRows.length);
  const H = Math.max(820, 480 + tableRows * rowH + 170);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 5;
  ctx.strokeRect(22, 22, W - 44, H - 44);
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  const [logoImg, sigImg, studentPhotoImg] = await Promise.all([
    loadCanvasImage(resolveSchoolLogoUrl(schoolLogoUrl)),
    loadCanvasImage(settings.headteacherSignature),
    loadCanvasImage(student.avatarUrl),
  ]);

  // Header
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(margin + 46, 94, 40, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, margin + 6, 54, 80, 80);
    ctx.restore();
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(margin + 46, 94, 40, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 26px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.primaryName, margin + 104, 82);

  ctx.fillStyle = '#4B5563';
  ctx.font = '600 14px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.locationLine, margin + 104, 106);

  ctx.fillStyle = '#111827';
  ctx.font = '600 13px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.codesLine, margin + 104, 128);

  // Admit Card Badge (top right)
  ctx.fillStyle = '#0B3B8C';
  ctx.beginPath();
  ctx.roundRect(W - margin - 210, 56, 210, 38, 8);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = '800 17px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(language === 'bn' ? 'প্রবেশপত্র' : 'ADMIT CARD', W - margin - 105, 81);

  ctx.fillStyle = '#111827';
  ctx.textAlign = 'right';
  ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(examName, W - margin, 120);

  // Header divider
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(margin, 152);
  ctx.lineTo(W - margin, 152);
  ctx.stroke();

  // Student Details Area (Left 2x2 Info Grid + Right Passport-Style Student Photo Frame)
  const studentDisplayName =
    language === 'bn' ? student.fullNameBn || student.fullName : student.fullName;
  const infoY = 172;
  const infoH = 166;
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(margin, infoY, contentW, infoH, 12);
  ctx.fill();
  ctx.stroke();

  const photoW = 114;
  const photoH = 138;
  const photoX = margin + contentW - photoW - 18;
  const photoY = infoY + 14;
  drawPassportPhotoBox(
    ctx,
    studentPhotoImg,
    photoX,
    photoY,
    photoW,
    photoH,
    language === 'bn' ? 'ছবি' : 'PHOTO'
  );

  const infoGridW = contentW - photoW - 44;
  const cols = [
    {
      label: language === 'bn' ? 'শিক্ষার্থীর নাম' : 'Student Name',
      val: studentDisplayName,
      color: '#050505',
    },
    {
      label: language === 'bn' ? 'রোল নম্বর' : 'Class Roll',
      val: fmtDigits(student.rollNumber, language),
      color: '#0B3B8C',
    },
    {
      label: language === 'bn' ? 'শ্রেণি ও শাখা' : 'Class & Section',
      val: `${localizeClassName(student.className, language)} (${student.section || 'A'})`,
      color: '#050505',
    },
    {
      label: language === 'bn' ? 'অভিভাবক' : 'Guardian',
      val: student.guardianName || '—',
      color: '#050505',
    },
  ];

  const halfW = infoGridW / 2;
  cols.forEach((c, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = margin + 22 + col * halfW;
    const cy = infoY + 38 + row * 72;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748B';
    ctx.font = '600 13px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(c.label, cx, cy);

    ctx.fillStyle = c.color;
    ctx.font = '800 19px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(c.val.slice(0, 32), cx, cy + 28);
  });

  // Routine Section Header
  let y = infoY + infoH + 34;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'পরীক্ষার রুটিন' : 'EXAMINATION ROUTINE'} (${localizeClassName(student.className, language)})`,
    margin,
    y
  );
  y += 16;

  // Routine Table
  const colWidths = [180, 170, 250, contentW - 600];
  const headers = [
    language === 'bn' ? 'তারিখ' : 'Date',
    language === 'bn' ? 'বার' : 'Day',
    language === 'bn' ? 'সময়' : 'Time',
    language === 'bn' ? 'বিষয়' : 'Subject',
  ];

  let x = margin;
  ctx.fillStyle = '#E7F3FF';
  ctx.fillRect(margin, y, contentW, 44);
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 1.5;

  headers.forEach((h, idx) => {
    const cw = colWidths[idx];
    ctx.strokeRect(x, y, cw, 44);
    ctx.fillStyle = '#0B3B8C';
    ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
    ctx.textAlign = idx === 3 ? 'left' : 'center';
    ctx.fillText(h, idx === 3 ? x + 16 : x + cw / 2, y + 28);
    x += cw;
  });
  y += 44;

  if (routineRows.length === 0) {
    ctx.strokeStyle = '#CBD5E1';
    ctx.strokeRect(margin, y, contentW, rowH);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748B';
    ctx.font = '600 14px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      language === 'bn'
        ? 'অনুমোদিত পরীক্ষার রুটিন এখনো যুক্ত হয়নি।'
        : 'Approved examination routine will appear here once published.',
      W / 2,
      y + 28
    );
  } else {
    routineRows.forEach((row, idx) => {
      x = margin;
      ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      ctx.fillRect(margin, y, contentW, rowH);

      const vals = [
        formatDateDMY(row.examDate, language),
        localizeDayNameFn(row.dayName, language),
        row.timeLabel,
        row.subjectLabel,
      ];

      vals.forEach((v, cIdx) => {
        const cw = colWidths[cIdx];
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, cw, rowH);
        ctx.fillStyle = cIdx === 0 ? '#0B3B8C' : '#0F172A';
        ctx.font =
          cIdx === 0 || cIdx === 3
            ? '700 15px Inter, "Noto Sans Bengali", sans-serif'
            : '600 14px Inter, "Noto Sans Bengali", sans-serif';
        ctx.textAlign = cIdx === 3 ? 'left' : 'center';
        ctx.fillText(v, cIdx === 3 ? x + 16 : x + cw / 2, y + 28);
        x += cw;
      });
      y += rowH;
    });
  }

  // Footer Signatures
  const sigY = H - 86;
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(margin + 20, sigY);
  ctx.lineTo(margin + 240, sigY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(language === 'bn' ? 'শ্রেণি শিক্ষক' : 'Class Teacher', margin + 130, sigY + 26);

  const htX = W - margin - 140;
  if (sigImg) {
    ctx.drawImage(sigImg, htX - 75, sigY - 52, 150, 46);
  } else {
    ctx.fillStyle = '#0B3B8C';
    ctx.font = 'italic 17px Georgia, serif';
    ctx.fillText(getLocalizedHeadteacherName(settings), htX, sigY - 12);
  }
  ctx.beginPath();
  ctx.moveTo(htX - 115, sigY);
  ctx.lineTo(htX + 115, sigY);
  ctx.stroke();
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'প্রধান শিক্ষক' : 'Headteacher'}, ${getLocalizedHeadteacherName(settings)}`,
    htX,
    sigY + 26
  );

  return canvas.toDataURL('image/png');
}

/**
 * Renders an Official Money / Fee Receipt as a crisp high-resolution PNG.
 */
export async function renderFeeReceiptToPngDataUrl(params: {
  receipt: FeeReceiptRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
  localizedFeeType: string;
  localizedPaymentMethod: string;
}): Promise<string> {
  const {
    receipt,
    settings,
    schoolLogoUrl,
    language,
    localizedFeeType,
    localizedPaymentMethod,
  } = params;
  const meta = getOfficialPrintableMeta(settings);
  const W = 1100;
  const H = 740;
  const margin = 52;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 5;
  ctx.strokeRect(22, 22, W - 44, H - 44);
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  const [logoImg, sigImg] = await Promise.all([
    loadCanvasImage(resolveSchoolLogoUrl(schoolLogoUrl)),
    loadCanvasImage(settings.headteacherSignature),
  ]);

  // Header
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(margin + 46, 98, 40, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, margin + 6, 58, 80, 80);
    ctx.restore();
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(margin + 46, 98, 40, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 26px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.primaryName, margin + 104, 82);

  ctx.fillStyle = '#4B5563';
  ctx.font = '600 14px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.locationLine, margin + 104, 106);

  ctx.fillStyle = '#111827';
  ctx.font = '600 13px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.codesLine, margin + 104, 128);

  // Right badge
  ctx.fillStyle = '#059669';
  ctx.beginPath();
  ctx.roundRect(W - margin - 230, 56, 230, 38, 8);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = '800 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    language === 'bn' ? 'অফিসিয়াল মানি রসিদ' : 'OFFICIAL MONEY RECEIPT',
    W - margin - 115,
    81
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'রসিদ নং:' : 'Receipt No:'} ${fmtDigits(receipt.receiptNo, language)}`,
    W - margin,
    120
  );
  ctx.fillStyle = '#64748B';
  ctx.font = '600 13px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'তারিখ:' : 'Date:'} ${formatDateDMY(receipt.createdAt, language)}`,
    W - margin,
    142
  );

  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(margin, 162);
  ctx.lineTo(W - margin, 162);
  ctx.stroke();

  // Details Card
  const boxX = margin;
  const boxY = 192;
  const boxW = W - margin * 2;
  const boxH = 310;
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 12);
  ctx.fill();
  ctx.stroke();

  const amountStr = fmtDigits(Number(receipt.amount || 0).toLocaleString(), language);
  const fields: Array<{ label: string; value: string; accent?: boolean }> = [
    {
      label: language === 'bn' ? 'শিক্ষার্থীর নাম' : 'Student Name',
      value: receipt.studentName,
    },
    {
      label: language === 'bn' ? 'শ্রেণি ও রোল' : 'Class & Roll',
      value: `${localizeClassName(receipt.className, language)} · ${language === 'bn' ? 'রোল' : 'Roll'} ${receipt.rollNumber ? fmtDigits(receipt.rollNumber, language) : '—'}`,
    },
    {
      label: language === 'bn' ? 'ফির ধরন ও সময়কাল' : 'Fee Category & Period',
      value: `${localizedFeeType} (${fmtDigits(receipt.month || receipt.session || settings.academicSession, language)})`,
    },
    {
      label: language === 'bn' ? 'পরিশোধিত পরিমাণ' : 'Amount Paid',
      value: `৳${amountStr} (${localizedPaymentMethod})`,
      accent: true,
    },
  ];

  fields.forEach((f, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const fx = boxX + 30 + col * (boxW / 2 - 10);
    const fy = boxY + 46 + row * 104;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748B';
    ctx.font = '600 15px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(f.label, fx, fy);

    ctx.fillStyle = f.accent ? '#047857' : '#0F172A';
    ctx.font = f.accent
      ? '800 28px Inter, "Noto Sans Bengali", sans-serif'
      : '700 21px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(f.value, fx, fy + 36);
  });

  if (receipt.notes) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748B';
    ctx.font = '600 14px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      `${language === 'bn' ? 'মন্তব্য / রেফারেন্স:' : 'Remarks / Reference:'} ${receipt.notes}`,
      boxX + 30,
      boxY + 275
    );
  }

  // Footer
  const sigY = H - 106;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = '600 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'সংগ্রহকারী:' : 'Collected by:'} ${receipt.collectedByName || '—'}`,
    margin,
    sigY + 12
  );

  const htX = W - margin - 140;
  if (sigImg) {
    ctx.drawImage(sigImg, htX - 75, sigY - 56, 150, 48);
  } else {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0B3B8C';
    ctx.font = 'italic 18px Georgia, serif';
    ctx.fillText(getLocalizedHeadteacherName(settings), htX, sigY - 12);
  }
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(htX - 120, sigY);
  ctx.lineTo(htX + 120, sigY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'প্রধান শিক্ষক' : 'Headteacher'}, ${getLocalizedHeadteacherName(settings)}`,
    htX,
    sigY + 26
  );

  return canvas.toDataURL('image/png');
}
