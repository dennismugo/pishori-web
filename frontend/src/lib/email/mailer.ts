import nodemailer from "nodemailer";
import { Resend } from "resend";
import { getDb } from "@/lib/db";
import type { Order } from "@/lib/db/types";
import { formatKES } from "@/lib/constants";

export const DEFAULT_CONTACT_RECIPIENTS = [
  "pmaina180@gmail.com",
  "dennismugo40@gmail.com",
] as const;

export function getContactRecipients(): string[] {
  const configured = process.env.CONTACT_RECIPIENTS?.trim();
  if (!configured) return [...DEFAULT_CONTACT_RECIPIENTS];
  const parsed = configured
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : [...DEFAULT_CONTACT_RECIPIENTS];
}

async function deliverEmail(params: {
  to: string[];
  replyTo?: string;
  subject: string;
  text: string;
  templateId?: string;
  variables?: Record<string, string | number>;
  idempotencyKey?: string;
}): Promise<string> {
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail =
    process.env.EMAIL_FROM?.trim() ||
    (smtpUser ? `Pishori Prestige <${smtpUser}>` : "Pishori Prestige <onboarding@resend.dev>");

  if (resendKey) {
    const resend = new Resend(resendKey);
    const basePayload = {
      from: fromEmail,
      to: params.to,
      subject: params.subject,
      ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    };
    const sendPromise =
      params.templateId && params.variables
        ? resend.emails.send(
            {
              ...basePayload,
              template: {
                id: params.templateId,
                variables: params.variables,
              },
            } as Parameters<typeof resend.emails.send>[0],
            params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : undefined
          )
        : resend.emails.send(
            {
              ...basePayload,
              text: params.text,
            },
            params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : undefined
          );

    const { data, error } = await sendPromise;
    if (error) {
      console.error("Resend email error:", error);
      return `failed_resend_${error.name || "error"}`;
    }
    if (data?.id) {
      console.info("Resend email dispatched:", data.id);
    }
    return "sent";
  }

  if (smtpUser && smtpPass) {
    try {
      const port = Number(process.env.SMTP_PORT || 465);
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST?.trim() || "smtp.gmail.com",
        port,
        secure: port === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });
      await transporter.sendMail({
        from: fromEmail,
        to: params.to.join(", "),
        replyTo: params.replyTo,
        subject: params.subject,
        text: params.text,
      });
      return "sent";
    } catch {
      return "failed_smtp";
    }
  }

  return "logged_no_provider";
}

function formatOrderItems(order: Order): string {
  return order.items
    .map((item) => `- ${item.productName} (${item.weightLabel}) x ${item.quantity}: ${formatKES(item.lineTotalKes)}`)
    .join("\n");
}

function buildOrderText(order: Order, headline: string, bodyText: string, itemSummary: string): string {
  return [
    headline,
    "",
    bodyText,
    "",
    `Order Number: ${order.orderNumber}`,
    `Order Status: ${order.status}`,
    `Payment Status: ${order.paymentStatus.toUpperCase()}`,
    `Total: ${formatKES(order.totalKes)}`,
    "",
    "Items:",
    itemSummary,
    "",
    `Delivery: ${order.county}, ${order.town} — ${order.estateArea}`,
  ].join("\n");
}

export async function sendOrderEmail(params: {
  order: Order;
  subject: string;
  headline: string;
  bodyText: string;
}): Promise<void> {
  const db = getDb();
  const itemSummary = formatOrderItems(params.order);
  const fullText = buildOrderText(params.order, params.headline, params.bodyText, itemSummary);

  const deliveryStatus = await deliverEmail({
    to: [params.order.customerEmail],
    subject: params.subject,
    text: fullText,
    templateId: process.env.RESEND_ORDER_TEMPLATE_ID?.trim() || undefined,
    variables: {
      CUSTOMER_NAME: params.order.customerName,
      ORDER_NUMBER: params.order.orderNumber,
      HEADLINE: params.headline,
      BODY_TEXT: params.bodyText,
      ORDER_STATUS: params.order.status,
      PAYMENT_STATUS: params.order.paymentStatus.toUpperCase(),
      TOTAL_KES: formatKES(params.order.totalKes),
      ITEMS_SUMMARY: itemSummary,
      DELIVERY_SUMMARY: `${params.order.county}, ${params.order.town} — ${params.order.estateArea}`,
    },
    idempotencyKey: `order/${params.order.orderNumber}/${params.order.status}-${params.order.paymentStatus}`,
  });

  db.prepare(
    `INSERT INTO email_logs (order_id, recipient_email, subject, body_preview, delivery_status)
     VALUES (?, ?, ?, ?, ?)`
  ).run(params.order.id, params.order.customerEmail, params.subject, fullText.slice(0, 600), deliveryStatus);
}

