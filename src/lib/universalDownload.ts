/**
 * Universal Document, PDF, Image & QR Code Download Utility
 * Engineered for full compatibility across Desktop browsers, Mobile browsers,
 * Android Capacitor APKs (com.ccscollege.app), and Android WebView.
 *
 * Strategy:
 * 1. Capacitor Native Platform (Android/iOS APK): Filesystem.writeFile(Directory.Cache) + Share.share
 * 2. Optional native Android WebView JS bridge (if host app exposes one)
 * 3. Web browsers: pdf.save(filename) for jsPDF or Blob ObjectURL <a download> (never truncates large PDFs)
 * 4. Legacy Android WebView fallback: Base64 Data URI <a href="data:...;base64,..." download="...">
 */

import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export const DOWNLOAD_TOAST_EVENT = 'ccs:download-toast';

function emitDownloadToast(message: string): void {
  if (typeof window === 'undefined' || !message) return;
  try {
    window.dispatchEvent(new CustomEvent(DOWNLOAD_TOAST_EVENT, { detail: { message } }));
  } catch {
    // Ignore in restricted runtimes
  }
}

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
  if (typeof document !== 'undefined' && /^android-app:\/\//i.test(document.referrer || '')) {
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

export interface PdfPrintPreviewPayload {
  title: string;
  filename: string;
  orientation: 'portrait' | 'landscape';
  pageImages: string[];
  pdfBlob?: Blob;
  externalPrintUrl?: string;
  directPdfUrl?: string;
}

type PdfPrintPreviewListener = (payload: PdfPrintPreviewPayload) => void;
const pdfPrintPreviewListeners = new Set<PdfPrintPreviewListener>();

export function subscribePdfPrintPreview(listener: PdfPrintPreviewListener): () => void {
  pdfPrintPreviewListeners.add(listener);
  return () => {
    pdfPrintPreviewListeners.delete(listener);
  };
}

export function openPdfPrintPreview(payload: PdfPrintPreviewPayload): boolean {
  if (pdfPrintPreviewListeners.size === 0) return false;
  pdfPrintPreviewListeners.forEach((listener) => {
    try {
      listener(payload);
    } catch {
      // Ignore individual listener errors
    }
  });
  return true;
}

export function hasNativeCapacitorFilePlugins(): boolean {
  if (!isCapacitorNative()) return false;
  try {
    const winCap =
      typeof window !== 'undefined'
        ? (
            window as unknown as {
              Capacitor?: { isPluginAvailable?: (name: string) => boolean };
            }
          ).Capacitor
        : undefined;
    const isAvail = (name: string) => {
      if (winCap && typeof winCap.isPluginAvailable === 'function') {
        return Boolean(winCap.isPluginAvailable(name));
      }
      return Boolean(Capacitor.isPluginAvailable(name));
    };
    return isAvail('Filesystem') && isAvail('Share');
  } catch {
    return false;
  }
}

async function tryCapacitorNativeSaveAndShare(
  dataUrl: string,
  filename: string,
  dialogTitle = 'Open or Save File'
): Promise<'shared' | 'downloaded' | 'cancelled' | null> {
  if (!isCapacitorNative()) return null;

  try {
    const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    if (!base64Data) return null;

    const safePath = sanitizeDownloadFilename(filename, 'document.pdf');
    let savedUri = '';

    // Write directly to Capacitor Filesystem (Directory.Documents first so it persists, falling back to Directory.Cache)
    try {
      const savedFile = await Filesystem.writeFile({
        path: safePath,
        data: base64Data,
        directory: Directory.Documents,
        recursive: true,
      });
      savedUri = savedFile.uri;
    } catch {
      const savedFile = await Filesystem.writeFile({
        path: safePath,
        data: base64Data,
        directory: Directory.Cache,
        recursive: true,
      });
      savedUri = savedFile.uri;
    }

    if (!savedUri) return null;

    // Immediately open native Android Share / Open-With / Save to Downloads sheet
    try {
      await Share.share({
        title: safePath,
        url: savedUri,
        files: [savedUri],
        dialogTitle,
      });
      return 'shared';
    } catch (shareErr) {
      const msg = shareErr instanceof Error ? shareErr.message : '';
      if (/cancel|dismiss/i.test(msg)) {
        return 'cancelled';
      }
      try {
        await Share.share({
          title: safePath,
          url: savedUri,
          dialogTitle,
        });
        return 'shared';
      } catch (retryErr) {
        const retryMsg = retryErr instanceof Error ? retryErr.message : '';
        if (/cancel|dismiss/i.test(retryMsg)) {
          return 'cancelled';
        }
        // File was already written to device Documents/Cache successfully even if Share plugin was unavailable
        return hasNativeCapacitorFilePlugins() ? 'downloaded' : null;
      }
    }
  } catch {
    // Gracefully fall back to WebView download + Document Ready preview; NEVER crash on missing plugins
    return null;
  }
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

  // If caller passed a remote/relative URL (not data:), fetch it into a Blob first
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

  // Ensure workingBlob has the explicit MIME type
  if (workingBlob && resolvedMime && workingBlob.type !== resolvedMime) {
    workingBlob = new Blob([workingBlob], { type: resolvedMime });
  }

  // Only convert to Base64 data URL when needed (Capacitor native, Android WebView, or no blob)
  const needsBase64 =
    isCapacitorNative() || isAndroidWebView() || !workingBlob;

  if (needsBase64 && !workingDataUrl && workingBlob) {
    workingDataUrl = await blobToBase64DataUrl(workingBlob, resolvedMime);
  }

  if (workingDataUrl && workingDataUrl.startsWith('data:')) {
    const commaIdx = workingDataUrl.indexOf(',');
    if (commaIdx > 5) {
      const header = workingDataUrl.slice(0, commaIdx);
      if (/data:(?:application\/octet-stream)?;base64/i.test(header) && resolvedMime) {
        workingDataUrl = `data:${resolvedMime};base64,${workingDataUrl.slice(commaIdx + 1)}`;
      }
    }
  }

  // 1. Capacitor Native Platform (Android/iOS APK): Filesystem.writeFile + Share.share()
  if (isCapacitorNative() && workingDataUrl) {
    const capacitorOutcome = await tryCapacitorNativeSaveAndShare(
      workingDataUrl,
      safeName,
      safeName.toLowerCase().endsWith('.pdf') ? 'Open or Save PDF' : 'Open or Save File'
    );
    if (capacitorOutcome) {
      return capacitorOutcome;
    }
  }

  // 2. Native Android WebView JS bridge (saves directly to Downloads folder with exact filename)
  if (workingDataUrl && tryNativeAndroidBridge(workingDataUrl, safeName, resolvedMime)) {
    return 'downloaded';
  }

  // 3. Standard Web browsers (Desktop & Mobile Chrome/Safari/Firefox): use Blob ObjectURL so large files never fail silently
  if (workingBlob && !isAndroidWebView() && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    emitDownloadToast(`Downloading ${safeName}...`);
    const objectUrl = URL.createObjectURL(workingBlob);
    triggerAnchorClick(objectUrl, safeName);
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore cleanup errors
      }
    }, 60000);
    return 'downloaded';
  }

  // 4. Android WebView / fallback Base64 Data URI download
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

  if (hasNativeCapacitorFilePlugins()) {
    const resolvedDataUrl =
      dataUrl && dataUrl.startsWith('data:')
        ? dataUrl
        : workingBlob
          ? await blobToBase64DataUrl(workingBlob, resolvedMime)
          : '';
    if (resolvedDataUrl) {
      const capRes = await tryCapacitorNativeSaveAndShare(
        resolvedDataUrl,
        safeName,
        safeName.toLowerCase().endsWith('.pdf') ? 'Open or Save PDF' : 'Open or Save File'
      );
      if (capRes) return capRes;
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

  // High-DPI 300 DPI A4 canvas (2480x3508 portrait / 3508x2480 landscape) for razor-sharp print clarity
  const a4W = orientation === 'landscape' ? 3508 : 2480;
  const a4H = orientation === 'landscape' ? 2480 : 3508;
  const margin = 56;

  const canvas = document.createElement('canvas');
  canvas.width = a4W;
  canvas.height = a4H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, a4W, a4H);

  const availW = a4W - margin * 2;
  const availH = a4H - margin * 2;
  const ratio = Math.min(availW / Math.max(1, img.width), availH / Math.max(1, img.height));
  const drawW = Math.round(img.width * ratio);
  const drawH = Math.round(img.height * ratio);
  const offsetX = Math.round((a4W - drawW) / 2);
  const offsetY = Math.round((a4H - drawH) / 2);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

  try {
    const pdf = new jsPDF(orientation === 'landscape' ? 'l' : 'p', 'mm', 'a4');
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const encoded = encodeCrispPdfCanvasImage(canvas);
    pdf.addImage(encoded.dataUrl, encoded.format, 0, 0, pageW, pageH);
    return pdf.output('blob');
  } catch {
    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.98);
    return buildSinglePageA4PdfBlobFromJpeg(jpegDataUrl, a4W, a4H, orientation);
  }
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

