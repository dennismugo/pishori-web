"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { CheckCircle2, Clock, Package, RefreshCw, Truck } from "lucide-react";
import { ORDER_STATUS_STEPS, formatEastAfricaTimestamp, formatKES } from "@/lib/constants";
import type { Order } from "@/lib/db/types";

export function OrderDetailClient({ initialOrder }: { initialOrder: Order }) {
  const [order, setOrder] = useState<Order>(initialOrder);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refreshStatus = useCallback(async (showSpinner = false) => {
    if (showSpinner) setIsRefreshing(true);
    try {
      const res = await fetch(`/api/orders/${order.orderNumber}`, { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { order?: Order };
        if (data.order) {
          setOrder(data.order);
        }
      }
    } catch {
      // Ignore transient refresh error
    } finally {
      if (showSpinner) setIsRefreshing(false);
    }
  }, [order.orderNumber]);

  useEffect(() => {
    const syncIfVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshStatus(false);
      }
    };

    const intervalId = window.setInterval(syncIfVisible, 5000);
    window.addEventListener("focus", syncIfVisible);
    document.addEventListener("visibilitychange", syncIfVisible);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", syncIfVisible);
      document.removeEventListener("visibilitychange", syncIfVisible);
    };
  }, [refreshStatus]);

  const currentStepIdx = ORDER_STATUS_STEPS.indexOf(order.status);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-8">
      {/* Header Banner */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-md bg-white border border-[#C5A46D]/35 p-6 sm:p-10 shadow-xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-sm bg-[#173F32] text-[#C5A46D] flex items-center justify-center shrink-0">
              {order.paymentStatus === "paid" ? (
                <CheckCircle2 className="w-6 h-6" />
              ) : (
                <Clock className="w-6 h-6" />
              )}
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-[#C5A46D] font-bold">
                Order Confirmation &amp; Tracking
              </p>
              <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#102D25]">
                Order {order.orderNumber}
              </h1>
              <p className="mt-1 text-sm text-[#242822]/75" suppressHydrationWarning>
                Placed on {formatEastAfricaTimestamp(order.createdAt)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`rounded-sm px-4 py-1.5 text-xs font-bold ${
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
            <button
              type="button"
              onClick={() => void refreshStatus(true)}
              aria-label="Refresh order status"
              className="min-h-9 inline-flex items-center gap-1.5 rounded-sm border border-[#173F32]/25 px-3.5 py-1.5 text-xs font-semibold text-[#102D25] hover:bg-[#EDE6D8] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
              <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
            </button>
          </div>
        </div>

        {/* Order Status Timeline */}
        <div className="mt-8 pt-6 border-t border-[#EDE6D8]">
          <h2 className="text-xs uppercase tracking-[0.18em] font-bold text-[#102D25] mb-4">
            Order Fulfillment Progress — {order.status}
          </h2>
          {order.status === "Cancelled" ? (
            <div className="rounded-sm bg-[#9E2A2B]/10 border border-[#9E2A2B]/30 px-4 py-3 text-sm text-[#7F1D1D] font-medium">
              This order has been cancelled.
            </div>
          ) : (
            <ol className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
              {ORDER_STATUS_STEPS.map((st, idx) => {
                const reached = currentStepIdx >= idx;
                return (
                  <li
                    key={st}
                    className={`rounded-sm border px-3 py-2.5 text-xs font-semibold transition-colors ${
                      reached
                        ? "bg-[#173F32] text-[#FAF8F1] border-[#173F32]"
                        : "bg-[#FAF8F1] text-[#242822]/50 border-[#EDE6D8]"
                    }`}
                  >
                    {st}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </motion.div>

      {/* Payment Confirmed Notice */}
      {order.paymentStatus === "paid" && order.status !== "Cancelled" && (
        <div className="rounded-md bg-[#173F32]/10 border border-[#173F32]/30 p-6 sm:p-8 flex items-start gap-4">
          <CheckCircle2 className="w-6 h-6 text-[#173F32] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="font-serif text-xl font-semibold text-[#102D25]">
              Payment Confirmed
            </h2>
            <p className="text-sm text-[#242822]/80">
              Thank you — payment for order{" "}
              <span className="font-semibold text-[#102D25]">{order.orderNumber}</span> has been
              verified. Your Mwea Pishori Rice harvest order is confirmed ({order.status}).
            </p>
          </div>
        </div>
      )}

      {/* Pilot Order Notice */}
      {order.paymentStatus !== "paid" && order.status !== "Cancelled" && (
        <div className="rounded-md bg-[#EDE6D8]/70 border border-[#C5A46D]/45 p-6 sm:p-8">
          <div className="space-y-1.5">
            <p className="text-[#173F32] font-bold text-xs uppercase tracking-wider">
              Pilot Phase Order Recorded
            </p>
            <h2 className="font-serif text-2xl font-semibold text-[#102D25]">
              Order Received — Dispatch &amp; Settlement Coordinated Directly
            </h2>
            <p className="text-sm text-[#242822]/80">
              Online M-Pesa STK Push payments are paused during pilot testing. Our dispatch team
              will confirm delivery timing and settlement with you directly on{" "}
              <span className="font-semibold text-[#102D25]">{order.customerPhone}</span>.
            </p>
          </div>
        </div>
      )}

      {/* Order Details & Delivery */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 rounded-md bg-white border border-[#C5A46D]/25 p-6 sm:p-8 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#EDE6D8]">
            <Package className="w-5 h-5 text-[#173F32]" />
            <h2 className="font-serif text-2xl font-semibold text-[#102D25]">Purchased Items</h2>
          </div>

          <div className="divide-y divide-[#EDE6D8]">
            {order.items.map((item) => (
              <div key={item.id} className="py-3.5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <img
                    src={item.imageUrl}
                    alt={item.productName}
                    className="w-14 h-14 rounded-sm object-cover"
                  />
                  <div>
                    <p className="font-semibold text-sm text-[#102D25]">
                      {item.productName} — {item.weightLabel}
                    </p>
                    <p className="text-xs text-[#242822]/65 font-mono">
                      SKU: {item.sku} · Qty {item.quantity} × {formatKES(item.unitPriceKes)}
                    </p>
                  </div>
                </div>
                <span className="font-semibold text-sm text-[#102D25] tabular-nums">
                  {formatKES(item.lineTotalKes)}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-[#EDE6D8] space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-[#242822]/75">Subtotal</span>
              <span className="font-semibold tabular-nums">{formatKES(order.subtotalKes)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#242822]/75">Delivery Fee</span>
              <span className="font-semibold tabular-nums">{formatKES(order.deliveryFeeKes)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-[#EDE6D8] text-base font-bold text-[#102D25]">
              <span>Total Amount</span>
              <span className="font-serif text-2xl tabular-nums">{formatKES(order.totalKes)}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-md bg-white border border-[#C5A46D]/25 p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-2 pb-3 border-b border-[#EDE6D8]">
            <Truck className="w-5 h-5 text-[#173F32]" />
            <h2 className="font-serif text-2xl font-semibold text-[#102D25]">Delivery Details</h2>
          </div>

          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs uppercase tracking-wider text-[#242822]/60 font-semibold">Recipient</dt>
              <dd className="font-semibold text-[#102D25]">{order.customerName}</dd>
              <dd className="text-[#242822]/80">{order.customerPhone}</dd>
              <dd className="text-[#242822]/80">{order.customerEmail}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-[#242822]/60 font-semibold">Destination</dt>
              <dd className="text-[#102D25] font-medium">
                {order.estateArea}, {order.town}
              </dd>
              <dd className="text-[#242822]/80">{order.county} County</dd>
              {order.deliveryInstructions && (
                <dd className="text-xs text-[#242822]/65 mt-1">{order.deliveryInstructions}</dd>
              )}
            </div>
          </dl>

          <div className="pt-4 border-t border-[#EDE6D8] flex flex-wrap gap-3">
            <Link
              href="/account"
              className="flex-1 min-h-11 inline-flex items-center justify-center rounded-sm bg-[#173F32] hover:bg-[#102D25] text-[#FAF8F1] text-xs font-bold uppercase tracking-wider px-5 py-2.5"
            >
              Track in My Account
            </Link>
            <Link
              href="/shop"
              className="min-h-11 inline-flex items-center justify-center rounded-sm border border-[#173F32]/30 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#102D25]"
            >
              Shop More
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
