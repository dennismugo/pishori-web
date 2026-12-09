"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  Minus,
  Package,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Settings as SettingsIcon,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Users,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { AdminAuthScreen } from "@/components/admin/AdminAuthScreen";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import {
  ORDER_STATUSES,
  formatEastAfricaTimestamp,
  formatKES,
  type OrderStatus,
  type PaymentStatus,
} from "@/lib/constants";
import type { Order, Product, ProductVariation, StoreSettings } from "@/lib/db/types";

type AdminTab =
  | "overview"
  | "products"
  | "orders"
  | "reports"
  | "customers"
  | "inquiries"
  | "notifications"
  | "settings";

interface MetricTrend {
  current: number;
  previous: number;
  delta: number;
  percent: number;
  direction: "up" | "down" | "flat";
}

interface OverviewData {
  metrics: {
    totalRevenueKes: number;
    totalOrders: number;
    pendingOrders: number;
    completedOrders: number;
    cancelledOrders?: number;
    totalCustomers: number;
    totalUnitsSold: number;
    trends?: {
      revenue: MetricTrend;
      orders: MetricTrend;
      customers: MetricTrend;
      unitsSold: MetricTrend;
    };
  };
  recentEmails: {
    id: number;
    recipient_email: string;
    subject: string;
    delivery_status: string;
    created_at: string;
  }[];
  contactInquiries?: {
    id: number;
    name: string;
    email: string;
    phone: string | null;
    message: string;
    created_at: string;
  }[];
  monthlySeries?: {
    month: string;
    paidKes: number;
    pendingKes: number;
  }[];
  salesSeries?: Record<"12m" | "30d" | "7d" | "24h", {
    label: string;
    sales: number;
    revenueKes: number;
  }[]>;
  topProducts?: {
    id: number;
    productName: string;
    weightLabel: string;
    sku: string;
    imageUrl: string;
    totalSold: number;
    totalRevenueKes: number;
  }[];
  countyBreakdown?: {
    county: string;
    orderCount: number;
    totalKes: number;
  }[];
}

interface AdminCustomerRow {
  id: number;
  email: string;
  name: string;
  phone: string | null;
  role: string;
  createdAt: string;
  orderCount: number;
  totalSpentKes: number;
}

const SIDEBAR_ITEMS: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "overview", label: "Dashboard", icon: BarChart3 },
  { id: "products", label: "Products", icon: Package },
  { id: "orders", label: "Orders", icon: ShoppingCart },
  { id: "reports", label: "Reports", icon: BarChart3 },
  { id: "customers", label: "Customers", icon: Users },
  { id: "inquiries", label: "Messages", icon: MessageSquare },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "settings", label: "Settings", icon: SettingsIcon },
];

function getOrderStatusPillClass(status: OrderStatus): string {
  if (status === "Delivered" || status === "Paid") {
    return "bg-emerald-50 text-emerald-800 border-emerald-200";
  }
  if (status === "Cancelled") {
    return "bg-rose-50 text-rose-800 border-rose-200";
  }
  return "bg-[#EDE6D8] text-[#102D25] border-[#C5A46D]/40";
}

function getPaymentPillClass(paymentStatus: PaymentStatus, solid = false): string {
  if (paymentStatus === "paid") {
    return solid
      ? "bg-emerald-700 text-white border-emerald-700"
      : "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (paymentStatus === "failed") {
    return solid
      ? "bg-rose-700 text-white border-rose-700"
      : "bg-rose-50 text-rose-700 border-rose-200";
  }
  return "bg-[#FAF8F1] text-[#242822]/75 border-[#EAE6DC]";
}

