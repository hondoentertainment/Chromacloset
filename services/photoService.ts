import type { BoundingBox } from '../types.js';
import { findDominantColor } from './colorService.js';

const MAX_SIDE = 1200;
const THUMBNAIL_SIDE = 240;

const loadImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The photo could not be read.'));
    image.src = url;
  });

const draw = (image: HTMLImageElement, area: { x: number; y: number; width: number; height: number }, maxSide: number) => {
  const scale = Math.min(1, maxSide / Math.max(area.width, area.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(area.width * scale));
  canvas.height = Math.max(1, Math.round(area.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The photo could not be read.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, canvas.width, canvas.height);
  return { canvas, context };
};

export const resizePhoto = async (file: File): Promise<string> => {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    return draw(image, { x: 0, y: 0, width: image.width, height: image.height }, MAX_SIDE).canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
};

/** A small picture of one garment. Whole photos would fill the browser's 5 MB of storage after a few scans. */
export const makeThumbnail = async (photo: string, box?: BoundingBox): Promise<string> => {
  const image = await loadImage(photo);
  const area = box && box.xmax > box.xmin && box.ymax > box.ymin
    ? {
        x: (box.xmin / 1000) * image.width,
        y: (box.ymin / 1000) * image.height,
        width: ((box.xmax - box.xmin) / 1000) * image.width,
        height: ((box.ymax - box.ymin) / 1000) * image.height,
      }
    : { x: 0, y: 0, width: image.width, height: image.height };
  return draw(image, area, THUMBNAIL_SIDE).canvas.toDataURL('image/jpeg', 0.75);
};

export const readPhotoColor = async (photo: string): Promise<string> => {
  const image = await loadImage(photo);
  const { canvas, context } = draw(image, { x: 0, y: 0, width: image.width, height: image.height }, 120);
  return findDominantColor(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
};
