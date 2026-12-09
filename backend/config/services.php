<?php

return [
    'cloudinary' => [
        'cloud_name' => env('CLOUDINARY_CLOUD_NAME'),
        'api_key' => env('CLOUDINARY_API_KEY'),
        'api_secret' => env('CLOUDINARY_API_SECRET'),
    ],
    'resend' => [
        'key' => env('RESEND_API_KEY'),
        'order_template_id' => env('RESEND_ORDER_TEMPLATE_ID'),
        'contact_template_id' => env('RESEND_CONTACT_TEMPLATE_ID'),
    ],
    'whatsapp' => [
        'access_token' => env('WHATSAPP_ACCESS_TOKEN'),
        'phone_number_id' => env('WHATSAPP_PHONE_NUMBER_ID'),
        'graph_version' => env('WHATSAPP_GRAPH_VERSION', 'v27.0'),
        'order_template' => env('WHATSAPP_ORDER_TEMPLATE', 'order_receipt'),
        'template_language' => env('WHATSAPP_TEMPLATE_LANGUAGE', 'en'),
    ],
];
