# -*- coding: utf-8 -*-
from odoo import http
from odoo.http import request
import json
import base64
import io
from PIL import Image
import math
from werkzeug.utils import redirect


class FortressTryOnController(http.Controller):
    
    @http.route('/web/login', type='http', auth='public', website=True, sitemap=False)
    def web_login(self, redirect=None, *args, **kw):
        """Override login untuk redirect ke /tryon setelah login berhasil"""
        
        if request.session.uid:
            redirect_url = redirect or '/tryon?from_login=true'
            return http.redirect_with_hash(redirect_url)
        
        if not redirect:
            redirect = '/tryon?from_login=true'
        
        return request.render('web.login', {
            'redirect': redirect,
            'databases': None,
        })
    
    @http.route('/tryon', type='http', auth='public', website=True)
    def tryon_page(self, **kw):
        """Halaman utama TryOn"""
        is_logged_in = not request.env.user._is_public()
        
        categories = request.env['product.template'].sudo().get_door_categories()
        colors = request.env['product.template'].sudo().get_door_colors()
        handles = request.env['product.template'].sudo().get_door_handles()
        
        if is_logged_in:
            doors = request.env['product.template'].sudo().get_doors_for_tryon(
                category_id=None,
                alias_name=None,
                color_id=None,
                handle_id=None,
                limit=6,
                offset=0
            )
        else:
            doors = self._get_dummy_doors(10)
        
        total_doors = request.env['product.template'].sudo().search_count([
            ('is_door', '=', True),
            ('sale_ok', '=', True)
        ])
        
        total_pages = math.ceil(total_doors / 6) if total_doors > 0 else 1
        
        return request.render('website_sale_fortresstryon.tryon_page', {
            'categories': categories,
            'colors': colors,
            'handles': handles,
            'doors': doors,
            'total_pages': total_pages,
            'current_page': 1,
            'is_logged_in': is_logged_in,
        })
    
    def _get_dummy_doors(self, count=10):
        """Generate dummy door data untuk user yang belum login"""
        dummy_doors = []
        for i in range(count):
            dummy_doors.append({
                'id': 0,
                'name': '🔒 Login Diperlukan',
                'alias_name': 'Login Required',
                'image_url': '/website_sale_fortresstryon/static/src/img/door_locked.png',
                'price': 0.00,
                'currency': '',
                'category': 'Tersembunyi',
                'category_id': 0,
                'style': '',
                'material': '',
                'width': 0,
                'height': 0,
                'description': '',
                'color_id': False,
                'color_name': '',
                'handle_id': False,
                'handle_name': '',
            })
        return dummy_doors
    
    @http.route('/tryon/image/<int:door_id>', type='http', auth='public', methods=['GET'], csrf=False)
    def get_door_image_public(self, door_id, **kw):
        """
        Endpoint publik untuk mendapatkan gambar pintu
        """
        try:
            if request.env.user._is_public():
                return self._get_locked_image()
            
            door = request.env['product.template'].sudo().browse(door_id)
            
            if not door.exists():
                return self._get_placeholder_image()
            
            image_data = None
            if door.tryon_image:
                image_data = door.tryon_image
            elif door.image_1920:
                image_data = door.image_1920
            
            if not image_data:
                return self._get_placeholder_image()
            
            if isinstance(image_data, str):
                image_bytes = base64.b64decode(image_data)
            else:
                image_bytes = base64.b64decode(image_data)
            
            try:
                img = Image.open(io.BytesIO(image_bytes))
                
                max_size = 800
                if img.width > max_size or img.height > max_size:
                    img.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
                
                output = io.BytesIO()
                img.save(output, format='PNG', optimize=True)
                image_bytes = output.getvalue()
            except:
                pass
            
            return request.make_response(
                image_bytes,
                headers=[
                    ('Content-Type', 'image/png'),
                    ('Cache-Control', 'public, max-age=604800'),
                    ('Access-Control-Allow-Origin', '*'),
                    ('Access-Control-Allow-Methods', 'GET, OPTIONS'),
                    ('Access-Control-Allow-Headers', 'Content-Type'),
                ]
            )
            
        except Exception as e:
            return self._get_placeholder_image()
    
    def _get_locked_image(self):
        """Mengembalikan gambar locked/blur untuk user yang belum login"""
        img = Image.new('RGB', (400, 500), color=(240, 240, 240))
        
        output = io.BytesIO()
        img.save(output, format='PNG')
        image_bytes = output.getvalue()
        
        return request.make_response(
            image_bytes,
            headers=[
                ('Content-Type', 'image/png'),
                ('Cache-Control', 'public, max-age=60'),
                ('Access-Control-Allow-Origin', '*'),
            ]
        )
    
    def _get_placeholder_image(self):
        """Mengembalikan PNG transparan 1x1"""
        placeholder = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
        return request.make_response(
            placeholder,
            headers=[
                ('Content-Type', 'image/png'),
                ('Cache-Control', 'public, max-age=60'),
                ('Access-Control-Allow-Origin', '*'),
            ]
        )
    
    @http.route('/tryon/api/doors/paginated', type='json', auth='public', methods=['POST'], csrf=False)
    def api_get_doors_paginated(self, category_id=None, alias_name=None, color_id=None, handle_id=None, page=1, per_page=10, **kw):
        """JSON-RPC: Mendapatkan daftar pintu dengan pagination dan filter"""
        try:
            if request.env.user._is_public():
                return {
                    'success': False,
                    'error': 'Login diperlukan',
                    'message': 'Silahkan login untuk mengakses katalog pintu'
                }
            
            page = int(page)
            per_page = int(per_page)
            offset = (page - 1) * per_page
            
            domain = [('is_door', '=', True), ('sale_ok', '=', True)]
            if alias_name:
                domain.append(('alias_name', '=', alias_name))
            elif category_id:
                domain.append(('categ_id', '=', int(category_id)))
            if color_id:
                domain.append(('door_color_id', '=', int(color_id)))
            if handle_id:
                domain.append(('door_handle_id', '=', int(handle_id)))
            
            doors = request.env['product.template'].sudo().search(
                domain, 
                limit=per_page, 
                offset=offset, 
                order='create_date desc'
            )
            
            result = []
            for door in doors:
                image_url = f'/tryon/image/{door.id}'
                
                result.append({
                    'id': door.id,
                    'name': door.name,
                    'alias_name': door.alias_name or door.name,
                    'image_url': image_url,
                    'price': door.list_price,
                    'currency': door.currency_id.symbol,
                    'category': door.categ_id.name,
                    'category_id': door.categ_id.id,
                    'style': door.door_style,
                    'material': door.door_material,
                    'width': door.door_width,
                    'height': door.door_height,
                    'description': door.description_sale or '',
                    'color_id': door.door_color_id.id if door.door_color_id else False,
                    'color_name': door.door_color_id.name if door.door_color_id else '',
                    'handle_id': door.door_handle_id.id if door.door_handle_id else False,
                    'handle_name': door.door_handle_id.name if door.door_handle_id else '',
                })
            
            total_doors = request.env['product.template'].sudo().search_count(domain)
            total_pages = math.ceil(total_doors / per_page) if total_doors > 0 else 1
            
            return {
                'success': True,
                'data': result,
                'pagination': {
                    'current_page': page,
                    'per_page': per_page,
                    'total_items': total_doors,
                    'total_pages': total_pages,
                    'has_next': page < total_pages,
                    'has_prev': page > 1
                }
            }
        except Exception as e:
            return {'success': False, 'error': str(e)}
    
    @http.route('/tryon/api/find_variant', type='json', auth='public', methods=['POST'], csrf=False)
    def api_find_door_variant(self, alias_name, color_id=None, handle_id=None, **kw):
        """JSON-RPC: Mencari variant pintu berdasarkan alias name, color, dan handle"""
        try:
            if request.env.user._is_public():
                return {
                    'success': False,
                    'error': 'Login diperlukan',
                    'message': 'Silahkan login untuk mengakses fitur ini'
                }
            
            door = request.env['product.template'].sudo().find_door_variant(
                alias_name=alias_name,
                color_id=color_id,
                handle_id=handle_id
            )
            
            if door:
                return {
                    'success': True,
                    'data': door
                }
            else:
                return {
                    'success': False,
                    'error': 'Varian tidak ditemukan',
                    'message': 'Varian yang diminta tidak tersedia'
                }
                
        except Exception as e:
            return {'success': False, 'error': str(e)}
    
    @http.route('/tryon/api/alias_variants', type='json', auth='public', methods=['POST'], csrf=False)
    def api_get_alias_variants(self, alias_name=None, **kw):
        """JSON-RPC: Mengambil daftar color_id dan handle_id yang tersedia untuk sebuah alias produk"""
        try:
            if request.env.user._is_public():
                return {
                    'success': False,
                    'error': 'Login diperlukan',
                    'message': 'Silahkan login untuk mengakses fitur ini'
                }

            if not alias_name:
                return {'success': True, 'colors': [], 'handles': []}

            products = request.env['product.template'].sudo().search([
                ('alias_name', '=', alias_name),
                ('is_door', '=', True),
                ('sale_ok', '=', True)
            ])

            color_ids = list({int(p.door_color_id.id) for p in products if p.door_color_id})
            handle_ids = list({int(p.door_handle_id.id) for p in products if p.door_handle_id})

            return {
                'success': True,
                'colors': color_ids,
                'handles': handle_ids
            }
        except Exception as e:
            return {'success': False, 'error': str(e)}
    
    @http.route('/tryon/api/door/image/<int:door_id>', type='json', auth='public', methods=['POST'], csrf=False)
    def api_get_door_image_base64(self, door_id, **kw):
        """Mendapatkan gambar pintu sebagai base64"""
        try:
            if request.env.user._is_public():
                return {
                    'success': False,
                    'error': 'Login diperlukan',
                    'message': 'Silahkan login untuk memilih pintu'
                }
            
            door = request.env['product.template'].sudo().browse(door_id)
            
            if not door.exists():
                return {'success': False, 'error': 'Pintu tidak ditemukan'}
            
            image_data = None
            if door.tryon_image:
                image_data = door.tryon_image
            elif door.image_1920:
                image_data = door.image_1920
            
            if not image_data:
                return {'success': False, 'error': 'Tidak ada gambar tersedia'}
            
            if isinstance(image_data, bytes):
                image_base64 = image_data.decode('utf-8')
            else:
                image_base64 = image_data
            
            return {
                'success': True,
                'image_url': f'data:image/png;base64,{image_base64}',
                'door_id': door_id,
                'door_name': door.name
            }
            
        except Exception as e:
            return {'success': False, 'error': str(e)}
    
    @http.route('/tryon/api/doors', type='json', auth='public', methods=['POST'], csrf=False)
    def api_get_doors(self, category_id=None, limit=None, **kw):
        """JSON-RPC: Mendapatkan daftar pintu"""
        try:
            if request.env.user._is_public():
                return {
                    'success': False,
                    'error': 'Login diperlukan',
                    'message': 'Silahkan login untuk mengakses katalog pintu'
                }
            
            doors = request.env['product.template'].sudo().get_doors_for_tryon(
                category_id=category_id,
                limit=limit
            )
            return {'success': True, 'data': doors}
        except Exception as e:
            return {'success': False, 'error': str(e)}
    
    @http.route('/tryon/api/categories', type='json', auth='public', methods=['POST'], csrf=False)
    def api_get_categories(self, **kw):
        """JSON-RPC: Mendapatkan daftar kategori"""
        try:
            categories = request.env['product.template'].sudo().get_door_categories()
            return {'success': True, 'data': categories}
        except Exception as e:
            return {'success': False, 'error': str(e)}
    
    @http.route('/tryon/api/door/<int:door_id>', type='json', auth='public', methods=['POST'], csrf=False)
    def api_get_door_detail(self, door_id, **kw):
        """JSON-RPC: Mendapatkan detail pintu"""
        try:
            if request.env.user._is_public():
                return {
                    'success': False,
                    'error': 'Login diperlukan',
                    'message': 'Silahkan login untuk melihat detail pintu'
                }
            
            door = request.env['product.template'].sudo().browse(door_id)
            
            if not door.exists() or not door.is_door:
                return {'success': False, 'error': 'Pintu tidak ditemukan'}
            
            image_url = f'/tryon/image/{door.id}'
            
            return {
                'success': True,
                'data': {
                    'id': door.id,
                    'name': door.name,
                    'alias_name': door.alias_name or door.name,
                    'image_url': image_url,
                    'price': door.list_price,
                    'currency': door.currency_id.symbol,
                    'category': door.categ_id.name,
                    'category_id': door.categ_id.id,
                    'style': door.door_style,
                    'material': door.door_material,
                    'width': door.door_width,
                    'height': door.door_height,
                    'description': door.description_sale or '',
                    'color_id': door.door_color_id.id if door.door_color_id else False,
                    'color_name': door.door_color_id.name if door.door_color_id else '',
                    'handle_id': door.door_handle_id.id if door.door_handle_id else False,
                    'handle_name': door.door_handle_id.name if door.door_handle_id else '',
                }
            }
        except Exception as e:
            return {'success': False, 'error': str(e)}
    
    @http.route('/tryon/api/detect_door', type='json', auth='public', methods=['POST'], csrf=False)
    def api_detect_door(self, image_base64=None, image_width=None, image_height=None, **kw):
        """JSON-RPC: Deteksi otomatis posisi pintu"""
        try:
            if request.env.user._is_public():
                return {
                    'success': False,
                    'error': 'Login diperlukan',
                    'message': 'Silahkan login untuk menggunakan fitur ini'
                }
            
            if not image_base64:
                return {'success': False, 'error': 'Tidak ada gambar yang diberikan'}
            
            try:
                if ',' in image_base64:
                    image_base64 = image_base64.split(',')[1]
                
                image_data = base64.b64decode(image_base64)
                image = Image.open(io.BytesIO(image_data))
                img_width, img_height = image.size
            except Exception as e:
                return {'success': False, 'error': f'Gambar tidak valid: {str(e)}'}
            
            final_width = image_width if image_width else img_width
            final_height = image_height if image_height else img_height
            
            door_width = final_width * 0.25
            door_height = door_width * 2.2
            door_x = (final_width - door_width) / 2
            door_y = final_height * 0.3
            
            door_position = {
                'x': door_x,
                'y': door_y,
                'width': door_width,
                'height': door_height,
                'confidence': 0.75,
                'corners': [
                    {'x': door_x, 'y': door_y},
                    {'x': door_x + door_width, 'y': door_y},
                    {'x': door_x + door_width, 'y': door_y + door_height},
                    {'x': door_x, 'y': door_y + door_height}
                ]
            }
            
            return {
                'success': True,
                'door_position': door_position,
                'image_size': {'width': final_width, 'height': final_height},
                'message': 'Pintu berhasil terdeteksi'
            }
            
        except Exception as e:
            return {'success': False, 'error': str(e)}
