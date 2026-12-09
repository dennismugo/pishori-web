<?php

namespace App\Services;

use App\Models\EmailLog;
use App\Models\Order;
use GuzzleHttp\Client as GuzzleClient;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Resend\Client as ResendClient;
use Resend\Laravel\Facades\Resend;
use Resend\Transporters\HttpTransporter;
use Resend\ValueObjects\ApiKey;
use Resend\ValueObjects\Transporter\BaseUri;
use Resend\ValueObjects\Transporter\Headers;
use Throwable;

class OrderEmailService
{
    public function sendOrderNotification(Order $order, string $subject, string $headline, string $bodyText): void
    {
        $lines = $this->formatOrderItems($order);
        $fullBody = $this->buildOrderEmailBody($order, $headline, $bodyText, $lines);

        $status = $this->deliverEmail(
            to: [$order->customer_email],
            subject: $subject,
            plainText: $fullBody,
            templateId: config('services.resend.order_template_id'),
            variables: [
                'CUSTOMER_NAME' => $order->customer_name,
                'ORDER_NUMBER' => $order->order_number,
                'HEADLINE' => $headline,
                'BODY_TEXT' => $bodyText,
                'ORDER_STATUS' => $order->status,
                'PAYMENT_STATUS' => strtoupper($order->payment_status),
                'TOTAL_KES' => 'KES ' . number_format($order->total_kes),
                'ITEMS_SUMMARY' => $lines,
                'DELIVERY_SUMMARY' => "{$order->county}, {$order->town} — {$order->estate_area}",
            ],
            idempotencyKey: 'order/' . $order->order_number . '/' . substr(sha1($subject . '|' . $order->status . '|' . $order->payment_status), 0, 16),
        );

        EmailLog::query()->create([
            'order_id' => $order->id,
            'recipient_email' => $order->customer_email,
            'subject' => $subject,
            'body_preview' => mb_substr($fullBody, 0, 600),
            'delivery_status' => $status,
        ]);
    }

    public function sendAdminOrderAlert(Order $order): void
    {
        $lines = $this->formatOrderItems($order);
        $subject = "New Order {$order->order_number} from {$order->customer_name} (KES " . number_format($order->total_kes) . ')';
        $headline = "New Order {$order->order_number}";
        $bodyText = "Customer: {$order->customer_name} ({$order->customer_email}, {$order->customer_phone}).";
        $fullBody = $this->buildOrderEmailBody($order, $headline, $bodyText, $lines);

        foreach ($this->getContactRecipients() as $recipient) {
            if (strtolower($recipient) === strtolower((string) $order->customer_email)) {
                continue;
            }

            $status = $this->deliverEmail(
                to: [$recipient],
                subject: $subject,
                plainText: $fullBody,
                templateId: config('services.resend.order_template_id'),
                variables: [
                    'CUSTOMER_NAME' => 'Store Admin',
                    'ORDER_NUMBER' => $order->order_number,
                    'HEADLINE' => $headline,
                    'BODY_TEXT' => $bodyText,
                    'ORDER_STATUS' => $order->status,
                    'PAYMENT_STATUS' => strtoupper($order->payment_status),
                    'TOTAL_KES' => 'KES ' . number_format($order->total_kes),
                    'ITEMS_SUMMARY' => $lines,
                    'DELIVERY_SUMMARY' => "{$order->county}, {$order->town} — {$order->estate_area}",
                ],
                replyTo: $order->customer_email,
                idempotencyKey: 'admin-order/' . $order->order_number . '/' . substr(sha1(strtolower($recipient)), 0, 12),
            );

            EmailLog::query()->create([
                'order_id' => $order->id,
                'recipient_email' => $recipient,
                'subject' => $subject,
                'body_preview' => mb_substr($fullBody, 0, 600),
                'delivery_status' => $status,
            ]);
        }
    }

    public function sendWhatsAppOrderReceipt(Order $order): void
    {
        $token = (string) config('services.whatsapp.access_token');
        $phoneNumberId = (string) config('services.whatsapp.phone_number_id');
        if ($token === '' || $phoneNumberId === '') {
            return;
        }

        $phone = preg_replace('/\\D+/', '', $order->customer_phone) ?? '';
        if (str_starts_with($phone, '0')) {
            $phone = '254' . substr($phone, 1);
        }

        $order->loadMissing('items');
        $items = $order->items->map(
            fn ($item) => "{$item->product_name} ({$item->weight_label}) x {$item->quantity}: KES " . number_format($item->line_total_kes)
        )->implode(', ');
        $receiptDetails = $items . "; Delivery: {$order->county}, {$order->town} — {$order->estate_area}";
        $version = (string) config('services.whatsapp.graph_version', 'v27.0');

        try {
            $response = Http::withToken($token)->timeout(15)->post(
                "https://graph.facebook.com/{$version}/{$phoneNumberId}/messages",
                [
                    'messaging_product' => 'whatsapp',
                    'to' => $phone,
                    'type' => 'template',
                    'template' => [
                        'name' => config('services.whatsapp.order_template', 'order_receipt'),
                        'language' => ['code' => config('services.whatsapp.template_language', 'en')],
                        'components' => [[
                            'type' => 'body',
                            'parameters' => [
                                ['type' => 'text', 'text' => $order->customer_name],
                                ['type' => 'text', 'text' => $order->order_number],
                                ['type' => 'text', 'text' => 'KES ' . number_format($order->total_kes)],
                                ['type' => 'text', 'text' => mb_substr($receiptDetails, 0, 900)],
                            ],
                        ]],
                    ],
                ]
            );

            if (! $response->successful()) {
                Log::warning('WhatsApp order receipt failed', [
                    'order_number' => $order->order_number,
                    'http_status' => $response->status(),
                ]);
            }
        } catch (Throwable $error) {
            Log::warning('WhatsApp order receipt request failed', [
                'order_number' => $order->order_number,
                'message' => $error->getMessage(),
            ]);
        }
    }

