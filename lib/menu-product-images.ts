// Imágenes representativas para platillos que todavía no tienen foto propia.
// Se guardan en /public/menu y se usan solo como respaldo.

const normalize = (value?: string | null) =>
  (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const MATCHERS: Array<{ image: string; matches: (key: string) => boolean }> = [
  {
    image: "/menu/agua-fresca-de-frutas.webp",
    matches: (key) => key.includes("agua-fresca") || key.includes("agua-de-frutas"),
  },
  {
    image: "/menu/cafe-de-olla.webp",
    matches: (key) => key.includes("cafe-de-olla"),
  },
  {
    image: "/menu/tacos-de-guiso.webp",
    matches: (key) => key.includes("taco"),
  },
  {
    image: "/menu/comida-corrida.webp",
    matches: (key) => key.includes("comida-corrida"),
  },
  {
    image: "/menu/variedad-de-guisados.webp",
    matches: (key) => key.includes("variedad-de-guisados") || key.includes("guisado"),
  },
  {
    image: "/menu/tortillas-hechas-a-mano.webp",
    matches: (key) => key.includes("tortilla"),
  },
  {
    image: "/menu/flautas.webp",
    matches: (key) => key.includes("flauta"),
  },
  {
    image: "/menu/gorditas.webp",
    matches: (key) => key.includes("gordita"),
  },
  {
    image: "/menu/huaraches.webp",
    matches: (key) => key.includes("huarache"),
  },
  {
    image: "/menu/sopes.webp",
    matches: (key) => key.includes("sope"),
  },
];

export function getMenuProductImageUrl({
  productName,
  productSlug,
}: {
  productName?: string | null;
  productSlug?: string | null;
}) {
  const keys = [normalize(productSlug), normalize(productName)].filter(Boolean);
  for (const key of keys) {
    const match = MATCHERS.find((entry) => entry.matches(key));
    if (match) return match.image;
  }
  return null;
}
