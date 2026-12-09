export type OutletProduct = {
  id: string;
  title: string;
  price: number;
  imageUrl: string;
};

export function formatOutletPrice(price: number) {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(price);
}