export const FALLBACK_SCHOOL_LOGO_SVG_DATA_URL =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160">
      <defs>
        <linearGradient id="crestBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0B3B8C"/>
          <stop offset="100%" stop-color="#1E40AF"/>
        </linearGradient>
      </defs>
      <circle cx="80" cy="80" r="76" fill="url(#crestBg)" stroke="#D4A017" stroke-width="6"/>
      <circle cx="80" cy="80" r="65" fill="none" stroke="#FDE68A" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M80 30 L118 46 L118 82 C118 106 99 124 80 132 C61 124 42 106 42 82 L42 46 Z" fill="#FFFFFF" stroke="#D4A017" stroke-width="3"/>
      <text x="80" y="76" text-anchor="middle" font-family="Georgia, serif" font-size="22" font-weight="bold" fill="#0B3B8C">CCS&amp;C</text>
      <line x1="54" y1="86" x2="106" y2="86" stroke="#D4A017" stroke-width="2"/>
      <text x="80" y="102" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="bold" fill="#1E3A8A">ESTD 2024</text>
      <text x="80" y="116" text-anchor="middle" font-family="Arial, sans-serif" font-size="8.5" font-weight="bold" fill="#475569">491957</text>
    </svg>`
  );

export function isCapacitorNative(): boolean {
  try {
    const winCap =
      typeof window !== 'undefined'
        ? (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
        : undefined;
    if (winCap && typeof winCap.isNativePlatform === 'function') {
      return Boolean(winCap.isNativePlatform());
    }
    return Boolean(Capacitor.isNativePlatform());
  } catch {
    return false;
  }
}

const UNSUPPORTED_CSS_COLOR_RE = /(oklch|oklab|lab|lch|color-mix)\(/i;

let cachedColorProbeCtx: CanvasRenderingContext2D | null | undefined;

function getColorProbeContext(): CanvasRenderingContext2D | null {
  if (cachedColorProbeCtx !== undefined) return cachedColorProbeCtx;
  if (typeof document === 'undefined') {
    cachedColorProbeCtx = null;
    return null;
  }
  try {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    cachedColorProbeCtx = c.getContext('2d', { willReadFrequently: true });
  } catch {
    cachedColorProbeCtx = null;
  }
  return cachedColorProbeCtx;
}

const cssColorCache = new Map<string, string>();

function convertUnsupportedCssColorToRgba(rawColor: string, fallback = '#0f172a'): string {
  const key = rawColor.trim();
  if (!key) return fallback;
  const cached = cssColorCache.get(key);
  if (cached) return cached;

  const ctx = getColorProbeContext();
  if (!ctx) return fallback;
  try {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000000';
    ctx.fillStyle = key;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    const r = data[0];
    const g = data[1];
    const b = data[2];
    const a = data[3];
    const resolved =
      a >= 255
        ? `rgb(${r}, ${g}, ${b})`
        : a <= 0
          ? 'rgba(0, 0, 0, 0)'
          : `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
    if (cssColorCache.size < 2000) {
      cssColorCache.set(key, resolved);
    }
    return resolved;
  } catch {
    return fallback;
  }
}

export async function waitForDomPaint(delayMs = 600): Promise<void> {
  if (typeof window === 'undefined') return;
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => undefined);
  }
  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.setTimeout(resolve, Math.max(0, delayMs));
      });
    });
  });
}

function scrubUnsupportedColorFunctionsInCssText(cssText: string): string {
  let out = cssText;
  let guard = 0;
  while (UNSUPPORTED_CSS_COLOR_RE.test(out) && guard < 4000) {
    guard += 1;
    const match = /(?:oklch|oklab|color-mix|lch|lab)\(/i.exec(out);
    if (!match || match.index === undefined) break;
    const start = match.index;
    let depth = 0;
    let end = start + match[0].length - 1;
    for (let i = end; i < out.length; i += 1) {
      if (out[i] === '(') depth += 1;
      else if (out[i] === ')') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    const fnExpr = out.slice(start, end + 1);
    const replacement = convertUnsupportedCssColorToRgba(fnExpr, '#0f172a');
    out = `${out.slice(0, start)}${replacement}${out.slice(end + 1)}`;
  }
  return out;
}

export function sanitizeClonedDocumentStylesForHtml2Canvas(clonedDoc: Document): void {
  // 1. Scrub inline <style> blocks
  const styleNodes = Array.from(clonedDoc.querySelectorAll('style'));
  for (const styleEl of styleNodes) {
    const raw = styleEl.textContent || '';
    if (UNSUPPORTED_CSS_COLOR_RE.test(raw)) {
      styleEl.textContent = scrubUnsupportedColorFunctionsInCssText(raw);
    }
  }

  // 2. Scrub external <link rel="stylesheet"> (critical for Vite production builds using Tailwind v4 oklch colors!)
  const linkNodes = Array.from(
    clonedDoc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
  );
  if (linkNodes.length > 0 && typeof document !== 'undefined') {
    const liveSheets = Array.from(document.styleSheets || []);
    for (const linkEl of linkNodes) {
      const href = linkEl.href || linkEl.getAttribute('href') || '';
      if (!href) continue;
      const matchedSheet = liveSheets.find((s) => s.href === href || (s.href && href.endsWith(s.href)));
      if (!matchedSheet) continue;
      try {
        const rules = Array.from(matchedSheet.cssRules || []);
        const rawCss = rules.map((r) => r.cssText).join('\n');
        if (UNSUPPORTED_CSS_COLOR_RE.test(rawCss)) {
          const scrubbed = scrubUnsupportedColorFunctionsInCssText(rawCss);
          const replacementStyle = clonedDoc.createElement('style');
          replacementStyle.setAttribute('data-html2canvas-scrubbed-sheet', 'true');
          replacementStyle.textContent = scrubbed;
          linkEl.parentNode?.insertBefore(replacementStyle, linkEl);
          linkEl.parentNode?.removeChild(linkEl);
        }
      } catch {
        // Cross-origin stylesheet (e.g. Google Fonts) — safe to keep as-is
      }
    }
  }
}

export function sanitizeUnsupportedCssColorsForHtml2Canvas(
  clonedDoc: Document,
  root: HTMLElement
): void {
  const view = clonedDoc.defaultView;
  if (!view) return;
  const colorProps = [
    'color',
    'backgroundColor',
    'borderColor',
    'borderTopColor',
    'borderRightColor',
    'borderBottomColor',
    'borderLeftColor',
    'outlineColor',
    'textDecorationColor',
    'caretColor',
  ] as const;
  const nodes: HTMLElement[] = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];
  for (const node of nodes) {
    const computed = view.getComputedStyle(node);
    for (const prop of colorProps) {
      const val = computed[prop];
      if (typeof val === 'string' && UNSUPPORTED_CSS_COLOR_RE.test(val)) {
        const fallback =
          prop === 'backgroundColor' ? '#ffffff' : prop === 'color' ? '#050505' : '#cbd5e1';
        node.style[prop] = convertUnsupportedCssColorToRgba(val, fallback);
      }
    }
    const shadow = computed.boxShadow;
    if (typeof shadow === 'string' && UNSUPPORTED_CSS_COLOR_RE.test(shadow)) {
      node.style.boxShadow = 'none';
    }
    const bgImg = computed.backgroundImage;
    if (typeof bgImg === 'string' && UNSUPPORTED_CSS_COLOR_RE.test(bgImg)) {
      node.style.backgroundImage = 'none';
    }
    const fill = computed.fill;
    if (typeof fill === 'string' && UNSUPPORTED_CSS_COLOR_RE.test(fill)) {
      node.style.fill = convertUnsupportedCssColorToRgba(fill, '#0f172a');
    }
    const stroke = computed.stroke;
    if (typeof stroke === 'string' && UNSUPPORTED_CSS_COLOR_RE.test(stroke)) {
      node.style.stroke = convertUnsupportedCssColorToRgba(stroke, '#0f172a');
    }
  }
}

function waitForImageLoad(img: HTMLImageElement, timeoutMs = 3500): Promise<boolean> {
  if (img.complete) {
    return Promise.resolve(img.naturalWidth > 0);
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(img.complete && img.naturalWidth > 0), timeoutMs);
    img.addEventListener('load', () => finish(img.naturalWidth > 0), { once: true });
    img.addEventListener('error', () => finish(false), { once: true });
  });
}