    public function sendContactInquiry(string $name, string $email, string $phone, string $messageBody): void
    {
        $recipients = $this->getContactRecipients();

        $subject = "Pishori Prestige Contact Inquiry from {$name}";
        $fullBody = implode("\n", [
            'New customer contact form submission on Pishori Prestige:',
            '',
            "Name: {$name}",
            "Email: {$email}",
            'Phone: ' . ($phone !== '' ? $phone : 'Not provided'),
            '',
            'Message:',
            $messageBody,
        ]);

        foreach ($recipients as $recipient) {
            $status = $this->deliverEmail(
                to: [$recipient],
                subject: $subject,
                plainText: $fullBody,
                templateId: config('services.resend.contact_template_id'),
                variables: [
                    'SENDER_NAME' => $name,
                    'SENDER_EMAIL' => $email,
                    'SENDER_PHONE' => $phone !== '' ? $phone : 'Not provided',
                    'MESSAGE_BODY' => $messageBody,
                ],
                replyTo: $email,
                idempotencyKey: 'contact/' . substr(sha1($recipient . '|' . $email . '|' . $messageBody . '|' . date('Y-m-d-H')), 0, 20),
            );

            EmailLog::query()->create([
                'order_id' => null,
                'recipient_email' => $recipient,
                'subject' => $subject,
                'body_preview' => mb_substr($fullBody, 0, 600),
                'delivery_status' => $status,
            ]);
        }
    }

    /**
     * @return list<string>
     */
    private function getContactRecipients(): array
    {
        $configured = env('CONTACT_RECIPIENTS', 'pmaina180@gmail.com,dennismugo40@gmail.com');
        $recipients = array_values(array_filter(array_map('trim', explode(',', (string) $configured))));

        return $recipients !== [] ? $recipients : ['pmaina180@gmail.com', 'dennismugo40@gmail.com'];
    }

    private function formatOrderItems(Order $order): string
    {
        $order->loadMissing('items');

        return $order->items->map(
            fn ($item) => "- {$item->product_name} ({$item->weight_label}) x {$item->quantity}: KES " . number_format($item->line_total_kes)
        )->implode("\n");
    }

    private function buildOrderEmailBody(Order $order, string $headline, string $bodyText, string $lines): string
    {
        return implode("\n", [
            $headline,
            '',
            $bodyText,
            '',
            "Order Number: {$order->order_number}",
            "Order Status: {$order->status}",
            'Payment Status: ' . strtoupper($order->payment_status),
            'Total: KES ' . number_format($order->total_kes),
            '',
            'Items:',
            $lines,
            '',
            "Delivery: {$order->county}, {$order->town} — {$order->estate_area}",
        ]);
    }

    /**
     * @param  list<string>  $to
     * @param  array<string, string|int|float>  $variables
     */
    private function deliverEmail(
        array $to,
        string $subject,
        string $plainText,
        mixed $templateId,
        array $variables,
        ?string $replyTo = null,
        ?string $idempotencyKey = null,
    ): string {
        $resendKey = (string) (config('resend.api_key') ?? config('services.resend.key') ?? '');
        $fromAddress = (string) config('mail.from.address', 'onboarding@resend.dev');
        $fromName = (string) config('mail.from.name', 'Pishori Prestige');
        $fromHeader = $fromName !== '' ? "{$fromName} <{$fromAddress}>" : $fromAddress;

        if ($resendKey !== '') {
            try {
                $params = [
                    'from' => $fromHeader,
                    'to' => $to,
                    'subject' => $subject,
                ];
                if ($replyTo !== null && $replyTo !== '') {
                    $params['reply_to'] = [$replyTo];
                }
                if (is_string($templateId) && $templateId !== '') {
                    $params['template'] = [
                        'id' => $templateId,
                        'variables' => $variables,
                    ];
                } else {
                    $params['text'] = $plainText;
                }

                $options = $idempotencyKey ? ['idempotency_key' => $idempotencyKey] : [];
                $caBundle = getenv('CURL_CA_BUNDLE') ?: getenv('SSL_CERT_FILE');
                if (is_string($caBundle) && $caBundle !== '' && is_file($caBundle)) {
                    $transporter = new HttpTransporter(
                        new GuzzleClient(['verify' => $caBundle]),
                        BaseUri::from(getenv('RESEND_BASE_URL') ?: 'api.resend.com'),
                        Headers::withAuthorization(ApiKey::from($resendKey)),
                    );
                    $sent = (new ResendClient($transporter))->emails->send($params, $options);
                } else {
                    $sent = Resend::emails()->send($params, $options);
                }
                Log::info('Resend email dispatched', ['email_id' => $sent->id ?? null, 'subject' => $subject]);

                return 'sent';
            } catch (Throwable $error) {
                Log::warning('Resend email send failed', ['subject' => $subject, 'message' => $error->getMessage()]);

                return 'failed_resend';
            }
        }

        if (config('mail.default') && config('mail.mailers.smtp.host')) {
            try {
                Mail::raw($plainText, function ($message) use ($to, $replyTo, $subject) {
                    $message->to($to)->subject($subject);
                    if ($replyTo !== null && $replyTo !== '') {
                        $message->replyTo($replyTo);
                    }
                });

                return 'sent';
            } catch (Throwable) {
                return 'failed_smtp';
            }
        }

        return 'logged_no_mailer';
    }
}
