import { ATTACHMENT_LIMITS, type AttachmentInput, type AttachmentBlock, type ImageInput, type AttachmentReport } from '../../shared/attachments';
import { $t } from '../legacy/i18n';

export function validateFile(file: Pick<File, 'name' | 'type' | 'size'>): void {
  if (!file.size) throw new Error($t('attachments.emptyFile'));
  if (file.size > ATTACHMENT_LIMITS.fileBytes) throw new Error($t('attachments.tooLarge'));
  const ext = file.name.split('.').at(-1)?.toLowerCase();
  if (!['pdf', 'png', 'jpg', 'jpeg', 'webp', 'txt'].includes(ext) || !['', 'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain'].includes(file.type)) throw new Error($t('attachments.unsupported'));
}

function imageBlock(canvas: HTMLCanvasElement): ImageInput {
  const data = canvas.toDataURL('image/jpeg', .86).split(',')[1];
  if (data.length > ATTACHMENT_LIMITS.imageBytes) throw new Error($t('attachments.complexImage'));
  return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } };
}

export async function prepareAttachment(file: File): Promise<AttachmentInput> {
  validateFile(file);
  const name = file.name.slice(0, 180), ext = file.name.split('.').at(-1)?.toLowerCase();
  let content: AttachmentBlock[];
  if (ext === 'txt') {
    const text = await file.text();
    if (!text.trim() || text.includes('\0')) throw new Error($t('attachments.unreadable'));
    if (text.length > ATTACHMENT_LIMITS.textChars) throw new Error($t('attachments.longText'));
    content = [{ type: 'text', text }];
  } else if (ext === 'pdf') {
    const pdfjs = await import('pdfjs-dist');
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    task.onPassword = () => { void task.destroy(); };
    try {
      const pdf = await task.promise;
      if (pdf.numPages > ATTACHMENT_LIMITS.pages) throw new Error($t('attachments.tooManyPages'));
      content = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i), base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(2, 1800 / Math.max(base.width, base.height)) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
        await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
        content.push(imageBlock(canvas));
        canvas.width = canvas.height = 0;
        page.cleanup();
      }
    } catch (e) {
      if (e instanceof Error && Object.values($t('attachments')).includes(e.message)) throw e;
      throw new Error($t('attachments.badPdf'), { cause: e });
    } finally { await task.destroy(); }
  } else {
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new Error($t('attachments.unreadable')); }
    try {
      const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      content = [imageBlock(canvas)];
      canvas.width = canvas.height = 0;
    } finally { bitmap.close(); }
  }
  const request: AttachmentInput = { purpose: 'attachment', name, content };
  if (new TextEncoder().encode(JSON.stringify(request)).length > ATTACHMENT_LIMITS.bodyBytes) throw new Error($t('attachments.complexImage'));
  return request;
}

export interface PendingAttachment { id: string; file: File; preview?: string; report?: AttachmentReport }
