import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { AuthError, requireUser } from "@/lib/auth/session";
import {
  calculateDeliveryFee,
  getDb,
  getOrderByNumber,
  getOrdersByUserId,
  getStoreSettings,
} from "@/lib/db";
import { sendAdminOrderAlertEmail, sendOrderEmail, sendOrderWhatsAppReceipt } from "@/lib/email/mailer";
import { checkoutOrderSchema, normalizeKenyanPhone } from "@/lib/validation";

import { proxyToLaravelIfConfigured } from "@/lib/api/laravel-bridge";

export async function GET(req: Request) {
  const proxied = await proxyToLaravelIfConfigured(req, "/api/v1/orders");
  if (proxied) return proxied;
  try {
    const user = await requireUser();
    const orders = getOrdersByUserId(user.id);
    return NextResponse.json({ orders });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to fetch orders" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const proxied = await proxyToLaravelIfConfigured(req, "/api/v1/orders");
  if (proxied) return proxied;
  try {
    // Strictly forbid guest checkout
    const user = await requireUser();

    const body = await req.json();
    const parsed = checkoutOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid checkout information" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const db = getDb();
    const settings = getStoreSettings();

    // Consolidate duplicate variationIds from client payload
    const quantityByVariation = new Map<number, number>();
    for (const item of data.items) {
      quantityByVariation.set(
        item.variationId,
        (quantityByVariation.get(item.variationId) ?? 0) + item.quantity
      );
    }

    const variationStmt = db.prepare(`
      SELECT
        v.id as variation_id,
        v.product_id,
        v.weight_label,
        v.sku,
        v.price_kes,
        v.image_url,
        p.name as product_name,
        p.is_active as product_active
      FROM product_variations v
      JOIN products p ON p.id = v.product_id
      WHERE v.id = ?
    `);

    const resolvedItems: {
      productId: number;
      variationId: number;
      productName: string;
      weightLabel: string;
      sku: string;
      unitPriceKes: number;
      quantity: number;
      lineTotalKes: number;
      imageUrl: string;
    }[] = [];

    let subtotalKes = 0;

    for (const [variationId, quantity] of quantityByVariation.entries()) {
      const row = variationStmt.get(variationId) as
        | {
            variation_id: number;
            product_id: number;
            weight_label: string;
            sku: string;
            price_kes: number;
            image_url: string;
            product_name: string;
            product_active: number;
          }
        | undefined;

      if (!row || !row.product_active) {
        return NextResponse.json(
          { error: "One or more selected rice packs are currently unavailable." },
          { status: 400 }
        );
      }


      const lineTotalKes = row.price_kes * quantity;
      subtotalKes += lineTotalKes;
      resolvedItems.push({
        productId: row.product_id,
        variationId: row.variation_id,
        productName: row.product_name,
        weightLabel: row.weight_label,
        sku: row.sku,
        unitPriceKes: row.price_kes,
        quantity,
        lineTotalKes,
        imageUrl: row.image_url,
      });
    }

    const deliveryFeeKes = calculateDeliveryFee(subtotalKes, data.deliveryMethod, data.county, settings);
    const totalKes = subtotalKes + deliveryFeeKes;
    const normalizedPhone = normalizeKenyanPhone(data.customerPhone);

    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const randomSuffix = crypto.randomBytes(2).toString("hex").toUpperCase();
    const orderNumber = `PP-${datePart}-${randomSuffix}`;

    db.exec("BEGIN IMMEDIATE");
    try {
      const orderRes = db
        .prepare(
          `INSERT INTO orders (
            order_number, user_id, customer_name, customer_email, customer_phone,
            county, town, estate_area, delivery_instructions, delivery_method,
            subtotal_kes, delivery_fee_kes, total_kes, status, payment_provider, payment_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Payment', ?, 'unpaid')`
        )
        .run(
          orderNumber,
          user.id,
          data.customerName,
          user.email,
          normalizedPhone,
          data.county,
          data.town,
          data.estateArea,
          data.deliveryInstructions || null,
          data.deliveryMethod,
          subtotalKes,
          deliveryFeeKes,
          totalKes,
          (data.paymentProvider === "card" ? "card" : "pilot")
        );

      const orderId = Number(orderRes.lastInsertRowid);
      const itemInsert = db.prepare(`
        INSERT INTO order_items (
          order_id, product_id, variation_id, product_name, weight_label,
          sku, unit_price_kes, quantity, line_total_kes, image_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const item of resolvedItems) {
        itemInsert.run(
          orderId,
          item.productId,
          item.variationId,
          item.productName,
          item.weightLabel,
          item.sku,
          item.unitPriceKes,
          item.quantity,
          item.lineTotalKes,
          item.imageUrl
        );
      }

      db.prepare("UPDATE users SET phone = COALESCE(phone, ?), updated_at = datetime('now') WHERE id = ?").run(
        normalizedPhone,
        user.id
      );

      if (data.saveAddress) {
        db.prepare(
          `INSERT INTO saved_addresses (user_id, label, county, town, estate_area, instructions, is_default)
           VALUES (?, ?, ?, ?, ?, ?, 0)`
        ).run(
          user.id,
          data.addressLabel || "Saved Address",
          data.county,
          data.town,
          data.estateArea,
          data.deliveryInstructions || null
        );
      }

      db.exec("COMMIT");
    } catch (txErr) {
      db.exec("ROLLBACK");
      throw txErr;
    }

    const order = getOrderByNumber(orderNumber)!;
    await sendOrderEmail({
      order,
      subject: `Pishori Prestige — Order ${order.orderNumber} Created (Pending Payment)`,
      headline: `Thank you, ${order.customerName}. Your order ${order.orderNumber} is awaiting payment confirmation.`,
      bodyText: "Complete payment via your selected payment method to trigger dispatch preparation.",
    });
    await sendAdminOrderAlertEmail(order);
    await sendOrderWhatsAppReceipt(order);

    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create order" },
      { status: 500 }
    );
  }
}