export async function sendAdminOrderAlertEmail(order: Order): Promise<void> {
  const db = getDb();
  const itemSummary = formatOrderItems(order);
  const subject = `New Order ${order.orderNumber} from ${order.customerName} (${formatKES(order.totalKes)})`;
  const headline = `New Order ${order.orderNumber}`;
  const bodyText = `Customer: ${order.customerName} (${order.customerEmail}, ${order.customerPhone}).`;
  const fullText = buildOrderText(order, headline, bodyText, itemSummary);

  for (const recipient of getContactRecipients()) {
    if (recipient.toLowerCase() === order.customerEmail.toLowerCase()) continue;

    const deliveryStatus = await deliverEmail({
      to: [recipient],
      replyTo: order.customerEmail,
      subject,
      text: fullText,
      templateId: process.env.RESEND_ORDER_TEMPLATE_ID?.trim() || undefined,
      variables: {
        CUSTOMER_NAME: "Store Admin",
        ORDER_NUMBER: order.orderNumber,
        HEADLINE: headline,
        BODY_TEXT: bodyText,
        ORDER_STATUS: order.status,
        PAYMENT_STATUS: order.paymentStatus.toUpperCase(),
        TOTAL_KES: formatKES(order.totalKes),
        ITEMS_SUMMARY: itemSummary,
        DELIVERY_SUMMARY: `${order.county}, ${order.town} — ${order.estateArea}`,
      },
      idempotencyKey: `admin-order/${order.orderNumber}/${recipient.toLowerCase()}`,
    });

    db.prepare(
      `INSERT INTO email_logs (order_id, recipient_email, subject, body_preview, delivery_status)
       VALUES (?, ?, ?, ?, ?)`
    ).run(order.id, recipient, subject, fullText.slice(0, 600), deliveryStatus);
  }
}

export async function sendOrderWhatsAppReceipt(order: Order): Promise<void> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId) return;

  const phone = order.customerPhone.replace(/\D/g, '').replace(/^0/, '254');
  const itemSummary = order.items
    .map((item) => `${item.productName} (${item.weightLabel}) x ${item.quantity}: ${formatKES(item.lineTotalKes)}`)
    .join(', ')
    .concat(`; Delivery: ${order.county}, ${order.town} — ${order.estateArea}`)
    .slice(0, 900);

  try {
    const version = process.env.WHATSAPP_GRAPH_VERSION?.trim() || 'v27.0';
    const response = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone,
        type: 'template',
        template: {
          name: process.env.WHATSAPP_ORDER_TEMPLATE?.trim() || 'order_receipt',
          language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || 'en' },
          components: [{
            type: 'body',
            parameters: [
              { type: 'text', text: order.customerName },
              { type: 'text', text: order.orderNumber },
              { type: 'text', text: formatKES(order.totalKes) },
              { type: 'text', text: itemSummary || 'Order items' },
            ],
          }],
        },
      }),
    });
    if (!response.ok) console.error(`WhatsApp order receipt failed with HTTP ${response.status}`);
  } catch (error) {
    console.error('WhatsApp order receipt request failed', error);
  }
}

export async function sendContactInquiryEmail(params: {
  name: string;
  email: string;
  phone: string;
  message: string;
}): Promise<string> {
  const db = getDb();
  const recipients = getContactRecipients();
  const subject = `Pishori Prestige Contact Inquiry from ${params.name}`;
  const fullText = [
    "New customer contact form submission on Pishori Prestige:",
    "",
    `Name: ${params.name}`,
    `Email: ${params.email}`,
    `Phone: ${params.phone || "Not provided"}`,
    "",
    "Message:",
    params.message,
  ].join("\n");

  let lastStatus = "logged_no_provider";
  for (const recipient of recipients) {
    const deliveryStatus = await deliverEmail({
      to: [recipient],
      replyTo: params.email,
      subject,
      text: fullText,
      templateId: process.env.RESEND_CONTACT_TEMPLATE_ID?.trim() || undefined,
      variables: {
        SENDER_NAME: params.name,
        SENDER_EMAIL: params.email,
        SENDER_PHONE: params.phone || "Not provided",
        MESSAGE_BODY: params.message,
      },
    });

    db.prepare(
      `INSERT INTO email_logs (order_id, recipient_email, subject, body_preview, delivery_status)
       VALUES (NULL, ?, ?, ?, ?)`
    ).run(recipient, subject, fullText.slice(0, 600), deliveryStatus);

    if (deliveryStatus === "sent" || lastStatus === "logged_no_provider") {
      lastStatus = deliveryStatus;
    }
  }

  return lastStatus;
}