async function fetchImageUrlAsDataUrl(src: string, timeoutMs = 4000): Promise<string | null> {
  if (!src) return null;
  if (src.startsWith('data:image/')) return src;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const isAbsoluteExternal = /^https?:\/\//i.test(src) && typeof window !== 'undefined' && !src.startsWith(window.location.origin);
    const resp = await fetch(src, {
      mode: isAbsoluteExternal ? 'cors' : 'same-origin',
      credentials: isAbsoluteExternal ? 'omit' : 'same-origin',
      signal: controller?.signal,
    });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    if (!blob || blob.size === 0) return null;
    if (blob.type && !blob.type.startsWith('image/') && !blob.type.includes('svg')) {
      return null;
    }
    const dataUrl = await blobToBase64DataUrl(blob, blob.type || 'image/png');
    return dataUrl.startsWith('data:image/') ? dataUrl : null;
  } catch {
    return null;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

function tryConvertLoadedImgToDataUrl(img: HTMLImageElement): string | null {
  if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) return null;
  try {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return c.toDataURL('image/png');
  } catch {
    // Tainted cross-origin canvas — cannot safely pass to html2canvas with allowTaint: false
    return null;
  }
}

function isLikelySchoolLogoImg(img: HTMLImageElement, src: string): boolean {
  if (img.getAttribute('data-pdf-logo') === 'true') return true;
  const hint = `${img.alt || ''} ${img.className || ''} ${src}`.toLowerCase();
  return /logo|crest|emblem|council collegiate/.test(hint);
}

/**
 * Sanitizes every <img> inside a PDF capture container BEFORE calling html2canvas:
 * 1. Converts valid external/relative images to inline Base64 data URLs with crossOrigin="anonymous".
 * 2. Verifies every loaded image is untainted (safe for allowTaint: false).
 * 3. Replaces any broken/unloaded school logo with FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
 *    and cleanly hides any other broken/tainted image so html2canvas NEVER crashes.
 */
export async function sanitizeImagesForPDF(container: HTMLElement): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => undefined);
  }

  const imgs = Array.from(container.querySelectorAll<HTMLImageElement>('img'));

  await Promise.all(
    imgs.map(async (img) => {
      const rawSrc = (img.getAttribute('src') || '').trim();
      const isLogo = isLikelySchoolLogoImg(img, rawSrc);

      const applyFallbackOrHide = async () => {
        if (isLogo) {
          img.removeAttribute('crossorigin');
          img.setAttribute('src', FALLBACK_SCHOOL_LOGO_SVG_DATA_URL);
          await waitForImageLoad(img, 1500);
          return;
        }
        img.removeAttribute('src');
        img.style.display = 'none';
      };

      if (!rawSrc) {
        await applyFallbackOrHide();
        return;
      }

      // Already an inline data:image URL — verify it actually decodes
      if (rawSrc.startsWith('data:')) {
        const ok = await waitForImageLoad(img, 2000);
        if (!ok) {
          await applyFallbackOrHide();
        }
        return;
      }

      // 1. Try fetching & converting to inline Base64 data URL (immune to CORS & relative path issues)
      const fetchedDataUrl = await fetchImageUrlAsDataUrl(rawSrc, 4000);
      if (fetchedDataUrl) {
        img.crossOrigin = 'anonymous';
        img.setAttribute('src', fetchedDataUrl);
        const ok = await waitForImageLoad(img, 2000);
        if (ok) return;
      }

      // 2. Fallback: try loading directly with crossOrigin="anonymous" and verify untainted canvas readback
      try {
        img.crossOrigin = 'anonymous';
      } catch {
        // Ignore read-only property
      }
      const loaded = await waitForImageLoad(img, 2500);
      if (loaded) {
        const safeDataUrl = tryConvertLoadedImgToDataUrl(img);
        if (safeDataUrl) {
          img.setAttribute('src', safeDataUrl);
          await waitForImageLoad(img, 1500);
          return;
        }
      }

      // 3. Broken or CORS-tainted image — replace logo with crisp SVG crest or hide cleanly
      await applyFallbackOrHide();
    })
  );
}

/**
 * Safe image loader for Canvas 2D document generators (Certificates, Admission Form, Exam Routine, MarkSheet).
 * Never rejects and never returns a CORS-tainted image. Falls back to `fallbackDataUrl` if provided.
 */
export async function loadSafeCanvasImage(
  src?: string | null,
  fallbackDataUrl?: string
): Promise<HTMLImageElement | null> {
  const tryLoad = async (candidate?: string | null): Promise<HTMLImageElement | null> => {
    const clean = String(candidate || '').trim();
    if (!clean) return null;

    // Prefer inlining non-data URLs via fetch so canvas is guaranteed untainted
    let resolvedSrc = clean;
    if (!clean.startsWith('data:')) {
      const inlined = await fetchImageUrlAsDataUrl(clean, 3500);
      if (inlined) {
        resolvedSrc = inlined;
      }
    }

    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      if (!resolvedSrc.startsWith('data:')) {
        el.crossOrigin = 'anonymous';
      }
      const timer = window.setTimeout(() => resolve(null), 3500);
      el.onload = () => {
        window.clearTimeout(timer);
        resolve(el.naturalWidth > 0 ? el : null);
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      el.src = resolvedSrc;
    });

    if (!img) return null;
    if (resolvedSrc.startsWith('data:')) return img;
    // Verify image won't taint the target canvas
    return tryConvertLoadedImgToDataUrl(img) ? img : null;
  };

  const primary = await tryLoad(src);
  if (primary) return primary;
  if (fallbackDataUrl) {
    return tryLoad(fallbackDataUrl);
  }
  return null;
}

