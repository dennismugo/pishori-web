export const BRAND_COLORS = {
  forestGreen: "#173F32",
  deepGreen: "#102D25",
  warmIvory: "#FAF8F1",
  champagneGold: "#C5A46D",
  softBeige: "#EDE6D8",
  charcoal: "#242822",
  white: "#FFFFFF",
} as const;

export const ORDER_STATUSES = [
  "Pending Payment",
  "Paid",
  "Processing",
  "Ready for Dispatch",
  "Out for Delivery",
  "Delivered",
  "Cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["unpaid", "pending", "paid", "failed"] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ORDER_STATUS_STEPS: OrderStatus[] = [
  "Pending Payment",
  "Paid",
  "Processing",
  "Ready for Dispatch",
  "Out for Delivery",
  "Delivered",
];

export const KENYAN_COUNTIES = [
  "Nairobi",
  "Kiambu",
  "Kirinyaga",
  "Mombasa",
  "Kisumu",
  "Nakuru",
  "Uasin Gishu",
  "Kajiado",
  "Machakos",
  "Murang'a",
  "Nyeri",
  "Embu",
  "Meru",
  "Laikipia",
  "Nyandarua",
  "Tharaka-Nithi",
  "Kilifi",
  "Kwale",
  "Taita-Taveta",
  "Garissa",
  "Wajir",
  "Mandera",
  "Marsabit",
  "Isiolo",
  "Kitui",
  "Makueni",
  "Turkana",
  "West Pokot",
  "Samburu",
  "Trans Nzoia",
  "Elgeyo-Marakwet",
  "Nandi",
  "Baringo",
  "Kericho",
  "Bomet",
  "Kakamega",
  "Vihiga",
  "Bungoma",
  "Busia",
  "Siaya",
  "Homa Bay",
  "Migori",
  "Kisii",
  "Nyamira",
  "Narok",
  "Tana River",
  "Lamu",
] as const;

export const DELIVERY_METHODS = [
  {
    id: "nairobi_dispatch",
    label: "Nairobi & Environs Courier Dispatch",
    description: "Dispatched directly to your estate or office address within Nairobi Metropolitan.",
    feeKey: "delivery_nairobi_fee",
  },
  {
    id: "upcountry_courier",
    label: "Regional County Parcel Courier",
    description: "Tracked regional parcel delivery across Kenyan counties.",
    feeKey: "delivery_upcountry_fee",
  },
  {
    id: "pickup_point",
    label: "Collection Point Pickup",
    description: "Collect your order from our designated dispatch hub once ready.",
    feeKey: "delivery_pickup_fee",
  },
] as const;

export function formatKES(amount: number): string {
  return `KES ${Math.round(amount).toLocaleString("en-KE")}`;
}

export function formatEastAfricaTimestamp(rawDate: string): string {
  if (!rawDate) return "";
  const normalized =
    rawDate.includes("T") || rawDate.endsWith("Z")
      ? rawDate
      : `${rawDate.replace(" ", "T")}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return rawDate;
  return parsed.toLocaleString("en-KE", {
    timeZone: "Africa/Nairobi",
    dateStyle: "medium",
    timeStyle: "short",
  });
}
