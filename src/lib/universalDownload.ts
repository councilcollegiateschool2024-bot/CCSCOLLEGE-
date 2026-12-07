/**
 * Universal Document, PDF, Image & QR Code Download Utility
 * Engineered for full compatibility across Desktop browsers, Mobile browsers,
 * and Android WebView (where standard blob: URLs silently fail).
 *
 * Strategy:
 * 1. Optional native Android WebView JS bridge (if host app exposes one)
 * 2. Web Share API with File attachment inside Android WebView / iOS WebView when supported
 * 3. Base64 Data URI (<a href="data:...;base64,..." download="...">) on Android/mobile/WebView
 *    so native DownloadListeners receive raw bytes instead of unreachable blob: URLs
 * 4. Standard Blob Object URL on desktop browsers with extended cleanup delay
 */

interface AndroidDownloadBridge {
  downloadBase64?: (base64Data: string, filename: string, mimeType: string) => void;
  saveBase64File?: (base64Data: string, filename: string, mimeType: string) => void;
  downloadFile?: (dataUrl: string, filename: string, mimeType: string) => void;
}

declare global {
  interface Window {
    Android?: AndroidDownloadBridge;
    AndroidInterface?: AndroidDownloadBridge;
  }
}

export function isAndroidWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/; wv\)/i.test(ua)) return true;
  if (/Android/i.test(ua) && /Version\/[\d.]+/i.test(ua) && /Chrome\/[\d.]+/i.test(ua)) {
    return true;
  }
  if (typeof window !== 'undefined' && (window.Android || window.AndroidInterface)) {
    return true;
  }
  return false;
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent || ''
  );
}

export function sanitizeDownloadFilename(raw: string, fallback = 'document'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_');
  return cleaned || fallback;
}

export function inferMimeTypeFromFilename(filename: string, fallback = 'application/octet-stream'): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.csv')) return 'text/csv;charset=utf-8';
  if (lower.endsWith('.txt')) return 'text/plain;charset=utf-8';
  return fallback;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(sub));
  }
  return btoa(binary);
}

export async function blobToBase64DataUrl(blob: Blob, fallbackMime?: string): Promise<string> {
  try {
    const result = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to encode file as base64 data URI'));
      reader.onloadend = () => {
        if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
          resolve(reader.result);
        } else {
          reject(new Error('Unexpected FileReader result'));
        }
      };
      reader.readAsDataURL(blob);
    });
    return result;
  } catch {
    const buffer = await blob.arrayBuffer();
    const mime = blob.type || fallbackMime || 'application/octet-stream';
    return `data:${mime};base64,${uint8ArrayToBase64(new Uint8Array(buffer))}`;
  }
}

export function dataUrlToBlob(dataUrl: string, fallbackMime = 'application/octet-stream'): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) {
    return new Blob([dataUrl], { type: fallbackMime });
  }
  const header = dataUrl.slice(0, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+)/i);
  const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
  const isBase64 = /;base64/i.test(header);

  if (!isBase64) {
    return new Blob([decodeURIComponent(payload)], { type: mime });
  }

  const binary = atob(payload);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function triggerAnchorClick(href: string, filename: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  link.style.position = 'fixed';
  link.style.left = '-9999px';
  link.style.top = '-9999px';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
  }, 2500);
}

function tryNativeAndroidBridge(dataUrl: string, filename: string, mimeType: string): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = window.Android || window.AndroidInterface;
  if (!bridge) return false;
  const base64Only = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  try {
    if (typeof bridge.downloadBase64 === 'function') {
      bridge.downloadBase64(base64Only, filename, mimeType);
      return true;
    }
    if (typeof bridge.saveBase64File === 'function') {
      bridge.saveBase64File(base64Only, filename, mimeType);
      return true;
    }
    if (typeof bridge.downloadFile === 'function') {
      bridge.downloadFile(dataUrl, filename, mimeType);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export interface UniversalDownloadParams {
  blob?: Blob;
  dataUrl?: string;
  filename: string;
  mimeType?: string;
}

export async function downloadUniversalFile({
  blob,
  dataUrl,
  filename,
  mimeType,
}: UniversalDownloadParams): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const safeName = sanitizeDownloadFilename(filename, 'document');
  const resolvedMime =
    mimeType ||
    blob?.type ||
    inferMimeTypeFromFilename(safeName, 'application/octet-stream');

  // If caller passed a remote/relative URL (not data:), fetch it into a Blob first so WebView can save it reliably
  let workingBlob: Blob | undefined = blob;
  let workingDataUrl: string | undefined = dataUrl;

  if (!workingBlob && workingDataUrl && !workingDataUrl.startsWith('data:')) {
    try {
      const resp = await fetch(workingDataUrl);
      if (resp.ok) {
        workingBlob = await resp.blob();
        workingDataUrl = undefined;
      }
    } catch {
      // Fall back to direct anchor click
    }
  }

  if (!workingBlob && workingDataUrl && workingDataUrl.startsWith('data:')) {
    workingBlob = dataUrlToBlob(workingDataUrl, resolvedMime);
  }

  // Always convert Blob into a pure Base64 data: URI (e.g. data:application/pdf;base64,... or data:image/png;base64,...)
  // so Android WebView DownloadListener & native bridges NEVER receive unreachable blob: URLs.
  if (!workingDataUrl && workingBlob) {
    workingDataUrl = await blobToBase64DataUrl(workingBlob, resolvedMime);
  }

  // Normalize data: URI header MIME if needed (e.g. ensure application/pdf is explicit)
  if (workingDataUrl && workingDataUrl.startsWith('data:')) {
    const commaIdx = workingDataUrl.indexOf(',');
    if (commaIdx > 5) {
      const header = workingDataUrl.slice(0, commaIdx);
      if (/data:(?:application\/octet-stream)?;base64/i.test(header) && resolvedMime) {
        workingDataUrl = `data:${resolvedMime};base64,${workingDataUrl.slice(commaIdx + 1)}`;
      }
    }
  }

  // 1. Native Android WebView JS bridge (saves directly to Downloads folder with exact filename)
  if (workingDataUrl && tryNativeAndroidBridge(workingDataUrl, safeName, resolvedMime)) {
    return 'downloaded';
  }

  // 2. Pure Base64 Data URI <a href="data:...;base64,..." download={safeName}> trigger
  //    Triggers Android WebView DownloadListener directly and works reliably across mobile & desktop browsers.
  if (workingDataUrl && workingDataUrl.startsWith('data:')) {
    triggerAnchorClick(workingDataUrl, safeName);
    return 'downloaded';
  }

  if (workingDataUrl) {
    triggerAnchorClick(workingDataUrl, safeName);
    return 'downloaded';
  }

  throw new Error('No file data available to download');
}

export function canShareUniversalFiles(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined'
  );
}

