import type { SanityImageSource } from "@sanity/image-url/lib/types/types";
import { urlFor } from "@/sanity/lib/image";
import { getMenuProductImageUrl } from "@/lib/menu-product-images";
import {
  getPrimaryProductCategoryName,
  getRetailProductImageUrl,
} from "@/lib/retail-product-images";

type CartProductImageSource = {
  image?: { asset?: { _ref?: string } } | null;
  name?: string | null;
  slug?: { current?: string | null } | null;
  categories?: unknown[] | null;
  affiliateStore?: unknown;
};

/**
 * Imagen del producto para la canasta. Usa la misma regla que la tienda:
 * la foto propia de Sanity y, si el producto no tiene, la imagen de respaldo
 * del menú (platillos) o la del catálogo del súper. Así el carrito muestra el
 * mismo producto que el menú en vez de un icono genérico.
 */
export function getCartProductImageUrl(
  product: CartProductImageSource | null | undefined,
  { width = 96, height = 96 }: { width?: number; height?: number } = {}
): { src: string; unoptimized: boolean } | null {
  if (!product) return null;

  if (product.image?.asset?._ref) {
    return {
      src: urlFor(product.image as SanityImageSource)
        .width(width)
        .height(height)
        .url(),
      unoptimized: false,
    };
  }

  const store = product.affiliateStore as
    | { _id?: string | null; storeId?: string | null }
    | null
    | undefined;
  if (store?._id === "abarrotes-pilot" || store?.storeId === "abarrotes-pilot") {
    return {
      src: getRetailProductImageUrl({
        productName: product.name,
        categoryName: getPrimaryProductCategoryName(product.categories ?? undefined),
      }),
      unoptimized: true,
    };
  }

  const menuImage = getMenuProductImageUrl({
    productName: product.name,
    productSlug: product.slug?.current,
  });

  return menuImage ? { src: menuImage, unoptimized: false } : null;
}
