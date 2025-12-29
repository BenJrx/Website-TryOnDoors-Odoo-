odoo.define('website_sale_fortresstryon.tryon_auth', function (require) {
    'use strict';

    var publicWidget = require('web.public.widget');

    publicWidget.registry.FortressTryOnAuth = publicWidget.Widget.extend({
        selector: '#tryonApp',
        
        start: function () {
            this._super.apply(this, arguments);
            
            // Check if user is logged in
            var isLoggedIn = this.$el.data('is-logged-in');
            
            // Check if we just came from login (URL parameter)
            var urlParams = new URLSearchParams(window.location.search);
            var fromLogin = urlParams.get('from_login');
            
            if (fromLogin === 'true' && isLoggedIn) {
                // Remove parameter from URL
                window.history.replaceState({}, document.title, '/tryon');
                
                // Auto-reload untuk mendapatkan data terbaru
                setTimeout(function() {
                    window.location.reload();
                }, 100);
                
                return;
            }
            
            if (!isLoggedIn) {
                this._blockAllInteractions();
                this._showLoginPrompts();
            }
        },

        _blockAllInteractions: function() {
            var self = this;
            
            // Block all button clicks
            this.$el.on('click', 'button:not([data-dismiss])', function(e) {
                e.preventDefault();
                e.stopPropagation();
                self._showLoginNotification();
                return false;
            });
            
            // Block door item clicks
            this.$el.on('click', '.door-item', function(e) {
                e.preventDefault();
                e.stopPropagation();
                self._showLoginNotification();
                return false;
            });
            
            // Block file input
            this.$el.on('click', '#uploadBtn', function(e) {
                e.preventDefault();
                e.stopPropagation();
                self._showLoginNotification();
                return false;
            });
            
            // Block canvas interactions
            var canvas = document.getElementById('previewCanvas');
            if (canvas) {
                canvas.style.pointerEvents = 'none';
            }
        },

        _showLoginPrompts: function() {
            // Add pointer cursor to login button in banner
            this.$el.find('.login-required-banner a').css('cursor', 'pointer');
        },

        _showLoginNotification: function() {
            // Show notification that login is required
            var $notification = $('<div class="position-fixed animate-fade-in-up" ' +
                'style="top: 90px; right: 20px; z-index: 9999; max-width: 400px; ' +
                'background: linear-gradient(135deg, #d4af37 0%, #ffd700 100%); color: white; padding: 16px 20px; ' +
                'border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.3); ' +
                'border-left: 5px solid #ffd700; font-weight: 600;">' +
                '<i class="fa fa-lock mr-2"></i>Silakan login terlebih dahulu untuk menggunakan fitur ini!' +
                '<button type="button" class="close ml-3" style="color: white; opacity: 1; font-size: 1.5rem; background: none; border: none; cursor: pointer;" onclick="this.parentElement.remove()">&times;</button>' +
                '</div>');
            
            $('body').append($notification);
            
            setTimeout(function () {
                $notification.fadeOut(400, function() {
                    $(this).remove();
                });
            }, 3000);
        }
    });

    return publicWidget.registry.FortressTryOnAuth;
});