export interface DownloadPDFOptions {
  orientation?: 'portrait' | 'landscape';
  marginMm?: number;
  scale?: number;
  minCaptureWidth?: number;
  containerPaddingPx?: number;
  multiPage?: boolean;
  dialogTitle?: string;
  externalPrintUrl?: string;
  directDownloadOnly?: boolean;
  settleMs?: number;
  onPageProgress?: (currentPage: number, totalPages: number) => void;
}

export type DownloadPDFSource =
  | jsPDF
  | HTMLElement
  | string
  | { imageDataUrl: string; orientation?: 'portrait' | 'landscape'; marginMm?: number }
  | { elements: HTMLElement[]; orientation?: 'portrait' | 'landscape'; marginMm?: number };

function isJsPdfDoc(val: unknown): val is jsPDF {
  return (
    typeof val === 'object' &&
    val !== null &&
    typeof (val as jsPDF).save === 'function' &&
    typeof (val as jsPDF).output === 'function'
  );
}

const MAX_LOSSLESS_PNG_CHARS_PER_PAGE = 7_500_000;

/**
 * Returns a crisp high-DPI html2canvas render scale (strictly minimum 3, capped at 3.5–4
 * so printed A4 text and thin table borders are razor-sharp without causing WebView OOM).
 */
export function getHighDpiPdfScale(requestedScale?: number): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 2 : 2;
  const baseline = Math.max(3, Math.min(3.5, Math.ceil(dpr)));
  if (typeof requestedScale === 'number' && Number.isFinite(requestedScale)) {
    return Math.max(3, Math.min(4, requestedScale));
  }
  return baseline;
}

/**
 * Encodes a captured PDF page canvas as lossless PNG (`image/png`) for razor-sharp text & borders,
 * automatically falling back to JPEG quality `0.98` only if the PNG exceeds safe memory limits.
 */
export function encodeCrispPdfCanvasImage(
  canvas: HTMLCanvasElement,
  options?: { maxPngChars?: number }
): { dataUrl: string; format: 'PNG' | 'JPEG' } {
  const maxPngChars = options?.maxPngChars ?? MAX_LOSSLESS_PNG_CHARS_PER_PAGE;
  try {
    const pngDataUrl = canvas.toDataURL('image/png');
    if (pngDataUrl && pngDataUrl.length <= maxPngChars) {
      return { dataUrl: pngDataUrl, format: 'PNG' };
    }
  } catch {
    // Fall through to 0.98 JPEG fallback
  }
  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.98),
    format: 'JPEG',
  };
}

function parseRgbChannels(raw?: string | null): [number, number, number, number] | null {
  if (!raw) return null;
  const match = raw.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!match) return null;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  const a = match[4] !== undefined ? Number(match[4]) : 1;
  if (![r, g, b, a].every(Number.isFinite)) return null;
  return [r, g, b, a];
}

/**
 * Sharpens text contrast, font weights, table gridlines, and logo watermark opacity inside
 * an html2canvas cloned document so no printed PDF ever has faded gray text or disappearing borders.
 */
export function enhanceCrispPrintContrastForHtml2Canvas(
  clonedDoc: Document,
  root: HTMLElement
): void {
  const view = clonedDoc.defaultView;
  if (!view) return;

  const nodes: HTMLElement[] = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];
  for (const node of nodes) {
    // 1. Keep centered school logo watermarks very subtle (0.07) so printed text stays dark & crisp
    if (node.getAttribute('data-pdf-watermark') === 'true') {
      node.style.opacity = '0.07';
      continue;
    }

    const computed = view.getComputedStyle(node);
    const tag = node.tagName;

    // 2. Replace faded neutral gray/slate text with pure #000000 while preserving white-on-dark banners & colored badges
    const textRgba = parseRgbChannels(computed.color);
    if (textRgba) {
      const [r, g, b, a] = textRgba;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const chroma = maxC - minC;
      // Neutral dark/medium/light gray text (not near-white text on dark headers and not vivid red/green/navy)
      if (a >= 0.45 && maxC <= 190 && chroma <= 42) {
        node.style.color = '#000000';
      }
    }

    // 3. Upgrade thin/regular body & table text to SemiBold (600) and headers/headings to Bold (700+)
    const parsedWeight = parseInt(computed.fontWeight || '400', 10);
    if (Number.isFinite(parsedWeight)) {
      if (tag === 'TH' || tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'STRONG' || tag === 'B') {
        if (parsedWeight < 700) {
          node.style.fontWeight = '700';
        }
      } else if (parsedWeight < 600 && (tag === 'TD' || tag === 'P' || tag === 'SPAN' || tag === 'DIV' || tag === 'LI')) {
        node.style.fontWeight = '600';
      }
    }

    // 4. Sharpen faint gray borders on tables and table cells to crisp solid #000000
    if (tag === 'TABLE' || tag === 'TH' || tag === 'TD') {
      const inBorderlessInfoTable = Boolean(node.closest('.marksheet-info-table'));
      if (!inBorderlessInfoTable) {
        const sides = [
          ['borderTopWidth', 'borderTopStyle', 'borderTopColor'],
          ['borderRightWidth', 'borderRightStyle', 'borderRightColor'],
          ['borderBottomWidth', 'borderBottomStyle', 'borderBottomColor'],
          ['borderLeftWidth', 'borderLeftStyle', 'borderLeftColor'],
        ] as const;
        for (const [wProp, sProp, cProp] of sides) {
          const widthPx = parseFloat(computed[wProp] || '0');
          const styleVal = computed[sProp];
          if (widthPx > 0 && styleVal && styleVal !== 'none') {
            const bRgba = parseRgbChannels(computed[cProp]);
            if (bRgba) {
              const [r, g, b, a] = bRgba;
              const chroma = Math.max(r, g, b) - Math.min(r, g, b);
              if (a >= 0.25 && chroma <= 45) {
                node.style[cProp] = '#000000';
              }
            }
          }
        }
      }
    }
  }
}

/**
 * Injects a targeted <style> reset into html2canvas's cloned document to counteract
 * Tailwind v4 Preflight's baseline text shift and enforce razor-sharp print typography.
 */
