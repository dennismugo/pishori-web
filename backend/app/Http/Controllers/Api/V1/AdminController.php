<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\ContactInquiry;
use App\Models\EmailLog;
use App\Models\Order;
use App\Models\Product;
use App\Models\ProductVariation;
use App\Models\StoreSetting;
use App\Models\User;
use App\Services\ImageStorageService;
use App\Services\OrderEmailService;
use App\Support\DtoMapper;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class AdminController extends Controller
{
    public function overview(): JsonResponse
    {
        $revenue = (int) Order::query()
            ->where('payment_status', 'paid')
            ->where('status', '!=', 'Cancelled')
            ->sum('total_kes');

        $totalOrders = Order::query()->count();
        $pendingOrders = Order::query()
            ->whereIn('status', ['Pending Payment', 'Paid', 'Processing', 'Ready for Dispatch', 'Out for Delivery'])
            ->count();
        $completedOrders = Order::query()->where('status', 'Delivered')->count();
        $cancelledOrders = Order::query()->where('status', 'Cancelled')->count();
        $totalCustomers = User::query()->where('role', 'customer')->count();
        $totalUnitsSold = (int) DB::table('order_items as oi')
            ->join('orders as o', 'o.id', '=', 'oi.order_id')
            ->where('o.payment_status', 'paid')
            ->where('o.status', '!=', 'Cancelled')
            ->sum('oi.quantity');

        $now = now();
        $currentMonthStart = $now->copy()->startOfMonth();
        $previousMonthStart = $currentMonthStart->copy()->subMonthNoOverflow();

        $currentRevenue = (int) Order::query()
            ->where('payment_status', 'paid')
            ->where('status', '!=', 'Cancelled')
            ->where('created_at', '>=', $currentMonthStart)
            ->sum('total_kes');
        $previousRevenue = (int) Order::query()
            ->where('payment_status', 'paid')
            ->where('status', '!=', 'Cancelled')
            ->where('created_at', '>=', $previousMonthStart)
            ->where('created_at', '<', $currentMonthStart)
            ->sum('total_kes');

        $currentOrders = Order::query()->where('created_at', '>=', $currentMonthStart)->count();
        $previousOrders = Order::query()
            ->where('created_at', '>=', $previousMonthStart)
            ->where('created_at', '<', $currentMonthStart)
            ->count();

        $currentCustomers = User::query()
            ->where('role', 'customer')
            ->where('created_at', '>=', $currentMonthStart)
            ->count();
        $previousCustomers = User::query()
            ->where('role', 'customer')
            ->where('created_at', '>=', $previousMonthStart)
            ->where('created_at', '<', $currentMonthStart)
            ->count();

        $currentUnitsSold = (int) DB::table('order_items as oi')
            ->join('orders as o', 'o.id', '=', 'oi.order_id')
            ->where('o.payment_status', 'paid')
            ->where('o.status', '!=', 'Cancelled')
            ->where('o.created_at', '>=', $currentMonthStart)
            ->sum('oi.quantity');
        $previousUnitsSold = (int) DB::table('order_items as oi')
            ->join('orders as o', 'o.id', '=', 'oi.order_id')
            ->where('o.payment_status', 'paid')
            ->where('o.status', '!=', 'Cancelled')
            ->where('o.created_at', '>=', $previousMonthStart)
            ->where('o.created_at', '<', $currentMonthStart)
            ->sum('oi.quantity');

        $recentEmails = EmailLog::query()->orderByDesc('id')->limit(25)->get();
        $contactInquiries = ContactInquiry::query()->orderByDesc('id')->limit(50)->get();

        $months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        $ordersThisYear = Order::query()
            ->whereYear('created_at', now()->year)
            ->get(['created_at', 'payment_status', 'status', 'total_kes']);

        $monthlySeries = collect($months)->map(function (string $label, int $idx) use ($ordersThisYear) {
            $monthOrders = $ordersThisYear->filter(fn (Order $o) => $o->created_at?->month === ($idx + 1));
            return [
                'month' => $label,
                'paidKes' => (int) $monthOrders->where('payment_status', 'paid')->sum('total_kes'),
                'pendingKes' => (int) $monthOrders
                    ->where('payment_status', '!=', 'paid')
                    ->where('status', '!=', 'Cancelled')
                    ->sum('total_kes'),
            ];
        })->values();

        $chartNow = now();
        $chartRanges = [
            '12m' => ['unit' => 'month', 'count' => 12, 'keyFormat' => 'Y-m', 'labelFormat' => 'M'],
            '30d' => ['unit' => 'day', 'count' => 30, 'keyFormat' => 'Y-m-d', 'labelFormat' => 'M j'],
            '7d' => ['unit' => 'day', 'count' => 7, 'keyFormat' => 'Y-m-d', 'labelFormat' => 'D'],
            '24h' => ['unit' => 'hour', 'count' => 24, 'keyFormat' => 'Y-m-d H', 'labelFormat' => 'g A'],
        ];
        $salesSeries = [];
        foreach ($chartRanges as $rangeKey => $range) {
            $start = match ($range['unit']) {
                'month' => $chartNow->copy()->startOfMonth()->subMonths($range['count'] - 1),
                'hour' => $chartNow->copy()->startOfHour()->subHours($range['count'] - 1),
                default => $chartNow->copy()->startOfDay()->subDays($range['count'] - 1),
            };
            $points = [];
            for ($i = 0; $i < $range['count']; $i++) {
                $point = match ($range['unit']) {
                    'month' => $start->copy()->addMonths($i),
                    'hour' => $start->copy()->addHours($i),
                    default => $start->copy()->addDays($i),
                };
                $points[$point->format($range['keyFormat'])] = [
                    'label' => $point->format($range['labelFormat']),
                    'sales' => 0,
                    'revenueKes' => 0,
                ];
            }
            $salesSeries[$rangeKey] = $points;
        }

        $chartStart = $chartNow->copy()->startOfMonth()->subMonths(11);
        $salesOrders = Order::query()
            ->where('created_at', '>=', $chartStart)
            ->where('status', '!=', 'Cancelled')
            ->with(['items:id,order_id,quantity'])
            ->get(['id', 'created_at', 'payment_status', 'total_kes']);

        foreach ($salesOrders as $salesOrder) {
            $createdAt = $salesOrder->created_at;
            $isPaid = $salesOrder->payment_status === 'paid';
            $unitsSold = $isPaid ? (int) $salesOrder->items->sum('quantity') : 0;
            foreach ($chartRanges as $rangeKey => $range) {
                $key = $createdAt->format($range['keyFormat']);
                if (! isset($salesSeries[$rangeKey][$key])) {
                    continue;
                }
                $salesSeries[$rangeKey][$key]['sales'] += $unitsSold;
                if ($isPaid) {
                    $salesSeries[$rangeKey][$key]['revenueKes'] += (int) $salesOrder->total_kes;
                }
            }
        }
        foreach ($salesSeries as $rangeKey => $points) {
            $salesSeries[$rangeKey] = array_values($points);
        }

        $topProducts = DB::table('order_items as oi')
            ->join('orders as o', 'o.id', '=', 'oi.order_id')
            ->where('o.payment_status', 'paid')
            ->where('o.status', '!=', 'Cancelled')
            ->select(
                'oi.variation_id as id',
                'oi.product_name as productName',
                'oi.weight_label as weightLabel',
                'oi.sku',
                'oi.image_url as imageUrl',
                DB::raw('SUM(oi.quantity) as totalSold'),
                DB::raw('SUM(oi.line_total_kes) as totalRevenueKes')
            )
            ->groupBy('oi.variation_id', 'oi.product_name', 'oi.weight_label', 'oi.sku', 'oi.image_url')
            ->orderByDesc('totalSold')
            ->limit(5)
            ->get()
            ->map(fn ($item) => [
                'id' => (int) $item->id,
                'productName' => $item->productName,
                'weightLabel' => $item->weightLabel,
                'sku' => $item->sku,
                'imageUrl' => $item->imageUrl,
                'totalSold' => (int) $item->totalSold,
                'totalRevenueKes' => (int) $item->totalRevenueKes,
            ]);

        if ($topProducts->isEmpty()) {
            $topProducts = ProductVariation::query()
                ->with('product')
                ->orderBy('sort_order')
                ->limit(5)
                ->get()
                ->map(fn (ProductVariation $v) => [
                    'id' => $v->id,
                    'productName' => $v->product?->name ?? '',
                    'weightLabel' => $v->weight_label,
                    'sku' => $v->sku,
                    'imageUrl' => $v->image_url,
                    'totalSold' => 0,
                    'totalRevenueKes' => 0,
                ]);
        }

        $countyBreakdown = Order::query()
            ->selectRaw('county, COUNT(*) as orderCount, COALESCE(SUM(total_kes), 0) as totalKes')
            ->where('status', '!=', 'Cancelled')
            ->groupBy('county')
            ->orderByDesc('orderCount')
            ->limit(4)
            ->get();

        return response()->json([
            'metrics' => [
                'totalRevenueKes' => $revenue,
                'totalOrders' => $totalOrders,
                'pendingOrders' => $pendingOrders,
                'completedOrders' => $completedOrders,
                'cancelledOrders' => $cancelledOrders,
                'totalCustomers' => $totalCustomers,
                'totalUnitsSold' => $totalUnitsSold,
                'trends' => [
                    'revenue' => $this->buildTrend($currentRevenue, $previousRevenue),
                    'orders' => $this->buildTrend($currentOrders, $previousOrders),
                    'customers' => $this->buildTrend($currentCustomers, $previousCustomers),
                    'unitsSold' => $this->buildTrend($currentUnitsSold, $previousUnitsSold),
                ],
            ],
            'recentEmails' => $recentEmails,
            'contactInquiries' => $contactInquiries,
            'monthlySeries' => $monthlySeries,
            'salesSeries' => $salesSeries,
            'topProducts' => $topProducts,
            'countyBreakdown' => $countyBreakdown,
        ]);
    }

    private function buildTrend(int|float $current, int|float $previous): array
    {
        $delta = $current - $previous;
        $percent = $previous == 0
            ? ($current > 0 ? 100.0 : 0.0)
            : round((($current - $previous) / $previous) * 100, 1);

        return [
            'current' => (int) $current,
            'previous' => (int) $previous,
            'delta' => (int) $delta,
            'percent' => abs($percent),
            'direction' => $delta > 0 ? 'up' : ($delta < 0 ? 'down' : 'flat'),
        ];
    }

    public function products(): JsonResponse
    {
        $products = Product::query()
            ->with('variations')
            ->orderByDesc('featured')
            ->orderBy('id')
            ->get()
            ->map(fn (Product $p) => DtoMapper::product($p));

        return response()->json(['products' => $products]);
    }

    public function storeProduct(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:180'],
            'slug' => ['required', 'string', 'min:2', 'max:160', 'regex:/^[a-z0-9-]+$/', 'unique:products,slug'],
            'subtitle' => ['nullable', 'string', 'max:220'],
            'description' => ['required', 'string', 'min:10', 'max:4000'],
            'originNote' => ['nullable', 'string', 'max:500'],
            'storageInfo' => ['nullable', 'string', 'max:1000'],
            'benefits' => ['sometimes', 'array'],
            'faqs' => ['sometimes', 'array'],
            'galleryImages' => ['sometimes', 'array'],
            'initialVariation' => ['required', 'array'],
            'initialVariation.weightLabel' => ['required', 'string', 'max:40'],
            'initialVariation.weightKg' => ['required', 'numeric', 'gt:0'],
            'initialVariation.sku' => ['required', 'string', 'max:60', 'unique:product_variations,sku'],
            'initialVariation.priceKes' => ['required', 'integer', 'min:1'],
            'initialVariation.stockQuantity' => ['sometimes', 'integer', 'min:0'],
            'featured' => ['sometimes', 'boolean'],
            'isActive' => ['sometimes', 'boolean'],
        ]);

        $product = DB::transaction(function () use ($validated) {
            $product = Product::query()->create([
                'name' => $validated['name'],
                'slug' => $validated['slug'],
                'subtitle' => $validated['subtitle'] ?? '',
                'description' => $validated['description'],
                'origin_note' => $validated['originNote'] ?? '',
                'storage_info' => $validated['storageInfo'] ?? '',
                'benefits_json' => $validated['benefits'] ?? [],
                'faqs_json' => $validated['faqs'] ?? [],
                'gallery_images_json' => $validated['galleryImages'] ?? [],
                'featured' => (bool) ($validated['featured'] ?? true),
                'is_active' => (bool) ($validated['isActive'] ?? true),
            ]);

            $variation = $validated['initialVariation'];
            $product->variations()->create([
                'weight_label' => $variation['weightLabel'],
                'weight_kg' => $variation['weightKg'],
                'sku' => $variation['sku'],
                'price_kes' => $variation['priceKes'],
                'stock_quantity' => $variation['stockQuantity'] ?? 0,
                'is_available' => true,
                'image_url' => ($validated['galleryImages'][0] ?? '/images/pishori-pouch-pack.jpg'),
                'sort_order' => 1,
            ]);

            return $product;
        });

        return response()->json(['id' => $product->id, 'products' => $this->products()->getData(true)['products']], 201);
    }

    public function updateProduct(Request $request, int $id): JsonResponse
    {
        $product = Product::query()->find($id);
        if (! $product) {
            return response()->json(['error' => 'Product not found'], 404);
        }

        $validated = $request->validate([
            'name' => ['sometimes', 'string', 'min:2', 'max:180'],
            'slug' => ['sometimes', 'string', 'min:2', 'max:160', 'regex:/^[a-z0-9-]+$/', Rule::unique('products', 'slug')->ignore($product->id)],
            'subtitle' => ['sometimes', 'string', 'max:220'],
            'description' => ['sometimes', 'string', 'min:10', 'max:4000'],
            'originNote' => ['sometimes', 'string', 'max:500'],
            'storageInfo' => ['sometimes', 'string', 'max:1000'],
            'benefits' => ['sometimes', 'array'],
            'faqs' => ['sometimes', 'array'],
            'galleryImages' => ['sometimes', 'array'],
            'featured' => ['sometimes', 'boolean'],
            'isActive' => ['sometimes', 'boolean'],
        ]);

        $product->update([
            'name' => $validated['name'] ?? $product->name,
            'slug' => $validated['slug'] ?? $product->slug,
            'subtitle' => $validated['subtitle'] ?? $product->subtitle,
            'description' => $validated['description'] ?? $product->description,
            'origin_note' => $validated['originNote'] ?? $product->origin_note,
            'storage_info' => $validated['storageInfo'] ?? $product->storage_info,
            'benefits_json' => $validated['benefits'] ?? $product->benefits_json,
            'faqs_json' => $validated['faqs'] ?? $product->faqs_json,
            'gallery_images_json' => $validated['galleryImages'] ?? $product->gallery_images_json,
            'featured' => $validated['featured'] ?? $product->featured,
            'is_active' => $validated['isActive'] ?? $product->is_active,
        ]);

        return $this->products();
    }

    public function deleteProduct(int $id): JsonResponse
    {
        $product = Product::query()->find($id);
        if (! $product) {
            return response()->json(['error' => 'Product not found'], 404);
        }

        $hasOrders = \Illuminate\Support\Facades\DB::table('order_items')
            ->where('product_id', $product->id)
            ->exists();

        if ($hasOrders) {
            $product->update([
                'is_active' => false,
                'featured' => false,
            ]);

            return response()->json([
                'products' => $this->products()->getData(true)['products'],
                'deleted' => false,
                'archived' => true,
                'message' => "{$product->name} has existing order history, so it was archived (hidden from storefront) to preserve order records.",
            ]);
        }

        $name = $product->name;
        $product->delete();

        return response()->json([
            'products' => $this->products()->getData(true)['products'],
            'deleted' => true,
            'archived' => false,
            'message' => "{$name} deleted permanently.",
        ]);
    }

    public function storeVariation(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'productId' => ['required', 'integer', 'exists:products,id'],
            'weightLabel' => ['required', 'string', 'max:40'],
            'weightKg' => ['required', 'numeric', 'gt:0'],
            'sku' => ['required', 'string', 'max:60', 'unique:product_variations,sku'],
            'priceKes' => ['required', 'integer', 'min:1'],
            'stockQuantity' => ['sometimes', 'integer', 'min:0'],
            'isAvailable' => ['sometimes', 'boolean'],
            'imageUrl' => ['required', 'string', 'max:512'],
            'sortOrder' => ['sometimes', 'integer', 'min:0'],
        ]);

        ProductVariation::query()->create([
            'product_id' => $validated['productId'],
            'weight_label' => $validated['weightLabel'],
            'weight_kg' => $validated['weightKg'],
            'sku' => $validated['sku'],
            'price_kes' => $validated['priceKes'],
            'stock_quantity' => $validated['stockQuantity'] ?? 0,
            'is_available' => true,
            'image_url' => $validated['imageUrl'],
            'sort_order' => $validated['sortOrder'] ?? 0,
        ]);

        return response()->json(['products' => $this->products()->getData(true)['products']], 201);
    }

    public function updateVariation(Request $request, int $id): JsonResponse
    {
        $variation = ProductVariation::query()->find($id);
        if (! $variation) {
            return response()->json(['error' => 'Variation not found'], 404);
        }

        $validated = $request->validate([
            'weightLabel' => ['sometimes', 'string', 'max:40'],
            'weightKg' => ['sometimes', 'numeric', 'gt:0'],
            'sku' => ['sometimes', 'string', 'max:60'],
            'priceKes' => ['sometimes', 'integer', 'min:1'],
            'stockQuantity' => ['sometimes', 'integer', 'min:0'],
            'isAvailable' => ['sometimes', 'boolean'],
            'imageUrl' => ['sometimes', 'string', 'max:512'],
            'sortOrder' => ['sometimes', 'integer', 'min:0'],
        ]);

        $variation->update([
            'weight_label' => $validated['weightLabel'] ?? $variation->weight_label,
            'weight_kg' => $validated['weightKg'] ?? $variation->weight_kg,
            'sku' => $validated['sku'] ?? $variation->sku,
            'price_kes' => $validated['priceKes'] ?? $variation->price_kes,
            'stock_quantity' => $validated['stockQuantity'] ?? $variation->stock_quantity,
            'is_available' => $validated['isAvailable'] ?? $variation->is_available,
            'image_url' => $validated['imageUrl'] ?? $variation->image_url,
            'sort_order' => $validated['sortOrder'] ?? $variation->sort_order,
        ]);

        return $this->products();
    }

    public function deleteVariation(int $id): JsonResponse
    {
        ProductVariation::query()->where('id', $id)->delete();
        return $this->products();
    }

    public function orders(Request $request): JsonResponse
    {
        $query = Order::query()->with(['items', 'payments'])->orderByDesc('id');

        if ($status = $request->query('status')) {
            if ($status !== 'ALL') {
                $query->where('status', $status);
            }
        }
        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('order_number', 'like', "%{$search}%")
                    ->orWhere('customer_name', 'like', "%{$search}%")
                    ->orWhere('customer_email', 'like', "%{$search}%")
                    ->orWhere('customer_phone', 'like', "%{$search}%");
            });
        }

        return response()->json([
            'orders' => $query->get()->map(fn (Order $o) => DtoMapper::order($o)),
        ]);
    }

    public function updateOrderStatus(
        Request $request,
        string $orderNumber,
        OrderEmailService $emailer
    ): JsonResponse {
        $validated = $request->validate([
            'status' => ['sometimes', 'in:Pending Payment,Paid,Processing,Ready for Dispatch,Out for Delivery,Delivered,Cancelled'],
            'paymentStatus' => ['sometimes', 'in:unpaid,pending,paid,failed'],
        ]);

        if (! isset($validated['status']) && ! isset($validated['paymentStatus'])) {
            return response()->json(['error' => 'Provide order status or payment status'], 422);
        }

        $order = Order::query()->where('order_number', $orderNumber)->with(['items', 'payments'])->first();
        if (! $order) {
            return response()->json(['error' => 'Order not found'], 404);
        }


        $previousPaymentStatus = $order->payment_status;
        $nextPaymentStatus = $validated['paymentStatus'] ?? $order->payment_status;
        $nextStatus = $validated['status'] ?? $order->status;

        if (($validated['status'] ?? null) === 'Paid' && ! isset($validated['paymentStatus'])) {
            $nextPaymentStatus = 'paid';
        } elseif (($validated['status'] ?? null) === 'Pending Payment' && ! isset($validated['paymentStatus'])) {
            $nextPaymentStatus = 'unpaid';
        }
        if (($validated['paymentStatus'] ?? null) === 'paid' && ! isset($validated['status']) && $order->status === 'Pending Payment') {
            $nextStatus = 'Paid';
        } elseif (in_array($validated['paymentStatus'] ?? null, ['unpaid', 'pending', 'failed'], true) && ! isset($validated['status']) && $order->status === 'Paid') {
            $nextStatus = 'Pending Payment';
        }

        \Illuminate\Support\Facades\DB::transaction(function () use ($order, $nextStatus, $nextPaymentStatus) {
            $order->update([
                'status' => $nextStatus,
                'payment_status' => $nextPaymentStatus,
            ]);
        });

        $fresh = $order->fresh(['items', 'payments']);
        $paymentChanged = $fresh->payment_status !== $previousPaymentStatus;

        $emailer->sendOrderNotification(
            $fresh,
            $paymentChanged
                ? "Pishori Prestige — Order {$fresh->order_number} payment ".strtoupper($fresh->payment_status)
                : "Pishori Prestige — Order {$fresh->order_number} is now {$fresh->status}",
            $paymentChanged
                ? 'Payment status updated to '.strtoupper($fresh->payment_status)." ({$fresh->status})."
                : "Your order status has been updated to {$fresh->status}.",
            'Track your order anytime from your Pishori Prestige account dashboard.'
        );

        return response()->json(['order' => DtoMapper::order($fresh)]);
    }

    public function customers(): JsonResponse
    {
        $customers = User::query()
            ->where('role', 'customer')
            ->withCount('orders')
            ->withSum(['orders as total_spent_kes' => fn ($q) => $q->where('payment_status', 'paid')], 'total_kes')
            ->orderByDesc('id')
            ->get()
            ->map(fn (User $u) => [
                'id' => $u->id,
                'email' => $u->email,
                'name' => $u->name,
                'avatarUrl' => $u->avatar_url,
                'phone' => $u->phone,
                'role' => $u->role,
                'createdAt' => $u->created_at?->toISOString(),
                'orderCount' => (int) $u->orders_count,
                'totalSpentKes' => (int) ($u->total_spent_kes ?? 0),
            ]);

        return response()->json(['customers' => $customers]);
    }

    public function settings(): JsonResponse
    {
        return response()->json(['settings' => StoreSetting::allAsMap()]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $payload = $request->all();
        foreach ($payload as $key => $value) {
            if (is_string($key) && (is_string($value) || is_numeric($value))) {
                StoreSetting::query()->updateOrCreate(
                    ['key' => $key],
                    ['value' => (string) $value]
                );
            }
        }

        return $this->settings();
    }

    public function uploadImage(Request $request, ImageStorageService $storage): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', 'max:8192'],
        ]);

        return response()->json($storage->store($request->file('file')), 201);
    }
}
