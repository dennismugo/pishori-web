import { NextResponse } from "next/server";
import { AuthError, requireAdmin } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { proxyToLaravelIfConfigured } from "@/lib/api/laravel-bridge";

function buildTrend(current: number, previous: number) {
  const delta = current - previous;
  const percent =
    previous === 0
      ? current > 0
        ? 100
        : 0
      : Math.round(((current - previous) / previous) * 1000) / 10;
  return {
    current,
    previous,
    delta,
    percent: Math.abs(percent),
    direction: delta > 0 ? ("up" as const) : delta < 0 ? ("down" as const) : ("flat" as const),
  };
}

export async function GET(req: Request) {
  const proxied = await proxyToLaravelIfConfigured(req, "/api/v1/admin/overview");
  if (proxied) return proxied;
  try {
    await requireAdmin();
    const db = getDb();

    const revenueRow = db
      .prepare("SELECT COALESCE(SUM(total_kes), 0) as total FROM orders WHERE payment_status = 'paid' AND status != 'Cancelled'")
      .get() as { total: number };

    const totalOrdersRow = db.prepare("SELECT COUNT(*) as c FROM orders").get() as { c: number };
    const pendingOrdersRow = db
      .prepare("SELECT COUNT(*) as c FROM orders WHERE status IN ('Pending Payment', 'Paid', 'Processing', 'Ready for Dispatch', 'Out for Delivery')")
      .get() as { c: number };
    const completedOrdersRow = db
      .prepare("SELECT COUNT(*) as c FROM orders WHERE status = 'Delivered'")
      .get() as { c: number };
    const cancelledOrdersRow = db
      .prepare("SELECT COUNT(*) as c FROM orders WHERE status = 'Cancelled'")
      .get() as { c: number };
    const customersRow = db
      .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'customer'")
      .get() as { c: number };
    const unitsSoldRow = db
      .prepare(
        `SELECT COALESCE(SUM(oi.quantity), 0) as total
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE o.payment_status = 'paid' AND o.status != 'Cancelled'`
      )
      .get() as { total: number };

    const recentEmails = db
      .prepare("SELECT * FROM email_logs ORDER BY id DESC LIMIT 25")
      .all();

    const contactInquiries = db
      .prepare(
        "SELECT id, name, email, phone, message, created_at FROM contact_inquiries ORDER BY id DESC LIMIT 50"
      )
      .all();

    // Monthly series from actual orders (Jan-Dec of current year)
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const monthlyRows = db
      .prepare(
        `SELECT strftime('%m', created_at) as m,
                COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_kes ELSE 0 END), 0) as paidKes,
                COALESCE(SUM(CASE WHEN payment_status != 'paid' AND status != 'Cancelled' THEN total_kes ELSE 0 END), 0) as pendingKes
         FROM orders
         WHERE strftime('%Y', created_at) = strftime('%Y', 'now')
         GROUP BY m`
      )
      .all() as unknown as { m: string; paidKes: number; pendingKes: number }[];

    const monthMap = new Map(monthlyRows.map((r) => [Number(r.m), r]));
    const monthlySeries = months.map((label, idx) => {
      const row = monthMap.get(idx + 1);
      return {
        month: label,
        paidKes: row?.paidKes ?? 0,
        pendingKes: row?.pendingKes ?? 0,
      };
    });

    const now = new Date();
    const currentMonthKey = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      .toISOString()
      .slice(0, 7);
    const previousMonthKey = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
      .toISOString()
      .slice(0, 7);

    const revenueByMonth = (monthKey: string) =>
      (
        db
          .prepare(
            "SELECT COALESCE(SUM(total_kes), 0) as total FROM orders WHERE payment_status = 'paid' AND status != 'Cancelled' AND strftime('%Y-%m', created_at) = ?"
          )
          .get(monthKey) as { total: number }
      ).total;

    const ordersByMonth = (monthKey: string) =>
      (
        db
          .prepare("SELECT COUNT(*) as c FROM orders WHERE strftime('%Y-%m', created_at) = ?")
          .get(monthKey) as { c: number }
      ).c;

    const customersByMonth = (monthKey: string) =>
      (
        db
          .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'customer' AND strftime('%Y-%m', created_at) = ?")
          .get(monthKey) as { c: number }
      ).c;

    const unitsByMonth = (monthKey: string) =>
      (
        db
          .prepare(
            `SELECT COALESCE(SUM(oi.quantity), 0) as total
             FROM order_items oi JOIN orders o ON o.id = oi.order_id
             WHERE o.payment_status = 'paid' AND o.status != 'Cancelled' AND strftime('%Y-%m', o.created_at) = ?`
          )
          .get(monthKey) as { total: number }
      ).total;

    const trends = {
      revenue: buildTrend(revenueByMonth(currentMonthKey), revenueByMonth(previousMonthKey)),
      orders: buildTrend(ordersByMonth(currentMonthKey), ordersByMonth(previousMonthKey)),
      customers: buildTrend(customersByMonth(currentMonthKey), customersByMonth(previousMonthKey)),
      unitsSold: buildTrend(unitsByMonth(currentMonthKey), unitsByMonth(previousMonthKey)),
    };

    const startOfCurrentMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const chartRanges = {
      "12m": Array.from({ length: 12 }, (_, index) => {
        const point = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + index, 1));
        return {
          key: point.toISOString().slice(0, 7),
          from: `${point.toISOString().slice(0, 7)}-01 00:00:00`,
          label: new Intl.DateTimeFormat("en-KE", { month: "short", timeZone: "UTC" }).format(point),
          format: "%Y-%m",
        };
      }),
      "30d": Array.from({ length: 30 }, (_, index) => {
        const point = new Date(startOfCurrentMonth + (now.getUTCDate() - 1 - 29 + index) * 86_400_000);
        return {
          key: point.toISOString().slice(0, 10),
          from: `${point.toISOString().slice(0, 10)} 00:00:00`,
          label: new Intl.DateTimeFormat("en-KE", { day: "numeric", month: "short", timeZone: "UTC" }).format(point),
          format: "%Y-%m-%d",
        };
      }),
      "7d": Array.from({ length: 7 }, (_, index) => {
        const point = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6 + index));
        return {
          key: point.toISOString().slice(0, 10),
          from: `${point.toISOString().slice(0, 10)} 00:00:00`,
          label: new Intl.DateTimeFormat("en-KE", { weekday: "short", timeZone: "UTC" }).format(point),
          format: "%Y-%m-%d",
        };
      }),
      "24h": Array.from({ length: 24 }, (_, index) => {
        const point = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours() - 23 + index));
        return {
          key: point.toISOString().slice(0, 13).replace("T", " "),
          from: `${point.toISOString().slice(0, 13).replace("T", " ")}:00:00`,
          label: new Intl.DateTimeFormat("en-KE", { hour: "numeric", timeZone: "UTC" }).format(point),
          format: "%Y-%m-%d %H",
        };
      }),
    };

    const salesSeries = Object.fromEntries(
      Object.entries(chartRanges).map(([range, buckets]) => {
        const from = buckets[0]?.from ?? "1970-01-01 00:00:00";
        const format = buckets[0]?.format ?? "%Y-%m-%d";
        const salesRows = db
          .prepare(
            `SELECT strftime('${format}', o.created_at) as period,
                    COALESCE(SUM(CASE WHEN o.payment_status = 'paid' THEN oi.quantity ELSE 0 END), 0) as sales
             FROM orders o
             LEFT JOIN order_items oi ON oi.order_id = o.id
             WHERE o.created_at >= ? AND o.status != 'Cancelled'
             GROUP BY period`
          )
          .all(from) as unknown as { period: string; sales: number }[];
        const revenueRows = db
          .prepare(
            `SELECT strftime('${format}', created_at) as period,
                    COALESCE(SUM(total_kes), 0) as revenueKes
             FROM orders
             WHERE created_at >= ? AND status != 'Cancelled' AND payment_status = 'paid'
             GROUP BY period`
          )
          .all(from) as unknown as { period: string; revenueKes: number }[];
        const salesByPeriod = new Map(salesRows.map((row) => [row.period, row.sales]));
        const revenueByPeriod = new Map(revenueRows.map((row) => [row.period, row.revenueKes]));
        return [range, buckets.map((bucket) => {
          return {
            label: bucket.label,
            sales: Number(salesByPeriod.get(bucket.key) ?? 0),
            revenueKes: Number(revenueByPeriod.get(bucket.key) ?? 0),
          };
        })];
      })
    );

    // Top selling variations from actual orders, falling back to active catalog items when 0 orders
    const topFromOrders = db
      .prepare(
        `SELECT oi.variation_id as id, oi.product_name as productName, oi.weight_label as weightLabel,
                oi.sku, oi.image_url as imageUrl,
                SUM(oi.quantity) as totalSold, SUM(oi.line_total_kes) as totalRevenueKes
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         LEFT JOIN product_variations v ON v.id = oi.variation_id
         WHERE o.payment_status = 'paid' AND o.status != 'Cancelled'
         GROUP BY oi.variation_id, oi.product_name, oi.weight_label, oi.sku, oi.image_url
         ORDER BY totalSold DESC
         LIMIT 5`
      )
      .all();

    const catalogFallback = db
      .prepare(
        `SELECT v.id, p.name as productName, v.weight_label as weightLabel, v.sku,
                v.image_url as imageUrl, 0 as totalSold, 0 as totalRevenueKes
         FROM product_variations v
         JOIN products p ON p.id = v.product_id
         ORDER BY v.sort_order ASC, v.id ASC
         LIMIT 5`
      )
      .all();

    const countyBreakdown = db
      .prepare(
        `SELECT county, COUNT(*) as orderCount, COALESCE(SUM(total_kes), 0) as totalKes
         FROM orders
         WHERE status != 'Cancelled'
         GROUP BY county
         ORDER BY orderCount DESC
         LIMIT 4`
      )
      .all();

    return NextResponse.json({
      metrics: {
        totalRevenueKes: revenueRow.total,
        totalOrders: totalOrdersRow.c,
        pendingOrders: pendingOrdersRow.c,
        completedOrders: completedOrdersRow.c,
        cancelledOrders: cancelledOrdersRow.c,
        totalCustomers: customersRow.c,
        totalUnitsSold: unitsSoldRow.total,
        trends,
      },
      recentEmails,
      contactInquiries,
      monthlySeries,
      salesSeries,
      topProducts: topFromOrders.length > 0 ? topFromOrders : catalogFallback,
      countyBreakdown,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load admin overview" }, { status: 500 });
  }
}
