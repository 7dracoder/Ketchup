// Files the player attaches in Game Studio. Images are shrunk here so the upload fits the server's limits
// (see POST /studio/design in agents/docs/api.md). Files live only in this tab's memory.
export const MAX_FILES = 5;
export const MAX_TOTAL = 3_200_000;
const MAX_FILE = 3_000_000;
const MAX_TEXT = 200_000;
const MAX_SIDE = 1280;

export interface Attachment {
  id: string;
  name: string;
  type: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'text/plain' | 'text/markdown' | 'application/pdf';
  size: number;
  data: string; // base64, no data: prefix
  preview?: string; // object URL for image chips
  text?: string; // text files, for the in-browser reader when the designer is off
}

export const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,.txt,.md,.markdown,text/plain,text/markdown,.pdf,application/pdf';

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 700_000) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#ffffff'; // a transparent sketch reads better on paper than on black
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('shrink'))), 'image/jpeg', .85));
}

export function sizeLabel(bytes: number): string {
  return bytes < 1000_000 ? Math.max(1, Math.round(bytes / 1000)) + ' KB' : (bytes / 1_000_000).toFixed(1) + ' MB';
}

/** Read one file into an attachment, or return why it can't be attached. */
export async function readAttachment(file: File): Promise<Attachment | string> {
  const name = file.name || 'pasted image';
  const extension = name.toLowerCase().split('.').pop() ?? '';
  const id = Math.random().toString(36).slice(2);
  if (/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
    let blob: Blob = file;
    try {
      if (file.type !== 'image/gif' || file.size > 1_500_000) blob = await shrink(file);
    } catch {
      return `${name} could not be opened as a picture.`;
    }
    if (blob.size > MAX_FILE) return `${name} is too large. Pictures must be under 3 MB.`;
    return { id, name, type: blob.type as Attachment['type'], size: blob.size, data: await base64(blob), preview: URL.createObjectURL(blob) };
  }
  if (['txt', 'md', 'markdown'].includes(extension) || file.type === 'text/plain' || file.type === 'text/markdown') {
    if (file.size > MAX_TEXT) return `${name} is too long. Text notes must be under 200 KB.`;
    const text = await file.text();
    const type = extension === 'txt' || file.type === 'text/plain' ? 'text/plain' : 'text/markdown';
    return { id, name, type, size: file.size, data: await base64(new Blob([text])), text };
  }
  if (extension === 'pdf' || file.type === 'application/pdf') {
    if (file.size > MAX_FILE) return `${name} is too large. PDFs must be under 3 MB.`;
    return { id, name, type: 'application/pdf', size: file.size, data: await base64(file) };
  }
  return `${name} can't be attached. Use a picture, a text or markdown note, or a PDF.`;
}
