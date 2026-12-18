"use client";

import Form from "next/form";
import { SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef } from "react";

type SearchFormProps = {
  initialQuery?: string;
  autoFocus?: boolean;
};

export function SearchForm({ initialQuery = "", autoFocus = false }: SearchFormProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const runSearch = () => {
    const term = inputRef.current?.value.trim() ?? "";
    router.push(term ? `/search?query=${encodeURIComponent(term)}` : "/search");
  };

  return (
    <Form
      action="/search"
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();
        runSearch();
      }}
    >
      <div className="relative w-full">
        <input
          ref={inputRef}
          type="search"
          name="query"
          defaultValue={initialQuery}
          placeholder="Buscar productos"
          aria-label="Buscar productos"
          autoFocus={autoFocus}
          enterKeyHint="search"
          className="h-12 w-full min-w-0 rounded-full border border-gray-200 bg-white pl-4 pr-12 text-base font-medium text-[#09193B] placeholder:text-gray-500 transition focus:border-[#eb1901] focus:outline-none focus:ring-2 focus:ring-[#eb1901]/15"
        />
        <button
          type="submit"
          aria-label="Buscar"
          onClick={(event) => {
            event.preventDefault();
            runSearch();
          }}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-full text-[#eb1901]"
        >
          <SearchIcon className="h-5 w-5" />
        </button>
      </div>
    </Form>
  );
}

export default SearchForm;
