import type { PdfEngine } from '@embedpdf/engines';
import pdfiumWasmUrl from '../readers/pdfiumWasm';
import type { Metadata } from '../api/types';

export interface ExtractedInfo {
  metadata: Metadata;
  cover?: Blob;
}

const extOf = (name: string) => (name.split('.').pop() ?? '').toLowerCase();

const titleFromFileName = (fileName: string): string => fileName.replace(/\.[^.]+$/, '');

/* ---------------------------------- PDF --------------------------------- */

// One headless PDFium engine is shared by all uploads; the wasm is only
// loaded the first time a PDF is picked. The module is imported lazily so the
// engine code stays out of the main bundle.
let enginePromise: Promise<PdfEngine<Blob>> | null = null;

function getPdfEngine(): Promise<PdfEngine<Blob>> {
  if (!enginePromise) {
    enginePromise = import('@embedpdf/engines/pdfium-direct-engine')
      .then(({ createPdfiumEngine }) => createPdfiumEngine(pdfiumWasmUrl))
      .catch(error => {
        enginePromise = null; // allow a retry on the next upload
        throw error;
      });
  }
  return enginePromise;
}

async function extractPdf(file: File): Promise<ExtractedInfo> {
  const metadata: Metadata = { title: titleFromFileName(file.name) };
  let coverBlob: Blob | undefined;

  try {
    const engine = await getPdfEngine();
    const content = await file.arrayBuffer();
    const doc = await engine.openDocumentBuffer({ id: `upload-${Date.now()}`, content }).toPromise();
    try {
      try {
        const info = await engine.getMetadata(doc).toPromise();
        if (info.title?.trim()) metadata.title = info.title.trim();
        if (info.author?.trim()) metadata.authors = info.author.split(/[,;&]/).map(a => a.trim()).filter(Boolean);
        if (info.subject?.trim()) metadata.description = info.subject.trim();
        if (info.keywords?.trim()) {
          metadata.categories = info.keywords.split(/[,;]/).map(k => k.trim()).filter(Boolean);
        }
      } catch {
        // Missing/corrupt info dictionary: keep the filename-derived title.
      }

      try {
        const firstPage = doc.pages[0];
        if (firstPage) {
          // Same target as before: at most 800px wide, JPEG at 85% quality.
          const scaleFactor = Math.min(1, 800 / firstPage.size.width);
          coverBlob = await engine
            .renderPage(doc, firstPage, { scaleFactor, dpr: 1, imageType: 'image/jpeg', imageQuality: 0.85 })
            .toPromise();
        }
      } catch {
        // A corrupt first page simply has no cover.
      }
    } finally {
      await engine.closeDocument(doc).toPromise().catch(() => undefined);
    }
  } catch {
    // Unparseable / password-protected PDF: fall back to filename metadata, upload proceeds.
  }
  return { metadata, cover: coverBlob };
}

/* ------------------------------- dispatcher ------------------------------ */

/**
 * Reads embedded metadata and a cover thumbnail from a book file so uploads
 * arrive already described. Unsupported or corrupt files simply upload with a
 * filename-derived title.
 */
export async function extractBookInfo(file: File): Promise<ExtractedInfo> {
  try {
    if (extOf(file.name) === 'pdf') return await extractPdf(file);
  } catch {
    // fall through to the filename-only metadata
  }
  return { metadata: { title: titleFromFileName(file.name) } };
}

export const SUPPORTED_UPLOAD_EXTENSIONS = ['pdf'];