export function injectPdfExportBaselineFix(clonedDoc: Document): void {
  if (clonedDoc.querySelector('style[data-pdf-export-baseline-fix="true"]')) {
    return;
  }
  const fixStyle = clonedDoc.createElement('style');
  fixStyle.setAttribute('data-pdf-export-baseline-fix', 'true');
  fixStyle.textContent = `
    .pdf-crisp-print-root,
    .pdf-crisp-print-root * {
      -webkit-font-smoothing: antialiased !important;
      -moz-osx-font-smoothing: grayscale !important;
      text-rendering: geometricPrecision !important;
    }
    .pdf-crisp-print-root [data-pdf-watermark="true"] {
      opacity: 0.07 !important;
    }
    .pdf-export-root * {
      box-sizing: border-box !important;
    }
    .pdf-export-root img,
    .pdf-export-root svg {
      display: inline-block !important;
      vertical-align: middle !important;
    }
    .pdf-export-root table {
      border-collapse: collapse !important;
      border-spacing: 0 !important;
    }
    .pdf-export-root thead,
    .pdf-export-root tbody,
    .pdf-export-root tfoot,
    .pdf-export-root tr {
      overflow: visible !important;
      max-height: none !important;
      margin: 0 !important;
    }
    .pdf-export-root th,
    .pdf-export-root td {
      vertical-align: middle !important;
      text-align: center !important;
      line-height: 1.15 !important;
      padding-top: 2px !important;
      padding-bottom: 6px !important;
      border: 1px solid #000000 !important;
      overflow: visible !important;
      max-height: none !important;
    }
    .pdf-export-root.tabulation-print-page thead th,
    .pdf-export-root.tabulation-print-page tbody td {
      vertical-align: middle !important;
      text-align: center !important;
      line-height: 1.15 !important;
      padding-top: 3px !important;
      padding-bottom: 6px !important;
      border: 1px solid #000000 !important;
    }
    .pdf-export-root.tabulation-print-page tbody tr {
      height: 24px !important;
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
    .pdf-export-root [data-pdf-watermark="true"] {
      display: block !important;
      position: absolute !important;
      pointer-events: none !important;
      opacity: 0.07 !important;
      z-index: 0 !important;
    }
    .pdf-export-root .marksheet-table,
    .pdf-export-root .marksheet-table tbody,
    .pdf-export-root .marksheet-table tbody tr,
    .pdf-export-root .marksheet-table tbody td,
    .pdf-export-root .money-receipt-table,
    .pdf-export-root .money-receipt-table tbody,
    .pdf-export-root .money-receipt-table tbody tr,
    .pdf-export-root .money-receipt-table tbody td {
      background-color: transparent !important;
    }
    .pdf-export-root .marksheet-table thead th {
      display: table-cell !important;
      vertical-align: middle !important;
      line-height: 1.1 !important;
      padding-top: 2px !important;
      padding-bottom: 9px !important;
      border: 1px solid #000000 !important;
    }
    .pdf-export-root .marksheet-table tbody td,
    .pdf-export-root .marksheet-table tfoot td {
      display: table-cell !important;
      vertical-align: middle !important;
      line-height: 1.12 !important;
      padding-top: 2px !important;
      padding-bottom: 8px !important;
      border: 1px solid #000000 !important;
    }
    .pdf-export-root .marksheet-grade-table th,
    .pdf-export-root .marksheet-grade-table td {
      display: table-cell !important;
      vertical-align: middle !important;
      padding-top: 1px !important;
      padding-bottom: 5px !important;
      line-height: 1.1 !important;
      border: 1px solid #000000 !important;
    }
    .pdf-export-root .marksheet-info-table {
      border-collapse: collapse !important;
      border: none !important;
    }
    .pdf-export-root .marksheet-info-table td {
      border: none !important;
      text-align: left !important;
      vertical-align: middle !important;
      line-height: 1.18 !important;
      padding-top: 1px !important;
      padding-bottom: 4px !important;
      padding-left: 0 !important;
      padding-right: 0 !important;
    }
    .pdf-export-root .marksheet-info-table td.marksheet-info-colon {
      text-align: center !important;
      width: 12px !important;
    }
    .pdf-export-root th.student-name-cell,
    .pdf-export-root td.student-name-cell,
    .pdf-export-root.tabulation-print-page thead th.student-name-cell,
    .pdf-export-root.tabulation-print-page tbody td.student-name-cell {
      text-align: left !important;
      padding-left: 6px !important;
      padding-right: 4px !important;
    }
    .pdf-export-root th.marksheet-subject-cell,
    .pdf-export-root td.marksheet-subject-cell {
      text-align: left !important;
      padding-left: 10px !important;
      padding-right: 8px !important;
    }
    .pdf-export-root [data-pdf-table-cell-badge="true"] {
      display: table-cell !important;
      vertical-align: middle !important;
      text-align: center !important;
      line-height: 1.1 !important;
      padding-top: 2px !important;
      padding-bottom: 7px !important;
    }
    .pdf-export-root [data-pdf-badge="true"]:not([data-pdf-table-cell-badge="true"]),
    .pdf-export-root .pdf-badge {
      display: inline-block !important;
      vertical-align: middle !important;
      line-height: 1.15 !important;
      padding-top: 2px !important;
      padding-bottom: 6px !important;
    }
  `;
  clonedDoc.head.appendChild(fixStyle);
}