/**
 * Secondary "Share / Open PDF" action using Web Share API ({ files: [File] })
 * with graceful fallback to Base64 data URI download if the device doesn't support file sharing.
 */
export async function shareUniversalFile({
  blob,
  dataUrl,
  filename,
  mimeType,
}: UniversalDownloadParams): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const safeName = sanitizeDownloadFilename(filename, 'document');
  const resolvedMime =
    mimeType ||
    blob?.type ||
    inferMimeTypeFromFilename(safeName, 'application/pdf');

  let workingBlob: Blob | undefined = blob;
  if (!workingBlob && dataUrl) {
    if (dataUrl.startsWith('data:')) {
      workingBlob = dataUrlToBlob(dataUrl, resolvedMime);
    } else {
      try {
        const resp = await fetch(dataUrl);
        if (resp.ok) workingBlob = await resp.blob();
      } catch {
        // ignore
      }
    }
  }

  if (
    workingBlob &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined'
  ) {
    try {
      const shareFile = new File([workingBlob], safeName, { type: resolvedMime });
      if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [shareFile] })) {
        await navigator.share({
          files: [shareFile],
          title: safeName,
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to direct Base64 download if native share sheet rejects
    }
  }

  return downloadUniversalFile({ blob: workingBlob, dataUrl, filename: safeName, mimeType: resolvedMime });
}

export function downloadUniversalDataUrl(
  dataUrl: string,
  filename: string,
  mimeType?: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  return downloadUniversalFile({ dataUrl, filename, mimeType });
}

export function downloadUniversalBlob(
  blob: Blob,
  filename: string,
  mimeType?: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  return downloadUniversalFile({ blob, filename, mimeType: mimeType || blob.type });
}

/**
 * Wraps a JPEG data URL into a valid single-page A4 (Portrait or Landscape) PDF 1.4 Blob
 * with zero external libraries.
 */
export function buildSinglePageA4PdfBlobFromJpeg(
  jpegDataUrl: string,
  pixelWidth: number,
  pixelHeight: number,
  orientation: 'portrait' | 'landscape' = 'portrait'
): Blob {
  const base64 = jpegDataUrl.split(',')[1] || '';
  const binaryStr = atob(base64);
  const imgBytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    imgBytes[i] = binaryStr.charCodeAt(i);
  }

  const encoder = new TextEncoder();
  const pageW = orientation === 'landscape' ? 841.89 : 595.28;
  const pageH = orientation === 'landscape' ? 595.28 : 841.89;

  const chunks: Uint8Array[] = [];
  let offset = 0;
  const pushStr = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    offset += b.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const offsets: number[] = [0];

  offsets.push(offset);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(offset);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(offset);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  offsets.push(offset);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`
  );
  pushBytes(imgBytes);
  pushStr('\nendstream\nendobj\n');

  const contentStream = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(offset);
  pushStr(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  const xrefOffset = offset;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return new Blob([out], { type: 'application/pdf' });
}

/**
 * Composites any PNG/JPEG data URL neatly onto a crisp white A4 canvas
 * and returns a standards-compliant single-page PDF Blob.
 */
export async function renderImageDataUrlToA4PdfBlob(
  imageDataUrl: string,
  orientation: 'portrait' | 'landscape' = 'portrait'
): Promise<Blob> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unable to load rendered document image'));
    el.src = imageDataUrl;
  });

  const a4W = orientation === 'landscape' ? 1754 : 1240;
  const a4H = orientation === 'landscape' ? 1240 : 1754;
  const margin = 36;

  const canvas = document.createElement('canvas');
  canvas.width = a4W;
  canvas.height = a4H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, a4W, a4H);

  const availW = a4W - margin * 2;
  const availH = a4H - margin * 2;
  const ratio = Math.min(availW / img.width, availH / img.height);
  const drawW = Math.round(img.width * ratio);
  const drawH = Math.round(img.height * ratio);
  const offsetX = Math.round((a4W - drawW) / 2);
  const offsetY = Math.round((a4H - drawH) / 2);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.95);
  return buildSinglePageA4PdfBlobFromJpeg(jpegDataUrl, a4W, a4H, orientation);
}

/**
 * Composites any PNG/JPEG data URL onto a crisp white A4 canvas and returns
 * a pure Base64 `data:application/pdf;base64,...` URI (Android WebView safe).
 */
export async function renderImageDataUrlToA4PdfDataUrl(
  imageDataUrl: string,
  orientation: 'portrait' | 'landscape' = 'portrait'
): Promise<string> {
  const pdfBlob = await renderImageDataUrlToA4PdfBlob(imageDataUrl, orientation);
  return blobToBase64DataUrl(pdfBlob, 'application/pdf');
}
