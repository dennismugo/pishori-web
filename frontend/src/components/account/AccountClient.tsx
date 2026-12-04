"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  LogOut,
  MapPin,
  Package,
  Plus,
  Settings,
  Shield,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { KENYAN_COUNTIES, formatEastAfricaTimestamp, formatKES } from "@/lib/constants";
import type { Order, SavedAddress } from "@/lib/db/types";

type Tab = "orders" | "addresses" | "settings";

export function AccountClient({
  initialOrders,
  initialAddresses,
}: {
  initialOrders: Order[];
  initialAddresses: SavedAddress[];
}) {
  const {
    user,
    continueWithGoogle,
    signInDevSandbox,
    signInDemoPreview,
    signOut,
    refreshUser,
    authBusy,
    authError,
    googleConfigured,
    devAuthAllowed,
    demoBypassEnabled,
  } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<Tab>("orders");
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [addresses, setAddresses] = useState<SavedAddress[]>(initialAddresses);

  const refreshOrders = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/orders", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { orders?: Order[] };
        if (data.orders) {
          setOrders(data.orders);
        }
      }
    } catch {
      // Ignore transient sync error
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;

    const syncIfVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshOrders();
      }
    };

    syncIfVisible();
    const intervalId = window.setInterval(syncIfVisible, 5000);
    window.addEventListener("focus", syncIfVisible);
    document.addEventListener("visibilitychange", syncIfVisible);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", syncIfVisible);
      document.removeEventListener("visibilitychange", syncIfVisible);
    };
  }, [user, refreshOrders]);
  const [name, setName] = useState(user?.name || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [savingProfile, setSavingProfile] = useState(false);

  // New address state
  const [addrLabel, setAddrLabel] = useState("");
  const [addrCounty, setAddrCounty] = useState<string>("Nairobi");
  const [addrTown, setAddrTown] = useState("");
  const [addrEstate, setAddrEstate] = useState("");
  const [addrInstr, setAddrInstr] = useState("");
  const [addingAddr, setAddingAddr] = useState(false);

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-4 py-20 text-center">
        <div className="rounded-md bg-white border border-[#C5A46D]/35 p-8 sm:p-10 shadow-xs">
          <div className="w-14 h-14 rounded-sm bg-[#EDE6D8] flex items-center justify-center mx-auto mb-5">
            <UserIcon className="w-6 h-6 text-[#173F32]" />
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#102D25]">
            Your Pishori Prestige Account
          </h1>
          <p className="mt-3 text-sm text-[#242822]/80 leading-relaxed">
            Sign in with your Google account to view your order history, track deliveries, and
            manage saved addresses.
          </p>

          {authError && (
            <div className="mt-4 rounded-sm border border-[#9E2A2B]/30 bg-[#9E2A2B]/10 p-3 text-sm text-[#7F1D1D]">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={authBusy}
            onClick={() => void continueWithGoogle()}
            className="mt-6 w-full min-h-12 rounded-sm bg-[#173F32] hover:bg-[#102D25] text-[#FAF8F1] font-semibold px-6 py-3.5 transition-colors cursor-pointer disabled:opacity-60"
          >
            {authBusy ? "Connecting to Google..." : "Continue with Google"}
          </button>

          {demoBypassEnabled && (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void signInDemoPreview("customer")}
                className="min-h-11 rounded-sm bg-[#EDE6D8] hover:bg-[#e3dac7] text-xs font-bold text-[#102D25] cursor-pointer"
              >
                Preview Customer
              </button>
              <button
                type="button"
                onClick={() => void signInDemoPreview("admin")}
                className="min-h-11 rounded-sm border border-[#C5A46D] bg-white hover:bg-[#EDE6D8] text-xs font-bold text-[#102D25] cursor-pointer"
              >
                Preview Admin
              </button>
            </div>
          )}

          {!googleConfigured && devAuthAllowed && !demoBypassEnabled && (
            <div className="mt-5 pt-5 border-t border-[#EDE6D8] grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void signInDevSandbox("customer")}
                className="min-h-11 rounded-sm border border-[#173F32]/30 text-xs font-bold text-[#102D25] hover:bg-[#EDE6D8] cursor-pointer"
              >
                Dev Customer
              </button>
              <button
                type="button"
                onClick={() => void signInDevSandbox("admin")}
                className="min-h-11 rounded-sm border border-[#C5A46D]/60 bg-[#EDE6D8]/60 text-xs font-bold text-[#102D25] hover:bg-[#EDE6D8] cursor-pointer"
              >
                Dev Admin
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        showToast(data.error || "Unable to update profile", "error");
      } else {
        await refreshUser();
        showToast("Profile updated.");
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingAddr(true);
    try {
      const res = await fetch("/api/account/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: addrLabel || "Home",
          county: addrCounty,
          town: addrTown,
          estateArea: addrEstate,
          instructions: addrInstr,
        }),
      });
      const data = (await res.json()) as { addresses?: SavedAddress[]; error?: string };
      if (!res.ok) {
        showToast(data.error || "Failed to save address", "error");
      } else {
        setAddresses(data.addresses ?? []);
        setAddrLabel("");
        setAddrTown("");
        setAddrEstate("");
        setAddrInstr("");
        showToast("Delivery address saved.");
      }
    } finally {
      setAddingAddr(false);
    }
  };

  const handleDeleteAddress = async (id: number) => {
    const res = await fetch(`/api/account/addresses?id=${id}`, { method: "DELETE" });
    if (res.ok) {
      const data = (await res.json()) as { addresses: SavedAddress[] };
      setAddresses(data.addresses);
      showToast("Address removed.");
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-8">
      {/* Profile Header */}
      <div className="rounded-md bg-white border border-[#C5A46D]/30 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.name}
              className="w-16 h-16 rounded-sm object-cover border-2 border-[#C5A46D]"
            />
          ) : (
            <div className="w-16 h-16 rounded-sm bg-[#173F32] text-[#FAF8F1] flex items-center justify-center font-serif text-2xl font-semibold">
              {user.name[0]}
            </div>
          )}
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#C5A46D] font-bold">
              {user.role === "admin" ? "Store Administrator" : "Verified Google Account"}
            </p>
            <h1 className="font-serif text-3xl font-semibold text-[#102D25]">{user.name}</h1>
            <p className="text-sm text-[#242822]/75">{user.email}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {user.role === "admin" && (
            <Link
              href="/admin"
              className="min-h-11 inline-flex items-center gap-2 rounded-sm bg-[#C5A46D] hover:bg-[#d3b37d] text-[#102D25] text-xs font-bold uppercase tracking-wider px-5 py-2.5"
            >
              <Shield className="w-4 h-4" />
              <span>Admin Dashboard</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-11 inline-flex items-center gap-2 rounded-sm border border-[#173F32]/30 hover:bg-[#EDE6D8] text-[#102D25] text-xs font-bold uppercase tracking-wider px-5 py-2.5 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#EDE6D8] pb-3" role="tablist">
        {[
          { id: "orders" as const, label: `Order History (${orders.length})`, icon: Package },
          { id: "addresses" as const, label: `Saved Addresses (${addresses.length})`, icon: MapPin },
          { id: "settings" as const, label: "Account Settings", icon: Settings },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`min-h-11 inline-flex items-center gap-2 rounded-sm px-5 py-2 text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                active
                  ? "bg-[#173F32] text-[#FAF8F1]"
                  : "bg-white border border-[#C5A46D]/30 text-[#102D25] hover:bg-[#EDE6D8]"
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Orders Tab */}
      {tab === "orders" && (
        <div className="space-y-4">
          {orders.length === 0 ? (
            <div className="rounded-md bg-white border border-[#EDE6D8] p-12 text-center">
              <p className="font-serif text-2xl text-[#102D25]">You haven&apos;t placed an order yet.</p>
              <Link
                href="/shop"
                className="mt-5 inline-flex items-center gap-2 rounded-sm bg-[#173F32] text-[#FAF8F1] px-6 py-3 text-xs font-bold uppercase tracking-wider"
              >
                <span>Shop Pure Mwea Rice</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ) : (
            orders.map((order) => (
              <div
                key={order.id}
                className="rounded-sm bg-white border border-[#C5A46D]/25 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-serif text-xl font-semibold text-[#102D25]">
                      {order.orderNumber}
                    </span>
                    <span
                      className={`rounded-sm px-3 py-0.5 text-xs font-bold ${
                        order.status === "Cancelled"
                          ? "bg-[#9E2A2B] text-white"
                          : order.status === "Paid" || order.status === "Delivered" || order.paymentStatus === "paid"
                          ? "bg-[#173F32] text-[#FAF8F1]"
                          : order.status === "Pending Payment"
                          ? "bg-[#EDE6D8] text-[#102D25]"
                          : "bg-[#173F32]/15 text-[#102D25]"
                      }`}
                    >
                      {order.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#242822]/70">
                    {order.items.map((i) => `${i.weightLabel} × ${i.quantity}`).join(" · ")} —{" "}
                    {order.town}, {order.county}
                  </p>
                  <p className="text-[11px] text-[#242822]/55" suppressHydrationWarning>
                    Placed on {formatEastAfricaTimestamp(order.createdAt)}
                  </p>
                </div>

                <div className="flex items-center gap-4">
                  <span className="font-serif text-2xl font-semibold text-[#102D25] tabular-nums">
                    {formatKES(order.totalKes)}
                  </span>
                  <Link
                    href={`/orders/${order.orderNumber}`}
                    className="min-h-10 inline-flex items-center gap-1.5 rounded-sm bg-[#173F32] hover:bg-[#102D25] text-[#FAF8F1] px-5 py-2 text-xs font-bold uppercase tracking-wider"
                  >
                    <span>Track Order</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Addresses Tab */}
      {tab === "addresses" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 space-y-4">
            {addresses.length === 0 ? (
              <div className="rounded-sm bg-white border border-[#EDE6D8] p-8 text-sm text-[#242822]/75">
                No saved delivery addresses yet. Add one on the right or during checkout.
              </div>
            ) : (
              addresses.map((addr) => (
                <div
                  key={addr.id}
                  className="rounded-sm bg-white border border-[#C5A46D]/25 p-5 flex items-start justify-between gap-4"
                >
                  <div>
                    <p className="font-semibold text-sm text-[#102D25]">{addr.label}</p>
                    <p className="text-sm text-[#242822]/85 mt-1">
                      {addr.estateArea}, {addr.town} — {addr.county} County
                    </p>
                    {addr.instructions && (
                      <p className="text-xs text-[#242822]/65 mt-1">{addr.instructions}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAddress(addr.id)}
                    aria-label={`Delete ${addr.label}`}
                    className="p-2 text-[#242822]/50 hover:text-[#9E2A2B] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleAddAddress}
            className="lg:col-span-5 rounded-md bg-white border border-[#C5A46D]/30 p-6 space-y-4"
          >
            <h2 className="font-serif text-2xl font-semibold text-[#102D25]">Add New Address</h2>
            <div>
              <label htmlFor="addr-label" className="block text-xs font-bold uppercase tracking-wider mb-1">
                Label (e.g. Home, Office)
              </label>
              <input
                id="addr-label"
                required
                value={addrLabel}
                onChange={(e) => setAddrLabel(e.target.value)}
                className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-3.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="addr-county" className="block text-xs font-bold uppercase tracking-wider mb-1">
                County
              </label>
              <select
                id="addr-county"
                value={addrCounty}
                onChange={(e) => setAddrCounty(e.target.value)}
                className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-3.5 text-sm"
              >
                {KENYAN_COUNTIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="addr-town" className="block text-xs font-bold uppercase tracking-wider mb-1">
                Town
              </label>
              <input
                id="addr-town"
                required
                value={addrTown}
                onChange={(e) => setAddrTown(e.target.value)}
                className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-3.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="addr-estate" className="block text-xs font-bold uppercase tracking-wider mb-1">
                Estate / Area
              </label>
              <input
                id="addr-estate"
                required
                value={addrEstate}
                onChange={(e) => setAddrEstate(e.target.value)}
                className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-3.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="addr-instr" className="block text-xs font-bold uppercase tracking-wider mb-1">
                Delivery Instructions
              </label>
              <input
                id="addr-instr"
                value={addrInstr}
                onChange={(e) => setAddrInstr(e.target.value)}
                className="w-full min-h-11 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-3.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={addingAddr}
              className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-sm bg-[#173F32] hover:bg-[#102D25] text-[#FAF8F1] text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Save Address</span>
            </button>
          </form>
        </div>
      )}

      {/* Account Settings Tab */}
      {tab === "settings" && (
        <form
          onSubmit={handleSaveProfile}
          className="max-w-xl rounded-md bg-white border border-[#C5A46D]/30 p-6 sm:p-8 space-y-5"
        >
          <h2 className="font-serif text-2xl font-semibold text-[#102D25]">Profile Settings</h2>
          <div>
            <label htmlFor="prof-name" className="block text-xs font-bold uppercase tracking-wider mb-1.5">
              Full Name
            </label>
            <input
              id="prof-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-12 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-4 text-sm"
            />
          </div>
          <div>
            <label htmlFor="prof-phone" className="block text-xs font-bold uppercase tracking-wider mb-1.5">
              Default Kenyan Mobile Number
            </label>
            <input
              id="prof-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0712 345 678"
              className="w-full min-h-12 rounded-sm border border-[#C5A46D]/40 bg-[#FAF8F1] px-4 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="min-h-11 rounded-sm bg-[#173F32] hover:bg-[#102D25] text-[#FAF8F1] px-7 py-2.5 text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            {savingProfile ? "Saving..." : "Save Profile"}
          </button>
        </form>
      )}
    </div>
  );
}
