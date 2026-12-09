<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\ProductVariation;
use App\Models\SavedAddress;
use App\Models\StoreSetting;
use App\Services\OrderEmailService;
use App\Services\OrderPricingService;
use App\Support\DtoMapper;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class OrderController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $orders = $request->user()
            ->orders()
            ->with(['items', 'payments'])
            ->get()
            ->map(fn (Order $o) => DtoMapper::order($o));

        return response()->json(['orders' => $orders]);
    }

    public function show(Request $request, string $orderNumber): JsonResponse
    {
        $order = Order::query()
            ->where('order_number', $orderNumber)
            ->with(['items', 'payments'])
            ->first();

        if (! $order) {
            return response()->json(['error' => 'Order not found'], 404);
        }

        $user = $request->user();
        if ($order->user_id !== $user->id && ! $user->isAdmin()) {
            return response()->json(['error' => 'Forbidden'], 403);
        }

        return response()->json(['order' => DtoMapper::order($order)]);
    }

    public function store(
        Request $request,
        OrderPricingService $pricing,
        OrderEmailService $emailer
    ): JsonResponse {
        $user = $request->user();

        $validated = $request->validate([
            'customerName' => ['required', 'string', 'min:2', 'max:160'],
            'customerPhone' => ['required', 'string', 'regex:/^(?:\+?254|0)(?:7\d{8}|1\d{8})$/'],
            'county' => ['required', 'string', 'max:80'],
            'town' => ['required', 'string', 'min:2', 'max:100'],
            'estateArea' => ['required', 'string', 'min:2', 'max:160'],
            'deliveryInstructions' => ['nullable', 'string', 'max:400'],
            'deliveryMethod' => ['required', 'in:nairobi_dispatch,upcountry_courier,pickup_point'],
            'paymentProvider' => ['sometimes', 'in:pilot,card'],
            'saveAddress' => ['sometimes', 'boolean'],
            'addressLabel' => ['nullable', 'string', 'max:60'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variationId' => ['required', 'integer', 'min:1'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:100'],
        ]);

        // Consolidate quantities by variationId
        $qtyByVariation = [];
        foreach ($validated['items'] as $entry) {
            $vid = (int) $entry['variationId'];
            $qtyByVariation[$vid] = ($qtyByVariation[$vid] ?? 0) + (int) $entry['quantity'];
        }

        $settings = StoreSetting::allAsMap();
        $normalizedPhone = preg_replace('/[\s()-]/', '', $validated['customerPhone']);
        if (str_starts_with($normalizedPhone, '+254')) $normalizedPhone = '0' . substr($normalizedPhone, 4);
        elseif (str_starts_with($normalizedPhone, '254')) $normalizedPhone = '0' . substr($normalizedPhone, 3);

        $result = DB::transaction(function () use ($user, $validated, $qtyByVariation, $settings, $pricing, $normalizedPhone) {
            $subtotalKes = 0;
            $resolvedItems = [];

            foreach ($qtyByVariation as $variationId => $quantity) {
                $variation = ProductVariation::query()
                    ->where('id', $variationId)
                    ->with('product')
                    ->lockForUpdate()
                    ->first();

                if (! $variation || ! $variation->product?->is_active) {
                    return response()->json([
                        'error' => 'One or more selected rice packs are currently unavailable.',
                    ], 400);
                }


                $lineTotal = $variation->price_kes * $quantity;
                $subtotalKes += $lineTotal;
                $resolvedItems[] = [
                    'product_id' => $variation->product_id,
                    'variation_id' => $variation->id,
                    'product_name' => $variation->product->name,
                    'weight_label' => $variation->weight_label,
                    'sku' => $variation->sku,
                    'unit_price_kes' => $variation->price_kes,
                    'quantity' => $quantity,
                    'line_total_kes' => $lineTotal,
                    'image_url' => $variation->image_url,
                ];
            }

            $deliveryFee = $pricing->calculateDeliveryFee(
                $subtotalKes,
                $validated['deliveryMethod'],
                $validated['county'],
                $settings
            );

            $orderNumber = 'PP-' . now()->format('Ymd') . '-' . strtoupper(Str::random(4));

            $order = Order::query()->create([
                'order_number' => $orderNumber,
                'user_id' => $user->id,
                'customer_name' => trim($validated['customerName']),
                'customer_email' => $user->email,
                'customer_phone' => $normalizedPhone,
                'county' => $validated['county'],
                'town' => trim($validated['town']),
                'estate_area' => trim($validated['estateArea']),
                'delivery_instructions' => $validated['deliveryInstructions'] ?? null,
                'delivery_method' => $validated['deliveryMethod'],
                'subtotal_kes' => $subtotalKes,
                'delivery_fee_kes' => $deliveryFee,
                'total_kes' => $subtotalKes + $deliveryFee,
                'status' => 'Pending Payment',
                'payment_provider' => $validated['paymentProvider'] ?? 'pilot',
                'payment_status' => 'unpaid',
            ]);

            foreach ($resolvedItems as $itemData) {
                OrderItem::query()->create($itemData + ['order_id' => $order->id]);
            }

            if (! $user->phone) {
                $user->update(['phone' => $normalizedPhone]);
            }

            if (! empty($validated['saveAddress'])) {
                SavedAddress::query()->create([
                    'user_id' => $user->id,
                    'label' => $validated['addressLabel'] ?? 'Saved Address',
                    'county' => $validated['county'],
                    'town' => trim($validated['town']),
                    'estate_area' => trim($validated['estateArea']),
                    'instructions' => $validated['deliveryInstructions'] ?? null,
                ]);
            }

            return $order;
        });

        if ($result instanceof JsonResponse) {
            return $result;
        }

        $emailer->sendOrderNotification(
            $result,
            "Pishori Prestige — Order {$result->order_number} Created (Pending Payment)",
            "Thank you, {$result->customer_name}. Your order {$result->order_number} is awaiting payment confirmation.",
            'Complete payment via your selected payment method to trigger dispatch preparation.'
        );
        $emailer->sendAdminOrderAlert($result);
        $emailer->sendWhatsAppOrderReceipt($result);

        return response()->json(['order' => DtoMapper::order($result)], 201);
    }
}