async function captureElementInOffscreenA4(
  el: HTMLElement,
  options: {
    scale?: number;
    targetWidth?: number;
    containerPaddingPx?: number;
    settleMs?: number;
  } = {}
): Promise<HTMLCanvasElement> {
  const scale = getHighDpiPdfScale(options.scale);
  const targetWidth = options.targetWidth ?? 794;
  const containerPaddingPx = options.containerPaddingPx ?? 0;
  // Always allow at least 250ms + rAF after fonts & images load so the PDF is never blank
  const settleMs = Math.max(250, options.settleMs ?? 300);

  // Render inside an explicit visible-to-renderer fixed container at (0,0) behind the UI (z-index: -1, opacity: 1)
  // NEVER use display: none, visibility: hidden, or left: -10000px which cause blank white canvases in html2canvas!
  const offscreenHost = document.createElement('div');
  offscreenHost.setAttribute('data-pdf-offscreen-host', 'true');
  offscreenHost.style.position = 'fixed';
  offscreenHost.style.left = '0';
  offscreenHost.style.top = '0';
  offscreenHost.style.width = `${targetWidth}px`;
  offscreenHost.style.minWidth = `${targetWidth}px`;
  offscreenHost.style.maxWidth = `${targetWidth}px`;
  offscreenHost.style.padding = `${containerPaddingPx}px`;
  offscreenHost.style.background = '#ffffff';
  offscreenHost.style.color = '#000000';
  offscreenHost.style.opacity = '1';
  offscreenHost.style.visibility = 'visible';
  offscreenHost.style.display = 'block';
  offscreenHost.style.boxSizing = 'border-box';
  offscreenHost.style.overflow = 'visible';
  offscreenHost.style.zIndex = '-1';
  offscreenHost.style.pointerEvents = 'none';

  const clonedEl = el.cloneNode(true) as HTMLElement;
  clonedEl.classList.add('pdf-crisp-print-root');
  // Ensure cloned element fills the clean A4 container without scroll clipping or mobile width shrinkage
  clonedEl.style.width = '100%';
  clonedEl.style.maxWidth = '100%';
  clonedEl.style.minWidth = '0';
  clonedEl.style.margin = '0';
  clonedEl.style.boxSizing = 'border-box';
  clonedEl.style.overflow = 'visible';
  clonedEl.style.opacity = '1';
  clonedEl.style.visibility = 'visible';
  clonedEl.style.backgroundColor = '#ffffff';
  clonedEl.style.color = '#000000';

  // Copy canvas pixel contents if the source element contains any <canvas> (e.g., QR code canvases)
  const sourceCanvases = Array.from(el.querySelectorAll('canvas'));
  const clonedCanvases = Array.from(clonedEl.querySelectorAll('canvas'));
  sourceCanvases.forEach((srcCanvas, idx) => {
    const dstCanvas = clonedCanvases[idx];
    if (!dstCanvas) return;
    try {
      dstCanvas.width = srcCanvas.width;
      dstCanvas.height = srcCanvas.height;
      const dCtx = dstCanvas.getContext('2d');
      if (dCtx) dCtx.drawImage(srcCanvas, 0, 0);
    } catch {
      // Ignore tainted source canvas
    }
  });

  // Hide UI-only controls inside the clone
  clonedEl
    .querySelectorAll<HTMLElement>('.no-print, [data-pdf-ignore="true"]')
    .forEach((node) => {
      node.style.display = 'none';
    });

  // Remove horizontal scroll wrappers inside the clone so tables never clip
  clonedEl.querySelectorAll<HTMLElement>('.overflow-x-auto, .overflow-hidden').forEach((node) => {
    if (!node.hasAttribute('data-keep-overflow-hidden')) {
      node.style.overflow = 'visible';
    }
  });

  // Compensate html2canvas baseline shift on transcript banners & badges using display: table-cell
  clonedEl
    .querySelectorAll<HTMLElement>('[data-pdf-table-cell-badge="true"]')
    .forEach((badge) => {
      badge.style.display = 'table-cell';
      badge.style.verticalAlign = 'middle';
      badge.style.textAlign = 'center';
      badge.style.lineHeight = '1.1';
      badge.style.paddingTop = '2px';
      badge.style.paddingBottom = '7px';
    });
  clonedEl
    .querySelectorAll<HTMLElement>(
      '[data-marksheet-transcript-badge="true"]:not([data-pdf-table-cell-badge="true"])'
    )
    .forEach((badge) => {
      badge.style.display = 'inline-block';
      badge.style.height = 'auto';
      badge.style.lineHeight = '1.15';
      badge.style.paddingTop = '2px';
      badge.style.paddingBottom = '7px';
    });

  // Ensure table cells, headers, and summary badges inside tabulation/marksheet pages never clip or drop onto bottom borders during html2canvas capture
  const isTabulationPage = clonedEl.getAttribute('data-tabulation-page') === 'true';
  const isMarksheetPage =
    clonedEl.getAttribute('data-marksheet-page') === 'true' ||
    clonedEl.getAttribute('data-bulk-marksheet-page') === 'true' ||
    clonedEl.getAttribute('data-verified-marksheet-root') === 'true' ||
    clonedEl.id === 'marksheet-print-area';

  if (isTabulationPage) {
    clonedEl.classList.add('pdf-export-root');
    clonedEl
      .querySelectorAll<HTMLElement>('table')
      .forEach((tbl) => {
        tbl.style.borderCollapse = 'collapse';
        tbl.style.borderSpacing = '0';
        tbl.style.overflow = 'visible';
        tbl.style.maxHeight = 'none';
        tbl.style.margin = '0';
      });
    clonedEl
      .querySelectorAll<HTMLElement>('thead, tbody, tr')
      .forEach((rowNode) => {
        rowNode.style.overflow = 'visible';
        rowNode.style.maxHeight = 'none';
        rowNode.style.margin = '0';
      });
    clonedEl
      .querySelectorAll<HTMLElement>('th, td')
      .forEach((cell) => {
        cell.style.overflow = 'visible';
        cell.style.maxHeight = 'none';
        cell.style.margin = '0';
        cell.style.border = '1px solid #000000';
        cell.style.verticalAlign = 'middle';
        cell.style.lineHeight = '1.15';
        cell.style.paddingTop = '3px';
        cell.style.paddingBottom = '6px';
        if (cell.classList.contains('student-name-cell')) {
          cell.style.textAlign = 'left';
          cell.style.paddingLeft = '6px';
        } else {
          cell.style.textAlign = 'center';
        }
        if (cell.tagName === 'TH') {
          cell.style.fontWeight = '700';
          if (!cell.style.color) cell.style.color = '#000000';
          if (!cell.style.backgroundColor) cell.style.backgroundColor = '#f1f5f9';
        }
        if (cell.style.position === 'sticky') {
          cell.style.position = 'static';
          cell.style.left = '';
          cell.style.boxShadow = '';
        }
      });
    clonedEl
      .querySelectorAll<HTMLElement>('[data-pdf-badge="true"], .pdf-badge')
      .forEach((badge) => {
        badge.style.display = 'inline-block';
        badge.style.verticalAlign = 'middle';
        badge.style.lineHeight = '1.15';
        badge.style.paddingTop = '1px';
        badge.style.paddingBottom = '5px';
      });
  } else if (isMarksheetPage) {
    clonedEl.classList.add('pdf-export-root');
  }

  offscreenHost.appendChild(clonedEl);
  document.body.appendChild(offscreenHost);

  try {
    // 1. Sanitize all images (inline Base64 + replace broken/tainted images cleanly)
    await sanitizeImagesForPDF(offscreenHost);

    // 2. Replace unsupported Tailwind v4 oklch/oklab/color-mix values with exact RGB/RGBA
    sanitizeUnsupportedCssColorsForHtml2Canvas(document, offscreenHost);

    // 3. Wait for browser layout & DOM paint before capturing so canvases are NEVER blank white
    await waitForDomPaint(settleMs);

    // 4. Expand capture host width if a wide table exceeds targetWidth so right-side columns (Grand Total, GPA, Grade) never clip
    const measuredScrollWidth = Math.max(
      targetWidth,
      Math.ceil(offscreenHost.scrollWidth),
      Math.ceil(clonedEl.scrollWidth)
    );
    if (measuredScrollWidth > targetWidth) {
      offscreenHost.style.width = `${measuredScrollWidth}px`;
      offscreenHost.style.minWidth = `${measuredScrollWidth}px`;
      offscreenHost.style.maxWidth = `${measuredScrollWidth}px`;
      await waitForDomPaint(80);
    }

    // 5. Render with strict CORS-safe html2canvas options + Tailwind v4 CSS sanitizer on clone
    const renderWidth = Math.max(
      measuredScrollWidth,
      Math.ceil(offscreenHost.getBoundingClientRect().width)
    );
    const renderHeight = Math.max(
      Math.ceil(offscreenHost.getBoundingClientRect().height),
      offscreenHost.scrollHeight,
      offscreenHost.offsetHeight,
      400
    );
    return await html2canvas(offscreenHost, {
      useCORS: true,
      allowTaint: false,
      logging: false,
      scale,
      backgroundColor: '#ffffff',
      width: renderWidth,
      height: renderHeight,
      windowWidth: renderWidth,
      windowHeight: renderHeight,
      scrollX: 0,
      scrollY: 0,
      x: 0,
      y: 0,
      onclone: (clonedDoc, clonedHost) => {
        sanitizeClonedDocumentStylesForHtml2Canvas(clonedDoc);
        sanitizeUnsupportedCssColorsForHtml2Canvas(clonedDoc, clonedHost);
        injectPdfExportBaselineFix(clonedDoc);
        enhanceCrispPrintContrastForHtml2Canvas(clonedDoc, clonedHost);
      },
    });
  } finally {
    if (offscreenHost.parentNode) {
      offscreenHost.parentNode.removeChild(offscreenHost);
    }
  }
}

function addCanvasToA4Pdf(
  pdf: jsPDF,
  canvas: HTMLCanvasElement,
  marginMm: number,
  multiPage: boolean,
  isFirstPage: boolean
): void {
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const usableW = Math.max(10, pageWidth - marginMm * 2);
  const usableH = Math.max(10, pageHeight - marginMm * 2);

  if (!isFirstPage) {
    pdf.addPage();
  }

  const fullRenderHeight = (canvas.height * usableW) / Math.max(1, canvas.width);

  if (!multiPage || fullRenderHeight <= usableH + 1) {
    const encoded = encodeCrispPdfCanvasImage(canvas);
    let renderW = usableW;
    let renderH = fullRenderHeight;
    let offsetX = marginMm;
    const offsetY = marginMm;
    if (renderH > usableH) {
      renderH = usableH;
      renderW = (canvas.width * renderH) / Math.max(1, canvas.height);
      offsetX = (pageWidth - renderW) / 2;
    }
    pdf.addImage(encoded.dataUrl, encoded.format, offsetX, offsetY, renderW, renderH);
    return;
  }

  // Multi-page vertical slicing for tall documents
  const slicePxHeight = Math.max(200, Math.floor((usableH * canvas.width) / usableW));
  let offsetPxY = 0;
  let pageIndex = 0;
  while (offsetPxY < canvas.height) {
    const chunkH = Math.min(slicePxHeight, canvas.height - offsetPxY);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = chunkH;
    const sCtx = sliceCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      sCtx.drawImage(canvas, 0, offsetPxY, canvas.width, chunkH, 0, 0, canvas.width, chunkH);
      if (pageIndex > 0) {
        pdf.addPage();
      }
      const chunkMmH = (chunkH * usableW) / Math.max(1, canvas.width);
      const sliceEncoded = encodeCrispPdfCanvasImage(sliceCanvas);
      pdf.addImage(
        sliceEncoded.dataUrl,
        sliceEncoded.format,
        marginMm,
        marginMm,
        usableW,
        chunkMmH
      );
    }
    offsetPxY += chunkH;
    pageIndex += 1;
  }
}

