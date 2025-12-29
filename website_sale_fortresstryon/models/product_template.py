# -*- coding: utf-8 -*-
from odoo import models, fields, api


class ProductColor(models.Model):
    _name = 'product.color'
    _description = 'Product Door Color'
    
    name = fields.Char(string='Color Name', required=True)
    code = fields.Char(string='Color Code')
    
    _sql_constraints = [
        ('name_unique', 'unique(name)', 'Color name must be unique!')
    ]


class ProductHandle(models.Model):
    _name = 'product.handle'
    _description = 'Product Door Handle'
    
    name = fields.Char(string='Handle Type', required=True)
    code = fields.Char(string='Handle Code')
    
    _sql_constraints = [
        ('name_unique', 'unique(name)', 'Handle type must be unique!')
    ]


class ProductTemplate(models.Model):
    _inherit = 'product.template'
    
    alias_name = fields.Char(
        string='Alias Name',
        help='Nama produk tanpa variant (color dan handle)',
        index=True
    )
    
    is_door = fields.Boolean(
        string='Produk Pintu',
        help='Aktifkan produk ini untuk fitur TryOn',
        default=False
    )
    
    door_width = fields.Float(
        string='Lebar Pintu (cm)',
        help='Lebar standar dalam sentimeter',
        default=90.0
    )
    
    door_height = fields.Float(
        string='Tinggi Pintu (cm)',
        help='Tinggi standar dalam sentimeter',
        default=200.0
    )
    
    door_style = fields.Selection([
        ('classic', 'Klasik'),
        ('modern', 'Modern'),
        ('minimalist', 'Minimalis'),
        ('luxury', 'Mewah'),
        ('industrial', 'Industrial'),
        ('rustic', 'Rustik'),
    ], string='Gaya Pintu')
    
    door_material = fields.Selection([
        ('wood', 'Kayu Solid'),
        ('steel', 'Baja'),
        ('aluminum', 'Aluminium'),
        ('composite', 'Komposit'),
        ('glass', 'Kaca'),
        ('upvc', 'uPVC'),
    ], string='Material Pintu')
    
    door_color_id = fields.Many2one(
        'product.color',
        string='Warna Pintu',
        help='Pilih warna pintu'
    )
    
    door_handle_id = fields.Many2one(
        'product.handle',
        string='Jenis Handle',
        help='Pilih jenis handle (Left/Right)'
    )
    
    tryon_image = fields.Binary(
        string='Gambar TryOn',
        help='PNG transparan direkomendasikan',
        attachment=True
    )
    
    @api.model
    def get_doors_for_tryon(self, category_id=None, alias_name=None, color_id=None, handle_id=None, limit=None, offset=0):
        """
        Mendapatkan produk pintu untuk TryOn dengan pagination dan filter
        """
        domain = [('is_door', '=', True), ('sale_ok', '=', True)]
        
        if alias_name:
            domain.append(('alias_name', '=', alias_name))
        elif category_id:
            domain.append(('categ_id', '=', int(category_id)))
        
        if color_id:
            domain.append(('door_color_id', '=', int(color_id)))
            
        if handle_id:
            domain.append(('door_handle_id', '=', int(handle_id)))
        
        doors = self.search(domain, limit=limit, offset=offset, order='create_date desc')
        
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
        
        return result
    
    @api.model
    def get_door_categories(self):
        """Mendapatkan kategori dengan produk pintu"""
        doors = self.search([('is_door', '=', True), ('sale_ok', '=', True)])
        categories = doors.mapped('categ_id')
        
        return [{
            'id': cat.id,
            'name': cat.name,
            'door_count': len(doors.filtered(lambda d: d.categ_id.id == cat.id))
        } for cat in categories]
    
    @api.model
    def get_door_colors(self):
        """Mendapatkan daftar warna yang tersedia"""
        colors = self.env['product.color'].search([])
        return [{
            'id': color.id,
            'name': color.name,
            'code': color.code or ''
        } for color in colors]
    
    @api.model
    def get_door_handles(self):
        """Mendapatkan daftar handle yang tersedia"""
        handles = self.env['product.handle'].search([])
        return [{
            'id': handle.id,
            'name': handle.name,
            'code': handle.code or ''
        } for handle in handles]
    
    @api.model
    def find_door_variant(self, alias_name, color_id=None, handle_id=None):
        """
        Mencari variant pintu berdasarkan alias name, color, dan handle
        """
        domain = [
            ('is_door', '=', True),
            ('sale_ok', '=', True),
            ('alias_name', '=', alias_name)
        ]
        
        if color_id:
            domain.append(('door_color_id', '=', int(color_id)))
        if handle_id:
            domain.append(('door_handle_id', '=', int(handle_id)))
        
        door = self.search(domain, limit=1)
        
        if not door:
            return None
        
        image_url = f'/tryon/image/{door.id}'
        
        return {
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
