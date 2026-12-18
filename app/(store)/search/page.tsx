import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { SearchX } from "lucide-react";
import { searchProductsByName } from "@/sanity/lib/products/searchProductsByName";
import { imageUrl } from "@/lib/imageUrl";
import { buildStoreProductUrl } from "@/lib/utils";
import { SearchForm } from "@/components/SearchForm";

const NAVY_COLOR = "#09193B";

function EmptyState({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="border-2 border-dashed border-gray-300 bg-white px-6 py-14 text-center">
      <SearchX className="mx-auto mb-3 h-10 w-10 text-gray-300" aria-hidden />
      <p className="text-sm font-bold" style={{ color: NAVY_COLOR }}>
        {title}
      </p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

function HomeLink({ label }: { label: string }) {
  return (
    <Link
      href="/"
      className="inline-block border-2 border-[#09193B] px-5 py-2.5 text-[11px] font-black uppercase tracking-wide text-[#09193B] transition-colors hover:bg-[#09193B] hover:text-white"
    >
      {label}
    </Link>
  );
}

async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{
    query?: string;
  }>;
}) {
  const { query } = await searchParams;
  const term = (query ?? "").trim();

  if (!term) {
    return (
      <div className="min-h-screen bg-gray-50 pb-20 pt-4 sm:pt-6">
        <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
          <SearchForm autoFocus />
          <header className="mt-5">
            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]">
              Búsqueda
            </p>
            <h1 className="mt-1.5 text-2xl font-black tracking-tight text-[#09193B] sm:text-3xl">
              Buscar productos
            </h1>
          </header>
          <div className="mt-8">
            <EmptyState title="Escribe un término en el buscador." />
          </div>
        </div>
      </div>
    );
  }

  let products;
  try {
    products = await searchProductsByName(term);
  } catch (error) {
    console.error("Error searching products:", error);
    return (
      <div className="min-h-screen bg-gray-50 pb-20 pt-4 sm:pt-6">
        <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
          <SearchForm initialQuery={term} autoFocus />
          <header className="mt-5">
            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]">
              Búsqueda
            </p>
            <h1 className="mt-1.5 text-2xl font-black tracking-tight text-[#09193B] sm:text-3xl">
              “{term}”
            </h1>
          </header>
          <div className="mt-8">
            <EmptyState
              title="No pudimos completar la búsqueda."
              action={<HomeLink label="Volver al inicio" />}
            />
          </div>
        </div>
      </div>
    );
  }

  const countLabel = `${products.length} ${products.length === 1 ? "producto" : "productos"}`;

  return (
    <div className="min-h-screen bg-gray-50 pb-20 pt-4 sm:pt-6">
      <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
        <SearchForm initialQuery={term} autoFocus />
        <header className="mt-5 border-b-2 border-gray-200 pb-4">
          <p className="text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]">
            Búsqueda
          </p>
          <h1 className="mt-1.5 text-2xl font-black tracking-tight text-[#09193B] sm:text-3xl">
            “{term}”
          </h1>
          <p className="mt-1 text-sm text-gray-500">{countLabel}</p>
        </header>

        {products.length === 0 ? (
          <div className="mt-8">
            <EmptyState
              title={`Sin resultados para “${term}”.`}
              action={<HomeLink label="Volver al inicio" />}
            />
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {products.map((product) => {
              const slug = product.slug?.current || product._id || "";
              const affiliateStore = product.affiliateStore as
                | { _id?: string | null; _ref?: string | null; name?: string | null }
                | null
                | undefined;
              const storeId = affiliateStore?._id || affiliateStore?._ref || "";
              const href = slug ? buildStoreProductUrl(storeId, slug) : "#";
              const isOutOfStock = product.stock != null && product.stock <= 0;

              let imageSrc: string | null = null;
              if (product.image) {
                try {
                  imageSrc = imageUrl(product.image).width(400).height(400).url();
                } catch {
                  imageSrc = null;
                }
              }

              return (
                <Link
                  key={product._id}
                  href={href}
                  className="group relative flex flex-col rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#09193B]"
                >
                  <div className="relative mb-2 aspect-square overflow-hidden rounded-2xl bg-white shadow-lg">
                    {imageSrc ? (
                      <Image
                        src={imageSrc}
                        alt={product.name || "Producto"}
                        fill
                        sizes="(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 25vw"
                        className="object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-sm text-gray-400">
                        Sin imagen
                      </div>
                    )}
                    {isOutOfStock && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                        <span className="text-xs font-semibold text-white">Agotado</span>
                      </div>
                    )}
                  </div>
                  <p className="line-clamp-2 text-sm font-medium text-gray-900">
                    {product.name || "Sin nombre"}
                  </p>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-gray-900">
                      {typeof product.price === "number"
                        ? `$${product.price.toFixed(2)}`
                        : "Precio no disponible"}
                    </p>
                    {affiliateStore?.name ? (
                      <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                        {affiliateStore.name}
                      </p>
                    ) : null}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default SearchPage;
