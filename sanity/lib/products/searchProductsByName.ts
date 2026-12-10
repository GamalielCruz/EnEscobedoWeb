import { defineQuery } from "next-sanity";
import type { PRODUCT_SEARCH_QUERY_RESULT } from "@/sanity.types";
import { sanityFetch } from "../live";

export const searchProductsByName = async (
    searchParam: string
): Promise<PRODUCT_SEARCH_QUERY_RESULT> => {
    // Soft delete publico: solo productos aprobados y no ocultos; docs viejos sin isVisible siguen visibles.
    // El catálogo del súper (abarrotes-pilot) no aparece en la búsqueda global:
    // solo se navega desde su propia tienda.
    const PRODUCT_SEARCH_QUERY = defineQuery(`
     *[
        _type == "product"
        && name match $searchParam
        && approvalStatus == "approved"
        && isVisible != false
        && affiliateStore->storeId != "abarrotes-pilot"
        && affiliateStore->_id != "abarrotes-pilot"
     ] | order(name asc)
    {
      ...,
      affiliateStore->{ _id, name }
    }
    `);

    try {
        const products = await sanityFetch({
            query: PRODUCT_SEARCH_QUERY,
            params: {
                searchParam: `${searchParam}`,
            },
        });

        return products.data || [];
    } catch(error) {
        console.log("Error fetching products by name:", error);
        return [];
    }
};
