"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Loader2,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Package,
  Pencil,
  Plus,
  Search,
  Settings as SettingsIcon,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Trash2,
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
  | "inventory"
  | "orders"
  | "customers"
  | "inquiries"
  | "notifications"
  | "settings";

interface OverviewData {
  metrics: {
    totalRevenueKes: number;
    totalOrders: number;
    pendingOrders: number;
    completedOrders: number;
    cancelledOrders?: number;
    totalCustomers: number;
    lowStockCount: number;
  };
  lowStockVariations: {
    id: number;
    sku: string;
    weightLabel: string;
    stockQuantity: number;
    priceKes: number;
    imageUrl?: string;
    productName: string;
  }[];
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
  topProducts?: {
    id: number;
    productName: string;
    weightLabel: string;
    sku: string;
    imageUrl: string;
    totalSold: number;
    totalRevenueKes: number;
    stockQuantity: number;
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
  { id: "inventory", label: "Stock & SKUs", icon: Tag },
  { id: "orders", label: "Orders", icon: ShoppingCart },
  { id: "customers", label: "Customers", icon: Users },
  { id: "inquiries", label: "Messages", icon: MessageSquare },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "settings", label: "Settings", icon: SettingsIcon },
];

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
  const [customers, setCustomers] = useState<AdminCustomerRow[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);

  // Top bar search & chart controls
  const [globalSearch, setGlobalSearch] = useState("");
  const [timeframe, setTimeframe] = useState<"12m" | "30d" | "7d" | "24h">("12m");
  const [orderStatusFilter, setOrderStatusFilter] = useState("ALL");

  // New Product form
  const [showNewProduct, setShowNewProduct] = useState(false);
  const [newProdName, setNewProdName] = useState("");
  const [newProdSlug, setNewProdSlug] = useState("");
  const [newProdSub, setNewProdSub] = useState("");
  const [newProdDesc, setNewProdDesc] = useState("");
  const [newProdImg, setNewProdImg] = useState("/images/pishori-pouch-pack.jpg");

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
  const [newVarStock, setNewVarStock] = useState("50");

  const [selectedCustomerEmail, setSelectedCustomerEmail] = useState<string | null>(null);
  const [seenInquiryId, setSeenInquiryId] = useState(0);
  const activeTabRef = useRef<AdminTab>(tab);

  useEffect(() => {
    activeTabRef.current = tab;
  }, [tab]);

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
      const matchQ =
        !q ||
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerEmail.toLowerCase().includes(q) ||
        o.county.toLowerCase().includes(q);
      return matchStatus && matchQ;
    });
  }, [orders, orderStatusFilter, globalSearch]);

  const filteredProducts = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.variations.some((v) => v.sku.toLowerCase().includes(q) || v.weightLabel.toLowerCase().includes(q))
    );
  }, [products, globalSearch]);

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
    patch: Partial<{ priceKes: number; stockQuantity: number; sku: string; isAvailable: boolean; imageUrl: string }>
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
        stockQuantity: Number(newVarStock),
        isAvailable: Number(newVarStock) > 0,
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
      : tab === "inventory"
      ? "Stock & SKU Control"
      : tab === "orders"
      ? "Order Management"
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

  const alertCount = (overview?.metrics.lowStockCount ?? 0) + (overview?.metrics.pendingOrders ?? 0);
  const inquiryCount = overview?.contactInquiries?.length ?? 0;
  const unreadInquiryCount = (overview?.contactInquiries ?? []).filter(
    (i) => i.id > seenInquiryId
  ).length;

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
                aria-label="Search orders, products, SKUs"
                placeholder="Search orders, SKUs, customers..."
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
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* LEFT 8 COLUMNS: Sales Overview Bar Chart + Top Selling Products Table */}
                  <div className="xl:col-span-8 space-y-6">
                    {/* Sales Overview Card */}
                    <section className="rounded-sm bg-white border border-[#EAE6DC] p-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-[#242822]/75">Sales Overview</p>
                          <p className="mt-1 font-sans text-3xl font-bold text-[#102D25] tabular-nums">
                            {formatKES(overview.metrics.totalRevenueKes)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex items-center rounded-xs border border-[#EAE6DC] bg-[#FAF8F1] p-0.5 text-xs">
                            {(
                              [
                                { id: "12m", label: "12 Months" },
                                { id: "30d", label: "30 days" },
                                { id: "7d", label: "7 days" },
                                { id: "24h", label: "24 hours" },
                              ] as const
                            ).map((tf) => (
                              <button
                                key={tf.id}
                                type="button"
                                onClick={() => setTimeframe(tf.id)}
                                className={`px-2.5 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                                  timeframe === tf.id
                                    ? "bg-[#173F32] text-[#FAF8F1]"
                                    : "text-[#242822]/70 hover:text-[#102D25]"
                                }`}
                              >
                                {tf.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Dual-Series Rounded Bar Chart */}
                      <SalesOverviewChart series={overview.monthlySeries ?? []} />
                    </section>

                    {/* Top Selling Products / Pack Variations Card */}
                    <section className="rounded-sm bg-white border border-[#EAE6DC] p-6">
                      <div className="flex items-center justify-between gap-4 mb-4">
                        <h2 className="text-base font-bold text-[#102D25]">
                          Top Selling Products &amp; Packs
                        </h2>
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
                              <th className="py-2.5 px-3">Total Sold</th>
                              <th className="py-2.5 px-3">Total Revenue</th>
                              <th className="py-2.5 px-3 rounded-r-xs">Stock / SKU</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F2EFE8]">
                            {(overview.topProducts ?? []).map((item) => (
                              <tr
                                key={`${item.id}-${item.sku}`}
                                onClick={() => setTab("products")}
                                className="hover:bg-[#FAF8F1]/70 transition-colors cursor-pointer"
                              >
                                <td className="py-3.5 px-3">
                                  <div className="flex items-center gap-3">
                                    <img
                                      src={item.imageUrl || "/images/pishori-pouch-pack.jpg"}
                                      alt={item.productName}
                                      className="w-10 h-10 rounded-sm object-cover border border-[#EAE6DC] shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <p className="font-semibold text-[#102D25] truncate">
                                        {item.productName} ({item.weightLabel})
                                      </p>
                                      <p className="text-xs text-[#242822]/55 font-mono truncate">
                                        {item.sku}
                                      </p>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3.5 px-3 font-medium tabular-nums text-[#242822]">
                                  {item.totalSold}
                                </td>
                                <td className="py-3.5 px-3 font-semibold tabular-nums text-[#102D25]">
                                  {formatKES(item.totalRevenueKes)}
                                </td>
                                <td className="py-3.5 px-3">
                                  <span
                                    className={`inline-flex whitespace-nowrap rounded-sm px-2.5 py-0.5 text-xs font-semibold ${
                                      item.stockQuantity <= 20
                                        ? "bg-[#C5A46D]/20 text-[#7A5B21]"
                                        : "bg-[#173F32]/10 text-[#173F32]"
                                    }`}
                                  >
                                    {item.stockQuantity} in stock
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  </div>

                  {/* RIGHT 4 COLUMNS: 2x2 KPI Bento Card + Regional Donut Breakdown */}
                  <div className="xl:col-span-4 space-y-6">
                    {/* 2x2 KPI Quadrant Card */}
                    <section className="rounded-sm bg-white border border-[#EAE6DC] grid grid-cols-2 overflow-hidden">
                      <div className="p-5 border-r border-b border-[#F2EFE8] space-y-2.5">
                        <span className="w-10 h-10 rounded-sm bg-[#173F32]/10 text-[#173F32] inline-flex items-center justify-center">
                          <TrendingUp className="w-5 h-5" />
                        </span>
                        <p className="text-xs font-medium text-[#242822]/65">Verified Revenue</p>
                        <p className="text-xl font-bold text-[#102D25] tabular-nums">
                          {formatKES(overview.metrics.totalRevenueKes)}
                        </p>
                      </div>

                      <div className="p-5 border-b border-[#F2EFE8] space-y-2.5">
                        <span className="w-10 h-10 rounded-sm bg-[#C5A46D]/20 text-[#8B6A32] inline-flex items-center justify-center">
                          <ShoppingBag className="w-5 h-5" />
                        </span>
                        <p className="text-xs font-medium text-[#242822]/65">Total Orders</p>
                        <p className="text-xl font-bold text-[#102D25] tabular-nums">
                          {overview.metrics.totalOrders}
                        </p>
                      </div>

                      <div className="p-5 border-r border-[#F2EFE8] space-y-2.5">
                        <span className="w-10 h-10 rounded-sm bg-[#EDE6D8] text-[#173F32] inline-flex items-center justify-center">
                          <ShoppingCart className="w-5 h-5" />
                        </span>
                        <p className="text-xs font-medium text-[#242822]/65">Pending Orders</p>
                        <p className="text-xl font-bold text-[#102D25] tabular-nums">
                          {overview.metrics.pendingOrders}
                        </p>
                      </div>

                      <div className="p-5 space-y-2.5">
                        <span className="w-10 h-10 rounded-sm bg-[#102D25]/10 text-[#102D25] inline-flex items-center justify-center">
                          <Users className="w-5 h-5" />
                        </span>
                        <p className="text-xs font-medium text-[#242822]/65">Customers</p>
                        <p className="text-xl font-bold text-[#102D25] tabular-nums">
                          {overview.metrics.totalCustomers}
                        </p>
                      </div>
                    </section>

                    {/* Orders & Stock Breakdown Donuts Card */}
                    <section className="rounded-sm bg-white border border-[#EAE6DC] p-6 space-y-6">
                      <h2 className="text-base font-bold text-[#102D25]">
                        Orders &amp; Inventory Health
                      </h2>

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
                          title="Fulfillment & Stock Status"
                          centerLabel="Low Stock"
                          centerValue={String(overview.metrics.lowStockCount)}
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
                            {
                              label: `Low Stock (${overview.metrics.lowStockCount})`,
                              value: overview.metrics.lowStockCount,
                              color: "#9E2A2B",
                            },
                          ]}
                        />
                      </div>
                    </section>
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
                          <input
                            required
                            type="number"
                            placeholder="Stock"
                            value={newVarStock}
                            onChange={(e) => setNewVarStock(e.target.value)}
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
                              <th className="py-2.5 pr-3">Stock</th>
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

              {/* INVENTORY / LOW STOCK TAB */}
              {tab === "inventory" && overview && (
                <div className="rounded-sm bg-white border border-[#EAE6DC] p-6 space-y-5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <AlertTriangle className="w-5 h-5 text-[#C5A46D]" />
                      <h2 className="font-serif text-2xl font-semibold text-[#102D25]">
                        Low-Stock SKUs (&le; 20 packs)
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab("products")}
                      className="text-xs font-bold uppercase tracking-wider text-[#173F32] underline cursor-pointer"
                    >
                      Edit All Stock Levels
                    </button>
                  </div>

                  {overview.lowStockVariations.length === 0 ? (
                    <p className="text-sm text-[#242822]/70">All variations have healthy inventory.</p>
                  ) : (
                    <div className="divide-y divide-[#F2EFE8]">
                      {overview.lowStockVariations.map((v) => (
                        <div key={v.id} className="py-3.5 flex items-center justify-between gap-4 text-sm">
                          <div className="flex items-center gap-3">
                            <img
                              src={v.imageUrl || "/images/pishori-sack-pack.jpg"}
                              alt={v.productName}
                              className="w-10 h-10 rounded-sm object-cover border border-[#EAE6DC]"
                            />
                            <div>
                              <p className="font-semibold text-[#102D25]">
                                {v.productName} — {v.weightLabel}
                              </p>
                              <p className="text-xs text-[#242822]/60 font-mono">{v.sku}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-4">
                            <span className="font-semibold text-[#102D25]">{formatKES(v.priceKes)}</span>
                            <span className="rounded-sm bg-[#9E2A2B]/10 text-[#9E2A2B] px-3 py-1 text-xs font-bold">
                              {v.stockQuantity} left
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ORDERS TAB */}
              {tab === "orders" && (
                <div className="space-y-5">
                  <div className="flex flex-col sm:flex-row gap-3 justify-between">
                    <div className="relative flex-1 max-w-md">
                      <Search className="w-4 h-4 text-[#242822]/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        placeholder="Search order #, customer name, email..."
                        value={globalSearch}
                        onChange={(e) => setGlobalSearch(e.target.value)}
                        className="w-full min-h-11 rounded-sm border border-[#EAE6DC] bg-white pl-10 pr-4 text-sm"
                      />
                    </div>
                    <select
                      aria-label="Filter orders by status"
                      value={orderStatusFilter}
                      onChange={(e) => setOrderStatusFilter(e.target.value)}
                      className="rounded-sm border border-[#EAE6DC] bg-white px-4 py-2.5 text-xs font-bold uppercase tracking-wider"
                    >
                      <option value="ALL">All Statuses</option>
                      {ORDER_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-3">
                    {filteredOrders.length === 0 ? (
                      <div className="rounded-sm bg-white border border-[#EAE6DC] p-12 text-center text-sm text-[#242822]/70">
                        No matching orders found.
                      </div>
                    ) : (
                      filteredOrders.map((order) => (
                        <div
                          key={order.id}
                          className="rounded-sm bg-white border border-[#EAE6DC] p-5 space-y-3"
                        >
                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-serif text-xl font-semibold text-[#102D25]">
                                  {order.orderNumber}
                                </span>
                                <button
                                  type="button"
                                  title="Click to toggle Paid / Unpaid"
                                  aria-label={`Toggle payment status for ${order.orderNumber}`}
                                  onClick={() =>
                                    void handleUpdateOrder(order.orderNumber, {
                                      paymentStatus:
                                        order.paymentStatus === "paid" ? "unpaid" : "paid",
                                    })
                                  }
                                  className={`rounded-sm px-3 py-0.5 text-xs font-bold transition-colors cursor-pointer ${
                                    order.paymentStatus === "paid"
                                      ? "bg-[#173F32] text-[#FAF8F1] hover:bg-[#102D25]"
                                      : order.paymentStatus === "failed"
                                      ? "bg-[#9E2A2B] text-white hover:bg-[#7F1D1D]"
                                      : "bg-[#EDE6D8] text-[#102D25] hover:bg-[#e3dac7]"
                                  }`}
                                >
                                  Payment: {order.paymentStatus.toUpperCase()}
                                </button>
                                <span className="text-xs font-semibold text-[#173F32]">
                                  {formatKES(order.totalKes)}
                                </span>
                              </div>
                              <p className="text-xs text-[#242822]/75 mt-1">
                                {order.customerName} ({order.customerEmail} · {order.customerPhone}) —{" "}
                                {order.estateArea}, {order.town}, {order.county}
                              </p>
                              <p className="text-xs text-[#242822]/65 mt-0.5">
                                Items: {order.items.map((i) => `${i.weightLabel} × ${i.quantity}`).join(", ")}
                              </p>
                              <p
                                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#242822]/60 mt-1"
                                suppressHydrationWarning
                              >
                                <Clock className="w-3 h-3 text-[#C5A46D]" aria-hidden="true" />
                                <span>Placed: {formatEastAfricaTimestamp(order.createdAt)}</span>
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2.5">
                              <select
                                aria-label={`Order status for ${order.orderNumber}`}
                                value={order.status}
                                onChange={(e) =>
                                  void handleUpdateOrder(order.orderNumber, {
                                    status: e.target.value as OrderStatus,
                                  })
                                }
                                className="rounded-sm border border-[#173F32]/30 bg-[#FAF8F1] px-4 py-2.5 text-xs font-bold text-[#102D25]"
                              >
                                {ORDER_STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                              <Link
                                href={`/orders/${order.orderNumber}`}
                                className="min-h-10 inline-flex items-center rounded-sm border border-[#C5A46D]/50 px-4 text-xs font-bold text-[#102D25]"
                              >
                                View
                              </Link>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* CUSTOMERS TAB */}
              {tab === "customers" && (
                <div className="space-y-4">
                  <div className="rounded-sm bg-white border border-[#EAE6DC] overflow-hidden">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-[#EDE6D8] bg-[#FAF8F1] text-xs uppercase tracking-wider text-[#242822]/70">
                          <th className="py-3.5 px-5">Customer</th>
                          <th className="py-3.5 px-5">Contact</th>
                          <th className="py-3.5 px-5">Role</th>
                          <th className="py-3.5 px-5">Orders</th>
                          <th className="py-3.5 px-5">Paid Spend</th>
                          <th className="py-3.5 px-5">History</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDE6D8]">
                        {customers.map((c) => (
                          <tr key={c.id}>
                            <td className="py-3.5 px-5 font-semibold text-[#102D25]">{c.name}</td>
                            <td className="py-3.5 px-5 text-xs">
                              <div>{c.email}</div>
                              <div className="text-[#242822]/65">{c.phone || "—"}</div>
                            </td>
                            <td className="py-3.5 px-5 text-xs uppercase font-bold text-[#173F32]">
                              {c.role}
                            </td>
                            <td className="py-3.5 px-5 tabular-nums">{c.orderCount}</td>
                            <td className="py-3.5 px-5 font-semibold tabular-nums">
                              {formatKES(c.totalSpentKes)}
                            </td>
                            <td className="py-3.5 px-5">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedCustomerEmail(
                                    selectedCustomerEmail === c.email ? null : c.email
                                  )
                                }
                                className="text-xs font-bold text-[#173F32] underline cursor-pointer"
                              >
                                {selectedCustomerEmail === c.email ? "Hide" : "View Orders"}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {selectedCustomerEmail && (
                    <div className="rounded-sm bg-[#EDE6D8]/60 border border-[#C5A46D]/30 p-5 space-y-2">
                      <h3 className="font-serif text-xl font-semibold text-[#102D25]">
                        Orders for {selectedCustomerEmail}
                      </h3>
                      {orders.filter((o) => o.customerEmail === selectedCustomerEmail).length === 0 ? (
                        <p className="text-xs text-[#242822]/70">No orders placed yet.</p>
                      ) : (
                        orders
                          .filter((o) => o.customerEmail === selectedCustomerEmail)
                          .map((o) => (
                            <div key={o.id} className="text-xs flex justify-between py-1.5 border-b border-[#C5A46D]/20">
                              <span>
                                <strong>{o.orderNumber}</strong> · {o.status} ({o.paymentStatus})
                              </span>
                              <span className="font-semibold">{formatKES(o.totalKes)}</span>
                            </div>
                          ))
                      )}
                    </div>
                  )}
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
                            checked={settings.mpesa_enabled === "true"}
                            onChange={(e) =>
                              setSettings((prev) =>
                                prev ? { ...prev, mpesa_enabled: e.target.checked ? "true" : "false" } : prev
                              )
                            }
                            className="accent-[#173F32]"
                          />
                          <span>Enable M-Pesa Daraja</span>
                        </label>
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
    </div>
  );
}

function SalesOverviewChart({
  series,
}: {
  series: { month: string; paidKes: number; pendingKes: number }[];
}) {
  const maxVal = Math.max(
    1,
    ...series.map((s) => Math.max(s.paidKes, s.pendingKes))
  );
  const hasOrders = series.some((s) => s.paidKes > 0 || s.pendingKes > 0);

  return (
    <div className="mt-6">
      <div className="relative h-52 flex items-end gap-2 sm:gap-3 pt-4 pb-2 border-b border-[#F2EFE8]">
        {/* Horizontal dashed gridlines */}
        <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-6">
          {[0, 1, 2, 3, 4].map((line) => (
            <div key={line} className="w-full border-t border-dashed border-[#EAE6DC]" />
          ))}
        </div>

        {series.map((point) => {
          const paidHeight = hasOrders ? Math.max(6, Math.round((point.paidKes / maxVal) * 100)) : 6;
          const pendingHeight = hasOrders
            ? Math.max(6, Math.round((point.pendingKes / maxVal) * 100))
            : 4;
          return (
            <div
              key={point.month}
              className="relative z-10 flex-1 flex flex-col items-center justify-end h-full group"
              title={`${point.month}: Paid ${formatKES(point.paidKes)} | Pending ${formatKES(point.pendingKes)}`}
            >
              <div className="flex items-end gap-1 h-[155px] w-full justify-center">
                <div
                  style={{ height: `${paidHeight}%` }}
                  className="w-2.5 sm:w-3 rounded-t-xs bg-gradient-to-t from-[#173F32] to-[#3B7B65] transition-all duration-300"
                />
                <div
                  style={{ height: `${pendingHeight}%` }}
                  className="w-2.5 sm:w-3 rounded-t-xs bg-gradient-to-t from-[#C5A46D] to-[#E6CE9E] transition-all duration-300"
                />
              </div>
              <span className="mt-2 text-[11px] font-medium text-[#242822]/60">
                {point.month}
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#242822]/75">
        <div className="flex items-center gap-5">
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#173F32]" aria-hidden="true" />
            Paid Revenue
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#C5A46D]" aria-hidden="true" />
            Pending Order Value
          </span>
        </div>
        {!hasOrders && (
          <span className="text-[11px] text-[#242822]/55">
            Live chart updates automatically as customer orders are placed.
          </span>
        )}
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
              arcs.map((arc) => (
                <circle
                  key={arc.label}
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth="12"
                  strokeDasharray={`${arc.strokeLength} ${circumference}`}
                  strokeDashoffset={arc.dashOffset}
                  strokeLinecap="butt"
                />
              ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[10px] text-[#242822]/60 leading-none">{centerLabel}</span>
            <span className="mt-1 text-base font-bold text-[#102D25] leading-none tabular-nums">
              {centerValue}
            </span>
          </div>
        </div>

        <ul className="space-y-2 text-xs flex-1 min-w-0">
          {segments.map((seg) => (
            <li key={seg.label} className="flex items-center gap-2 text-[#242822]/80 truncate">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: seg.color }}
                aria-hidden="true"
              />
              <span className="truncate">{seg.label}</span>
            </li>
          ))}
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
    patch: Partial<{ priceKes: number; stockQuantity: number; sku: string; isAvailable: boolean; imageUrl: string }>
  ) => Promise<void>;
  onUpload: (file: File) => Promise<string | null>;
}) {
  const [sku, setSku] = useState(variation.sku);
  const [price, setPrice] = useState(String(variation.priceKes));
  const [stock, setStock] = useState(String(variation.stockQuantity));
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
        <input
          type="number"
          aria-label={`Stock quantity for ${variation.weightLabel}`}
          value={stock}
          onChange={(e) => setStock(e.target.value)}
          className="w-20 rounded-xs border border-[#C5A46D]/40 px-2.5 py-1.5 tabular-nums"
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
              stockQuantity: Number(stock),
              isAvailable: Number(stock) > 0,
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
