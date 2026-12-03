/** Shared official artwork and lossless PNG export for generated PRIME documents. */
export const PRIME_DOCUMENT_LOGO = '/prime-header-brand-refined.png';
export type DocumentArtworkImage = CanvasImageSource & { width?: number; height?: number };

export function loadDocumentArtwork(url: string, label: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`${label} could not be loaded.`));
    image.src = url;
  });
}

export function canvasToPngBlob(canvas: HTMLCanvasElement, emptyMessage: string, artworkMessage: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try { canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(emptyMessage)), 'image/png'); }
    catch { reject(new Error(artworkMessage)); }
  });
}

/** Base64 is needed only when crossing the native print bridge. */
export async function documentImageDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return `data:image/png;base64,${btoa(binary)}`;
}