function getInitials(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function createLightDismissHandlers(
  dialogRef: React.RefObject<HTMLDialogElement | null>,
  pointerOutsideRef: React.MutableRefObject<boolean>
) {
  const isOutside = (event: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement) => {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };

  return {
    onPointerDown: (event: React.PointerEvent<HTMLDialogElement>) => {
      const dialog = dialogRef.current;
      if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
      pointerOutsideRef.current = isOutside(event, dialog);
    },
    onPointerUp: (event: React.PointerEvent<HTMLDialogElement>) => {
      const dialog = dialogRef.current;
      if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
      if (pointerOutsideRef.current && isOutside(event, dialog) && dialog.open) {
        dialog.close();
      }
      pointerOutsideRef.current = false;
    },
  };
}

export function AdminClient() {
  const router = useRouter();
  const { adminUser, refreshUser, signOut } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AdminTab>("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [viewingOrder, setViewingOrder] = useState<Order | null>(null);
  const orderDialogRef = useRef<HTMLDialogElement | null>(null);
  const orderDialogPointerOutsideRef = useRef(false);
  const [customers, setCustomers] = useState<AdminCustomerRow[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);

  // Top bar search & chart controls
  const [globalSearch, setGlobalSearch] = useState("");
  const [timeframe, setTimeframe] = useState<"12m" | "30d" | "7d" | "24h">("12m");
  const [chartMode, setChartMode] = useState<"combined" | "bar" | "line">("combined");
  const [orderStatusFilter, setOrderStatusFilter] = useState("ALL");
  const [orderPriceFilter, setOrderPriceFilter] = useState("ALL");
  const [orderSort, setOrderSort] = useState<"newest" | "oldest" | "highest" | "lowest">("newest");
  const [reportPeriod, setReportPeriod] = useState<"all" | "today" | "7d" | "30d" | "90d" | "custom">("30d");
  const [reportDateFrom, setReportDateFrom] = useState("");
  const [reportDateTo, setReportDateTo] = useState("");
  const [reportStatus, setReportStatus] = useState("ALL");
  const [reportPayment, setReportPayment] = useState("ALL");
  const [showAllReportOrders, setShowAllReportOrders] = useState(false);

  // New Product form
  const [showNewProduct, setShowNewProduct] = useState(false);
  const [newProdName, setNewProdName] = useState("");
  const [newProdSlug, setNewProdSlug] = useState("");
  const [newProdSub, setNewProdSub] = useState("");
  const [newProdDesc, setNewProdDesc] = useState("");
  const [newProdImg, setNewProdImg] = useState("/images/pishori-pouch-pack.jpg");
  const [newProdWeightLabel, setNewProdWeightLabel] = useState("1 KG");
  const [newProdWeightKg, setNewProdWeightKg] = useState("1");
  const [newProdPriceKes, setNewProdPriceKes] = useState("");

  // Edit / Delete Product state
  const [editingProductId, setEditingProductId] = useState<number | null>(null);
  const [editProdName, setEditProdName] = useState("");
  const [editProdSlug, setEditProdSlug] = useState("");
  const [editProdSub, setEditProdSub] = useState("");
  const [editProdDesc, setEditProdDesc] = useState("");
  const [editProdOrigin, setEditProdOrigin] = useState("");
  const [editProdStorage, setEditProdStorage] = useState("");
  const [editProdImg, setEditProdImg] = useState("/images/pishori-pouch-pack.jpg");
  const [editProdFeatured, setEditProdFeatured] = useState(true);
  const [editProdActive, setEditProdActive] = useState(true);
  const [savingEditProd, setSavingEditProd] = useState(false);
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<number | null>(null);
  const [deletingProdId, setDeletingProdId] = useState<number | null>(null);

  // Add Variation state
  const [addingVarForProduct, setAddingVarForProduct] = useState<number | null>(null);
  const [newVarLabel, setNewVarLabel] = useState("1 KG");
  const [newVarKg, setNewVarKg] = useState("1");
  const [newVarSku, setNewVarSku] = useState("");
  const [newVarPrice, setNewVarPrice] = useState("400");

  const [selectedCustomerEmail, setSelectedCustomerEmail] = useState<string | null>(null);
  const customerDialogRef = useRef<HTMLDialogElement | null>(null);
  const customerDialogPointerOutsideRef = useRef(false);
  const [customerSort, setCustomerSort] = useState<"highest_spend" | "most_orders" | "newest" | "name">("highest_spend");
  const [customerOrderNumberFilter, setCustomerOrderNumberFilter] = useState("");
  const [customerOrderDateFrom, setCustomerOrderDateFrom] = useState("");
  const [customerOrderDateTo, setCustomerOrderDateTo] = useState("");
  const [seenInquiryId, setSeenInquiryId] = useState(0);
  const activeTabRef = useRef<AdminTab>(tab);

  useEffect(() => {
    activeTabRef.current = tab;
  }, [tab]);

  useEffect(() => {
    const dialog = orderDialogRef.current;
    if (!dialog) return;
    if (viewingOrder) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [viewingOrder]);

  useEffect(() => {
    const dialog = customerDialogRef.current;
    if (!dialog) return;
    if (selectedCustomerEmail) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [selectedCustomerEmail]);

  const fetchAdminData = useCallback(async () => {
    if (!adminUser || adminUser.role !== "admin") return;
    try {
      const [ovRes, prodRes, ordRes, custRes, setRes] = await Promise.all([
        fetch("/api/admin/overview", { cache: "no-store" }),
        fetch("/api/admin/products", { cache: "no-store" }),
        fetch("/api/admin/orders", { cache: "no-store" }),
        fetch("/api/admin/customers", { cache: "no-store" }),
        fetch("/api/admin/settings", { cache: "no-store" }),
      ]);
      if (ovRes.ok) {
        const ovData = (await ovRes.json()) as OverviewData;
        setOverview(ovData);
        let savedSeen = 0;
        try {
          savedSeen = Number(window.localStorage.getItem("pishori_admin_seen_inquiry_id") || "0") || 0;
        } catch {
          savedSeen = 0;
        }
        const maxId = (ovData.contactInquiries ?? []).reduce((m, i) => Math.max(m, i.id), 0);
        if (activeTabRef.current === "inquiries" && maxId > savedSeen) {
          savedSeen = maxId;
          try {
            window.localStorage.setItem("pishori_admin_seen_inquiry_id", String(maxId));
          } catch {
            // Ignore storage errors
          }
        }
        setSeenInquiryId((prev) => Math.max(prev, savedSeen));
      }
      if (prodRes.ok) setProducts(((await prodRes.json()) as { products: Product[] }).products);
      if (ordRes.ok) setOrders(((await ordRes.json()) as { orders: Order[] }).orders);
      if (custRes.ok) setCustomers(((await custRes.json()) as { customers: AdminCustomerRow[] }).customers);
      if (setRes.ok) setSettings(((await setRes.json()) as { settings: StoreSettings }).settings);
    } finally {
      setLoading(false);
    }
  }, [adminUser]);

  useEffect(() => {
    if (!adminUser || adminUser.role !== "admin") return;
    let active = true;
    const syncIfVisible = () => {
      if (active && document.visibilityState === "visible") {
        void fetchAdminData();
      }
    };

    Promise.resolve().then(() => {
      if (active) void fetchAdminData();
    });

    const intervalId = window.setInterval(syncIfVisible, 6000);
    window.addEventListener("focus", syncIfVisible);
    document.addEventListener("visibilitychange", syncIfVisible);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", syncIfVisible);
      document.removeEventListener("visibilitychange", syncIfVisible);
    };
  }, [adminUser, fetchAdminData]);

  const loadAll = fetchAdminData;

  const filteredOrders = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return orders.filter((o) => {
      const matchStatus = orderStatusFilter === "ALL" || o.status === orderStatusFilter;
      const matchPrice = orderPriceFilter === "ALL"
        || (orderPriceFilter === "under500" && o.totalKes < 500)
        || (orderPriceFilter === "500to1500" && o.totalKes >= 500 && o.totalKes <= 1500)
        || (orderPriceFilter === "over1500" && o.totalKes > 1500);
      const matchQ =
        !q ||
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerEmail.toLowerCase().includes(q) ||
        o.county.toLowerCase().includes(q);
      return matchStatus && matchPrice && matchQ;
    }).sort((a, b) => {
      if (orderSort === "oldest") return a.createdAt.localeCompare(b.createdAt);
      if (orderSort === "highest") return b.totalKes - a.totalKes;
      if (orderSort === "lowest") return a.totalKes - b.totalKes;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [orders, orderStatusFilter, orderPriceFilter, orderSort, globalSearch]);

  const filteredProducts = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.variations.some((v) => v.sku.toLowerCase().includes(q) || v.weightLabel.toLowerCase().includes(q))
    );
  }, [products, globalSearch]);

  const filteredCustomers = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const list = q
      ? customers.filter((customer) =>
          [customer.name, customer.email, customer.phone ?? "", customer.role]
            .some((value) => value.toLowerCase().includes(q))
        )
      : [...customers];

    return list.sort((a, b) => {
      if (customerSort === "most_orders") {
        return b.orderCount - a.orderCount || b.totalSpentKes - a.totalSpentKes;
      }
      if (customerSort === "newest") {
        return b.createdAt.localeCompare(a.createdAt);
      }
      if (customerSort === "name") {
        return a.name.localeCompare(b.name);
      }
      return b.totalSpentKes - a.totalSpentKes || b.orderCount - a.orderCount;
    });
  }, [customers, globalSearch, customerSort]);

  const customerSummary = useMemo(() => {
    const activeBuyers = customers.filter((c) => c.orderCount > 0);
    const totalPaidSpend = customers.reduce((sum, c) => sum + c.totalSpentKes, 0);
    const maxCustomerSpend = customers.reduce((max, c) => Math.max(max, c.totalSpentKes), 0);
    return {
      totalCount: customers.length,
      activeBuyersCount: activeBuyers.length,
      conversionRate: customers.length > 0 ? Math.round((activeBuyers.length / customers.length) * 100) : 0,
      totalPaidSpend,
      avgSpendPerBuyer: activeBuyers.length > 0 ? Math.round(totalPaidSpend / activeBuyers.length) : 0,
      maxCustomerSpend,
    };
  }, [customers]);

  const filteredReportOrders = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const nairobiDate = (value: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(new Date(value));
    const today = nairobiDate(new Date().toISOString());
    const cutoff = new Date(`${today}T00:00:00+03:00`);
    if (reportPeriod === "7d") cutoff.setDate(cutoff.getDate() - 6);
    else if (reportPeriod === "30d") cutoff.setDate(cutoff.getDate() - 29);
    else if (reportPeriod === "90d") cutoff.setDate(cutoff.getDate() - 89);
    const cutoffDate = nairobiDate(cutoff.toISOString());

    return orders.filter((order) => {
      if (reportStatus !== "ALL" && order.status !== reportStatus) return false;
      if (reportPayment !== "ALL" && order.paymentStatus !== reportPayment) return false;
      const date = nairobiDate(order.createdAt);
      if (reportPeriod === "custom") {
        if (reportDateFrom && date < reportDateFrom) return false;
        if (reportDateTo && date > reportDateTo) return false;
      } else if (reportPeriod !== "all" && date < cutoffDate) return false;
      if (q && ![
        order.orderNumber,
        order.customerName,
        order.customerEmail,
        ...order.items.map((item) => item.productName),
      ].some((value) => value.toLowerCase().includes(q))) return false;
      return true;
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [orders, globalSearch, reportPeriod, reportDateFrom, reportDateTo, reportStatus, reportPayment]);

  const reportSummary = useMemo(() => {
    const activeOrders = filteredReportOrders.filter((order) => order.status !== "Cancelled");
    const paidOrders = activeOrders.filter((order) => order.paymentStatus === "paid");
    const unpaidOrders = activeOrders.filter((order) => order.paymentStatus !== "paid");
    const grouped = new Map<
      string,
      { productName: string; weightLabel: string; imageUrl: string; units: number; revenue: number; orders: Set<number> }
    >();
    for (const order of paidOrders) {
      for (const item of order.items) {
        const key = `${item.productName}::${item.weightLabel}`;
        const row = grouped.get(key) ?? {
          productName: item.productName,
          weightLabel: item.weightLabel,
          imageUrl: item.imageUrl || "/images/pishori-pouch-pack.jpg",
          units: 0,
          revenue: 0,
          orders: new Set<number>(),
        };
        row.units += item.quantity;
        row.revenue += item.lineTotalKes;
        row.orders.add(order.id);
        grouped.set(key, row);
      }
    }
    const paidRevenue = paidOrders.reduce((sum, order) => sum + order.totalKes, 0);
    const unitsSold = paidOrders.reduce((sum, order) => sum + order.items.reduce((units, item) => units + item.quantity, 0), 0);
    const productsList = [...grouped.values()].sort((a, b) => b.revenue - a.revenue);
    const productRevenueTotal = productsList.reduce((sum, item) => sum + item.revenue, 0);

    return {
      orderCount: filteredReportOrders.length,
      paidCount: paidOrders.length,
      unpaidCount: unpaidOrders.length,
      paidRevenue,
      avgOrderValue: paidOrders.length > 0 ? Math.round(paidRevenue / paidOrders.length) : 0,
      pendingValue: unpaidOrders.reduce((sum, order) => sum + order.totalKes, 0),
      unitsSold,
      productRevenueTotal,
      products: productsList,
    };
  }, [filteredReportOrders]);

  // Strict RBAC gate in UI (server enforces RBAC on every /api/admin/* route)
  if (!adminUser || adminUser.role !== "admin") {
    return <AdminAuthScreen initialMode="login" />;
  }

  const handleUploadImage = async (file: File): Promise<string | null> => {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
    const data = (await res.json()) as { url?: string; error?: string };
    if (!res.ok || !data.url) {
      showToast(data.error || "Image upload failed", "error");
      return null;
    }
    showToast("Image uploaded successfully.");
    return data.url;
  };

  const handleUpdateVariation = async (
    variation: ProductVariation,
    patch: Partial<{ priceKes: number; sku: string; imageUrl: string }>
  ) => {
    const res = await fetch(`/api/admin/variations/${variation.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = (await res.json()) as { products?: Product[]; error?: string };
    if (!res.ok) {
      showToast(data.error || "Failed to update variation", "error");
    } else {
      if (data.products) setProducts(data.products);
      showToast(`Saved ${variation.weightLabel} (${variation.sku}).`);
      void loadAll();
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newProdName,
        slug: newProdSlug,
        subtitle: newProdSub,
        description: newProdDesc,
        originNote: "Mwea, Kirinyaga County",
        storageInfo: "Store in a cool, dry pantry.",
        benefits: ["Unblended Pure Mwea Pishori grain"],
        faqs: [],
        galleryImages: [newProdImg],
        initialVariation: {
          weightLabel: newProdWeightLabel,
          weightKg: Number(newProdWeightKg),
          sku: `PP-${newProdSlug.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 35)}-${newProdWeightKg.replace(/\./g, "-")}KG`,
          priceKes: Number(newProdPriceKes),
        },
        featured: true,
        isActive: true,
      }),
    });
    const data = (await res.json()) as { products?: Product[]; error?: string };
    if (!res.ok) {
      showToast(data.error || "Could not create product", "error");
    } else {
      if (data.products) setProducts(data.products);
      setShowNewProduct(false);
      setNewProdName("");
      setNewProdSlug("");
      setNewProdSub("");
      setNewProdDesc("");
      setNewProdWeightLabel("1 KG");
      setNewProdWeightKg("1");
      setNewProdPriceKes("");
      showToast("Product created.");
      void loadAll();
    }
  };

  const startEditProduct = (product: Product) => {
    if (editingProductId === product.id) {
      setEditingProductId(null);
      return;
    }
    setEditingProductId(product.id);
    setConfirmDeleteProdId(null);
    setEditProdName(product.name);
    setEditProdSlug(product.slug);
    setEditProdSub(product.subtitle || "");
    setEditProdDesc(product.description || "");
    setEditProdOrigin(product.originNote || "");
    setEditProdStorage(product.storageInfo || "");
    setEditProdImg(product.galleryImages[0] || "/images/pishori-pouch-pack.jpg");
    setEditProdFeatured(product.featured);
    setEditProdActive(product.isActive);
  };

  const handleSaveEditProduct = async (e: React.FormEvent, product: Product) => {
    e.preventDefault();
    setSavingEditProd(true);
    try {
      const updatedGallery = [
        editProdImg,
        ...product.galleryImages.filter((img) => img !== editProdImg),
      ];
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editProdName,
          slug: editProdSlug,
          subtitle: editProdSub,
          description: editProdDesc,
          originNote: editProdOrigin,
          storageInfo: editProdStorage,
          galleryImages: updatedGallery,
          featured: editProdFeatured,
          isActive: editProdActive,
        }),
      });
      const data = (await res.json()) as { products?: Product[]; error?: string };
      if (!res.ok) {
        showToast(data.error || "Could not update product", "error");
      } else {
        if (data.products) setProducts(data.products);
        setEditingProductId(null);
        showToast(`Saved changes to ${editProdName}.`);
        void loadAll();
      }
    } finally {
      setSavingEditProd(false);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    setDeletingProdId(product.id);
    try {
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as {
        products?: Product[];
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        showToast(data.error || "Could not delete product", "error");
      } else {
        if (data.products) setProducts(data.products);
        setConfirmDeleteProdId(null);
        if (editingProductId === product.id) setEditingProductId(null);
        showToast(data.message || `${product.name} removed.`);
        void loadAll();
      }
    } finally {
      setDeletingProdId(null);
    }
  };

  const handleCreateVariation = async (e: React.FormEvent, productId: number) => {
    e.preventDefault();
    const res = await fetch("/api/admin/variations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId,
        weightLabel: newVarLabel,
        weightKg: Number(newVarKg),
        sku: newVarSku,
        priceKes: Number(newVarPrice),
        imageUrl: Number(newVarKg) >= 10 ? "/images/pishori-sack-pack.jpg" : "/images/pishori-pouch-pack.jpg",
        sortOrder: 9,
      }),
    });
    const data = (await res.json()) as { products?: Product[]; error?: string };
    if (!res.ok) {
      showToast(data.error || "Could not add variation", "error");
    } else {
      if (data.products) setProducts(data.products);
      setAddingVarForProduct(null);
      setNewVarSku("");
      showToast("Variation added.");
    }
  };

  const handleUpdateOrder = async (
    orderNumber: string,
    patch: { status?: OrderStatus; paymentStatus?: PaymentStatus }
  ) => {
    const res = await fetch(`/api/admin/orders/${orderNumber}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = (await res.json()) as { order?: Order; error?: string };
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        void refreshUser();
      }
      showToast(data.error || "Failed to update order", "error");
    } else if (data.order) {
      setOrders((prev) => prev.map((o) => (o.orderNumber === orderNumber ? data.order! : o)));
      const msg = patch.paymentStatus
        ? `Order ${orderNumber} payment updated to ${data.order.paymentStatus.toUpperCase()} (${data.order.status}) & customer notified.`
        : `Order ${orderNumber} updated to ${data.order.status} & customer notified.`;
      showToast(msg);
      void loadAll();
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const res = await fetch("/api/admin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    if (!res.ok) {
      showToast("Failed to save store settings", "error");
    } else {
      showToast("Store settings updated across the platform.");
    }
  };

  const activeTitle =
    tab === "overview"
      ? "Dashboard Overview"
      : tab === "products"
      ? "Products & Variations"
      : tab === "orders"
      ? "Order Management"
      : tab === "reports"
      ? "Reports & Insights"
      : tab === "customers"
      ? "Customers"
      : tab === "inquiries"
      ? "Enquiry Messages"
      : tab === "notifications"
      ? "Notifications & Email Logs"
      : "Store Settings";

  const todayFormatted = new Date().toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const alertCount = overview?.metrics.pendingOrders ?? 0;
  const inquiryCount = overview?.contactInquiries?.length ?? 0;
  const unreadInquiryCount = (overview?.contactInquiries ?? []).filter(
    (i) => i.id > seenInquiryId
  ).length;
  const selectedHistoryCustomer = customers.find((customer) => customer.email === selectedCustomerEmail);
  const activeSalesSeries = overview?.salesSeries?.[timeframe] ?? [];
  const periodRevenueKes = activeSalesSeries.reduce((sum, point) => sum + point.revenueKes, 0);
  const periodSales = activeSalesSeries.reduce((sum, point) => sum + point.sales, 0);
  const customerHistoryOrders = selectedCustomerEmail
    ? orders
        .filter((order) => order.customerEmail === selectedCustomerEmail)
        .filter((order) => {
          const search = customerOrderNumberFilter.trim().toLowerCase();
          if (search && !order.orderNumber.toLowerCase().includes(search)) return false;
          const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(
            new Date(order.createdAt)
          );
          if (customerOrderDateFrom && date < customerOrderDateFrom) return false;
          if (customerOrderDateTo && date > customerOrderDateTo) return false;
          return true;
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    : [];

  const selectTab = (nextTab: AdminTab) => {
    setTab(nextTab);
    if (nextTab === "inquiries") {
      const maxId = (overview?.contactInquiries ?? []).reduce((m, i) => Math.max(m, i.id), 0);
      if (maxId > seenInquiryId) {
        setSeenInquiryId(maxId);
        try {
          window.localStorage.setItem("pishori_admin_seen_inquiry_id", String(maxId));
        } catch {
          // Ignore storage errors
        }
      }
    }
  };

  return (
    <div className="min-h-screen flex bg-[#F7F6F2] text-[#242822]">
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:flex flex-col justify-between bg-[#102D25] text-[#FAF8F1] border-r border-[#173F32] sticky top-0 h-screen z-40 shrink-0 transition-all duration-200 ${
          sidebarCollapsed ? "w-20" : "w-64"
        }`}
      >
        {/* Collapse Toggle Pill on Right Edge */}
        <button
          type="button"
          onClick={() => setSidebarCollapsed((c) => !c)}
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="absolute -right-3.5 top-7 z-40 w-7 h-7 rounded-sm bg-[#173F32] border border-[#C5A46D]/50 shadow-sm flex items-center justify-center text-[#FAF8F1] hover:bg-[#1e4e3f] cursor-pointer"
        >
          {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>

        <div>
          {/* Brand Header (non-clickable) */}
          <div className={`h-20 flex items-center border-b border-[#FAF8F1]/15 ${sidebarCollapsed ? "justify-center px-2" : "px-6"}`}>
            {sidebarCollapsed ? (
              <span className="font-serif text-2xl font-bold text-[#FAF8F1] select-none">
                PP
              </span>
            ) : (
              <div className="cursor-default select-none">
                <BrandLogo variant="light" />
              </div>
            )}
          </div>

          {/* Vertical Nav Items */}
          <nav aria-label="Admin Navigation" className="p-3 space-y-1 mt-2">
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`w-full relative flex items-center justify-between rounded-sm px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-[#173F32] text-[#FAF8F1] font-semibold"
                      : "text-[#FAF8F1]/75 hover:bg-[#173F32]/60 hover:text-[#FAF8F1]"
                  }`}
                >
                  {active && (
                    <span
                      className="absolute left-0 top-2 bottom-2 w-1 rounded-r-xs bg-[#C5A46D]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`w-[18px] h-[18px] shrink-0 ${
                        active ? "text-[#C5A46D]" : "text-[#FAF8F1]/60"
                      }`}
                    />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!sidebarCollapsed && (
                    <span className="flex items-center gap-2 shrink-0">
                      {item.id === "inquiries" && unreadInquiryCount > 0 && (
                        <span className="rounded-xs bg-[#C5A46D] text-[#102D25] px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none">
                          {unreadInquiryCount}
                        </span>
                      )}
                      {item.id === "notifications" && alertCount > 0 && (
                        <span className="rounded-xs bg-[#FAF8F1]/20 text-[#FAF8F1] px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none">
                          {alertCount}
                        </span>
                      )}
                      <ChevronRight
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? "text-[#C5A46D]" : "text-[#FAF8F1]/30"
                        }`}
                      />
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Storefront Link & Sign Out */}
        <div className="p-4 border-t border-[#FAF8F1]/15 space-y-2">
          <Link
            href="/"
            className={`w-full flex items-center gap-2.5 rounded-sm px-3.5 py-2.5 text-xs font-semibold text-[#102D25] bg-[#C5A46D] hover:bg-[#d3b37d] transition-colors ${
              sidebarCollapsed ? "justify-center" : ""
            }`}
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>View Storefront</span>}
          </Link>
          <button
            type="button"
            onClick={async () => {
              await signOut("admin");
              router.push("/admin/login");
            }}
            className={`w-full flex items-center gap-2.5 rounded-sm px-3.5 py-2 text-xs font-semibold text-[#FAF8F1]/85 hover:bg-[#9E2A2B]/35 hover:text-white transition-colors cursor-pointer ${
              sidebarCollapsed ? "justify-center" : ""
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Admin menu">
          <div className="fixed inset-0 bg-[#102D25]/60" onClick={() => setMobileSidebarOpen(false)} />
          <aside className="relative z-10 w-64 bg-[#102D25] text-[#FAF8F1] h-full p-4 flex flex-col justify-between shadow-2xl">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-[#FAF8F1]/15">
                <div className="cursor-default select-none">
                  <BrandLogo variant="light" />
                </div>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  aria-label="Close admin menu"
                  className="p-2 rounded-sm text-[#FAF8F1] hover:bg-[#173F32]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="mt-4 space-y-1">
                {SIDEBAR_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        selectTab(item.id);
                        setMobileSidebarOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-3 rounded-sm px-3.5 py-3 text-sm font-medium ${
                        active ? "bg-[#173F32] text-[#FAF8F1] font-semibold" : "text-[#FAF8F1]/75"
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className={`w-4 h-4 ${active ? "text-[#C5A46D]" : "text-[#FAF8F1]/60"}`} />
                        <span>{item.label}</span>
                      </span>
                      {item.id === "inquiries" && unreadInquiryCount > 0 && (
                        <span className="rounded-xs bg-[#C5A46D] text-[#102D25] px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none">
                          {unreadInquiryCount}
                        </span>
                      )}
                      {item.id === "notifications" && alertCount > 0 && (
                        <span className="rounded-xs bg-[#FAF8F1]/20 text-[#FAF8F1] px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none">
                          {alertCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
            <div className="space-y-2 pt-3 border-t border-[#FAF8F1]/15">
              <Link
                href="/"
                className="flex items-center gap-2 rounded-sm px-3.5 py-2.5 text-xs font-bold text-[#102D25] bg-[#C5A46D] hover:bg-[#d3b37d]"
              >
                <ExternalLink className="w-4 h-4" />
                <span>View Live Storefront</span>
              </Link>
              <button
                type="button"
                onClick={async () => {
                  await signOut("admin");
                  router.push("/admin/login");
                }}
                className="w-full flex items-center gap-2 rounded-sm px-3.5 py-2 text-xs font-semibold text-[#FAF8F1]/85 hover:bg-[#9E2A2B]/35 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (matches reference header: Title+Date left, Search + Bell + User Profile right) */}
        <header className="bg-white/90 backdrop-blur-sm border-b border-[#EAE6DC] px-4 sm:px-8 h-20 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open admin menu"
              className="lg:hidden p-2 rounded-sm hover:bg-[#EDE6D8] text-[#102D25]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-sans text-lg sm:text-xl font-bold text-[#102D25] truncate">
                {activeTitle}
              </h1>
              <p className="text-xs text-[#242822]/60">{todayFormatted}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="relative hidden md:block w-64 lg:w-72">
              <Search className="w-4 h-4 text-[#242822]/45 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                aria-label="Search the current admin section"
                placeholder={
                  tab === "customers"
                    ? "Search customers, email, phone..."
                    : tab === "products"
                    ? "Search products and SKUs..."
                    : tab === "orders"
                    ? "Search orders and customers..."
                    : tab === "reports"
                    ? "Search report orders, customers, products..."
                    : "Search orders, products, customers..."
                }
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                className="w-full h-10 rounded-sm border border-[#EAE6DC] bg-[#F7F6F2] pl-10 pr-4 text-xs text-[#242822] placeholder:text-[#242822]/45"
              />
            </div>

            <div className="flex items-center gap-2" role="group" aria-label="Quick alerts and messages">
              <button
                type="button"
                onClick={() => selectTab("inquiries")}
                title="Customer Enquiry Messages"
                aria-label={`Customer enquiry messages (${unreadInquiryCount})`}
                className={`relative w-10 h-10 rounded-sm border flex items-center justify-center transition-colors cursor-pointer ${
                  tab === "inquiries"
                    ? "border-[#173F32] bg-[#173F32] text-[#FAF8F1]"
                    : "border-[#EAE6DC] bg-white hover:bg-[#FAF8F1] text-[#102D25]"
                }`}
              >
                <MessageSquare className="w-[18px] h-[18px]" aria-hidden="true" />
                {unreadInquiryCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-sm bg-[#173F32] border border-white text-[#FAF8F1] text-[10px] font-bold flex items-center justify-center tabular-nums shadow-xs">
                    {unreadInquiryCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTab("notifications")}
                title="Order Notifications & Dispatch Logs"
                aria-label={`Notifications and alerts (${alertCount})`}
                className={`relative w-10 h-10 rounded-sm border flex items-center justify-center transition-colors cursor-pointer ${
                  tab === "notifications"
                    ? "border-[#173F32] bg-[#173F32] text-[#FAF8F1]"
                    : "border-[#EAE6DC] bg-white hover:bg-[#FAF8F1] text-[#102D25]"
                }`}
              >
                <Bell className="w-[18px] h-[18px]" aria-hidden="true" />
                {alertCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-sm bg-[#C5A46D] border border-white text-[#102D25] text-[10px] font-bold flex items-center justify-center tabular-nums shadow-xs">
                    {alertCount}
                  </span>
                )}
              </button>
            </div>

            <span className="hidden sm:block h-6 w-px bg-[#EAE6DC]" aria-hidden="true" />

            <div className="flex items-center gap-2.5 pl-1">
              {adminUser.avatarUrl ? (
                <img
                  src={adminUser.avatarUrl}
                  alt={adminUser.name}
                  className="w-9 h-9 rounded-sm object-cover border border-[#C5A46D]"
                />
              ) : (
                <div className="w-9 h-9 rounded-sm bg-[#173F32] text-[#FAF8F1] flex items-center justify-center text-xs font-bold">
                  {adminUser.name[0]}
                </div>
              )}
              <div className="hidden sm:block leading-tight">
                <p className="text-xs font-bold text-[#102D25]">{adminUser.name}</p>
                <p className="text-[11px] text-[#242822]/60">Store Admin</p>
              </div>
            </div>
          </div>
        </header>

        {/* Workspace Content */}
        <div className="flex-1 p-4 sm:p-8 max-w-[1440px] w-full mx-auto">
          {loading ? (
            <div className="py-24 flex items-center justify-center gap-2.5 text-sm text-[#102D25]">
              <Loader2 className="w-5 h-5 animate-spin text-[#173F32]" />
              <span>Loading store analytics...</span>
            </div>
          ) : (
            <>
              {/* OVERVIEW TAB — Bento layout matching reference dashboard */}
              {tab === "overview" && overview && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {[
                      {
                        title: "Total Revenue",
                        value: formatKES(overview.metrics.totalRevenueKes),
                        note: "vs last month",
                        subnote: "Paid orders",
                        icon: TrendingUp,
                        trend: overview.metrics.trends?.revenue,
                        formatDelta: (delta: number) =>
                          `${delta > 0 ? "+" : "-"}${formatKES(Math.abs(delta))}`,
                        targetTab: "reports" as AdminTab,
                      },
                      {
                        title: "Total Orders",
                        value: overview.metrics.totalOrders.toLocaleString(),
                        note: "vs last month",
                        subnote: `${overview.metrics.pendingOrders.toLocaleString()} awaiting`,
                        icon: ShoppingCart,
                        trend: overview.metrics.trends?.orders,
                        formatDelta: (delta: number) =>
                          `${delta > 0 ? "+" : "-"}${Math.abs(delta).toLocaleString()}`,
                        targetTab: "orders" as AdminTab,
                      },
                      {
                        title: "Total Customers",
                        value: overview.metrics.totalCustomers.toLocaleString(),
                        note: "vs last month",
                        subnote: "New users",
                        icon: Users,
                        trend: overview.metrics.trends?.customers,
                        formatDelta: (delta: number) =>
                          `${delta > 0 ? "+" : "-"}${Math.abs(delta).toLocaleString()}`,
                        targetTab: "customers" as AdminTab,
                      },
                      {
                        title: "Units Sold",
                        value: overview.metrics.totalUnitsSold.toLocaleString(),
                        note: "vs last month",
                        subnote: "Paid units",
                        icon: Package,
                        trend: overview.metrics.trends?.unitsSold,
                        formatDelta: (delta: number) =>
                          `${delta > 0 ? "+" : "-"}${Math.abs(delta).toLocaleString()}`,
                        targetTab: "products" as AdminTab,
                      },
                    ].map((metric, index) => {
                      const Icon = metric.icon;
                      const trend = metric.trend ?? {
                        current: 0,
                        previous: 0,
                        delta: 0,
                        percent: 0,
                        direction: "flat" as const,
                      };
                      const isUp = trend.direction === "up";
                      const isDown = trend.direction === "down";
                      const TrendIcon = isUp ? TrendingUp : isDown ? TrendingDown : Minus;
                      const pillClasses = isUp
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                        : isDown
                        ? "bg-rose-50 text-rose-700 border-rose-200/80"
                        : "bg-[#FAF8F1] text-[#242822]/60 border-[#EAE6DC]";
                      const deltaColor = isUp
                        ? "text-emerald-600"
                        : isDown
                        ? "text-rose-600"
                        : "text-[#242822]/45";

                      return (
                        <motion.article
                          key={metric.title}
                          initial={{ opacity: 0, y: 14 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.3, delay: index * 0.06, ease: "easeOut" }}
                          whileHover={{ y: -3, boxShadow: "0 14px 28px rgba(16,45,37,0.08)" }}
                          className="rounded-sm border border-[#EAE6DC] bg-white p-5 flex flex-col justify-between"
                        >
                          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#F2EFE8]">
                            <div className="flex items-center gap-2 min-w-0">
                              <Icon className="h-4 w-4 text-[#242822]/60 shrink-0" aria-hidden="true" />
                              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#242822]/70 truncate">
                                {metric.title}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setTab(metric.targetTab)}
                              aria-label={`Open ${metric.title.toLowerCase()} details`}
                              className="text-[#242822]/45 hover:text-[#102D25] transition-colors cursor-pointer"
                            >
                              <ArrowUpRight className="h-4 w-4" />
                            </button>
                          </div>

                          <div className="pt-3.5">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <p className="font-sans text-2xl font-bold text-[#102D25] tabular-nums">
                                {metric.value}
                              </p>
                              {trend.delta !== 0 && (
                                <span className={`text-xs font-bold tabular-nums ${deltaColor}`}>
                                  {metric.formatDelta(trend.delta)}
                                </span>
                              )}
                            </div>

                            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums ${pillClasses}`}
                                >
                                  <TrendIcon className="h-3 w-3" aria-hidden="true" />
                                  <span>{trend.percent}%</span>
                                </span>
                                <span className="whitespace-nowrap text-[11px] text-[#242822]/60">
                                  {metric.note}
                                </span>
                              </div>
                              <span className="whitespace-nowrap text-[11px] text-[#242822]/45">
                                {metric.subnote}
                              </span>
                            </div>
                          </div>
                        </motion.article>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* LEFT 8 COLUMNS: Sales Overview Bar Chart + Top Selling Products Table */}
                  <div className="xl:col-span-8 space-y-6">
                    {/* Sales Overview Card */}
                    <motion.section
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.35, ease: "easeOut" }}
                      className="rounded-sm bg-white border border-[#EAE6DC] p-6"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-[#242822]/75">Sales &amp; Revenue</p>
                          <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                            <p className="font-sans text-3xl font-bold text-[#102D25] tabular-nums">
                              {formatKES(periodRevenueKes)}
                            </p>
                            <p className="text-sm font-semibold text-[#173F32] tabular-nums">
                              {periodSales.toLocaleString()} units sold
                            </p>
                          </div>
                        </div>

                        <div className="inline-flex shrink-0 items-center rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] p-1 text-xs" role="group" aria-label="Chart timeframe">
                          {(
                            [
                              { id: "12m", label: "12 Months" },
                              { id: "30d", label: "30 days" },
                              { id: "7d", label: "7 days" },
                              { id: "24h", label: "24 hours" },
                            ] as const
                          ).map((tf) => (
                            <motion.button
                              key={tf.id}
                              type="button"
                              onClick={() => setTimeframe(tf.id)}
                              whileTap={{ scale: 0.96 }}
                              className={`whitespace-nowrap px-3 py-1.5 rounded-sm font-semibold transition-colors cursor-pointer ${
                                timeframe === tf.id
                                  ? "bg-[#173F32] text-[#FAF8F1] shadow-xs"
                                  : "text-[#242822]/70 hover:text-[#102D25]"
                              }`}
                            >
                              {tf.label}
                            </motion.button>
                          ))}
                        </div>
                      </div>

                      <SalesOverviewChart
                        series={activeSalesSeries}
                        mode={chartMode}
                        onModeChange={setChartMode}
                      />
                    </motion.section>

                    {/* Monthly Paid vs Pending Collection Bar Graph */}
                    {overview.monthlySeries && overview.monthlySeries.length > 0 && (
                      <motion.section
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.36, delay: 0.08 }}
                        className="rounded-sm bg-white border border-[#EAE6DC] p-6"
                      >
                        <MonthlyCollectionChart series={overview.monthlySeries} />
                      </motion.section>
                    )}

                    {/* Top Selling Products / Pack Variations Card */}
                    <motion.section
                      initial={{ opacity: 0, y: 14 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.36, delay: 0.12 }}
                      className="rounded-sm bg-white border border-[#EAE6DC] p-6"
                    >
                      <div className="flex items-center justify-between gap-4 mb-4">
                        <div>
                          <h2 className="text-base font-bold text-[#102D25]">
                            Top Selling Products &amp; Packs
                          </h2>
                          <p className="text-xs text-[#242822]/55">
                            Ranked by paid units sold with revenue share
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTab("products")}
                          className="inline-flex items-center gap-1 rounded-xs border border-[#EAE6DC] px-3 py-1.5 text-xs font-semibold text-[#173F32] hover:bg-[#FAF8F1] cursor-pointer"
                        >
                          <span>Manage All</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead>
                            <tr className="bg-[#FAF8F1] text-[11px] font-semibold uppercase tracking-wider text-[#242822]/60">
                              <th className="py-2.5 px-3 rounded-l-xs">Product Name</th>
                              <th className="py-2.5 px-3">Share</th>
                              <th className="py-2.5 px-3 text-right">Total Sold</th>
                              <th className="py-2.5 px-3 text-right rounded-r-xs">Total Revenue</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F2EFE8]">
                            {(() => {
                              const topList = overview.topProducts ?? [];
                              const maxSold = Math.max(1, ...topList.map((p) => p.totalSold));
                              return topList.map((item, idx) => {
                                const sharePct = Math.round((item.totalSold / maxSold) * 100);
                                return (
                                  <tr
                                    key={`${item.id}-${item.sku}`}
                                    onClick={() => setTab("products")}
                                    className="hover:bg-[#FAF8F1]/70 transition-colors cursor-pointer"
                                  >
                                    <td className="py-3.5 px-3">
                                      <div className="flex items-center gap-3">
                                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-[#FAF8F1] border border-[#EAE6DC] text-[11px] font-bold text-[#8B6A32] tabular-nums">
                                          {idx + 1}
                                        </span>
                                        <img
                                          src={item.imageUrl || "/images/pishori-pouch-pack.jpg"}
                                          alt={item.productName}
                                          className="w-10 h-10 rounded-sm object-cover border border-[#EAE6DC] shrink-0"
                                        />
                                        <div className="min-w-0">
                                          <p className="font-semibold text-[#102D25] truncate">
                                            {item.productName}{" "}
                                            <span className="ml-1 rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] px-1.5 py-0.5 text-[10px] font-semibold text-[#242822]/75">
                                              {item.weightLabel}
                                            </span>
                                          </p>
                                          <p className="text-xs text-[#242822]/55 font-mono truncate">
                                            {item.sku}
                                          </p>
                                        </div>
                                      </div>
                                    </td>
                                    <td className="py-3.5 px-3">
                                      <div className="flex items-center gap-2 min-w-[100px]">
                                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#F2EFE8]">
                                          <motion.div
                                            initial={{ width: 0 }}
                                            animate={{ width: `${item.totalSold > 0 ? Math.max(6, sharePct) : 0}%` }}
                                            transition={{ duration: 0.6, delay: idx * 0.08, ease: "easeOut" }}
                                            className="h-full rounded-full bg-gradient-to-r from-[#173F32] to-[#4D7C6B]"
                                          />
                                        </div>
                                      </div>
                                    </td>
                                    <td className="py-3.5 px-3 text-right font-semibold tabular-nums text-[#242822]">
                                      {item.totalSold}
                                    </td>
                                    <td className="py-3.5 px-3 text-right font-bold tabular-nums text-[#102D25]">
                                      {formatKES(item.totalRevenueKes)}
                                    </td>
                                  </tr>
                                );
                              });
                            })()}
                          </tbody>
                        </table>
                      </div>
                    </motion.section>
                  </div>

                  {/* RIGHT 4 COLUMNS: Regional and order breakdowns */}
                  <div className="xl:col-span-4 space-y-6">
                    {/* Orders Breakdown Donuts Card */}
                    <section className="rounded-sm bg-white border border-[#EAE6DC] p-6 space-y-6">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-base font-bold text-[#102D25]">
                          Order Fulfillment
                        </h2>
                        <span className="text-[11px] text-[#242822]/50">Hover slices</span>
                      </div>

                      <DonutSummary
                        title="Orders by County"
                        centerLabel="Total Orders"
                        centerValue={String(overview.metrics.totalOrders)}
                        segments={
                          (overview.countyBreakdown ?? []).length > 0
                            ? (overview.countyBreakdown ?? []).map((c, idx) => ({
                                label: c.county,
                                value: c.orderCount,
                                color: ["#173F32", "#C5A46D", "#4D7C6B", "#9E8458"][idx % 4],
                              }))
                            : [
                                { label: "Nairobi", value: 0, color: "#173F32" },
                                { label: "Kirinyaga", value: 0, color: "#C5A46D" },
                                { label: "Other Counties", value: 0, color: "#EDE6D8" },
                              ]
                        }
                      />

                      <div className="pt-5 border-t border-[#F2EFE8]">
                        <DonutSummary
                          title="Fulfillment Status"
                          centerLabel="Pending"
                          centerValue={String(overview.metrics.pendingOrders)}
                          segments={[
                            {
                              label: `Completed (${overview.metrics.completedOrders})`,
                              value: overview.metrics.completedOrders,
                              color: "#173F32",
                            },
                            {
                              label: `Pending (${overview.metrics.pendingOrders})`,
                              value: overview.metrics.pendingOrders,
                              color: "#C5A46D",
                            },
                          ]}
                        />
                      </div>

                      {(overview.countyBreakdown ?? []).length > 0 && (
                        <div className="pt-5 border-t border-[#F2EFE8] space-y-3">
                          <h3 className="text-xs font-semibold text-[#242822]/75">
                            Revenue by County
                          </h3>
                          <div className="space-y-3">
                            {(() => {
                              const counties = overview.countyBreakdown ?? [];
                              const maxCountyKes = Math.max(1, ...counties.map((c) => c.totalKes));
                              return counties.map((county, idx) => {
                                const widthPct = Math.round((county.totalKes / maxCountyKes) * 100);
                                return (
                                  <div key={county.county} className="space-y-1">
                                    <div className="flex items-center justify-between text-xs">
                                      <span className="font-semibold text-[#102D25]">
                                        {county.county}{" "}
                                        <span className="font-normal text-[#242822]/55">
                                          ({county.orderCount})
                                        </span>
                                      </span>
                                      <span className="font-bold tabular-nums text-[#173F32]">
                                        {formatKES(county.totalKes)}
                                      </span>
                                    </div>
                                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#F2EFE8]">
                                      <motion.div
                                        initial={{ width: 0 }}
                                        animate={{ width: `${Math.max(8, widthPct)}%` }}
                                        transition={{ duration: 0.55, delay: idx * 0.08, ease: "easeOut" }}
                                        className="h-full rounded-full"
                                        style={{
                                          backgroundColor: ["#173F32", "#C5A46D", "#4D7C6B", "#9E8458"][idx % 4],
                                        }}
                                      />
                                    </div>
                                  </div>
                                );
                              });
                            })()}
                          </div>
                        </div>
                      )}
                    </section>
                  </div>
                </div>
                </div>
              )}

              {/* PRODUCTS & VARIATIONS TAB */}
              {tab === "products" && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <h2 className="font-serif text-2xl font-semibold text-[#102D25]">
                      Catalogue &amp; Pack Variations
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowNewProduct((s) => !s)}
                      className="min-h-10 inline-flex items-center gap-1.5 rounded-sm bg-[#173F32] text-[#FAF8F1] px-5 py-2 text-xs font-bold uppercase tracking-wider cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>New Product</span>
                    </button>
                  </div>

                  {showNewProduct && (
                    <form
                      onSubmit={handleCreateProduct}
                      className="rounded-sm bg-white border border-[#C5A46D]/40 p-6 space-y-4"
                    >
                      <h3 className="font-serif text-2xl font-semibold text-[#102D25]">Create Product</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <input
                          required
                          placeholder="Product Name"
                          value={newProdName}
                          onChange={(e) => {
                            setNewProdName(e.target.value);
                            if (!newProdSlug) {
                              setNewProdSlug(
                                e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
                              );
                            }
                          }}
                          className="min-h-11 rounded-sm border border-[#C5A46D]/40 px-3.5 text-sm"
                        />
                        <input
                          required
                          placeholder="url-slug"
                          value={newProdSlug}
                          onChange={(e) => setNewProdSlug(e.target.value)}
                          className="min-h-11 rounded-sm border border-[#C5A46D]/40 px-3.5 text-sm"
                        />
                        <input
                          placeholder="Subtitle"
                          value={newProdSub}
                          onChange={(e) => setNewProdSub(e.target.value)}
                          className="min-h-11 rounded-sm border border-[#C5A46D]/40 px-3.5 text-sm"
                        />
                      </div>
                      <textarea
                        required
                        minLength={10}
                        placeholder="Product description..."
                        rows={3}
                        value={newProdDesc}
                        onChange={(e) => setNewProdDesc(e.target.value)}
                        className="w-full rounded-sm border border-[#C5A46D]/40 p-3.5 text-sm"
                      />
                      <fieldset className="rounded-sm border border-[#C5A46D]/40 p-4 space-y-3">
                        <legend className="px-1 text-sm font-semibold text-[#102D25]">Initial pack and pricing</legend>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <label className="space-y-1 text-xs font-medium text-[#242822]/75">
                            Pack label
                            <input required maxLength={40} value={newProdWeightLabel} onChange={(e) => setNewProdWeightLabel(e.target.value)} placeholder="1 KG" className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 px-3 text-sm text-[#242822]" />
                          </label>
                          <label className="space-y-1 text-xs font-medium text-[#242822]/75">
                            Weight (KG)
                            <input required type="number" min="0.01" step="0.01" value={newProdWeightKg} onChange={(e) => setNewProdWeightKg(e.target.value)} className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 px-3 text-sm text-[#242822]" />
                          </label>
                          <label className="space-y-1 text-xs font-medium text-[#242822]/75">
                            Price (KES)
                            <input required type="number" min="1" step="1" value={newProdPriceKes} onChange={(e) => setNewProdPriceKes(e.target.value)} placeholder="e.g. 350" className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 px-3 text-sm text-[#242822]" />
                          </label>
                        </div>
                      </fieldset>
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#102D25] cursor-pointer">
                          <Upload className="w-4 h-4" />
                          <span>Upload Primary Image</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="sr-only"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                const url = await handleUploadImage(f);
                                if (url) setNewProdImg(url);
                              }
                            }}
                          />
                        </label>
                        <span className="text-xs text-[#242822]/65 font-mono">{newProdImg}</span>
                        <button
                          type="submit"
                          className="ml-auto min-h-10 rounded-sm bg-[#173F32] text-[#FAF8F1] px-6 text-xs font-bold uppercase tracking-wider cursor-pointer"
                        >
                          Save Product
                        </button>
                      </div>
                    </form>
                  )}

                  {filteredProducts.map((product) => (
                    <div
                      key={product.id}
                      className="rounded-sm bg-white border border-[#EAE6DC] p-6 space-y-5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#F2EFE8]">
                        <div className="flex items-start gap-3.5">
                          <img
                            src={product.galleryImages[0] || "/images/pishori-pouch-pack.jpg"}
                            alt={product.name}
                            className="w-12 h-12 rounded-sm object-cover border border-[#EAE6DC] shrink-0"
                          />
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-serif text-2xl font-semibold text-[#102D25]">
                                {product.name}
                              </h3>
                              {product.featured && (
                                <span className="rounded-sm bg-[#C5A46D]/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#102D25]">
                                  Featured
                                </span>
                              )}
                              {!product.isActive && (
                                <span className="rounded-sm bg-[#9E2A2B]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#7F1D1D]">
                                  Hidden / Archived
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#242822]/65">
                              /products/{product.slug} · {product.variations.length} variations
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => startEditProduct(product)}
                            aria-label={`Edit ${product.name}`}
                            className={`min-h-10 inline-flex items-center gap-1.5 rounded-sm border px-4 text-xs font-bold uppercase tracking-wider cursor-pointer ${
                              editingProductId === product.id
                                ? "border-[#173F32] bg-[#173F32] text-[#FAF8F1]"
                                : "border-[#C5A46D]/60 text-[#102D25] hover:bg-[#FAF8F1]"
                            }`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>{editingProductId === product.id ? "Close Edit" : "Edit Product"}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setAddingVarForProduct(
                                addingVarForProduct === product.id ? null : product.id
                              )
                            }
                            className="min-h-10 inline-flex items-center gap-1.5 rounded-sm border border-[#173F32]/30 px-4 text-xs font-bold uppercase tracking-wider text-[#102D25] cursor-pointer hover:bg-[#FAF8F1]"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Variation</span>
                          </button>

                          {confirmDeleteProdId === product.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingProdId === product.id}
                                onClick={() => void handleDeleteProduct(product)}
                                className="min-h-10 inline-flex items-center gap-1.5 rounded-sm bg-[#9E2A2B] hover:bg-[#7F1D1D] text-white px-4 text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-60"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>
                                  {deletingProdId === product.id ? "Deleting..." : "Confirm Delete"}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteProdId(null)}
                                className="min-h-10 rounded-sm border border-[#EAE6DC] px-3.5 text-xs font-semibold text-[#242822] hover:bg-[#FAF8F1] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteProdId(product.id)}
                              aria-label={`Delete ${product.name}`}
                              className="min-h-10 inline-flex items-center gap-1.5 rounded-sm border border-[#9E2A2B]/35 text-[#9E2A2B] hover:bg-[#9E2A2B]/10 px-4 text-xs font-bold uppercase tracking-wider cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {editingProductId === product.id && (
                        <form
                          onSubmit={(e) => void handleSaveEditProduct(e, product)}
                          className="rounded-sm bg-[#FAF8F1] border border-[#C5A46D]/45 p-5 space-y-4"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <h4 className="font-serif text-xl font-semibold text-[#102D25]">
                              Edit {product.name}
                            </h4>
                            <button
                              type="button"
                              onClick={() => setEditingProductId(null)}
                              className="text-xs font-semibold text-[#242822]/70 hover:text-[#102D25] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                            <label className="space-y-1 text-xs font-semibold text-[#102D25]">
                              <span>Product Name</span>
                              <input
                                required
                                value={editProdName}
                                onChange={(e) => setEditProdName(e.target.value)}
                                className="w-full min-h-10 rounded-sm border border-[#C5A46D]/40 bg-white px-3 text-sm font-normal"
                              />
                            </label>
                            <label className="space-y-1 text-xs font-semibold text-[#102D25]">
                              <span>URL Slug</span>
                              <input
                                required
                                pattern="[a-z0-9-]+"
                                value={editProdSlug}
                                onChange={(e) => setEditProdSlug(e.target.value)}
                                className="w-full min-h-10 rounded-sm border border-[#C5A46D]/40 bg-white px-3 text-sm font-mono font-normal"
                              />
                            </label>
                            <label className="space-y-1 text-xs font-semibold text-[#102D25]">
                              <span>Subtitle</span>
                              <input
                                value={editProdSub}
                                onChange={(e) => setEditProdSub(e.target.value)}
                                className="w-full min-h-10 rounded-sm border border-[#C5A46D]/40 bg-white px-3 text-sm font-normal"
                              />
                            </label>
                          </div>

                          <label className="block space-y-1 text-xs font-semibold text-[#102D25]">
                            <span>Description</span>
                            <textarea
                              required
                              minLength={10}
                              rows={3}
                              value={editProdDesc}
                              onChange={(e) => setEditProdDesc(e.target.value)}
                              className="w-full rounded-sm border border-[#C5A46D]/40 bg-white p-3 text-sm font-normal"
                            />
                          </label>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <label className="space-y-1 text-xs font-semibold text-[#102D25]">
                              <span>Origin Note</span>
                              <input
                                value={editProdOrigin}
                                onChange={(e) => setEditProdOrigin(e.target.value)}
                                className="w-full min-h-10 rounded-sm border border-[#C5A46D]/40 bg-white px-3 text-sm font-normal"
                              />
                            </label>
                            <label className="space-y-1 text-xs font-semibold text-[#102D25]">
                              <span>Storage Guidance</span>
                              <input
                                value={editProdStorage}
                                onChange={(e) => setEditProdStorage(e.target.value)}
                                className="w-full min-h-10 rounded-sm border border-[#C5A46D]/40 bg-white px-3 text-sm font-normal"
                              />
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                            <div className="flex flex-wrap items-center gap-4">
                              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#102D25] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editProdFeatured}
                                  onChange={(e) => setEditProdFeatured(e.target.checked)}
                                  className="rounded border-[#C5A46D]"
                                />
                                <span>Featured on Homepage</span>
                              </label>
                              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#102D25] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editProdActive}
                                  onChange={(e) => setEditProdActive(e.target.checked)}
                                  className="rounded border-[#C5A46D]"
                                />
                                <span>Visible on Storefront</span>
                              </label>
                              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#173F32] cursor-pointer">
                                <Upload className="w-4 h-4" />
                                <span>Replace Image</span>
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  className="sr-only"
                                  onChange={async (e) => {
                                    const f = e.target.files?.[0];
                                    if (f) {
                                      const url = await handleUploadImage(f);
                                      if (url) setEditProdImg(url);
                                    }
                                  }}
                                />
                              </label>
                              <span className="text-[11px] font-mono text-[#242822]/60">{editProdImg}</span>
                            </div>

                            <button
                              type="submit"
                              disabled={savingEditProd}
                              className="min-h-10 inline-flex items-center gap-1.5 rounded-sm bg-[#173F32] hover:bg-[#102D25] text-[#FAF8F1] px-6 text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-60"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{savingEditProd ? "Saving..." : "Save Product Changes"}</span>
                            </button>
                          </div>
                        </form>
                      )}

                      {addingVarForProduct === product.id && (
                        <form
                          onSubmit={(e) => void handleCreateVariation(e, product.id)}
                          className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 p-4 rounded-sm bg-[#FAF8F1] border border-[#EDE6D8]"
                        >
                          <input
                            required
                            placeholder="Weight (e.g. 5 KG)"
                            value={newVarLabel}
                            onChange={(e) => setNewVarLabel(e.target.value)}
                            className="rounded-xs border border-[#C5A46D]/40 px-2.5 py-2 text-xs"
                          />
                          <input
                            required
                            type="number"
                            step="0.1"
                            placeholder="KG"
                            value={newVarKg}
                            onChange={(e) => setNewVarKg(e.target.value)}
                            className="rounded-xs border border-[#C5A46D]/40 px-2.5 py-2 text-xs"
                          />
                          <input
                            required
                            placeholder="SKU"
                            value={newVarSku}
                            onChange={(e) => setNewVarSku(e.target.value)}
                            className="rounded-xs border border-[#C5A46D]/40 px-2.5 py-2 text-xs"
                          />
                          <input
                            required
                            type="number"
                            placeholder="Price KES"
                            value={newVarPrice}
                            onChange={(e) => setNewVarPrice(e.target.value)}
                            className="rounded-xs border border-[#C5A46D]/40 px-2.5 py-2 text-xs"
                          />
                          <button
                            type="submit"
                            className="rounded-xs bg-[#173F32] text-white text-xs font-bold uppercase cursor-pointer"
                          >
                            Add
                          </button>
                        </form>
                      )}

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#EDE6D8] text-[#242822]/65 uppercase tracking-wider">
                              <th className="py-2.5 pr-3">Pack</th>
                              <th className="py-2.5 pr-3">SKU</th>
                              <th className="py-2.5 pr-3">Price (KES)</th>
                              <th className="py-2.5 pr-3">Image</th>
                              <th className="py-2.5">Save</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EDE6D8]">
                            {product.variations.map((v) => (
                              <VariationEditorRow
                                key={v.id}
                                variation={v}
                                onSave={handleUpdateVariation}
                                onUpload={handleUploadImage}
                              />
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* REPORTS TAB */}
              {tab === "reports" && (() => {
                const hasCustomReportFilters =
                  reportPeriod !== "30d" ||
                  reportStatus !== "ALL" ||
                  reportPayment !== "ALL" ||
                  Boolean(reportDateFrom) ||
                  Boolean(reportDateTo);
                const visibleReportOrders = showAllReportOrders
                  ? filteredReportOrders
                  : filteredReportOrders.slice(0, 8);
                const paidRate =
                  reportSummary.orderCount > 0
                    ? Math.round((reportSummary.paidCount / reportSummary.orderCount) * 100)
                    : 0;

                return (
                  <div className="space-y-6">
                    <section className="overflow-hidden rounded-sm border border-[#EAE6DC] bg-white">
                      <div className="flex flex-col gap-4 bg-[#173F32] px-5 py-6 text-[#FAF8F1] sm:flex-row sm:items-end sm:justify-between sm:px-7">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D8C18F]">
                            Pishori Prestige · Analytics
                          </p>
                          <h2 className="mt-1 font-serif text-2xl sm:text-[28px] font-semibold leading-tight">
                            Reports
                          </h2>
                          <p className="mt-1 max-w-xl text-xs text-white/75">
                            Review sales performance, outstanding order value, and product movement across any period.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          {hasCustomReportFilters && (
                            <button
                              type="button"
                              onClick={() => {
                                setReportPeriod("30d");
                                setReportStatus("ALL");
                                setReportPayment("ALL");
                                setReportDateFrom("");
                                setReportDateTo("");
                              }}
                              className="min-h-10 inline-flex items-center gap-1.5 rounded-sm border border-white/25 px-3.5 text-xs font-semibold text-white/90 transition hover:bg-white/10 cursor-pointer"
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Reset filters</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={filteredReportOrders.length === 0}
                            onClick={() => {
                              const cell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;
                              const rows = [
                                ["Order number", "Customer", "Email", "Order status", "Payment status", "Total KES", "Date", "Products"],
                                ...filteredReportOrders.map((order) => [
                                  order.orderNumber,
                                  order.customerName,
                                  order.customerEmail,
                                  order.status,
                                  order.paymentStatus,
                                  order.totalKes,
                                  new Date(order.createdAt).toISOString(),
                                  order.items.map((item) => `${item.productName} (${item.weightLabel}) x ${item.quantity}`).join("; "),
                                ]),
                              ];
                              const csv = rows.map((row) => row.map(cell).join(",")).join("\r\n");
                              const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
                              const link = document.createElement("a");
                              link.href = url;
                              link.download = `pishori-orders-report-${new Date().toISOString().slice(0, 10)}.csv`;
                              link.click();
                              URL.revokeObjectURL(url);
                            }}
                            className="min-h-10 inline-flex items-center gap-2 rounded-sm bg-[#C5A46D] px-4 text-xs font-bold text-[#102D25] transition hover:bg-[#d3b37d] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Export filtered CSV</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid gap-3 border-b border-[#EAE6DC] bg-[#FCFBF8] p-4 sm:grid-cols-2 xl:grid-cols-4 sm:px-7 sm:py-5">
                        <label className="space-y-1.5 text-[10px] font-bold uppercase tracking-wider text-[#242822]/60">
                          Reporting period
                          <select
                            value={reportPeriod}
                            onChange={(event) => setReportPeriod(event.target.value as typeof reportPeriod)}
                            className="min-h-10 w-full rounded-sm border border-[#EAE6DC] bg-white px-3 text-xs font-semibold normal-case tracking-normal text-[#102D25] outline-none focus:border-[#C5A46D]"
                          >
                            <option value="all">All time</option>
                            <option value="today">Today</option>
                            <option value="7d">Last 7 days</option>
                            <option value="30d">Last 30 days</option>
                            <option value="90d">Last 90 days</option>
                            <option value="custom">Custom dates</option>
                          </select>
                        </label>
                        <label className="space-y-1.5 text-[10px] font-bold uppercase tracking-wider text-[#242822]/60">
                          Order status
                          <select
                            value={reportStatus}
                            onChange={(event) => setReportStatus(event.target.value)}
                            className="min-h-10 w-full rounded-sm border border-[#EAE6DC] bg-white px-3 text-xs font-semibold normal-case tracking-normal text-[#102D25] outline-none focus:border-[#C5A46D]"
                          >
                            <option value="ALL">Any status</option>
                            {ORDER_STATUSES.map((status) => (
                              <option key={status} value={status}>
                                {status}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-1.5 text-[10px] font-bold uppercase tracking-wider text-[#242822]/60">
                          Payment
                          <select
                            value={reportPayment}
                            onChange={(event) => setReportPayment(event.target.value)}
                            className="min-h-10 w-full rounded-sm border border-[#EAE6DC] bg-white px-3 text-xs font-semibold normal-case tracking-normal text-[#102D25] outline-none focus:border-[#C5A46D]"
                          >
                            <option value="ALL">Any payment</option>
                            <option value="paid">Paid</option>
                            <option value="pending">Pending</option>
                            <option value="unpaid">Unpaid</option>
                            <option value="failed">Failed</option>
                          </select>
                        </label>
                        <div className="flex items-end sm:justify-end">
                          <div className="inline-flex min-h-10 w-full sm:w-auto items-center justify-between sm:justify-center gap-2 rounded-sm border border-[#EAE6DC] bg-white px-3.5 text-xs text-[#242822]/70">
                            <span>Matching orders</span>
                            <span className="rounded-full bg-[#173F32]/10 px-2 py-0.5 font-bold tabular-nums text-[#173F32]">
                              {filteredReportOrders.length}
                            </span>
                          </div>
                        </div>
                        {reportPeriod === "custom" && (
                          <>
                            <label className="space-y-1.5 text-[10px] font-bold uppercase tracking-wider text-[#242822]/60">
                              From date
                              <input
                                type="date"
                                value={reportDateFrom}
                                onChange={(event) => setReportDateFrom(event.target.value)}
                                className="min-h-10 w-full rounded-sm border border-[#EAE6DC] bg-white px-3 text-xs font-medium text-[#102D25]"
                              />
                            </label>
                            <label className="space-y-1.5 text-[10px] font-bold uppercase tracking-wider text-[#242822]/60">
                              To date
                              <input
                                type="date"
                                value={reportDateTo}
                                onChange={(event) => setReportDateTo(event.target.value)}
                                className="min-h-10 w-full rounded-sm border border-[#EAE6DC] bg-white px-3 text-xs font-medium text-[#102D25]"
                              />
                            </label>
                          </>
                        )}
                      </div>

                      <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-4 sm:px-7 sm:py-6">
                        {[
                          {
                            label: "Paid revenue",
                            value: formatKES(reportSummary.paidRevenue),
                            note: `${reportSummary.paidCount} paid ${reportSummary.paidCount === 1 ? "order" : "orders"}`,
                            pill: reportSummary.paidCount > 0 ? `Avg ${formatKES(reportSummary.avgOrderValue)}` : "No paid orders",
                            pillTone:
                              reportSummary.paidCount > 0
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                                : "bg-[#FAF8F1] text-[#242822]/60 border-[#EAE6DC]",
                            valueTone: "text-[#102D25]",
                            icon: TrendingUp,
                          },
                          {
                            label: "Units sold",
                            value: reportSummary.unitsSold.toLocaleString(),
                            note: "Across paid orders",
                            pill:
                              reportSummary.paidCount > 0
                                ? `${(reportSummary.unitsSold / reportSummary.paidCount).toFixed(1)} / order`
                                : "0 / order",
                            pillTone: "bg-[#FAF8F1] text-[#8B6A32] border-[#C5A46D]/40",
                            valueTone: "text-[#8B6A32]",
                            icon: Package,
                          },
                          {
                            label: "Outstanding value",
                            value: formatKES(reportSummary.pendingValue),
                            note: "Unpaid & pending",
                            pill:
                              reportSummary.pendingValue === 0
                                ? "All settled"
                                : `${reportSummary.unpaidCount} unpaid`,
                            pillTone:
                              reportSummary.pendingValue === 0
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                                : "bg-rose-50 text-rose-700 border-rose-200/80",
                            valueTone: reportSummary.pendingValue === 0 ? "text-[#173F32]" : "text-rose-700",
                            icon: Clock,
                          },
                          {
                            label: "Orders in report",
                            value: reportSummary.orderCount.toLocaleString(),
                            note: "Matches filters",
                            pill: `${paidRate}% paid`,
                            pillTone:
                              paidRate >= 80
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                                : paidRate > 0
                                ? "bg-[#FAF8F1] text-[#102D25] border-[#EAE6DC]"
                                : "bg-[#FAF8F1] text-[#242822]/60 border-[#EAE6DC]",
                            valueTone: "text-[#102D25]",
                            icon: ShoppingCart,
                          },
                        ].map((metric, index) => {
                          const Icon = metric.icon;
                          return (
                            <motion.article
                              key={metric.label}
                              initial={{ opacity: 0, y: 8 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: index * 0.04 }}
                              className="rounded-sm border border-[#EAE6DC] bg-white p-5 flex flex-col justify-between"
                            >
                              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#F2EFE8]">
                                <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#242822]/65">
                                  {metric.label}
                                </p>
                                <Icon className="h-4 w-4 text-[#8B6A32]" aria-hidden="true" />
                              </div>
                              <div className="pt-3">
                                <p className={`text-2xl font-bold tabular-nums ${metric.valueTone}`}>
                                  {metric.value}
                                </p>
                                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                                  <span
                                    className={`inline-flex items-center whitespace-nowrap shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${metric.pillTone}`}
                                  >
                                    {metric.pill}
                                  </span>
                                  <span className="whitespace-nowrap text-[11px] text-[#242822]/55">{metric.note}</span>
                                </div>
                              </div>
                            </motion.article>
                          );
                        })}
                      </div>
                    </section>

                    <section className="overflow-hidden rounded-sm border border-[#EAE6DC] bg-white">
                      <div className="flex flex-col gap-2 border-b border-[#EAE6DC] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
                        <div>
                          <div className="flex items-center gap-2">
                            <Package className="h-4 w-4 text-[#8B6A32]" aria-hidden="true" />
                            <h3 id="sales-by-product-heading" className="font-serif text-xl font-semibold text-[#102D25]">
                              Sales by product
                            </h3>
                          </div>
                          <p className="mt-0.5 text-xs text-[#242822]/60">
                            Paid units and product line revenue (excluding delivery fees) for the selected filters.
                          </p>
                        </div>
                        {reportSummary.products.length > 0 && (
                          <span className="self-start sm:self-auto rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] px-3 py-1 text-xs font-semibold tabular-nums text-[#102D25]">
                            Product subtotal: {formatKES(reportSummary.productRevenueTotal)}
                          </span>
                        )}
                      </div>

                      <div
                        tabIndex={0}
                        role="region"
                        aria-labelledby="sales-by-product-heading"
                        className="overflow-x-auto"
                      >
                        <table className="w-full min-w-[620px] text-left text-sm">
                          <thead className="border-b border-[#EAE6DC] bg-[#FAF8F1] text-[10px] font-bold uppercase tracking-[0.14em] text-[#242822]/60">
                            <tr>
                              <th className="px-5 sm:px-7 py-3">Product / pack</th>
                              <th className="px-4 py-3 text-right">Units sold</th>
                              <th className="px-4 py-3 text-right">Orders</th>
                              <th className="px-4 py-3">Revenue share</th>
                              <th className="px-5 sm:px-7 py-3 text-right">Revenue</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F0EDE6]">
                            {reportSummary.products.length ? (
                              reportSummary.products.map((product) => {
                                const share =
                                  reportSummary.productRevenueTotal > 0
                                    ? Math.round((product.revenue / reportSummary.productRevenueTotal) * 1000) / 10
                                    : 0;
                                return (
                                  <tr
                                    key={`${product.productName}-${product.weightLabel}`}
                                    className="transition-colors hover:bg-[#FCFBF8]"
                                  >
                                    <td className="px-5 sm:px-7 py-3.5">
                                      <div className="flex items-center gap-3">
                                        <img
                                          src={product.imageUrl}
                                          alt={product.productName}
                                          className="h-9 w-9 shrink-0 rounded-sm border border-[#EAE6DC] object-cover"
                                        />
                                        <div className="min-w-0">
                                          <p className="font-semibold text-[#102D25] truncate">
                                            {product.productName}
                                          </p>
                                          <span className="mt-0.5 inline-block rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] px-1.5 py-0.5 text-[10px] font-semibold text-[#242822]/70">
                                            {product.weightLabel}
                                          </span>
                                        </div>
                                      </div>
                                    </td>
                                    <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[#242822]">
                                      {product.units.toLocaleString()}
                                    </td>
                                    <td className="px-4 py-3.5 text-right tabular-nums text-[#242822]/75">
                                      {product.orders.size}
                                    </td>
                                    <td className="px-4 py-3.5">
                                      <div className="flex items-center gap-2.5 min-w-[120px]">
                                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#F2EFE8]">
                                          <div
                                            className="h-full rounded-full bg-[#173F32]"
                                            style={{ width: `${Math.max(4, Math.min(100, share))}%` }}
                                          />
                                        </div>
                                        <span className="w-11 text-right text-xs font-semibold tabular-nums text-[#242822]/70">
                                          {share}%
                                        </span>
                                      </div>
                                    </td>
                                    <td className="px-5 sm:px-7 py-3.5 text-right font-bold tabular-nums text-[#173F32]">
                                      {formatKES(product.revenue)}
                                    </td>
                                  </tr>
                                );
                              })
                            ) : (
                              <tr>
                                <td colSpan={5} className="px-5 py-10 text-center text-xs text-[#242822]/55">
                                  No paid product sales match these filters.
                                </td>
                              </tr>
                            )}
                          </tbody>
                          {reportSummary.products.length > 0 && (
                            <tfoot className="border-t border-[#EAE6DC] bg-[#FAF8F1] text-xs font-bold text-[#102D25]">
                              <tr>
                                <td className="px-5 sm:px-7 py-3">Total product movement</td>
                                <td className="px-4 py-3 text-right tabular-nums">
                                  {reportSummary.unitsSold.toLocaleString()}
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums">
                                  {reportSummary.paidCount}
                                </td>
                                <td className="px-4 py-3 text-xs font-normal text-[#242822]/60">100% of paid lines</td>
                                <td className="px-5 sm:px-7 py-3 text-right tabular-nums text-[#173F32]">
                                  {formatKES(reportSummary.productRevenueTotal)}
                                </td>
                              </tr>
                            </tfoot>
                          )}
                        </table>
                      </div>
                    </section>

                    <section className="overflow-hidden rounded-sm border border-[#EAE6DC] bg-white">
                      <div className="flex flex-col gap-2 border-b border-[#EAE6DC] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
                        <div>
                          <div className="flex items-center gap-2">
                            <ShoppingCart className="h-4 w-4 text-[#8B6A32]" aria-hidden="true" />
                            <h3 id="filtered-transactions-heading" className="font-serif text-xl font-semibold text-[#102D25]">
                              Filtered transactions
                            </h3>
                          </div>
                          <p className="mt-0.5 text-xs text-[#242822]/60">
                            Select any transaction to inspect full order details. The same filtered set is included in CSV export.
                          </p>
                        </div>
                        {filteredReportOrders.length > 8 && (
                          <button
                            type="button"
                            onClick={() => setShowAllReportOrders((prev) => !prev)}
                            className="self-start sm:self-auto rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] px-3 py-1.5 text-xs font-semibold text-[#173F32] hover:bg-[#EDE6D8] cursor-pointer"
                          >
                            {showAllReportOrders ? "Show first 8" : `Show all (${filteredReportOrders.length})`}
                          </button>
                        )}
                      </div>

                      <div
                        tabIndex={0}
                        role="region"
                        aria-labelledby="filtered-transactions-heading"
                        className="overflow-x-auto"
                      >
                        <table className="w-full min-w-[680px] text-left text-sm">
                          <thead className="border-b border-[#EAE6DC] bg-[#FAF8F1] text-[10px] font-bold uppercase tracking-[0.14em] text-[#242822]/60">
                            <tr>
                              <th className="px-5 sm:px-7 py-3">Order</th>
                              <th className="px-4 py-3">Customer</th>
                              <th className="px-4 py-3 text-right">Units</th>
                              <th className="px-4 py-3">Date</th>
                              <th className="px-4 py-3">Status</th>
                              <th className="px-4 py-3">Payment</th>
                              <th className="px-5 sm:px-7 py-3 text-right">Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F0EDE6]">
                            {visibleReportOrders.map((order) => {
                              const orderUnits = order.items.reduce((sum, item) => sum + item.quantity, 0);
                              return (
                                <tr
                                  key={order.id}
                                  className="group transition-colors hover:bg-[#FCFBF8]"
                                >
                                  <td className="px-5 sm:px-7 py-3.5">
                                    <button
                                      type="button"
                                      onClick={() => setViewingOrder(order)}
                                      className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-[#173F32] group-hover:underline cursor-pointer"
                                    >
                                      <span>{order.orderNumber}</span>
                                      <ArrowUpRight className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100" aria-hidden="true" />
                                    </button>
                                  </td>
                                  <td className="px-4 py-3.5">
                                    <p className="font-semibold text-[#102D25] truncate max-w-[200px]">
                                      {order.customerName}
                                    </p>
                                    <p className="text-xs text-[#242822]/55 truncate max-w-[200px]">
                                      {order.customerEmail}
                                    </p>
                                  </td>
                                  <td className="px-4 py-3.5 text-right tabular-nums text-xs font-semibold text-[#242822]/75">
                                    {orderUnits}
                                  </td>
                                  <td className="px-4 py-3.5 text-xs text-[#242822]/70 whitespace-nowrap">
                                    {new Date(order.createdAt).toLocaleDateString("en-KE", {
                                      day: "numeric",
                                      month: "short",
                                      year: "numeric",
                                    })}
                                  </td>
                                  <td className="px-4 py-3.5">
                                    <span
                                      className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-[11px] font-bold ${getOrderStatusPillClass(order.status)}`}
                                    >
                                      {order.status}
                                    </span>
                                  </td>
                                  <td className="px-4 py-3.5">
                                    <span
                                      className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-[11px] font-bold uppercase ${getPaymentPillClass(order.paymentStatus)}`}
                                    >
                                      {order.paymentStatus}
                                    </span>
                                  </td>
                                  <td className="px-5 sm:px-7 py-3.5 text-right">
                                    <button
                                      type="button"
                                      onClick={() => setViewingOrder(order)}
                                      className="inline-flex items-center gap-1.5 font-bold tabular-nums text-[#102D25] cursor-pointer"
                                    >
                                      <span>{formatKES(order.totalKes)}</span>
                                      <ChevronRight className="h-3.5 w-3.5 text-[#242822]/40 group-hover:text-[#173F32]" aria-hidden="true" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                            {filteredReportOrders.length === 0 && (
                              <tr>
                                <td colSpan={7} className="px-5 py-10 text-center text-xs text-[#242822]/55">
                                  No transactions match these filters.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  </div>
                );
              })()}

              {/* ORDERS TAB */}
              {tab === "orders" && (
                <div className="space-y-5">
                  <div className="flex flex-col gap-4 rounded-sm border border-[#EAE6DC] bg-white p-5 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#8B6A32]">Store operations</p>
                      <h2 className="mt-1 font-serif text-2xl font-semibold text-[#102D25]">Orders</h2>
                      <p className="mt-1 text-xs text-[#242822]/55">Search, sort and manage customer purchases.</p>
                    </div>
                    <div className="relative w-full sm:max-w-sm">
                      <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#242822]/45" />
                      <input
                        type="search"
                        placeholder="Search order, customer or email"
                        value={globalSearch}
                        onChange={(e) => setGlobalSearch(e.target.value)}
                        className="min-h-11 w-full rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] pl-10 pr-4 text-sm outline-none transition focus:border-[#C5A46D] focus:ring-2 focus:ring-[#C5A46D]/20"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap gap-2">
                      <select
                        aria-label="Filter orders by status"
                        value={orderStatusFilter}
                        onChange={(e) => setOrderStatusFilter(e.target.value)}
                        className="min-h-10 rounded-sm border border-[#EAE6DC] bg-white px-3.5 text-xs font-semibold text-[#242822] outline-none focus:border-[#C5A46D]"
                      >
                        <option value="ALL">Any status</option>
                        {ORDER_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                      </select>
                      <select
                        aria-label="Filter orders by total"
                        value={orderPriceFilter}
                        onChange={(e) => setOrderPriceFilter(e.target.value)}
                        className="min-h-10 rounded-sm border border-[#EAE6DC] bg-white px-3.5 text-xs font-semibold text-[#242822] outline-none focus:border-[#C5A46D]"
                      >
                        <option value="ALL">Any total</option>
                        <option value="under500">Under KES 500</option>
                        <option value="500to1500">KES 500–1,500</option>
                        <option value="over1500">Over KES 1,500</option>
                      </select>
                    </div>
                    <select
                      aria-label="Sort orders"
                      value={orderSort}
                      onChange={(e) => setOrderSort(e.target.value as typeof orderSort)}
                      className="min-h-10 rounded-sm border border-[#EAE6DC] bg-white px-3.5 text-xs font-semibold text-[#242822] outline-none focus:border-[#C5A46D]"
                    >
                      <option value="newest">Sort by newest</option>
                      <option value="oldest">Sort by oldest</option>
                      <option value="highest">Highest total</option>
                      <option value="lowest">Lowest total</option>
                    </select>
                  </div>

                  <div className="overflow-hidden rounded-sm border border-[#EAE6DC] bg-white shadow-[0_8px_30px_rgba(16,45,37,0.035)]">
                    <div className="flex items-center justify-between border-b border-[#EAE6DC] bg-[#FAF8F1] px-4 py-3 sm:px-5">
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#242822]/60">Order ledger</p>
                      <span className="rounded-full bg-[#173F32]/8 px-2.5 py-1 text-[10px] font-bold text-[#173F32]">{filteredOrders.length} shown</span>
                    </div>
                    {filteredOrders.length === 0 ? (
                      <div className="p-12 text-center text-sm text-[#242822]/65">No matching orders found. Try changing your filters.</div>
                    ) : (
                      <>
                        <div className="hidden grid-cols-[minmax(180px,1.1fr)_minmax(220px,1.3fr)_minmax(145px,.95fr)_minmax(110px,.7fr)_minmax(125px,.8fr)_minmax(160px,1fr)] gap-4 border-b border-[#EAE6DC] px-5 py-3 text-[10px] font-bold uppercase tracking-[0.12em] text-[#242822]/55 lg:grid">
                          <span>Order</span><span>Customer</span><span className="text-left">Status</span><span className="text-left">Total</span><span className="text-left">Date</span><span className="text-right">Update</span>
                        </div>
                        <div className="divide-y divide-[#F0EDE6]">
                          {filteredOrders.map((order, index) => {
                            const displayStatus = order.status === "Cancelled" || order.status === "Delivered"
                              ? order.status
                              : order.paymentStatus === "paid" && order.status === "Pending Payment"
                              ? "Paid"
                              : order.paymentStatus !== "paid" && order.status === "Paid"
                              ? "Pending Payment"
                              : order.status;
                            const statusTone = displayStatus === "Delivered"
                              ? "bg-[#FCE8D5] text-[#9A4D16]"
                              : displayStatus === "Cancelled"
                              ? "bg-[#FBE9E7] text-[#9E2A2B]"
                              : displayStatus === "Pending Payment" || displayStatus === "Paid"
                              ? "bg-[#FFF2CC] text-[#80621F]"
                              : displayStatus === "Ready for Dispatch" || displayStatus === "Out for Delivery"
                              ? "bg-[#E4EFF7] text-[#315C79]"
                              : "bg-[#E5F3E9] text-[#276641]";
                            const initials = order.customerName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
                            return (
                              <motion.div
                                key={order.id}
                                initial={{ opacity: 0, y: 5 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.18, delay: Math.min(index * 0.025, 0.2) }}
                                className="grid gap-3 px-4 py-4 transition-colors hover:bg-[#FCFBF8] sm:px-5 lg:grid-cols-[minmax(180px,1.1fr)_minmax(220px,1.3fr)_minmax(145px,.95fr)_minmax(110px,.7fr)_minmax(125px,.8fr)_minmax(160px,1fr)] lg:items-center lg:gap-4"
                              >
                                <div className="flex items-center justify-between gap-3 lg:block">
                                  <div>
                                    <span className="text-[9px] font-bold uppercase tracking-wider text-[#8B6A32] lg:hidden">Order</span>
                                    <button type="button" onClick={() => setViewingOrder(order)} aria-label={`View details for order ${order.orderNumber}`} className="font-mono text-left text-sm font-semibold text-[#102D25] underline decoration-[#C5A46D]/55 underline-offset-4 transition hover:text-[#8B6A32] hover:decoration-[#8B6A32]">{order.orderNumber}</button>
                                  </div>
                                  <p className="text-sm font-semibold tabular-nums text-[#102D25] lg:hidden">{formatKES(order.totalKes)}</p>
                                </div>
                                <div className="flex min-w-0 items-center gap-3">
                                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#C5A46D]/30 bg-[#F5F0E4] text-[10px] font-bold text-[#173F32]">{initials || "C"}</span>
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-semibold text-[#102D25]">{order.customerName}</p>
                                    <p className="truncate text-[11px] text-[#242822]/55">{order.customerEmail}</p>
                                  </div>
                                </div>
                                <div className="flex items-center justify-between gap-3 lg:block">
                                  <span className="text-[9px] font-bold uppercase tracking-wider text-[#242822]/45 lg:hidden">Status</span>
                                  <div className="flex flex-wrap items-center justify-start gap-1.5">
                                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${statusTone}`}>{displayStatus}</span>
                                  </div>
                                </div>
                                <p className="hidden text-left text-sm font-semibold tabular-nums text-[#102D25] lg:block">{formatKES(order.totalKes)}</p>
                                <p className="text-left text-[11px] text-[#242822]/60 lg:text-sm">{new Date(order.createdAt).toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" })}</p>
                                <div className="flex items-center justify-between gap-2 border-t border-[#F0EDE6] pt-3 lg:justify-end lg:border-0 lg:pt-0">
                                  <select
                                    aria-label={`Order status for ${order.orderNumber}`}
                                    value={displayStatus}
                                    onChange={(e) => void handleUpdateOrder(order.orderNumber, { status: e.target.value as OrderStatus })}
                                    className="min-h-9 min-w-0 flex-1 rounded-sm border border-[#EAE6DC] bg-white px-2 text-[10px] font-semibold text-[#102D25] lg:hidden"
                                  >
                                    {ORDER_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                                  </select>
                                  <select
                                    aria-label={`Order status for ${order.orderNumber}`}
                                    value={displayStatus}
                                    onChange={(e) => void handleUpdateOrder(order.orderNumber, { status: e.target.value as OrderStatus })}
                                    className="hidden min-h-9 max-w-[150px] rounded-sm border border-[#EAE6DC] bg-white px-2 text-[10px] font-semibold text-[#102D25] lg:block"
                                  >
                                    {ORDER_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                                  </select>
                                </div>
                              </motion.div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* CUSTOMERS TAB */}
              {tab === "customers" && (
                <div className="space-y-6">
                  <section className="overflow-hidden rounded-sm border border-[#EAE6DC] bg-white">
                    <div className="flex flex-col gap-4 bg-[#173F32] px-5 py-6 text-[#FAF8F1] sm:flex-row sm:items-end sm:justify-between sm:px-7">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D8C18F]">
                          Pishori Prestige · Directory
                        </p>
                        <h2 id="customers-directory-heading" className="mt-1 font-serif text-2xl sm:text-[28px] font-semibold leading-tight">
                          Customers
                        </h2>
                        <p className="mt-1 max-w-xl text-xs text-white/75">
                          Track registered shoppers, contact details, order frequency, and lifetime paid spend.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={filteredCustomers.length === 0}
                          onClick={() => {
                            const cell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;
                            const rows = [
                              ["Name", "Email", "Phone", "Role", "Orders", "Paid Spend KES", "Joined"],
                              ...filteredCustomers.map((c) => [
                                c.name,
                                c.email,
                                c.phone || "",
                                c.role,
                                c.orderCount,
                                c.totalSpentKes,
                                new Date(c.createdAt).toISOString(),
                              ]),
                            ];
                            const csv = rows.map((row) => row.map(cell).join(",")).join("\r\n");
                            const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
                            const link = document.createElement("a");
                            link.href = url;
                            link.download = `pishori-customers-${new Date().toISOString().slice(0, 10)}.csv`;
                            link.click();
                            URL.revokeObjectURL(url);
                          }}
                          className="min-h-10 inline-flex items-center gap-2 rounded-sm bg-[#C5A46D] px-4 text-xs font-bold text-[#102D25] transition hover:bg-[#d3b37d] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Export CSV</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-3 border-b border-[#EAE6DC] bg-[#FCFBF8] p-4 sm:grid-cols-2 lg:grid-cols-[1fr_220px_auto] sm:px-7 sm:py-4">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#242822]/45" aria-hidden="true" />
                        <input
                          type="search"
                          aria-label="Filter customers by name, email, or phone"
                          placeholder="Filter by name, email, or phone..."
                          value={globalSearch}
                          onChange={(e) => setGlobalSearch(e.target.value)}
                          className="min-h-10 w-full rounded-sm border border-[#EAE6DC] bg-white pl-10 pr-3.5 text-xs text-[#102D25] placeholder:text-[#242822]/45 outline-none focus:border-[#C5A46D]"
                        />
                      </div>
                      <select
                        aria-label="Sort customers"
                        value={customerSort}
                        onChange={(e) => setCustomerSort(e.target.value as typeof customerSort)}
                        className="min-h-10 rounded-sm border border-[#EAE6DC] bg-white px-3 text-xs font-semibold text-[#102D25] outline-none focus:border-[#C5A46D]"
                      >
                        <option value="highest_spend">Highest paid spend</option>
                        <option value="most_orders">Most orders</option>
                        <option value="newest">Newest joined</option>
                        <option value="name">Name (A–Z)</option>
                      </select>
                      <div className="inline-flex min-h-10 items-center justify-between sm:justify-center gap-2 rounded-sm border border-[#EAE6DC] bg-white px-3.5 text-xs text-[#242822]/70">
                        <span>Showing</span>
                        <span className="rounded-full bg-[#173F32]/10 px-2 py-0.5 font-bold tabular-nums text-[#173F32]">
                          {filteredCustomers.length}
                        </span>
                      </div>
                    </div>

                    <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-4 sm:px-7 sm:py-6">
                      {[
                        {
                          label: "Total customers",
                          value: customerSummary.totalCount.toLocaleString(),
                          pill: "Registered",
                          pillTone: "bg-[#FAF8F1] text-[#102D25] border-[#EAE6DC]",
                          note: "All accounts",
                          icon: Users,
                        },
                        {
                          label: "Active buyers",
                          value: customerSummary.activeBuyersCount.toLocaleString(),
                          pill: `${customerSummary.conversionRate}% ordered`,
                          pillTone:
                            customerSummary.conversionRate >= 50
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                              : "bg-[#FAF8F1] text-[#8B6A32] border-[#C5A46D]/40",
                          note: "1+ orders",
                          icon: ShoppingBag,
                        },
                        {
                          label: "Lifetime paid spend",
                          value: formatKES(customerSummary.totalPaidSpend),
                          pill: "Settled",
                          pillTone: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
                          note: "Paid orders",
                          icon: TrendingUp,
                        },
                        {
                          label: "Avg spend / buyer",
                          value: formatKES(customerSummary.avgSpendPerBuyer),
                          pill: "Per buyer",
                          pillTone: "bg-[#FAF8F1] text-[#8B6A32] border-[#C5A46D]/40",
                          note: "Paid avg",
                          icon: ShoppingCart,
                        },
                      ].map((card, index) => {
                        const Icon = card.icon;
                        return (
                          <motion.article
                            key={card.label}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: index * 0.04 }}
                            className="rounded-sm border border-[#EAE6DC] bg-white p-5 flex flex-col justify-between"
                          >
                            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#F2EFE8]">
                              <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#242822]/65">
                                {card.label}
                              </p>
                              <Icon className="h-4 w-4 text-[#8B6A32]" aria-hidden="true" />
                            </div>
                            <div className="pt-3">
                              <p className="text-2xl font-bold tabular-nums text-[#102D25]">{card.value}</p>
                              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                                <span
                                  className={`inline-flex items-center whitespace-nowrap shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${card.pillTone}`}
                                >
                                  {card.pill}
                                </span>
                                <span className="whitespace-nowrap text-[11px] text-[#242822]/55">{card.note}</span>
                              </div>
                            </div>
                          </motion.article>
                        );
                      })}
                    </div>
                  </section>

                  <section className="overflow-hidden rounded-sm border border-[#EAE6DC] bg-white">
                    <div
                      tabIndex={0}
                      role="region"
                      aria-labelledby="customers-directory-heading"
                      className="overflow-x-auto"
                    >
                      <table className="w-full min-w-[780px] text-left text-sm">
                        <thead>
                          <tr className="border-b border-[#EAE6DC] bg-[#FAF8F1] text-[10px] font-bold uppercase tracking-[0.14em] text-[#242822]/60">
                            <th className="py-3.5 px-5 sm:px-7">Customer</th>
                            <th className="py-3.5 px-4">Contact</th>
                            <th className="py-3.5 px-4">Role &amp; segment</th>
                            <th className="py-3.5 px-4 text-right">Orders</th>
                            <th className="py-3.5 px-4">Paid spend</th>
                            <th className="py-3.5 px-5 sm:px-7 text-right">History</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F0EDE6]">
                          {filteredCustomers.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="px-5 py-12 text-center text-sm text-[#242822]/65">
                                {globalSearch.trim()
                                  ? `No customers match “${globalSearch.trim()}”.`
                                  : "No customers found."}
                              </td>
                            </tr>
                          ) : (
                            filteredCustomers.map((c) => {
                              const spendShare =
                                customerSummary.maxCustomerSpend > 0
                                  ? Math.round((c.totalSpentKes / customerSummary.maxCustomerSpend) * 100)
                                  : 0;
                              const segmentLabel =
                                c.orderCount >= 2
                                  ? "Repeat buyer"
                                  : c.orderCount === 1
                                  ? "Active buyer"
                                  : "No orders";
                              const segmentClass =
                                c.orderCount >= 2
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                                  : c.orderCount === 1
                                  ? "bg-[#FAF8F1] text-[#173F32] border-[#C5A46D]/40"
                                  : "bg-[#F7F6F2] text-[#242822]/60 border-[#EAE6DC]";

                              return (
                                <tr key={c.id} className="group transition-colors hover:bg-[#FCFBF8]">
                                  <td className="py-4 px-5 sm:px-7">
                                    <div className="flex items-center gap-3">
                                      <div
                                        aria-hidden="true"
                                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-[#173F32]/15 bg-[#173F32]/10 text-xs font-bold text-[#173F32]"
                                      >
                                        {getInitials(c.name)}
                                      </div>
                                      <div className="min-w-0">
                                        <p className="font-semibold text-[#102D25] truncate">{c.name}</p>
                                        <p className="mt-0.5 text-[11px] text-[#242822]/55">
                                          Joined{" "}
                                          {new Date(c.createdAt).toLocaleDateString("en-KE", {
                                            day: "numeric",
                                            month: "short",
                                            year: "numeric",
                                          })}
                                        </p>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-4 px-4 text-xs">
                                    <a
                                      href={`mailto:${c.email}`}
                                      className="inline-flex items-center gap-1.5 font-medium text-[#102D25] hover:text-[#173F32] hover:underline break-all"
                                    >
                                      <Mail className="h-3.5 w-3.5 shrink-0 text-[#242822]/45" aria-hidden="true" />
                                      <span>{c.email}</span>
                                    </a>
                                    <div className="mt-1 flex items-center gap-1.5 text-[#242822]/65 tabular-nums">
                                      <Phone className="h-3.5 w-3.5 shrink-0 text-[#242822]/40" aria-hidden="true" />
                                      {c.phone ? (
                                        <a href={`tel:${c.phone}`} className="hover:underline">
                                          {c.phone}
                                        </a>
                                      ) : (
                                        <span>—</span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-4 px-4">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="inline-flex items-center rounded-sm border border-[#173F32]/20 bg-[#173F32]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#173F32]">
                                        {c.role}
                                      </span>
                                      <span
                                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${segmentClass}`}
                                      >
                                        {segmentLabel}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-4 px-4 text-right">
                                    <span className="inline-flex min-w-8 items-center justify-center rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] px-2 py-0.5 text-xs font-bold tabular-nums text-[#102D25]">
                                      {c.orderCount}
                                    </span>
                                  </td>
                                  <td className="py-4 px-4">
                                    <div className="min-w-[140px]">
                                      <p className="font-bold tabular-nums text-[#102D25]">
                                        {formatKES(c.totalSpentKes)}
                                      </p>
                                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F2EFE8]">
                                        <div
                                          className="h-full rounded-full bg-[#173F32]"
                                          style={{ width: `${c.totalSpentKes > 0 ? Math.max(6, spendShare) : 0}%` }}
                                        />
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-4 px-5 sm:px-7 text-right">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCustomerOrderNumberFilter("");
                                        setCustomerOrderDateFrom("");
                                        setCustomerOrderDateTo("");
                                        setSelectedCustomerEmail(c.email);
                                      }}
                                      className="inline-flex items-center gap-1.5 rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] px-3 py-1.5 text-xs font-bold text-[#173F32] transition-colors hover:border-[#173F32] hover:bg-[#173F32] hover:text-white cursor-pointer"
                                    >
                                      <span>View Orders</span>
                                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              )}

              {/* MESSAGES / ENQUIRY FORMS TAB */}
              {tab === "inquiries" && overview && (
                <div className="rounded-sm bg-white border border-[#EAE6DC] p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#F2EFE8]">
                    <div>
                      <h2 className="font-serif text-2xl font-semibold text-[#102D25]">
                        Customer Enquiry Form Messages
                      </h2>
                      <p className="text-xs text-[#242822]/65 mt-0.5">
                        Direct messages submitted through the storefront contact form (CC&apos;d to pmaina180@gmail.com &amp; dennismugo40@gmail.com).
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-sm bg-[#173F32] text-[#FAF8F1] px-3 py-1.5 text-xs font-bold tabular-nums">
                      <MessageSquare className="w-3.5 h-3.5 text-[#C5A46D]" aria-hidden="true" />
                      <span>{inquiryCount} {inquiryCount === 1 ? "Message" : "Messages"}</span>
                    </span>
                  </div>

                  {!overview.contactInquiries || overview.contactInquiries.length === 0 ? (
                    <div className="py-12 text-center text-sm text-[#242822]/70">
                      No enquiry form messages received yet.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {overview.contactInquiries.map((inq) => (
                        <article
                          key={inq.id}
                          className="rounded-sm border border-[#EAE6DC] bg-[#FAF8F1]/60 p-4 sm:p-5 space-y-3"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              <span className="font-semibold text-[#102D25]">{inq.name}</span>
                              <span className="rounded-xs bg-white border border-[#EAE6DC] px-2 py-0.5 text-xs font-medium text-[#173F32]">
                                {inq.email}
                              </span>
                              {inq.phone && (
                                <span className="rounded-xs bg-white border border-[#EAE6DC] px-2 py-0.5 text-xs text-[#242822]/75">
                                  {inq.phone}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <span
                                className="inline-flex items-center gap-1 text-[11px] text-[#242822]/60"
                                suppressHydrationWarning
                              >
                                <Clock className="w-3 h-3 text-[#C5A46D]" aria-hidden="true" />
                                <span>{formatEastAfricaTimestamp(inq.created_at)}</span>
                              </span>
                              <a
                                href={`mailto:${inq.email}?subject=${encodeURIComponent(`Re: Pishori Prestige Inquiry`)}`}
                                className="inline-flex items-center gap-1.5 rounded-sm bg-[#173F32] hover:bg-[#102D25] text-[#FAF8F1] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider transition-colors"
                              >
                                <Mail className="w-3 h-3 text-[#C5A46D]" aria-hidden="true" />
                                <span>Reply</span>
                              </a>
                            </div>
                          </div>
                          <p className="rounded-sm bg-white border border-[#EAE6DC] px-3.5 py-2.5 text-sm text-[#242822] whitespace-pre-wrap">
                            {inq.message}
                          </p>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* NOTIFICATIONS & EMAIL DISPATCH LOG TAB */}
              {tab === "notifications" && overview && (
                <div className="space-y-6">
                  <div className="rounded-sm bg-white border border-[#EAE6DC] p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F2EFE8]">
                      <div>
                        <h2 className="font-serif text-2xl font-semibold text-[#102D25]">
                          Store Alerts &amp; Email Dispatch Log
                        </h2>
                        <p className="text-xs text-[#242822]/65">
                          Automated order updates and contact notification dispatches.
                        </p>
                      </div>
                      <span className="rounded-sm bg-[#C5A46D]/20 text-[#102D25] px-3 py-1 text-xs font-bold">
                        {alertCount} active {alertCount === 1 ? "alert" : "alerts"}
                      </span>
                    </div>

                    {overview.recentEmails.length === 0 ? (
                      <p className="text-sm text-[#242822]/70">No emails dispatched yet.</p>
                    ) : (
                      <div className="divide-y divide-[#F2EFE8] text-xs">
                        {overview.recentEmails.map((em) => (
                          <div key={em.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="space-y-0.5">
                              <p className="font-semibold text-[#102D25]">{em.subject}</p>
                              <p className="text-[#242822]/65">
                                Recipient: {em.recipient_email} ·{" "}
                                <span suppressHydrationWarning>
                                  {formatEastAfricaTimestamp(em.created_at)}
                                </span>
                              </p>
                            </div>
                            <span className="self-start sm:self-center rounded-sm bg-[#FAF8F1] border border-[#EAE6DC] px-3 py-1 font-semibold text-[#173F32]">
                              {em.delivery_status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SETTINGS TAB */}
              {tab === "settings" && settings && (
                <form
                  onSubmit={handleSaveSettings}
                  className="rounded-sm bg-white border border-[#EAE6DC] p-6 sm:p-8 space-y-8"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-4">
                      <h2 className="font-serif text-2xl font-semibold text-[#102D25]">
                        Delivery Charges (KES)
                      </h2>
                      {[
                        { key: "delivery_nairobi_fee", label: "Nairobi & Environs Courier Fee" },
                        { key: "delivery_upcountry_fee", label: "Regional County Courier Fee" },
                        { key: "delivery_pickup_fee", label: "Collection Point Pickup Fee" },
                        { key: "free_delivery_threshold_kes", label: "Free Delivery Order Threshold (0 to disable)" },
                      ].map((f) => (
                        <div key={f.key}>
                          <label className="block text-xs font-bold uppercase tracking-wider text-[#102D25] mb-1">
                            {f.label}
                          </label>
                          <input
                            type="number"
                            value={(settings as unknown as Record<string, string>)[f.key] || "0"}
                            onChange={(e) =>
                              setSettings((prev) => (prev ? { ...prev, [f.key]: e.target.value } : prev))
                            }
                            className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-3.5 text-sm"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="space-y-4">
                      <h2 className="font-serif text-2xl font-semibold text-[#102D25]">
                        Store Information &amp; Payments
                      </h2>
                      {[
                        { key: "contact_email", label: "Store Contact Email" },
                        { key: "contact_phone", label: "Store Contact Phone" },
                        { key: "store_address", label: "Dispatch & Sourcing Address" },
                        { key: "support_hours", label: "Support Hours" },
                      ].map((f) => (
                        <div key={f.key}>
                          <label className="block text-xs font-bold uppercase tracking-wider text-[#102D25] mb-1">
                            {f.label}
                          </label>
                          <input
                            type="text"
                            value={(settings as unknown as Record<string, string>)[f.key] || ""}
                            onChange={(e) =>
                              setSettings((prev) => (prev ? { ...prev, [f.key]: e.target.value } : prev))
                            }
                            className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-3.5 text-sm"
                          />
                        </div>
                      ))}

                      <div className="pt-2 flex flex-wrap gap-6 text-sm">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.card_payments_enabled === "true"}
                            onChange={(e) =>
                              setSettings((prev) =>
                                prev
                                  ? { ...prev, card_payments_enabled: e.target.checked ? "true" : "false" }
                                  : prev
                              )
                            }
                            className="accent-[#173F32]"
                          />
                          <span>Enable Card Gateway</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="pt-6 border-t border-[#EDE6D8] space-y-4">
                    <h2 className="font-serif text-2xl font-semibold text-[#102D25]">
                      Homepage Content &amp; Promotional Banner
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold uppercase tracking-wider mb-1">
                          Promotional Banner Text
                        </label>
                        <input
                          type="text"
                          value={settings.promo_banner_text}
                          onChange={(e) =>
                            setSettings((prev) =>
                              prev ? { ...prev, promo_banner_text: e.target.value } : prev
                            )
                          }
                          className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-3.5 text-sm"
                        />
                      </div>
                      <div className="flex items-end pb-2">
                        <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.promo_banner_enabled === "true"}
                            onChange={(e) =>
                              setSettings((prev) =>
                                prev
                                  ? { ...prev, promo_banner_enabled: e.target.checked ? "true" : "false" }
                                  : prev
                              )
                            }
                            className="accent-[#173F32]"
                          />
                          <span>Show Top Promotional Banner</span>
                        </label>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider mb-1">
                        Hero Headline
                      </label>
                      <input
                        type="text"
                        value={settings.hero_headline}
                        onChange={(e) =>
                          setSettings((prev) => (prev ? { ...prev, hero_headline: e.target.value } : prev))
                        }
                        className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-3.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider mb-1">
                        Hero Supporting Text
                      </label>
                      <textarea
                        rows={2}
                        value={settings.hero_subheadline}
                        onChange={(e) =>
                          setSettings((prev) =>
                            prev ? { ...prev, hero_subheadline: e.target.value } : prev
                          )
                        }
                        className="w-full rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] p-3.5 text-sm"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="min-h-12 rounded-sm bg-[#173F32] hover:bg-[#102D25] text-[#FAF8F1] px-8 py-3 text-xs font-bold uppercase tracking-wider cursor-pointer"
                  >
                    Save All Settings
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
      <dialog
        ref={customerDialogRef}
        aria-labelledby="customer-order-history-title"
        {...({ closedby: "any" } as React.HTMLAttributes<HTMLDialogElement>)}
        onClose={() => setSelectedCustomerEmail(null)}
        {...createLightDismissHandlers(customerDialogRef, customerDialogPointerOutsideRef)}
        className="m-auto max-h-[92vh] w-[calc(100%-1.5rem)] max-w-5xl overflow-y-auto rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] p-0 text-[#242822] shadow-2xl"
      >
        {selectedCustomerEmail && (
          <div>
            <header className="sticky top-0 z-10 border-b border-[#EAE6DC] bg-[#FAF8F1]/95 backdrop-blur-sm px-5 py-4 sm:px-7 sm:py-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    aria-hidden="true"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-[#173F32]/20 bg-[#173F32] text-sm font-bold text-[#FAF8F1]"
                  >
                    {getInitials(selectedHistoryCustomer?.name ?? selectedCustomerEmail)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#8B6A32]">
                      Customer transactions
                    </p>
                    <h1
                      id="customer-order-history-title"
                      className="mt-0.5 font-serif text-2xl font-semibold text-[#102D25] truncate"
                    >
                      {selectedHistoryCustomer?.name ?? selectedCustomerEmail}
                    </h1>
                    <p className="mt-0.5 text-xs text-[#242822]/65 truncate">{selectedCustomerEmail}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCustomerEmail(null)}
                  aria-label="Close customer order history"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-[#C5A46D]/45 bg-white text-[#102D25] hover:bg-[#EDE6D8] transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {selectedHistoryCustomer && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center rounded-sm border border-[#EAE6DC] bg-white px-2.5 py-1 font-semibold tabular-nums text-[#102D25]">
                    {selectedHistoryCustomer.orderCount}{" "}
                    {selectedHistoryCustomer.orderCount === 1 ? "order" : "orders"}
                  </span>
                  <span className="inline-flex items-center rounded-sm border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-bold tabular-nums text-emerald-700">
                    {formatKES(selectedHistoryCustomer.totalSpentKes)} paid spend
                  </span>
                </div>
              )}
            </header>

            <div className="space-y-5 px-5 py-5 sm:px-7 sm:py-6">
              <div className="grid gap-3 rounded-sm border border-[#EAE6DC] bg-white p-4 sm:grid-cols-3">
                <label className="space-y-1.5 text-[10px] font-bold uppercase tracking-wider text-[#242822]/60">
                  Order number
                  <input
                    type="search"
                    value={customerOrderNumberFilter}
                    onChange={(event) => setCustomerOrderNumberFilter(event.target.value)}
                    placeholder="Search order number..."
                    className="min-h-10 w-full rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] px-3 text-xs font-medium normal-case tracking-normal text-[#102D25] outline-none focus:border-[#C5A46D]"
                  />
                </label>
                <label className="space-y-1.5 text-[10px] font-bold uppercase tracking-wider text-[#242822]/60">
                  From date
                  <input
                    type="date"
                    value={customerOrderDateFrom}
                    onChange={(event) => setCustomerOrderDateFrom(event.target.value)}
                    className="min-h-10 w-full rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] px-3 text-xs font-medium normal-case tracking-normal text-[#102D25] outline-none focus:border-[#C5A46D]"
                  />
                </label>
                <label className="space-y-1.5 text-[10px] font-bold uppercase tracking-wider text-[#242822]/60">
                  To date
                  <input
                    type="date"
                    value={customerOrderDateTo}
                    onChange={(event) => setCustomerOrderDateTo(event.target.value)}
                    className="min-h-10 w-full rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] px-3 text-xs font-medium normal-case tracking-normal text-[#102D25] outline-none focus:border-[#C5A46D]"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-3 text-xs text-[#242822]/65">
                <span className="font-semibold">
                  {customerHistoryOrders.length} transaction{customerHistoryOrders.length === 1 ? "" : "s"}
                </span>
                {(customerOrderNumberFilter || customerOrderDateFrom || customerOrderDateTo) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerOrderNumberFilter("");
                      setCustomerOrderDateFrom("");
                      setCustomerOrderDateTo("");
                    }}
                    className="inline-flex items-center gap-1 font-bold text-[#173F32] hover:underline cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Clear filters</span>
                  </button>
                )}
              </div>

              <div className="overflow-x-auto rounded-sm border border-[#EAE6DC] bg-white">
                {customerHistoryOrders.length === 0 ? (
                  <p className="px-5 py-10 text-center text-sm text-[#242822]/65">
                    {orders.some((order) => order.customerEmail === selectedCustomerEmail)
                      ? "No orders match these filters."
                      : "This customer has no orders yet."}
                  </p>
                ) : (
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="border-b border-[#EAE6DC] bg-[#F7F6F2] text-[10px] font-bold uppercase tracking-[0.14em] text-[#242822]/60">
                      <tr>
                        <th className="px-4 py-3">Order / date</th>
                        <th className="px-4 py-3">Items</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Payment</th>
                        <th className="px-4 py-3 text-right">Total</th>
                        <th className="px-4 py-3 text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F2EFE8]">
                      {customerHistoryOrders.map((order) => (
                        <tr key={order.id} className="hover:bg-[#FCFBF8] transition-colors">
                          <td className="px-4 py-3.5">
                            <p className="font-mono text-xs font-bold text-[#173F32]">{order.orderNumber}</p>
                            <p className="mt-0.5 text-xs text-[#242822]/60">
                              {new Date(order.createdAt).toLocaleDateString("en-KE", {
                                dateStyle: "medium",
                                timeZone: "Africa/Nairobi",
                              })}
                            </p>
                          </td>
                          <td className="max-w-xs px-4 py-3.5 text-xs text-[#242822]/80">
                            {order.items.map((item) => `${item.productName} (${item.weightLabel}) × ${item.quantity}`).join(", ")}
                          </td>
                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-[11px] font-bold ${getOrderStatusPillClass(order.status)}`}
                            >
                              {order.status}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-[11px] font-bold uppercase ${getPaymentPillClass(order.paymentStatus)}`}
                            >
                              {order.paymentStatus}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right font-bold tabular-nums text-[#102D25]">
                            {formatKES(order.totalKes)}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCustomerEmail(null);
                                setViewingOrder(order);
                              }}
                              className="inline-flex items-center gap-1 rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] px-2.5 py-1 text-xs font-bold text-[#173F32] hover:bg-[#173F32] hover:text-white transition-colors cursor-pointer"
                            >
                              <span>Details</span>
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}
      </dialog>
      <dialog
        ref={orderDialogRef}
        aria-labelledby="admin-order-details-title"
        {...({ closedby: "any" } as React.HTMLAttributes<HTMLDialogElement>)}
        onClose={() => setViewingOrder(null)}
        {...createLightDismissHandlers(orderDialogRef, orderDialogPointerOutsideRef)}
        className="m-auto max-h-[92vh] w-[calc(100%-1.5rem)] max-w-3xl overflow-y-auto rounded-sm border border-[#EAE6DC] bg-[#FAF8F1] p-0 text-[#242822] shadow-2xl"
      >
        {viewingOrder && (() => {
          const totalUnits = viewingOrder.items.reduce((sum, item) => sum + item.quantity, 0);
          const statusClasses = getOrderStatusPillClass(viewingOrder.status);
          const paymentClasses = getPaymentPillClass(viewingOrder.paymentStatus, true);
          const deliveryLabel = viewingOrder.deliveryMethod
            .replaceAll("_", " ")
            .replace(/\b\w/g, (c) => c.toUpperCase());
          const providerLabel = (viewingOrder.paymentProvider || "manual")
            .replaceAll("_", " ")
            .replace(/\b\w/g, (c) => c.toUpperCase());

          return (
            <div>
              <header className="sticky top-0 z-10 border-b border-[#EAE6DC] bg-[#FAF8F1]/95 backdrop-blur-sm px-5 py-4 sm:px-7 sm:py-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#8B6A32]">
                      Order details
                    </p>
                    <h1
                      id="admin-order-details-title"
                      className="mt-1 font-serif text-2xl sm:text-[28px] font-semibold leading-tight text-[#102D25] truncate"
                    >
                      {viewingOrder.orderNumber}
                    </h1>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingOrder(null)}
                    aria-label="Close order details"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-[#C5A46D]/45 bg-white text-[#102D25] hover:bg-[#EDE6D8] transition-colors cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className={`inline-flex items-center rounded-sm border px-2.5 py-1 font-bold ${statusClasses}`}>
                    {viewingOrder.status}
                  </span>
                  <span className={`inline-flex items-center rounded-sm border px-2.5 py-1 font-bold ${paymentClasses}`}>
                    Payment: {viewingOrder.paymentStatus.toUpperCase()}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[#242822]/65 sm:ml-auto">
                    <Clock className="h-3.5 w-3.5 text-[#8B6A32]" aria-hidden="true" />
                    <span>
                      Placed{" "}
                      {new Date(viewingOrder.createdAt).toLocaleString("en-KE", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </span>
                  </span>
                </div>
              </header>

              <div className="space-y-5 px-5 py-5 sm:px-7 sm:py-6">
                <div className="grid gap-4 sm:grid-cols-2">
                  <section className="rounded-sm border border-[#EAE6DC] bg-white p-5 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 border-b border-[#F2EFE8] pb-2.5">
                        <Users className="h-3.5 w-3.5 text-[#8B6A32]" aria-hidden="true" />
                        <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B6A32]">
                          Customer
                        </h2>
                      </div>
                      <p className="mt-3 text-base font-bold text-[#102D25]">
                        {viewingOrder.customerName}
                      </p>
                      <dl className="mt-2.5 space-y-2 text-sm text-[#242822]/80">
                        <div className="flex items-center gap-2.5">
                          <dt className="sr-only">Email</dt>
                          <Mail className="h-3.5 w-3.5 shrink-0 text-[#242822]/45" aria-hidden="true" />
                          <dd className="break-all">{viewingOrder.customerEmail}</dd>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <dt className="sr-only">Phone</dt>
                          <Phone className="h-3.5 w-3.5 shrink-0 text-[#242822]/45" aria-hidden="true" />
                          <dd className="tabular-nums">{viewingOrder.customerPhone}</dd>
                        </div>
                      </dl>
                    </div>
                  </section>

                  <section className="rounded-sm border border-[#EAE6DC] bg-white p-5 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2 border-b border-[#F2EFE8] pb-2.5">
                        <div className="flex items-center gap-2">
                          <MapPin className="h-3.5 w-3.5 text-[#8B6A32]" aria-hidden="true" />
                          <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B6A32]">
                            Delivery
                          </h2>
                        </div>
                        <span className="rounded-sm bg-[#FAF8F1] border border-[#EAE6DC] px-2 py-0.5 text-[10px] font-semibold text-[#102D25]">
                          {deliveryLabel}
                        </span>
                      </div>
                      <dl className="mt-3 space-y-2.5 text-sm">
                        <div>
                          <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#242822]/45">
                            Destination
                          </dt>
                          <dd className="mt-0.5 font-semibold text-[#102D25]">
                            {viewingOrder.estateArea}, {viewingOrder.town}, {viewingOrder.county}
                          </dd>
                        </div>
                        {viewingOrder.deliveryInstructions && (
                          <div className="rounded-sm border border-[#F2EFE8] bg-[#FAF8F1] px-3 py-2">
                            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#242822]/50">
                              Delivery note
                            </dt>
                            <dd className="mt-0.5 text-xs text-[#242822]/80">
                              {viewingOrder.deliveryInstructions}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </div>
                  </section>
                </div>

                <section>
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Package className="h-3.5 w-3.5 text-[#8B6A32]" aria-hidden="true" />
                      <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B6A32]">
                        Order items
                      </h2>
                    </div>
                    <span className="text-xs font-semibold text-[#242822]/60 tabular-nums">
                      {viewingOrder.items.length} {viewingOrder.items.length === 1 ? "line" : "lines"} · {totalUnits}{" "}
                      {totalUnits === 1 ? "unit" : "units"}
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded-sm border border-[#EAE6DC] bg-white">
                    <table className="w-full min-w-[500px] text-left text-sm">
                      <thead className="border-b border-[#EAE6DC] bg-[#F7F6F2] text-[11px] font-bold uppercase tracking-wider text-[#242822]/60">
                        <tr>
                          <th className="px-4 py-3">Product</th>
                          <th className="px-4 py-3 text-right">Qty</th>
                          <th className="px-4 py-3 text-right">Unit price</th>
                          <th className="px-4 py-3 text-right">Line total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F2EFE8]">
                        {viewingOrder.items.map((item) => (
                          <tr key={item.id}>
                            <td className="px-4 py-3.5">
                              <div className="flex items-center gap-3">
                                <img
                                  src={item.imageUrl || "/images/pishori-pouch-pack.jpg"}
                                  alt={item.productName}
                                  className="h-11 w-11 shrink-0 rounded-sm border border-[#EAE6DC] object-cover"
                                />
                                <div className="min-w-0">
                                  <p className="font-semibold text-[#102D25] truncate">
                                    {item.productName}
                                  </p>
                                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#242822]/60">
                                    <span className="rounded-sm bg-[#FAF8F1] border border-[#EAE6DC] px-1.5 py-0.5 text-[11px] font-semibold text-[#102D25]">
                                      {item.weightLabel}
                                    </span>
                                    {item.sku && (
                                      <span className="font-mono text-[11px] text-[#242822]/45 truncate">
                                        {item.sku}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[#242822]">
                              {item.quantity}
                            </td>
                            <td className="px-4 py-3.5 text-right tabular-nums text-[#242822]/75">
                              {formatKES(item.unitPriceKes)}
                            </td>
                            <td className="px-4 py-3.5 text-right font-bold tabular-nums text-[#102D25]">
                              {formatKES(item.lineTotalKes)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <div className="grid gap-4 sm:grid-cols-2 items-stretch">
                  <section className="rounded-sm border border-[#EAE6DC] bg-white p-5 flex flex-col justify-center">
                    <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B6A32]">
                      Payment &amp; Fulfillment
                    </h2>
                    <dl className="mt-3 space-y-2 text-sm">
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-[#242822]/65">Settlement</dt>
                        <dd className="font-semibold text-[#102D25]">{providerLabel}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-[#242822]/65">Payment state</dt>
                        <dd className="font-semibold uppercase text-[#102D25]">
                          {viewingOrder.paymentStatus}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-[#242822]/65">Total units</dt>
                        <dd className="font-semibold tabular-nums text-[#102D25]">{totalUnits}</dd>
                      </div>
                    </dl>
                  </section>

                  <section className="overflow-hidden rounded-sm border border-[#EAE6DC] bg-white flex flex-col justify-between">
                    <div className="space-y-2.5 p-5 text-sm">
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-[#242822]/65">Subtotal</span>
                        <span className="font-medium tabular-nums text-[#242822]">
                          {formatKES(viewingOrder.subtotalKes)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-[#242822]/65">Delivery fee</span>
                        <span className="font-medium tabular-nums text-[#242822]">
                          {formatKES(viewingOrder.deliveryFeeKes)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-4 border-t border-[#EAE6DC] bg-[#F7F6F2] px-5 py-3.5 text-base font-bold text-[#102D25]">
                      <span>Total</span>
                      <span className="tabular-nums">{formatKES(viewingOrder.totalKes)}</span>
                    </div>
                  </section>
                </div>
              </div>
            </div>
          );
        })()}
      </dialog>
    </div>
  );
}

function SalesOverviewChart({
  series,
  mode,
  onModeChange,
}: {
  series: { label: string; sales: number; revenueKes: number }[];
  mode: "combined" | "bar" | "line";
  onModeChange: (mode: "combined" | "bar" | "line") => void;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [showRevenue, setShowRevenue] = useState(true);
  const [showSales, setShowSales] = useState(true);

  const width = 900;
  const height = 320;
  const padding = { top: 30, right: 62, bottom: 44, left: 68 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const baselineY = padding.top + plotHeight;

  const revenueMax = Math.max(1, ...series.map((point) => point.revenueKes));
  const salesMax = Math.max(1, ...series.map((point) => point.sales));
  const slotWidth = series.length > 0 ? plotWidth / series.length : plotWidth;
  const barWidth = Math.max(8, Math.min(34, slotWidth * (mode === "bar" && showRevenue && showSales ? 0.34 : 0.54)));

  const points = series.map((point, index) => {
    const x =
      mode === "line"
        ? padding.left + (series.length <= 1 ? plotWidth / 2 : (index / (series.length - 1)) * plotWidth)
        : padding.left + slotWidth * (index + 0.5);
    const revenueHeight = (point.revenueKes / revenueMax) * plotHeight;
    const salesHeight = (point.sales / salesMax) * plotHeight;
    return {
      ...point,
      x,
      revenueHeight,
      salesHeight,
      revenueY: baselineY - revenueHeight,
      salesY: baselineY - salesHeight,
    };
  });

  const makeCurve = (key: "revenueY" | "salesY") => {
    if (points.length === 0) return "";
    if (points.length === 1) return `M ${points[0].x} ${points[0][key]}`;
    return points.reduce((path, point, index) => {
      if (index === 0) return `M ${point.x} ${point[key]}`;
      const previous = points[index - 1];
      const midpoint = (previous.x + point.x) / 2;
      return `${path} C ${midpoint} ${previous[key]}, ${midpoint} ${point[key]}, ${point.x} ${point[key]}`;
    }, "");
  };

  const revenuePath = makeCurve("revenueY");
  const salesPath = makeCurve("salesY");
  const revenueAreaPath = points.length
    ? `${revenuePath} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`
    : "";
  const salesAreaPath = points.length
    ? `${salesPath} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`
    : "";

  const activePoint = activeIndex === null ? null : points[activeIndex] ?? null;
  const tickIndices =
    points.length <= 12
      ? points.map((_, index) => index)
      : Array.from(
          new Set([
            0,
            ...Array.from({ length: 5 }, (_, index) => Math.round(((index + 1) * (points.length - 1)) / 6)),
            points.length - 1,
          ])
        );

  useEffect(() => {
    setActiveIndex(points.length ? points.length - 1 : null);
  }, [series]);

  const selectAtPointer = (event: React.PointerEvent<SVGRectElement>) => {
    if (!points.length) return;
    const svgRect = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!svgRect || svgRect.width === 0) return;
    const svgX = ((event.clientX - svgRect.left) / svgRect.width) * width;
    if (mode === "line") {
      const relativeX = Math.max(0, Math.min(1, (svgX - padding.left) / plotWidth));
      setActiveIndex(Math.round(relativeX * (points.length - 1)));
    } else {
      const idx = Math.floor((svgX - padding.left) / slotWidth);
      setActiveIndex(Math.max(0, Math.min(points.length - 1, idx)));
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!points.length) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      setActiveIndex((prev) => (prev === null ? 0 : Math.min(points.length - 1, prev + 1)));
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      setActiveIndex((prev) => (prev === null ? points.length - 1 : Math.max(0, prev - 1)));
    }
  };

  const formatCompactKes = (value: number) => {
    if (value >= 1_000_000) return `KES ${(value / 1_000_000).toFixed(1)}M`;
    if (value >= 10_000) return `KES ${(value / 1_000).toFixed(0)}k`;
    if (value >= 1_000) return `KES ${(value / 1_000).toFixed(1)}k`;
    return `KES ${Math.round(value)}`;
  };

  const tooltipLeftPct = activePoint
    ? Math.max(12, Math.min(88, (activePoint.x / width) * 100))
    : 50;

  return (
    <div className="mt-5">
      <div className="mb-3 flex min-h-12 flex-wrap items-center justify-between gap-3 rounded-sm border border-[#F2EFE8] bg-[#F7F6F2] px-3.5 py-2">
        <div aria-live="polite" className="min-w-0 text-xs">
          {activePoint ? (
            <AnimatePresence mode="wait">
              <motion.div
                key={`${mode}-${activePoint.label}-${activePoint.sales}-${activePoint.revenueKes}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
                className="flex flex-wrap items-center gap-x-4 gap-y-1"
              >
                <span className="rounded-sm bg-white border border-[#EAE6DC] px-2 py-0.5 font-bold text-[#102D25]">
                  {activePoint.label}
                </span>
                <span className="text-[#173F32]">
                  Revenue <strong className="tabular-nums">{formatKES(activePoint.revenueKes)}</strong>
                </span>
                <span className="text-[#8B6A32]">
                  Sales <strong className="tabular-nums">{activePoint.sales.toLocaleString()} units</strong>
                </span>
              </motion.div>
            </AnimatePresence>
          ) : (
            <span className="text-[#242822]/60">Hover or use arrow keys to inspect a period.</span>
          )}
        </div>
        <div
          className="inline-flex shrink-0 items-center rounded-sm border border-[#EAE6DC] bg-[#EDE6D8]/55 p-0.5 text-[11px]"
          role="group"
          aria-label="Chart visualization mode"
        >
          {(
            [
              { id: "combined", label: "Combined", icon: Layers },
              { id: "bar", label: "Bars", icon: BarChart3 },
              { id: "line", label: "Line", icon: Activity },
            ] as const
          ).map((modeOption) => {
            const ModeIcon = modeOption.icon;
            const isSelected = mode === modeOption.id;
            return (
              <button
                key={modeOption.id}
                type="button"
                onClick={() => onModeChange(modeOption.id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm px-2.5 py-1 font-semibold transition-all cursor-pointer ${
                  isSelected
                    ? "bg-white text-[#102D25] shadow-xs"
                    : "text-[#242822]/65 hover:text-[#102D25]"
                }`}
              >
                <ModeIcon className="h-3 w-3" aria-hidden="true" />
                <span>{modeOption.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {series.length === 0 ? (
        <div className="flex h-64 items-center justify-center rounded-sm border border-dashed border-[#EAE6DC] text-sm text-[#242822]/55">
          Sales history will appear here as orders are recorded.
        </div>
      ) : (
        <div
          tabIndex={0}
          onKeyDown={handleKeyDown}
          aria-label="Interactive sales and revenue chart. Use left and right arrow keys or hover to inspect periods."
          className="relative w-full overflow-hidden rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-[#C5A46D]"
        >
          <AnimatePresence>
            {activePoint && (
              <motion.div
                key={`tip-${activePoint.label}`}
                initial={{ opacity: 0, y: 4, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                style={{ left: `${tooltipLeftPct}%` }}
                className="pointer-events-none absolute top-2 z-10 -translate-x-1/2 rounded-sm border border-[#EAE6DC] bg-white/95 px-3 py-2 shadow-lg backdrop-blur-xs text-[11px]"
              >
                <p className="font-bold text-[#102D25]">{activePoint.label}</p>
                <div className="mt-1 flex items-center gap-3 whitespace-nowrap">
                  {showRevenue && (
                    <span className="inline-flex items-center gap-1 text-[#173F32] font-semibold tabular-nums">
                      <span className="h-2 w-2 rounded-full bg-[#173F32]" />
                      {formatKES(activePoint.revenueKes)}
                    </span>
                  )}
                  {showSales && (
                    <span className="inline-flex items-center gap-1 text-[#8B6A32] font-semibold tabular-nums">
                      <span className="h-2 w-2 rounded-full bg-[#C5A46D]" />
                      {activePoint.sales} units
                    </span>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full select-none"
            role="img"
            aria-label="Sales and revenue interactive chart"
          >
            <defs>
              <linearGradient id="revenue-bar-gradient" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#173F32" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#2B6854" stopOpacity="0.78" />
              </linearGradient>
              <linearGradient id="revenue-bar-muted" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#173F32" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#4D7C6B" stopOpacity="0.28" />
              </linearGradient>
              <linearGradient id="units-bar-gradient" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#C5A46D" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#DFC28C" stopOpacity="0.75" />
              </linearGradient>
              <linearGradient id="revenue-area-gradient" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#173F32" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#173F32" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="sales-area-gradient" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#C5A46D" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#C5A46D" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="revenue-line-gradient" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0%" stopColor="#4D7C6B" />
                <stop offset="100%" stopColor="#173F32" />
              </linearGradient>
            </defs>

            {[0, 1, 2, 3].map((step) => {
              const ratio = step / 3;
              const y = baselineY - ratio * plotHeight;
              return (
                <g key={step}>
                  <line
                    x1={padding.left}
                    x2={width - padding.right}
                    y1={y}
                    y2={y}
                    stroke={step === 0 ? "#D8D2C5" : "#EAE6DC"}
                    strokeDasharray={step === 0 ? undefined : "4 7"}
                  />
                  <text x={padding.left - 10} y={y + 4} textAnchor="end" className="fill-[#7A7C76] text-[11px]">
                    {formatCompactKes(revenueMax * ratio)}
                  </text>
                  <text x={width - padding.right + 10} y={y + 4} textAnchor="start" className="fill-[#9A7A43] text-[11px]">
                    {Math.round(salesMax * ratio).toLocaleString()}
                  </text>
                </g>
              );
            })}

            {activePoint && (
              <>
                <rect
                  x={Math.max(padding.left, activePoint.x - slotWidth * 0.42)}
                  y={padding.top}
                  width={Math.min(plotWidth, slotWidth * 0.84)}
                  height={plotHeight}
                  rx="4"
                  fill="#173F32"
                  fillOpacity="0.045"
                />
                <line
                  x1={activePoint.x}
                  x2={activePoint.x}
                  y1={padding.top}
                  y2={baselineY}
                  stroke="#9A9D96"
                  strokeDasharray="4 5"
                  opacity="0.6"
                />
              </>
            )}

            {/* BAR & COMBINED MODES: Animated Revenue Bars */}
            {(mode === "combined" || mode === "bar") && showRevenue && (
              <g>
                {points.map((point, index) => {
                  const isActive = activeIndex === index;
                  const barX =
                    mode === "bar" && showSales
                      ? point.x - barWidth - 2
                      : point.x - barWidth / 2;
                  const barH = point.revenueKes > 0 ? Math.max(4, point.revenueHeight) : 2;
                  const barY = baselineY - barH;
                  return (
                    <motion.rect
                      key={`rev-bar-${mode}-${point.label}-${index}`}
                      x={barX}
                      width={barWidth}
                      rx={4}
                      fill={
                        activeIndex === null || isActive
                          ? "url(#revenue-bar-gradient)"
                          : "url(#revenue-bar-muted)"
                      }
                      initial={{ y: baselineY, height: 0 }}
                      animate={{ y: barY, height: barH }}
                      transition={{ duration: 0.45, delay: index * 0.02, ease: "easeOut" }}
                    />
                  );
                })}
              </g>
            )}

            {/* BAR MODE: Animated Units Sold Bars */}
            {mode === "bar" && showSales && (
              <g>
                {points.map((point, index) => {
                  const isActive = activeIndex === index;
                  const barX = showRevenue ? point.x + 2 : point.x - barWidth / 2;
                  const barH = point.sales > 0 ? Math.max(4, point.salesHeight) : 2;
                  const barY = baselineY - barH;
                  return (
                    <motion.rect
                      key={`sales-bar-${point.label}-${index}`}
                      x={barX}
                      width={barWidth}
                      rx={4}
                      fill="url(#units-bar-gradient)"
                      opacity={activeIndex === null || isActive ? 1 : 0.48}
                      initial={{ y: baselineY, height: 0 }}
                      animate={{ y: barY, height: barH }}
                      transition={{ duration: 0.45, delay: index * 0.02 + 0.06, ease: "easeOut" }}
                    />
                  );
                })}
              </g>
            )}

            {/* LINE MODE: Revenue Area + Curve */}
            {mode === "line" && showRevenue && (
              <>
                <motion.path
                  key={`rev-area-${series.length}`}
                  d={revenueAreaPath}
                  fill="url(#revenue-area-gradient)"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.4 }}
                />
                <motion.path
                  key={`rev-line-${series.length}`}
                  d={revenuePath}
                  fill="none"
                  stroke="url(#revenue-line-gradient)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.75, ease: "easeOut" }}
                />
              </>
            )}

            {/* COMBINED & LINE MODES: Units Sold Curve */}
            {(mode === "combined" || mode === "line") && showSales && (
              <>
                {mode === "line" && !showRevenue && (
                  <motion.path
                    key={`sales-area-${series.length}`}
                    d={salesAreaPath}
                    fill="url(#sales-area-gradient)"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.4 }}
                  />
                )}
                <motion.path
                  key={`sales-line-${mode}-${series.length}`}
                  d={salesPath}
                  fill="none"
                  stroke="#C5A46D"
                  strokeWidth={mode === "combined" ? "3" : "3.2"}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={mode === "line" ? "7 5" : undefined}
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.8, delay: 0.08, ease: "easeOut" }}
                />
              </>
            )}

            {points.map((point, index) => {
              const isActive = activeIndex === index;
              return (
                <g key={`nodes-${point.label}-${index}`}>
                  {mode === "line" && showRevenue && (
                    <>
                      {isActive && (
                        <circle cx={point.x} cy={point.revenueY} r={11} fill="#173F32" fillOpacity="0.16" />
                      )}
                      <circle
                        cx={point.x}
                        cy={point.revenueY}
                        r={isActive ? 6 : 3.5}
                        fill="#173F32"
                        stroke="white"
                        strokeWidth="2"
                      />
                    </>
                  )}
                  {(mode === "combined" || mode === "line") && showSales && (
                    <>
                      {isActive && (
                        <circle cx={point.x} cy={point.salesY} r={10} fill="#C5A46D" fillOpacity="0.22" />
                      )}
                      <circle
                        cx={point.x}
                        cy={point.salesY}
                        r={isActive ? 5.5 : 3.5}
                        fill="#C5A46D"
                        stroke="white"
                        strokeWidth="2"
                      />
                    </>
                  )}
                  <text
                    x={point.x}
                    y={height - 14}
                    textAnchor="middle"
                    className={isActive ? "fill-[#102D25] text-[11px] font-bold" : "fill-[#70736D] text-[11px]"}
                  >
                    {tickIndices.includes(index) ? point.label : ""}
                  </text>
                </g>
              );
            })}

            <rect
              x={padding.left}
              y={padding.top}
              width={plotWidth}
              height={plotHeight}
              fill="transparent"
              onPointerMove={selectAtPointer}
              onPointerDown={selectAtPointer}
              onPointerLeave={() => setActiveIndex(points.length ? points.length - 1 : null)}
            />
          </svg>

          <div className="flex flex-wrap items-center gap-2 border-t border-[#F2EFE8] px-1 pt-3 text-xs">
            <button
              type="button"
              onClick={() => setShowRevenue((v) => !v)}
              aria-pressed={showRevenue}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-semibold transition-all cursor-pointer ${
                showRevenue
                  ? "border-[#173F32]/25 bg-[#173F32]/8 text-[#102D25]"
                  : "border-[#EAE6DC] bg-white text-[#242822]/45 opacity-65"
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-full bg-[#173F32]" />
              <span>Paid revenue</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSales((v) => !v)}
              aria-pressed={showSales}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-semibold transition-all cursor-pointer ${
                showSales
                  ? "border-[#C5A46D]/45 bg-[#FAF8F1] text-[#8B6A32]"
                  : "border-[#EAE6DC] bg-white text-[#242822]/45 opacity-65"
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-full bg-[#C5A46D]" />
              <span>Units sold</span>
            </button>
            <span className="ml-auto hidden text-[10px] font-semibold uppercase tracking-wider text-[#242822]/45 sm:inline">
              Revenue left · Units right · Hover or ←/→
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function MonthlyCollectionChart({
  series,
}: {
  series: { month: string; paidKes: number; pendingKes: number }[];
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(1, ...series.map((m) => m.paidKes + m.pendingKes));
  const totalPaid = series.reduce((sum, m) => sum + m.paidKes, 0);
  const totalPending = series.reduce((sum, m) => sum + m.pendingKes, 0);
  const active = hoveredIdx !== null ? series[hoveredIdx] : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#102D25]">
            Annual Collection Breakdown
          </h2>
          <p className="text-xs text-[#242822]/55">
            Monthly paid vs pending order value across the year
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-sm border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold tabular-nums text-emerald-800">
            <span className="h-2 w-2 rounded-full bg-[#173F32]" />
            Paid {formatKES(totalPaid)}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-2.5 py-1 font-semibold tabular-nums text-[#8B6A32]">
            <span className="h-2 w-2 rounded-full bg-[#C5A46D]" />
            Pending {formatKES(totalPending)}
          </span>
        </div>
      </div>

      <div className="min-h-10 flex items-center justify-between rounded-sm border border-[#F2EFE8] bg-[#F7F6F2] px-3.5 py-2 text-xs">
        {active ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-bold text-[#102D25]">{active.month}</span>
            <span className="text-[#173F32] tabular-nums">
              Paid: <strong>{formatKES(active.paidKes)}</strong>
            </span>
            <span className="text-[#8B6A32] tabular-nums">
              Pending: <strong>{formatKES(active.pendingKes)}</strong>
            </span>
          </div>
        ) : (
          <span className="text-[#242822]/55">Hover any month bar to inspect paid vs pending revenue</span>
        )}
      </div>

      <div className="grid grid-cols-12 items-end gap-1.5 sm:gap-2.5 h-36 pt-4 px-1">
        {series.map((m, idx) => {
          const paidPct = Math.round((m.paidKes / maxVal) * 100);
          const pendingPct = Math.round((m.pendingKes / maxVal) * 100);
          const isHovered = hoveredIdx === idx;
          return (
            <button
              key={m.month}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx(null)}
              aria-label={`${m.month}: Paid ${formatKES(m.paidKes)}, Pending ${formatKES(m.pendingKes)}`}
              className="group flex h-full flex-col items-center justify-end gap-1.5 cursor-pointer outline-none"
            >
              <div className="flex w-full max-w-6 flex-1 flex-col justify-end gap-0.5 rounded-t-sm bg-[#FAF8F1] p-0.5 transition-colors group-hover:bg-[#EDE6D8]/70">
                {m.pendingKes > 0 && (
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: `${Math.max(4, pendingPct)}%` }}
                    transition={{ duration: 0.45, delay: idx * 0.025 }}
                    className="w-full rounded-xs bg-[#C5A46D]"
                  />
                )}
                <motion.div
                  initial={{ height: 0 }}
                  animate={{ height: `${m.paidKes > 0 ? Math.max(6, paidPct) : 2}%` }}
                  transition={{ duration: 0.5, delay: idx * 0.025 }}
                  className={`w-full rounded-xs transition-colors ${
                    m.paidKes > 0
                      ? isHovered
                        ? "bg-[#102D25]"
                        : "bg-[#173F32]"
                      : "bg-[#EAE6DC]"
                  }`}
                />
              </div>
              <span
                className={`text-[10px] font-semibold transition-colors ${
                  isHovered ? "text-[#102D25] font-bold" : "text-[#242822]/55"
                }`}
              >
                {m.month}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DonutSummary({
  title,
  centerLabel,
  centerValue,
  segments,
}: {
  title: string;
  centerLabel: string;
  centerValue: string;
  segments: { label: string; value: number; color: string }[];
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const total = segments.reduce((acc, s) => acc + s.value, 0);
  const radius = 38;
  const circumference = 2 * Math.PI * radius;

  const arcs = useMemo(() => {
    return segments.reduce<
      { label: string; value: number; color: string; strokeLength: number; dashOffset: number; endRatio: number }[]
    >((acc, seg) => {
      const prevRatio = acc.length > 0 ? acc[acc.length - 1].endRatio : 0;
      const ratio = total > 0 ? seg.value / total : 0;
      acc.push({
        ...seg,
        strokeLength: ratio * circumference,
        dashOffset: -prevRatio * circumference,
        endRatio: prevRatio + ratio,
      });
      return acc;
    }, []);
  }, [segments, total, circumference]);

  const activeSeg = hoveredIdx !== null ? segments[hoveredIdx] : null;
  const activePct = activeSeg && total > 0 ? Math.round((activeSeg.value / total) * 100) : null;

  return (
    <div className="space-y-3">
      <h3 className="text-xs font-semibold text-[#242822]/75">{title}</h3>
      <div className="flex items-center gap-5">
        <div className="relative w-28 h-28 shrink-0">
          <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-hidden="true">
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke="#F2EFE8"
              strokeWidth="12"
            />
            {total > 0 &&
              arcs.map((arc, idx) => {
                const isActive = hoveredIdx === idx;
                return (
                  <motion.circle
                    key={arc.label}
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth={isActive ? 14 : 12}
                    strokeDashoffset={arc.dashOffset}
                    strokeLinecap="butt"
                    initial={{ strokeDasharray: `0 ${circumference}` }}
                    animate={{
                      strokeDasharray: `${arc.strokeLength} ${circumference}`,
                      opacity: hoveredIdx === null || isActive ? 1 : 0.45,
                    }}
                    transition={{ duration: 0.6, ease: "easeOut" }}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="cursor-pointer"
                  />
                );
              })}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-2">
            <span className="text-[10px] text-[#242822]/60 leading-tight truncate max-w-full">
              {activeSeg ? activeSeg.label : centerLabel}
            </span>
            <span className="mt-0.5 text-base font-bold text-[#102D25] leading-none tabular-nums">
              {activeSeg ? (activePct !== null ? `${activePct}%` : activeSeg.value) : centerValue}
            </span>
          </div>
        </div>

        <ul className="space-y-1.5 text-xs flex-1 min-w-0">
          {segments.map((seg, idx) => {
            const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
            const isActive = hoveredIdx === idx;
            return (
              <li key={seg.label}>
                <button
                  type="button"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx(null)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xs px-1.5 py-0.5 text-left transition-colors cursor-pointer ${
                    isActive ? "bg-[#FAF8F1] font-semibold text-[#102D25]" : "text-[#242822]/80"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: seg.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{seg.label}</span>
                  </span>
                  {total > 0 && (
                    <span className="shrink-0 text-[11px] tabular-nums text-[#242822]/55">{pct}%</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function VariationEditorRow({
  variation,
  onSave,
  onUpload,
}: {
  variation: ProductVariation;
  onSave: (
    v: ProductVariation,
    patch: Partial<{ priceKes: number; sku: string; imageUrl: string }>
  ) => Promise<void>;
  onUpload: (file: File) => Promise<string | null>;
}) {
  const [sku, setSku] = useState(variation.sku);
  const [price, setPrice] = useState(String(variation.priceKes));
  const [imageUrl, setImageUrl] = useState(variation.imageUrl);
  const [saving, setSaving] = useState(false);

  return (
    <tr>
      <td className="py-3 pr-3 font-bold text-[#102D25]">{variation.weightLabel}</td>
      <td className="py-3 pr-3">
        <input
          aria-label={`SKU for ${variation.weightLabel}`}
          value={sku}
          onChange={(e) => setSku(e.target.value)}
          className="w-32 rounded-xs border border-[#C5A46D]/40 px-2.5 py-1.5 font-mono"
        />
      </td>
      <td className="py-3 pr-3">
        <input
          type="number"
          aria-label={`Price in KES for ${variation.weightLabel}`}
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          className="w-24 rounded-xs border border-[#C5A46D]/40 px-2.5 py-1.5 tabular-nums"
        />
      </td>
      <td className="py-3 pr-3">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <img src={imageUrl} alt="" className="w-8 h-8 rounded object-cover" />
          <span className="underline text-[#173F32]">Replace</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) {
                const url = await onUpload(f);
                if (url) setImageUrl(url);
              }
            }}
          />
        </label>
      </td>
      <td className="py-3">
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            await onSave(variation, {
              sku,
              priceKes: Number(price),
              imageUrl,
            });
            setSaving(false);
          }}
          className="inline-flex items-center gap-1 rounded-sm bg-[#173F32] hover:bg-[#102D25] text-white px-3.5 py-1.5 font-bold cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
          <span>Save</span>
        </button>
      </td>
    </tr>
  );
}