interface DeliverPdfPreviewMeta {
  orientation: 'portrait' | 'landscape';
  pageImages: string[];
  title?: string;
  externalPrintUrl?: string;
  directDownloadOnly?: boolean;
}

async function deliverPdfDocument(
  pdf: jsPDF,
  filename: string,
  dialogTitle = 'Open or Save PDF',
  previewMeta?: DeliverPdfPreviewMeta
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const baseName = sanitizeDownloadFilename(filename || 'document.pdf', 'document.pdf');
  const safeName = baseName.toLowerCase().endsWith('.pdf') ? baseName : `${baseName}.pdf`;

  const triggerWebBrowserPdfDownload = (): boolean => {
    emitDownloadToast(`Downloading ${safeName}...`);
    let saved = false;
    try {
      pdf.save(safeName);
      saved = true;
    } catch {
      saved = false;
    }
    if (!saved) {
      try {
        const pdfBlob = pdf.output('blob');
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          const objectUrl = URL.createObjectURL(pdfBlob);
          triggerAnchorClick(objectUrl, safeName);
          window.setTimeout(() => {
            try {
              URL.revokeObjectURL(objectUrl);
            } catch {
              // Ignore cleanup errors
            }
          }, 60000);
          return true;
        }
      } catch {
        return false;
      }
    }
    return saved;
  };

  // Direct one-click download (still honors Capacitor Native Filesystem + Share on Android APK!)
  if (previewMeta?.directDownloadOnly) {
    if (isCapacitorNative()) {
      const dataUri = pdf.output('datauristring');
      const outcome = await tryCapacitorNativeSaveAndShare(dataUri, safeName, dialogTitle);
      if (outcome) {
        return outcome;
      }
    }
    if (triggerWebBrowserPdfDownload()) {
      return 'downloaded';
    }
    const pdfDataUri = pdf.output('datauristring');
    return downloadUniversalDataUrl(pdfDataUri, safeName, 'application/pdf');
  }

  // 1. Capacitor Native Platform (Android/iOS APK): write base64 PDF via Filesystem + open Share.share()
  if (isCapacitorNative()) {
    const dataUri = pdf.output('datauristring');
    const outcome = await tryCapacitorNativeSaveAndShare(dataUri, safeName, dialogTitle);
    if (outcome) {
      return outcome;
    }
  }

  // 2. Native Android WebView JS bridge (if host WebView injects one)
  if (typeof window !== 'undefined' && (window.Android || window.AndroidInterface)) {
    const pdfDataUri = pdf.output('datauristring');
    if (tryNativeAndroidBridge(pdfDataUri, safeName, 'application/pdf')) {
      return 'downloaded';
    }
  }

  const isRestrictedMobileWebView = isCapacitorNative() || isAndroidWebView();

  // 3. Fallback for restricted non-Capacitor Android WebViews without native plugins:
  //    open Document Ready modal with external Chrome link + long-pressable document image.
  if (isRestrictedMobileWebView && previewMeta?.pageImages?.length) {
    let pdfBlob: Blob | undefined;
    let pdfBase64: string | undefined;
    try {
      pdfBlob = pdf.output('blob');
      const dataUri = pdf.output('datauristring');
      const commaIdx = dataUri.indexOf(',');
      if (commaIdx > 0) pdfBase64 = dataUri.slice(commaIdx + 1);
    } catch {
      pdfBlob = undefined;
    }

    let resolvedExternalUrl = previewMeta.externalPrintUrl;
    let directPdfUrl: string | undefined;

    try {
      const printRouteMod = await import('./printDocRoute');
      const handoff = await printRouteMod.uploadServerPrintHandoff({
        title: previewMeta.title || dialogTitle || safeName.replace(/\.pdf$/i, '').replace(/_/g, ' '),
        filename: safeName,
        orientation: previewMeta.orientation,
        pageImages: previewMeta.pageImages,
        pdfBase64,
      });
      if (handoff) {
        if (!resolvedExternalUrl) {
          resolvedExternalUrl = handoff.snapshotPrintUrl;
        }
        directPdfUrl = handoff.directPdfUrl;
      }
    } catch {
      // Proceed cleanly to modal with whatever externalPrintUrl and rendered image we have
    }

    const opened = openPdfPrintPreview({
      title: previewMeta.title || dialogTitle || safeName.replace(/\.pdf$/i, '').replace(/_/g, ' '),
      filename: safeName,
      orientation: previewMeta.orientation,
      pageImages: previewMeta.pageImages,
      pdfBlob,
      externalPrintUrl: resolvedExternalUrl,
      directPdfUrl,
    });
    if (opened) {
      return 'shared';
    }
  }

  // 4. Standard Web browsers (Desktop & Mobile Chrome/Safari/Firefox): pdf.save + explicit Blob <a download> fallback + toast
  const directDownloadSucceeded = triggerWebBrowserPdfDownload();

  if (!directDownloadSucceeded && previewMeta?.pageImages?.length) {
    let pdfBlob: Blob | undefined;
    try {
      pdfBlob = pdf.output('blob');
    } catch {
      pdfBlob = undefined;
    }
    const opened = openPdfPrintPreview({
      title: previewMeta.title || dialogTitle || safeName.replace(/\.pdf$/i, '').replace(/_/g, ' '),
      filename: safeName,
      orientation: previewMeta.orientation,
      pageImages: previewMeta.pageImages,
      pdfBlob,
      externalPrintUrl: previewMeta.externalPrintUrl,
    });
    if (opened) {
      return 'shared';
    }
  }

  if (!directDownloadSucceeded) {
    // Final fallback: Base64 Data URI download trigger
    const pdfDataUri = pdf.output('datauristring');
    return downloadUniversalDataUrl(pdfDataUri, safeName, 'application/pdf');
  }

  return 'downloaded';
}

/**
 * Dual-mode universal PDF exporter for ANY DOM element (MarkSheet, Certificate, Admission Form,
 * Routines, Receipts, Admit Cards, Leaves, Notices).
 * - Clones element into a clean fixed-width A4 off-screen container (`794px` portrait / `1122px` landscape)
 * - Runs `sanitizeImagesForPDF` before `html2canvas` so broken/CORS images NEVER crash PDF export
 * - Attempts direct PDF download on web browsers (`pdf.save`)
 * - In already-installed Android APKs / WebViews, hands off to Chrome via `?printDoc=...` and opens
 *   the Document Ready modal with a real `<a target="_blank">` link and long-pressable image.
 */
export async function exportDocumentToPDF(
  elementIdOrEl: string | HTMLElement,
  fileName: string,
  options: DownloadPDFOptions = {}
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const targetEl =
    typeof elementIdOrEl === 'string' ? document.getElementById(elementIdOrEl) : elementIdOrEl;
  if (!targetEl) {
    throw new Error(
      typeof elementIdOrEl === 'string'
        ? `Printable document "${elementIdOrEl}" not found.`
        : 'Printable document element not found.'
    );
  }

  const orient = options.orientation || 'portrait';
  const targetWidth = options.minCaptureWidth ?? (orient === 'landscape' ? 1122 : 794);
  const scale = getHighDpiPdfScale(options.scale);
  const marginMm = options.marginMm ?? 0;
  const containerPaddingPx = options.containerPaddingPx ?? (marginMm === 0 ? 0 : 16);

  const canvas = await captureElementInOffscreenA4(targetEl, {
    scale,
    targetWidth,
    containerPaddingPx,
    settleMs: options.settleMs ?? 600,
  });

  const pdf = new jsPDF(orient === 'landscape' ? 'l' : 'p', 'mm', 'a4');
  addCanvasToA4Pdf(pdf, canvas, marginMm, options.multiPage ?? false, true);

  let previewImage = '';
  try {
    previewImage = encodeCrispPdfCanvasImage(canvas).dataUrl;
  } catch {
    previewImage = '';
  }

  return deliverPdfDocument(pdf, fileName, options.dialogTitle || 'Open or Save PDF', {
    orientation: orient,
    pageImages: previewImage ? [previewImage] : [],
    title: options.dialogTitle || 'Document Preview',
    externalPrintUrl: options.externalPrintUrl,
    directDownloadOnly: options.directDownloadOnly,
  });
}

