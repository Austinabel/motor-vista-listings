// Listing photo order. The first photo is always the primary one.

export const MAX_LISTING_PHOTOS = 30;

/** A copy of the list with one item moved; out-of-range moves leave it unchanged. */
export const moveItem = <T,>(items: T[], from: number, to: number): T[] => {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

interface OrderedImage {
  is_primary: boolean | null;
  position?: number | null;
}

/**
 * Photos in the seller's order. Photos saved before ordering existed have no position, so they come
 * after ordered ones, primary first, keeping their saved order otherwise.
 */
export const sortListingImages = <T extends OrderedImage>(images: T[]): T[] =>
  images
    .map((image, index) => ({ image, index }))
    .sort((a, b) => {
      const pa = a.image.position ?? Number.POSITIVE_INFINITY;
      const pb = b.image.position ?? Number.POSITIVE_INFINITY;
      if (pa !== pb) return pa - pb;
      const primary = Number(Boolean(b.image.is_primary)) - Number(Boolean(a.image.is_primary));
      return primary !== 0 ? primary : a.index - b.index;
    })
    .map(({ image }) => image);
