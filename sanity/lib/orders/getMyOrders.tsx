import { defineQuery } from "next-sanity";
import { client } from "../client";

// Campos que pintan las tarjetas de /orders (mismos que getMyOrders).
const ORDER_FIELDS = `
  ...,
  "isClickCollect": orderType == "pickup",
  "storeInfo": select(
    orderType == "pickup" => {
      "storeName": pickupStore->name,
      "storeAddress": pickupStore->address.street,
      "storePhone": pickupStore->contact.phone
    }
  ),
  products[]{
    ...,
    product->
  }
`;

// Página de pedidos: los MÁS RECIENTES (los activos siempre caen aquí por
// orderDate desc) y el total, para saber si existe un «Ver más».
const MY_ORDERS_PAGE_QUERY = defineQuery(`
  {
    "orders": *[_type == "order" && clerkUserId == $userId] | order(orderDate desc) [0...$limit] {
      ${ORDER_FIELDS}
    },
    "total": count(*[_type == "order" && clerkUserId == $userId])
  }
`);

// Pedido puntual para el seguimiento (?order=) cuando aún no cae en la
// primera página del listado (p. ej. un pedido activo antiguo).
const MY_ORDER_BY_NUMBER_QUERY = defineQuery(`
  *[_type == "order" && clerkUserId == $userId && (orderNumber == $orderNumber || _id == $orderNumber)][0]{
    _id,
    orderNumber
  }
`);

export async function findMyOrderNumber(
  userId: string,
  orderNumber: string
): Promise<string | null> {
  if (!userId || !orderNumber) return null;

  try {
    const order = await client.fetch(
      MY_ORDER_BY_NUMBER_QUERY,
      { userId, orderNumber },
      { useCdn: false, cache: "no-store", stega: false }
    );
    return typeof order?.orderNumber === "string" ? order.orderNumber : null;
  } catch (error) {
    console.error("Error fetching order by number: ", error);
    return null;
  }
}

export async function getOrdersPage(userId: string, limit: number) {
  if (!userId) {
    throw new Error("User ID is required");
  }

  const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit) || 1));

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const result = await client.fetch(
        MY_ORDERS_PAGE_QUERY,
        { userId, limit: safeLimit },
        // stega (encoded source maps de Sanity) añade caracteres invisibles al
        // orderNumber en desarrollo, lo que rompería el cotejo con ?order= y
        // ensuciaría los enlaces de seguimiento. Aquí necesitamos el valor tal
        // cual está guardado.
        { useCdn: false, cache: "no-store", stega: false }
      );
      return {
        orders: Array.isArray(result?.orders) ? result.orders : [],
        total: typeof result?.total === "number" ? result.total : 0,
      };
    } catch (error) {
      console.error("Error fetching orders page: ", error);
      if (attempt === 2) return { orders: [], total: 0 };
    }
  }

  return { orders: [], total: 0 };
}

export async function getMyOrders(userId: string) {
  if (!userId) {
    throw new Error("User ID is required");
  }

  // Define the query to get unified orders
  const MY_ORDERS_QUERY = defineQuery(`
    *[_type == "order" && clerkUserId == $userId] | order(orderDate desc) {
      ...,
      "isClickCollect": orderType == "pickup",
      "storeInfo": select(
        orderType == "pickup" => {
          "storeName": pickupStore->name,
          "storeAddress": pickupStore->address.street,
          "storePhone": pickupStore->contact.phone
        }
      ),
      products[]{
        ...,
        product->
      }
    }
 `);

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await client.fetch(MY_ORDERS_QUERY, { userId }, { useCdn: false, cache: "no-store" });
    } catch (error) {
      console.error("Error fetching orders: ", error);
      if (attempt === 2) return [];
    }
  }

  return [];
}

