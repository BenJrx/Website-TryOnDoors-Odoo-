{
    'name': 'Website - Fortress TryOn Doors',
    'version': '17.0.1.0.0',
    'category': 'Website/Website',
    'summary': 'Virtual Door Try-On with AI Auto Detection & Perspective Transform',
    'description': """
        🚪 Advanced Door Try-On Module for Odoo 17
        ==========================================
        
        Transform your door sales with cutting-edge virtual try-on technology!
        
        ✨ Key Features:
        ---------------
        • 🤖 AI-Powered auto door detection using edge detection algorithms
        • 🎨 4 Professional edit modes: View, Move, Resize, Scale
        • 🔄 Real-time perspective transformation rendering
        • 📱 Mobile-ready JSON-RPC API (Flutter/React Native compatible)
        • 🎯 Precision 4-corner perspective control
        • 💾 Save & download high-quality results
        • 🏷️ Smart category-based filtering
        • ⚡ Lightning-fast canvas-based rendering
        • 🔐 Login-protected features with elegant UI
        
        🛠️ Technical Highlights:
        -----------------------
        • Canvas 2D rendering with perspective transform
        • Heuristic edge detection algorithm
        • Base64 image processing
        • RESTful API endpoints for mobile integration
        • Responsive Bootstrap 5 design
        • Authentication-gated feature access
        • Optimized for production use
        
        Perfect for furniture stores, door manufacturers, and home improvement retailers!
    """,
    'author': 'Ben Christopher, JBSP',
    'website': 'https://www.pintubajafortress.co.id/',
    'depends': [
        'website',
        'website_sale',
        'sale_management',
        'product',
    ],
    'external_dependencies': {
        'python': ['PIL'],
    },
    'data': [
        'security/ir.model.access.csv',
        'data/product_category_data.xml',
        'data/product_color_handle_data.xml',
        'views/product_template_views.xml',
        'views/website_tryon_templates.xml',
    ],
    'assets': {
        'web.assets_frontend': [
            'website_sale_fortresstryon/static/src/css/tryon.css',
            'website_sale_fortresstryon/static/src/js/tryon_auth_handler.js',
            'website_sale_fortresstryon/static/src/js/tryon.js',
        ],
    },
    'images': ['static/description/banner.png'],
    'installable': True,
    'application': True,
    'auto_install': False,
    'license': 'LGPL-3',
}
