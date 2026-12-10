import { Skeleton } from "@/components/ui/skeleton";

export default function SearchLoading() {
  return (
    <div role="status" aria-label="Buscando productos" className="min-h-screen bg-gray-50 pb-20 pt-4 sm:pt-6">
      <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
        <div className="space-y-2 border-b-2 border-gray-200 pb-4">
          <Skeleton className="h-3 w-20 rounded-none" />
          <Skeleton className="h-7 w-52 rounded-none" />
          <Skeleton className="h-4 w-24 rounded-none" />
        </div>
        <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="aspect-square w-full rounded-2xl" />
              <Skeleton className="h-4 w-3/4 rounded-none" />
              <Skeleton className="h-4 w-1/3 rounded-none" />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">Buscando productos...</span>
    </div>
  );
}