/**
 * Unified Web & Android APK/WebView PDF Downloader.
 * Accepts a jsPDF instance, an HTMLElement, an element ID, a pre-rendered imageDataUrl,
 * or an array of HTMLElements (for multi-page A4 exports such as batch Admit Cards).
 */
export async function downloadPDF(
  elementOrDoc: DownloadPDFSource,
  filename: string,
  options: DownloadPDFOptions = {}
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const marginMm = options.marginMm ?? 8;
  const scale = getHighDpiPdfScale(options.scale);
  const dialogTitle = options.dialogTitle || 'Open or Save PDF';

  if (typeof elementOrDoc === 'string' || elementOrDoc instanceof HTMLElement) {
    return exportDocumentToPDF(elementOrDoc, filename, {
      ...options,
      marginMm: options.marginMm ?? 6,
      multiPage: options.multiPage ?? true,
      dialogTitle,
    });
  }

  let pdf: jsPDF;
  let resolvedOrient: 'portrait' | 'landscape' = options.orientation || 'portrait';
  const pageImages: string[] = [];

  if (isJsPdfDoc(elementOrDoc)) {
    pdf = elementOrDoc;
  } else if (
    typeof elementOrDoc === 'object' &&
    elementOrDoc !== null &&
    'imageDataUrl' in elementOrDoc
  ) {
    resolvedOrient = elementOrDoc.orientation || options.orientation || 'portrait';
    const imgMargin = elementOrDoc.marginMm ?? options.marginMm ?? 0;
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load rendered document image for PDF export.'));
      el.src = elementOrDoc.imageDataUrl;
    });

    pdf = new jsPDF(resolvedOrient === 'landscape' ? 'l' : 'p', 'mm', 'a4');
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const usableW = Math.max(10, pageW - imgMargin * 2);
    const usableH = Math.max(10, pageH - imgMargin * 2);
    const srcW = Math.max(1, img.naturalWidth || img.width || 1240);
    const srcH = Math.max(1, img.naturalHeight || img.height || 1754);

    let renderW = usableW;
    let renderH = (srcH * renderW) / srcW;
    let offsetX = imgMargin;
    let offsetY = imgMargin;
    if (renderH > usableH) {
      renderH = usableH;
      renderW = (srcW * renderH) / srcH;
      offsetX = (pageW - renderW) / 2;
    } else {
      offsetY = (pageH - renderH) / 2;
    }
    const imgFormat = elementOrDoc.imageDataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
    pdf.addImage(elementOrDoc.imageDataUrl, imgFormat, offsetX, offsetY, renderW, renderH);
    pageImages.push(elementOrDoc.imageDataUrl);
  } else if (
    typeof elementOrDoc === 'object' &&
    elementOrDoc !== null &&
    'elements' in elementOrDoc
  ) {
    const elements = elementOrDoc.elements.filter(Boolean);
    if (elements.length === 0) {
      throw new Error('No printable elements found to export.');
    }
    resolvedOrient = elementOrDoc.orientation || options.orientation || 'portrait';
    const elMargin = elementOrDoc.marginMm ?? marginMm;
    pdf = new jsPDF(resolvedOrient === 'landscape' ? 'l' : 'p', 'mm', 'a4');
    for (let i = 0; i < elements.length; i += 1) {
      options.onPageProgress?.(i + 1, elements.length);
      const canvas = await captureElementInOffscreenA4(elements[i], {
        scale,
        targetWidth: options.minCaptureWidth ?? (resolvedOrient === 'landscape' ? 1122 : 794),
        containerPaddingPx: options.containerPaddingPx ?? 16,
        settleMs: i === 0 ? (options.settleMs ?? 600) : 140,
      });
      addCanvasToA4Pdf(pdf, canvas, elMargin, false, i === 0);
      try {
        pageImages.push(encodeCrispPdfCanvasImage(canvas).dataUrl);
      } catch {
        // Ignore preview image fallback failure
      }
    }
  } else {
    throw new Error('Unsupported document source for PDF export.');
  }

  return deliverPdfDocument(pdf, filename, dialogTitle, {
    orientation: resolvedOrient,
    pageImages,
    title: dialogTitle,
    externalPrintUrl: options.externalPrintUrl,
    directDownloadOnly: options.directDownloadOnly,
  });
}

/**
 * High-resolution A4 Marksheet PDF exporter powered by `exportDocumentToPDF` (off-screen 794px A4 container
 * + `sanitizeImagesForPDF` + `html2canvas` + `jsPDF`).
 * - On Android WebView / Capacitor APK: hands off to external Chrome via `?printDoc=marksheet&...` and opens Document Ready modal.
 * - On Web browsers: saves PDF directly via jsPDF.save(fileName).
 * - Automatic Canvas 2D fallback if DOM capture throws an unexpected error, rethrowing the exact error message.
 */
export async function downloadMarksheetPdfFromElement(params: {
  elementId?: string;
  element?: HTMLElement | null;
  studentName: string;
  roll: string;
  externalPrintUrl?: string;
  fallbackImageBuilder?: () => Promise<string>;
}): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const safeRoll = sanitizeDownloadFilename(params.roll || 'Roll', 'Roll');
  const safeStudent = sanitizeDownloadFilename(params.studentName || 'Student', 'Student');
  const fileName = `Marksheet_${safeRoll}_${safeStudent}.pdf`;

  const targetElement =
    params.element ||
    (params.elementId ? document.getElementById(params.elementId) : null) ||
    document.querySelector<HTMLElement>('[data-verified-marksheet-root="true"]');

  let primaryError: unknown = null;

  if (targetElement) {
    try {
      return await exportDocumentToPDF(targetElement, fileName, {
        orientation: 'portrait',
        marginMm: 0,
        minCaptureWidth: 794,
        containerPaddingPx: 0,
        scale: getHighDpiPdfScale(),
        multiPage: false,
        dialogTitle: 'Open or Save Marksheet PDF',
        externalPrintUrl: params.externalPrintUrl,
      });
    } catch (err) {
      primaryError = err;
    }
  }

  if (params.fallbackImageBuilder) {
    try {
      const imgData = await params.fallbackImageBuilder();
      return await downloadPDF(
        { imageDataUrl: imgData, orientation: 'portrait', marginMm: 0 },
        fileName,
        {
          dialogTitle: 'Open or Save Marksheet PDF',
          externalPrintUrl: params.externalPrintUrl,
        }
      );
    } catch (fallbackErr) {
      const msg =
        fallbackErr instanceof Error
          ? fallbackErr.message
          : primaryError instanceof Error
            ? primaryError.message
            : String(fallbackErr || primaryError || 'Unknown PDF error');
      throw new Error(msg);
    }
  }

  if (primaryError instanceof Error) {
    throw primaryError;
  }
  throw new Error(
    primaryError ? String(primaryError) : 'Marksheet print area not found for PDF export.'
  );
}

