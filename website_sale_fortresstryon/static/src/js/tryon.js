odoo.define('website_sale_fortresstryon.tryon', function (require) {
    'use strict';

    var publicWidget = require('web.public.widget');
    var ajax = require('web.ajax');

    publicWidget.registry.FortressTryOn = publicWidget.Widget.extend({
        selector: '#wrap',
        events: {
            'click #uploadBtn': '_onUploadClick',
            'change #houseImageInput': '_onHouseImageChange',
            'click #saveBtn': '_onSaveClick',
            'click #doorGrid .door-item': '_onDoorSelect',
            'change #categoryFilter': '_onCategoryChange',
            'click #colorButtons .btn-variant': '_onColorButtonClick',
            'click #handleButtons .btn-variant': '_onHandleButtonClick', 
            'click [data-mode]': '_onEditModeChange',
            'input #zoomSlider': '_onZoomChange',
            'click #zoomInBtn': '_onZoomIn',
            'click #zoomOutBtn': '_onZoomOut',
            'click #resetImageBtn': '_onResetImage',
            'click #confirmImageBtn': '_onConfirmImage',
            'click #redetectBtn': '_onRedetectDoor',
            'click #confirmFrameBtn': '_onConfirmFrame',
            'click #resetFrameBtn': '_onResetFrame',
            'input #brightnessSlider': '_onBrightnessChange',
        },

        start: function () {
            this._super.apply(this, arguments);
            
            this.houseImage = null;
            this.originalHouseImage = null;
            this.selectedDoor = null;
            this.canvas = document.getElementById('previewCanvas');
            this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
            
            this.CANVAS_WIDTH = 800;
            this.CANVAS_HEIGHT = 600;
            
            this.workflowState = 'initial'; // initial -> image_adjust -> frame_setup -> door_selection
            this.frameConfirmed = false;
            
            this.isAdjustingImage = false;
            this.imageScale = 1;
            this.imageOffsetX = 0;
            this.imageOffsetY = 0;
            this.isDraggingImage = false;
            this.dragImageStart = {x: 0, y: 0};
            this.dragOffsetStart = {x: 0, y: 0};
            
            this.detectedDoorRegion = null;
            this.detectionConfidence = 0;
            this.perspectiveAngle = 0;
            this.doorOrientation = 'front';
            
            this.doorPosition = { 
                corners: [
                    {x: 100, y: 100},
                    {x: 200, y: 100},
                    {x: 200, y: 300},
                    {x: 100, y: 300}
                ]
            };
            
            this.currentPage = 1;
            this.totalPages = parseInt($('#totalPagesNum').text()) || 1;
            this.perPage = 6;
            this.currentCategory = null;

            // Simpan dimensi gambar asli untuk save
            this.originalImageWidth = 0;
            this.originalImageHeight = 0;
            this.originalImageData = null;

            // TRANSFORMASI GAMBAR UNTUK SAVE
            this.imageTransform = {
                scale: 1,
                offsetX: 0,
                offsetY: 0,
                displayWidth: 0,
                displayHeight: 0,
                originalWidth: 0,
                originalHeight: 0
            };

            this.doorOpacity = 1.0; 
            this.shadowOpacity = 0.3; 

            this.doorBrightness = 1.0;
            this.selectedDoorData = null; 

            // Bind pagination events
            this._bindPaginationEvents();

            this.editMode = 'view';
            this.isDragging = false;
            this.dragStart = null;
            this.dragStartCorners = null;
            this.selectedCorner = null;
            this.initialDistance = null;
            this.hideDoorInReshape = false;

            this.currentColor = null;
            this.currentHandle = null;
            this.selectedDoorAliasName = null;
            this.filterByAliasName = false;
            this.isUpdatingDropdown = false;
            this.variantApplyInProgress = false;
            
            
            if (this.canvas) {
                this._setupCanvas();
                this._bindCanvasEvents();
            }
            
            this._updateUIForWorkflowState();
        },

        _setupCanvas: function() {
            this.canvas.width = this.CANVAS_WIDTH;
            this.canvas.height = this.CANVAS_HEIGHT;
            
            var container = document.getElementById('previewContainer');
            if (container) {
                var containerWidth = container.offsetWidth;
                var scale = Math.min(1, containerWidth / this.CANVAS_WIDTH);
                this.canvas.style.width = (this.CANVAS_WIDTH * scale) + 'px';
                this.canvas.style.height = (this.CANVAS_HEIGHT * scale) + 'px';
            }
        },
        
        _bindPaginationEvents: function() {
            var self = this;
            
            // Event untuk tombol Previous
            $('#prevPageBtn').on('click', function(e) {
                e.preventDefault();
                if (self.currentPage > 1) {
                    self.currentPage--;
                    self._loadDoorsPage();
                }
            });
            
            // Event untuk tombol Next
            $('#nextPageBtn').on('click', function(e) {
                e.preventDefault();
                if (self.currentPage < self.totalPages) {
                    self.currentPage++;
                    self._loadDoorsPage();
                }
            });
        },

        _onColorButtonClick: function (ev) {
            ev.preventDefault();

            if (this.variantApplyInProgress) {
                this._showNotification('⏳ Sedang menerapkan varian, tunggu sebentar...', 'info');
                return;
            }

            var self = this;
            var $btn = $(ev.currentTarget);
            var colorId = $btn.data('color-id') || null;

            // If UI is updating, schedule the color change shortly instead of dropping it
            if (this.isUpdatingDropdown) {
                $btn.addClass('active');
                this.currentColor = colorId;
                setTimeout(function() {
                    if (self.selectedDoorAliasName) {
                        self._findAndApplyVariant(self.selectedDoorAliasName, self.currentColor, self.currentHandle);
                    } else {
                        self._loadDoorsPage();
                    }
                }, 160);
                return;
            }

            $('#colorButtons .btn-variant').removeClass('active');
            $btn.addClass('active');

            this.currentColor = colorId;
            this.currentPage = 1;

            // Ensure alias is set if canvas already shows a product
            if (!this.selectedDoorAliasName && this.selectedDoorData && this.selectedDoorData.alias_name) {
                this.selectedDoorAliasName = this.selectedDoorData.alias_name;
            }

            if (this.selectedDoorAliasName) {
                this._findAndApplyVariant(this.selectedDoorAliasName, this.currentColor, this.currentHandle);
            } else {
                this._loadDoorsPage();
            }
        },

        _onHandleButtonClick: function (ev) {
            ev.preventDefault();
            var self = this;

            if (this.variantApplyInProgress) {
                this._showNotification('⏳ Sedang menerapkan varian, tunggu sebentar...', 'info');
                return;
            }

            var $btn = $(ev.currentTarget);
            var handleId = $btn.data('handle-id') || null;

            // If UI is updating, schedule the handle change shortly instead of dropping it
            if (this.isUpdatingDropdown) {
                $btn.addClass('active');
                this.currentHandle = handleId;
                setTimeout(function() {
                    if (self.selectedDoorAliasName) {
                        self._findAndApplyVariant(self.selectedDoorAliasName, self.currentColor, self.currentHandle);
                    } else {
                        self._loadDoorsPage();
                    }
                }, 160);
                return;
            }

            // Toggle active state
            $('#handleButtons .btn-variant').removeClass('active');
            $btn.addClass('active');

            this.currentHandle = handleId;
            this.currentPage = 1;

            // Ensure alias is set if canvas already shows a product
            if (!this.selectedDoorAliasName && this.selectedDoorData && this.selectedDoorData.alias_name) {
                this.selectedDoorAliasName = this.selectedDoorData.alias_name;
            }

            if (this.selectedDoorAliasName) {
                this._findAndApplyVariant(this.selectedDoorAliasName, this.currentColor, this.currentHandle);
            } else {
                this._loadDoorsPage();
            }
        },

        _findAndApplyVariant: function(aliasName, colorId, handleId) {
            var self = this;
            if (this.variantApplyInProgress) {
                console.log('[TryOn] variant apply already in progress, skipping duplicate call');
                return;
            }
            this.variantApplyInProgress = true;
            console.log('[TryOn] _findAndApplyVariant called', { aliasName: aliasName, colorId: colorId, handleId: handleId, currentColor: self.currentColor, currentHandle: self.currentHandle });
            
            ajax.jsonRpc('/tryon/api/find_variant', 'call', {
                alias_name: aliasName,
                color_id: colorId,
                handle_id: handleId
            }).then(function(result) {
                if (result.success && result.data) {
                    var door = result.data;
                    
                    self.selectedDoorData = {
                        id: door.id,
                        name: door.name,
                        alias_name: door.alias_name,
                        price: door.price,
                        currency: door.currency,
                        category: door.category,
                        category_id: door.category_id,
                        color: door.color_name,
                        handle: door.handle_name,
                        color_id: door.color_id,
                        handle_id: door.handle_id
                    };
                    // Update current selections and UI buttons
                    self.currentColor = door.color_id || null;
                    self.currentHandle = door.handle_id || null;
                    self.isUpdatingDropdown = true;
                    // ensure variant selector visible immediately so buttons are visible for selection
                    $('#variantSelector').stop(true, true).show();

                    // update color buttons (try immediate apply; if visibility/race prevents it, observe and retry)
                    (function applyColorSelection() {
                        $('#colorButtons .btn-variant').removeClass('active');
                        var appliedColor = false;
                        var attempt = function() {
                            if (self.currentColor) {
                                var $byId = $('#colorButtons .btn-variant[data-color-id="' + self.currentColor + '"]');
                                if ($byId.length && $byId.is(':visible')) { $byId.addClass('active'); appliedColor = true; return true; }
                                if (!appliedColor && door.color_name) {
                                    var $byName = $('#colorButtons .btn-variant').filter(function(){ return $(this).data('color-name') == door.color_name; }).first();
                                    if ($byName.length && $byName.is(':visible')) { $byName.addClass('active'); self.currentColor = $byName.data('color-id') || self.currentColor; appliedColor = true; return true; }
                                }
                            }
                            var $firstColor = $('#colorButtons .btn-variant:visible').first();
                            if ($firstColor.length) { $firstColor.addClass('active'); self.currentColor = $firstColor.data('color-id') || null; appliedColor = true; return true; }
                            return false;
                        };

                        if (!attempt()) {
                            // nothing visible yet — observe until buttons become visible, or timeout
                            var container = document.getElementById('colorButtons');
                            if (!container) return;
                            var observer = new MutationObserver(function(muts) {
                                if (attempt()) { observer.disconnect(); }
                            });
                            observer.observe(container, { childList: true, subtree: true, attributes: true });
                            // safety timeout: stop observing after 1s and force first visible
                            setTimeout(function() {
                                try { observer.disconnect(); } catch (e) {}
                                if (!appliedColor) {
                                    var $first = $('#colorButtons .btn-variant:visible').first();
                                    if ($first.length) { $('#colorButtons .btn-variant').removeClass('active'); $first.addClass('active'); self.currentColor = $first.data('color-id') || null; }
                                }
                            }, 1000);
                        }
                    })();

                    // update handle buttons (with observer fallback similar to color)
                    (function applyHandleSelection() {
                        $('#handleButtons .btn-variant').removeClass('active');
                        var appliedHandle = false;
                        var attemptH = function() {
                            if (self.currentHandle) {
                                var $hById = $('#handleButtons .btn-variant[data-handle-id="' + self.currentHandle + '"]');
                                if ($hById.length && $hById.is(':visible')) { $hById.addClass('active'); appliedHandle = true; return true; }
                                if (!appliedHandle && door.handle_name) {
                                    var $hByName = $('#handleButtons .btn-variant').filter(function(){ return $(this).data('handle-name') == door.handle_name; }).first();
                                    if ($hByName.length && $hByName.is(':visible')) { $hByName.addClass('active'); self.currentHandle = $hByName.data('handle-id') || self.currentHandle; appliedHandle = true; return true; }
                                }
                            }
                            var $firstHandle = $('#handleButtons .btn-variant:visible').first();
                            if ($firstHandle.length) { $firstHandle.addClass('active'); self.currentHandle = $firstHandle.data('handle-id') || null; appliedHandle = true; return true; }
                            return false;
                        };

                        if (!attemptH()) {
                            var containerH = document.getElementById('handleButtons');
                            if (!containerH) return;
                            var observerH = new MutationObserver(function(muts) {
                                if (attemptH()) { observerH.disconnect(); }
                            });
                            observerH.observe(containerH, { childList: true, subtree: true, attributes: true });
                            setTimeout(function() {
                                try { observerH.disconnect(); } catch (e) {}
                                if (!appliedHandle) {
                                    var $first = $('#handleButtons .btn-variant:visible').first();
                                    if ($first.length) { $('#handleButtons .btn-variant').removeClass('active'); $first.addClass('active'); self.currentHandle = $first.data('handle-id') || null; }
                                }
                            }, 1000);
                        }
                    })();

                    setTimeout(function() { self.isUpdatingDropdown = false; }, 150);
                    
                    var img = new Image();
                    img.crossOrigin = 'anonymous';
                    img.onload = function () {
                        self.selectedDoor = img;
                        self._renderCanvas();
                        
                        var variantInfo = [door.color_name, door.handle_name].filter(Boolean).join(' | ');
                        self._showNotification('✅ Varian Ganti: ' + variantInfo, 'success');
                    };
                    img.onerror = function() {
                        self._showNotification('❌ Gagal memuat gambar varian', 'danger');
                    };
                    // Ensure alias tracked and force image reload to avoid cached image issues
                    try { self.selectedDoorAliasName = door.alias_name || aliasName || self.selectedDoorAliasName; } catch(e) {}
                    img.src = door.image_url + (door.image_url.indexOf('?') === -1 ? '?' : '&') + 'v=' + Date.now();
                    
                    self.filterByAliasName = false;
                    // Only reload door grid when not suppressed (we suppress on direct catalog click)
                    if (self._suppressDoorReload) {
                        self._suppressDoorReload = false;
                    } else {
                        self._loadDoorsPage();
                    }
                    
                } else {
                    self._showNotification('⚠️ Varian tidak tersedia', 'warning');
                    if (!colorId) $('#colorFilter').val('');
                    if (!handleId) $('#handleFilter').val('');
                    
                    self.filterByAliasName = false;
                    self._loadDoorsPage();
                }
            }).then(function(){
                // ensure flag cleared even if previous then path didn't
                self.variantApplyInProgress = false;
            }).catch(function(error) {
                console.error('Error finding variant:', error);
                self._showNotification('❌ Gagal menemukan varian', 'danger');
                
                self.filterByAliasName = false;
                self._loadDoorsPage();
                self.variantApplyInProgress = false;
            });
        },

        _loadDoorsPage: function() {
            var self = this;
            
            $('#doorGridLoading').removeClass('d-none');
            $('#doorGrid').addClass('d-none');
            
            var query = {
                page: this.currentPage,
                per_page: this.perPage
            };

            if (this.selectedDoorData && this.selectedDoorData.category_id) {
                query.category_id = this.selectedDoorData.category_id;
                
                if (this.filterByAliasName && this.selectedDoorAliasName) {
                    query.alias_name = this.selectedDoorAliasName;
                    if (this.currentColor) query.color_id = this.currentColor;
                    if (this.currentHandle) query.handle_id = this.currentHandle;
                }
            } 
            else if (this.currentCategory) {
                query.category_id = this.currentCategory;
            }
            
            ajax.jsonRpc('/tryon/api/doors/paginated', 'call', query).then(function(result) {
                if (result.success) {
                    self._renderDoorGrid(result.data);
                    
                    if (result.pagination) {
                        self.totalPages = result.pagination.total_pages;
                        self.currentPage = result.pagination.current_page;
                    }
                    
                    self._updatePaginationUI();
                }
                
                $('#doorGridLoading').addClass('d-none');
                $('#doorGrid').removeClass('d-none');
            }).catch(function(error) {
                console.error('Error loading doors:', error);
                self._showNotification('❌ Gagal memuat data pintu', 'danger');
                $('#doorGridLoading').addClass('d-none');
                $('#doorGrid').removeClass('d-none');
            });
        },

        _updatePaginationUI: function() {
            $('#currentPageNum').text(this.currentPage);
            $('#totalPagesNum').text(this.totalPages);
            
            var start = (this.currentPage - 1) * this.perPage + 1;
            var end = Math.min(this.currentPage * this.perPage, this.totalPages * this.perPage);
            $('#itemsRange').text(start + ' - ' + end);
            
            var $prevBtn = $('#prevPageBtn');
            var $nextBtn = $('#nextPageBtn');
            
            if (this.currentPage <= 1) {
                $prevBtn.prop('disabled', true).addClass('disabled');
            } else {
                $prevBtn.prop('disabled', false).removeClass('disabled');
            }
            
            if (this.currentPage >= this.totalPages) {
                $nextBtn.prop('disabled', true).addClass('disabled');
            } else {
                $nextBtn.prop('disabled', false).removeClass('disabled');
            }
        },

        _bindCanvasEvents: function () {
            var self = this;
            
            this.canvas.addEventListener('mousedown', function (e) {
                self._onCanvasMouseDown(e);
            });
            
            this.canvas.addEventListener('mousemove', function (e) {
                self._onCanvasMouseMove(e);
            });
            
            this.canvas.addEventListener('mouseup', function (e) {
                self._onCanvasMouseUp(e);
            });
            
            this.canvas.addEventListener('mouseleave', function (e) {
                self._onCanvasMouseUp(e);
            });
        },

        _getCanvasCoords: function(ev) {
            var rect = this.canvas.getBoundingClientRect();
            return {
                x: (ev.clientX - rect.left) * (this.canvas.width / rect.width),
                y: (ev.clientY - rect.top) * (this.canvas.height / rect.height)
            };
        },

        _onCanvasMouseDown: function (ev) {
            if (this.isAdjustingImage) {
                this.isDraggingImage = true;
                var coords = this._getCanvasCoords(ev);
                this.dragImageStart = {x: coords.x, y: coords.y};
                this.dragOffsetStart = {x: this.imageOffsetX, y: this.imageOffsetY};
                this.canvas.style.cursor = 'grabbing';
                return;
            }
            
            if (this.workflowState === 'frame_setup') {
                if (this.editMode !== 'resize') {
                    this._showNotification('⚠️ Silahkan gunakan mode Reshape untuk menyesuaikan sudut frame!', 'warning');
                    return;
                }
                
                var coords = this._getCanvasCoords(ev);
                var corner = this._getCornerAtPosition(coords.x, coords.y);
                if (corner !== null) {
                    this.isDragging = true;
                    this.selectedCorner = corner;
                    this.dragStart = coords;
                    this.dragStartCorners = JSON.parse(JSON.stringify(this.doorPosition.corners));
                }
                return;
            }
            
            if (this.editMode === 'view' || !this.selectedDoor) return;
            
            var coords = this._getCanvasCoords(ev);
            
            if (this.editMode === 'resize') {
                var corner = this._getCornerAtPosition(coords.x, coords.y);
                if (corner !== null) {
                    this.isDragging = true;
                    this.selectedCorner = corner;
                    this.dragStart = coords;
                    this.dragStartCorners = JSON.parse(JSON.stringify(this.doorPosition.corners));
                }
            } else if (this.editMode === 'move') {
                if (this._isInsideDoor(coords.x, coords.y)) {
                    this.isDragging = true;
                    this.dragStart = coords;
                    this.dragStartCorners = JSON.parse(JSON.stringify(this.doorPosition.corners));
                }
            } else if (this.editMode === 'size') {
                if (this._isInsideDoor(coords.x, coords.y)) {
                    this.isDragging = true;
                    this.dragStart = coords;
                    this.dragStartCorners = JSON.parse(JSON.stringify(this.doorPosition.corners));
                    var center = this._getCenter();
                    this.initialDistance = Math.sqrt(
                        Math.pow(coords.x - center.x, 2) + 
                        Math.pow(coords.y - center.y, 2)
                    );
                }
            }
        },

        _onCanvasMouseMove: function (ev) {
            var coords = this._getCanvasCoords(ev);
            
            if (this.isAdjustingImage && this.isDraggingImage) {
                var deltaX = coords.x - this.dragImageStart.x;
                var deltaY = coords.y - this.dragImageStart.y;
                this.imageOffsetX = this.dragOffsetStart.x + deltaX;
                this.imageOffsetY = this.dragOffsetStart.y + deltaY;
                this._renderImageAdjustment();
                return;
            }
            
            if (!this.isDragging) {
                this._updateCursor(coords.x, coords.y);
                return;
            }
            
            var deltaX = coords.x - this.dragStart.x;
            var deltaY = coords.y - this.dragStart.y;
            
            if (this.editMode === 'resize' || this.workflowState === 'frame_setup') {
                this.doorPosition.corners[this.selectedCorner] = {
                    x: this.dragStartCorners[this.selectedCorner].x + deltaX,
                    y: this.dragStartCorners[this.selectedCorner].y + deltaY
                };
                
            } else if (this.editMode === 'move') {
                for (var i = 0; i < 4; i++) {
                    this.doorPosition.corners[i] = {
                        x: this.dragStartCorners[i].x + deltaX,
                        y: this.dragStartCorners[i].y + deltaY
                    };
                }
                
            } else if (this.editMode === 'size') {
                var center = this._getCenterFromCorners(this.dragStartCorners);
                var currentDistance = Math.sqrt(
                    Math.pow(coords.x - center.x, 2) + 
                    Math.pow(coords.y - center.y, 2)
                );
                
                if (this.initialDistance > 0) {
                    var scaleFactor = currentDistance / this.initialDistance;
                    scaleFactor = Math.max(0.2, Math.min(3, scaleFactor));
                    
                    for (var i = 0; i < 4; i++) {
                        var dx = this.dragStartCorners[i].x - center.x;
                        var dy = this.dragStartCorners[i].y - center.y;
                        this.doorPosition.corners[i] = {
                            x: center.x + dx * scaleFactor,
                            y: center.y + dy * scaleFactor
                        };
                    }
                }
            }
            
            this._renderCanvas();
        },

        _onCanvasMouseUp: function (ev) {
            this.isDragging = false;
            this.isDraggingImage = false;
            this.selectedCorner = null;
            if (this.isAdjustingImage) {
                this.canvas.style.cursor = 'grab';
            }
        },

        _updateCursor: function (x, y) {
            if (this.workflowState === 'frame_setup') {
                var corner = this._getCornerAtPosition(x, y);
                this.canvas.style.cursor = corner !== null ? 'grab' : 'default';
                return;
            }
            
            if (this.editMode === 'view') {
                this.canvas.style.cursor = 'default';
            } else if (this.editMode === 'move') {
                this.canvas.style.cursor = this._isInsideDoor(x, y) ? 'move' : 'default';
            } else if (this.editMode === 'resize') {
                var corner = this._getCornerAtPosition(x, y);
                this.canvas.style.cursor = corner !== null ? 'grab' : 'default';
            } else if (this.editMode === 'size') {
                this.canvas.style.cursor = this._isInsideDoor(x, y) ? 'zoom-in' : 'default';
            }
        },

        _getCornerAtPosition: function (x, y) {
            var threshold = 25;
            for (var i = 0; i < 4; i++) {
                var corner = this.doorPosition.corners[i];
                var dist = Math.sqrt(
                    Math.pow(x - corner.x, 2) + 
                    Math.pow(y - corner.y, 2)
                );
                if (dist < threshold) return i;
            }
            return null;
        },

        _isInsideDoor: function (x, y) {
            var corners = this.doorPosition.corners;
            var inside = false;
            for (var i = 0, j = 3; i < 4; j = i++) {
                var xi = corners[i].x, yi = corners[i].y;
                var xj = corners[j].x, yj = corners[j].y;
                var intersect = ((yi > y) !== (yj > y)) &&
                    (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
                if (intersect) inside = !inside;
            }
            return inside;
        },

        _getCenter: function () {
            return this._getCenterFromCorners(this.doorPosition.corners);
        },

        _getCenterFromCorners: function (corners) {
            var sumX = 0, sumY = 0;
            for (var i = 0; i < 4; i++) {
                sumX += corners[i].x;
                sumY += corners[i].y;
            }
            return {x: sumX / 4, y: sumY / 4};
        },

        _onUploadClick: function (ev) {
            ev.preventDefault();
            var fileInput = document.getElementById('houseImageInput');
            if (fileInput) {
                fileInput.click();
            }
        },

        _onHouseImageChange: function (ev) {
            var self = this;
            var file = ev.target.files[0];
            if (!file) return;
            
            if (file.size > 10 * 1024 * 1024) {
                self._showNotification('⚠️ File too large! Maximum size is 10MB.', 'warning');
                return;
            }
            
            if (!file.type.match('image.*')) {
                self._showNotification('⚠️ Please upload a valid image file!', 'warning');
                return;
            }
            
            var reader = new FileReader();
            reader.onload = function (e) {
                var img = new Image();
                img.onload = function () {
                    self.originalHouseImage = img;
                    self.isAdjustingImage = true;
                    self.workflowState = 'image_adjust';
                    
                    // SIMPAN TRANSFORMASI GAMBAR ASLI
                    self.imageTransform.originalWidth = img.width;
                    self.imageTransform.originalHeight = img.height;
                    
                    self._resetImageAdjustment();
                    
                    var placeholderText = document.getElementById('placeholderText');
                    
                    if (placeholderText) placeholderText.classList.add('d-none');
                    if (self.canvas) self.canvas.classList.remove('d-none');
                    
                    self._updateUIForWorkflowState();
                    
                    self._renderImageAdjustment();
                    self.canvas.style.cursor = 'grab';
                    
                    var sizeInfo = ' (' + img.width + 'x' + img.height + 'px)';
                self._showNotification('✅ Gambar berhasil dimuat!' + sizeInfo + ' Sesuaikan posisi dan zoom.', 'success');
                };
                img.onerror = function() {
                    self._showNotification('❌ Gagal memuat gambar. Silakan coba file lain.', 'danger');
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        },

        _resetImageAdjustment: function() {
            var imgWidth = this.originalHouseImage.width;
            var imgHeight = this.originalHouseImage.height;
            
            var targetWidth = this.CANVAS_WIDTH * 0.95;
            var targetHeight = this.CANVAS_HEIGHT * 0.95;
            
            var scaleX = targetWidth / imgWidth;
            var scaleY = targetHeight / imgHeight;
            
            this.imageScale = Math.min(scaleX, scaleY);
            
            if (imgWidth < 400 || imgHeight < 300) {
                this.imageScale = Math.max(this.imageScale, 1.0);
            }
            
            if (imgWidth > 2000 || imgHeight > 2000) {
                this.imageScale = Math.min(this.imageScale, 0.8);
            }
            
            var scaledWidth = imgWidth * this.imageScale;
            var scaledHeight = imgHeight * this.imageScale;
            this.imageOffsetX = (this.CANVAS_WIDTH - scaledWidth) / 2;
            this.imageOffsetY = (this.CANVAS_HEIGHT - scaledHeight) / 2;
            
            // UPDATE TRANSFORMASI
            this.imageTransform.scale = this.imageScale;
            this.imageTransform.offsetX = this.imageOffsetX;
            this.imageTransform.offsetY = this.imageOffsetY;
            this.imageTransform.displayWidth = scaledWidth;
            this.imageTransform.displayHeight = scaledHeight;
            
            var slider = document.getElementById('zoomSlider');
            if (slider) {
                slider.value = this.imageScale;
                slider.min = Math.min(0.1, this.imageScale * 0.5);
                slider.max = Math.max(3, this.imageScale * 2);
            }
            this._updateZoomDisplay();
        },

        _onZoomChange: function(ev) {
            this.imageScale = parseFloat(ev.target.value);
            
            // UPDATE TRANSFORMASI SCALE
            this.imageTransform.scale = this.imageScale;
            var scaledWidth = this.originalHouseImage.width * this.imageScale;
            var scaledHeight = this.originalHouseImage.height * this.imageScale;
            this.imageTransform.displayWidth = scaledWidth;
            this.imageTransform.displayHeight = scaledHeight;
            
            this._updateZoomDisplay();
            this._renderImageAdjustment();
        },

        _onZoomIn: function(ev) {
            ev.preventDefault();
            this.imageScale = Math.min(5, this.imageScale + 0.1);
            
            // UPDATE TRANSFORMASI SCALE
            this.imageTransform.scale = this.imageScale;
            var scaledWidth = this.originalHouseImage.width * this.imageScale;
            var scaledHeight = this.originalHouseImage.height * this.imageScale;
            this.imageTransform.displayWidth = scaledWidth;
            this.imageTransform.displayHeight = scaledHeight;
            
            var slider = document.getElementById('zoomSlider');
            if (slider) slider.value = this.imageScale;
            this._updateZoomDisplay();
            this._renderImageAdjustment();
        },

        _onZoomOut: function(ev) {
            ev.preventDefault();
            this.imageScale = Math.max(0.1, this.imageScale - 0.1);
            
            // UPDATE TRANSFORMASI SCALE
            this.imageTransform.scale = this.imageScale;
            var scaledWidth = this.originalHouseImage.width * this.imageScale;
            var scaledHeight = this.originalHouseImage.height * this.imageScale;
            this.imageTransform.displayWidth = scaledWidth;
            this.imageTransform.displayHeight = scaledHeight;
            
            var slider = document.getElementById('zoomSlider');
            if (slider) slider.value = this.imageScale;
            this._updateZoomDisplay();
            this._renderImageAdjustment();
        },

        _onResetImage: function(ev) {
            ev.preventDefault();
            this._resetImageAdjustment();
            this._renderImageAdjustment();
            this._showNotification('🔄 Image reset to optimal position.', 'info');
        },

        _onConfirmImage: function(ev) {
            ev.preventDefault();
            
            // SIMPAN TRANSFORMASI FINAL
            this.imageTransform.scale = this.imageScale;
            this.imageTransform.offsetX = this.imageOffsetX;
            this.imageTransform.offsetY = this.imageOffsetY;
            this.imageTransform.displayWidth = this.originalHouseImage.width * this.imageScale;
            this.imageTransform.displayHeight = this.originalHouseImage.height * this.imageScale;
            
            this._renderFinalImage();
            
            this.isAdjustingImage = false;
            this.canvas.style.cursor = 'default';
            
            this.workflowState = 'frame_setup';
            this._updateUIForWorkflowState();
            
            this._advancedDoorDetection();
            
            this._showNotification('✅ Gambar dikonfirmasi! Sekarang sesuaikan frame pintu menggunakan mode Reshape.', 'success');
        },

        _onConfirmFrame: function(ev) {
            ev.preventDefault();
            
            this.frameConfirmed = true;
            this.workflowState = 'door_selection';
            
            this._updateUIForWorkflowState();
            
            $('#catalogOverlay').fadeOut(300);
            $('.door-item-disabled').removeClass('door-item-disabled').css({
                'pointer-events': 'auto',
                'opacity': '1'
            }).find('img').css('filter', 'none');
            
            this._renderCanvas();
            
            this._showNotification('✅ Frame dikonfirmasi! Sekarang pilih pintu dari katalog.', 'success');
        },

        _onResetFrame: function(ev) {
            ev.preventDefault();
            this._setIntelligentDefault();
            this._renderCanvas();
            this._showNotification('🔄 Frame direset ke posisi default.', 'info');
        },

        _onBrightnessChange: function(ev) {
            this.doorBrightness = parseFloat(ev.target.value);
            this._updateBrightnessDisplay();
            if (this.selectedDoor && this.houseImage) {
                this._renderCanvas();
            }
        },
        
        _updateBrightnessDisplay: function() {
            var brightnessValue = document.getElementById('brightnessValue');
            if (brightnessValue) {
                var percentage = Math.round(this.doorBrightness * 100);
                brightnessValue.textContent = percentage + '%';
            }
        },

        _onRedetectDoor: function(ev) {
            ev.preventDefault();
            if (!this.houseImage) {
                this._showNotification('⚠️ Silahkan unggah gambar terlebih dahulu!', 'warning');
                return;
            }
            this._advancedDoorDetection();
        },

        _updateZoomDisplay: function() {
            var zoomValue = document.getElementById('zoomValue');
            if (zoomValue) {
                zoomValue.textContent = Math.round(this.imageScale * 100) + '%';
            }
        },

        _renderImageAdjustment: function() {
            if (!this.originalHouseImage) return;
            
            this.ctx.clearRect(0, 0, this.CANVAS_WIDTH, this.CANVAS_HEIGHT);
            
            var gradient = this.ctx.createLinearGradient(0, 0, this.CANVAS_WIDTH, this.CANVAS_HEIGHT);
           
            this.ctx.fillStyle = '#f5f5f5';
            this.ctx.fillRect(0, 0, this.CANVAS_WIDTH, this.CANVAS_HEIGHT);
            
            var imgWidth = this.originalHouseImage.width * this.imageScale;
            var imgHeight = this.originalHouseImage.height * this.imageScale;
            
            this.ctx.save();
            this.ctx.imageSmoothingEnabled = true;
            this.ctx.imageSmoothingQuality = 'high';
            this.ctx.drawImage(
                this.originalHouseImage,
                this.imageOffsetX,
                this.imageOffsetY,
                imgWidth,
                imgHeight
            );
            this.ctx.restore();
            
            this._drawGrid();
        },

        _drawGrid: function() {
            this.ctx.strokeStyle = 'rgba(212, 175, 55, 0.2)';
            this.ctx.lineWidth = 1;
            this.ctx.setLineDash([5, 5]);
            
            for (var x = 0; x < this.CANVAS_WIDTH; x += this.CANVAS_WIDTH / 3) {
                this.ctx.beginPath();
                this.ctx.moveTo(x, 0);
                this.ctx.lineTo(x, this.CANVAS_HEIGHT);
                this.ctx.stroke();
            }
            
            for (var y = 0; y < this.CANVAS_HEIGHT; y += this.CANVAS_HEIGHT / 3) {
                this.ctx.beginPath();
                this.ctx.moveTo(0, y);
                this.ctx.lineTo(this.CANVAS_WIDTH, y);
                this.ctx.stroke();
            }
            
            this.ctx.setLineDash([]);
        },

        _renderFinalImage: function() {
            var finalWidth = this.originalHouseImage.width * this.imageScale;
            var finalHeight = this.originalHouseImage.height * this.imageScale;
            
            var tempCanvas = document.createElement('canvas');
            tempCanvas.width = this.CANVAS_WIDTH;
            tempCanvas.height = this.CANVAS_HEIGHT;
            var tempCtx = tempCanvas.getContext('2d');
            
            tempCtx.fillStyle = '#ffffff';
            tempCtx.fillRect(0, 0, this.CANVAS_WIDTH, this.CANVAS_HEIGHT);
            
            tempCtx.imageSmoothingEnabled = true;
            tempCtx.imageSmoothingQuality = 'high';
            tempCtx.drawImage(
                this.originalHouseImage,
                this.imageOffsetX,
                this.imageOffsetY,
                finalWidth,
                finalHeight
            );
            
            var finalImg = new Image();
            var self = this;
            finalImg.onload = function() {
                self.houseImage = finalImg;
                self._renderCanvas();
            };
            finalImg.src = tempCanvas.toDataURL();
        },

        _updateUIForWorkflowState: function() {
            var saveBtn = document.getElementById('saveBtn');
            var doorCatalog = document.getElementById('doorCatalogBody');
            var editModes = document.querySelector('.card-footer');
            var framePanel = document.getElementById('frameSetupPanel');
            var adjustPanel = document.getElementById('imageAdjustPanel');
            var brightnessControl = document.getElementById('brightnessControl');
            
            var prevPageBtn = document.getElementById('prevPageBtn');
            var nextPageBtn = document.getElementById('nextPageBtn');
            var catalogOverlay = document.getElementById('catalogOverlay');
            
            if (adjustPanel) adjustPanel.classList.add('d-none');
            if (framePanel) framePanel.classList.add('d-none');
            if (brightnessControl) brightnessControl.classList.add('d-none');
            
            if (this.workflowState === 'initial') {
                if (saveBtn) saveBtn.setAttribute('disabled', 'disabled');
                if (doorCatalog) {
                    doorCatalog.style.opacity = '0.5';
                    doorCatalog.style.pointerEvents = 'none';
                }
                if (editModes) editModes.style.display = 'none';
                
                if (prevPageBtn) {
                    prevPageBtn.setAttribute('disabled', 'disabled');
                    prevPageBtn.style.opacity = '0.3';
                    prevPageBtn.style.cursor = 'not-allowed';
                }
                if (nextPageBtn) {
                    nextPageBtn.setAttribute('disabled', 'disabled');
                    nextPageBtn.style.opacity = '0.3';
                    nextPageBtn.style.cursor = 'not-allowed';
                }
                
            } else if (this.workflowState === 'image_adjust') {
                if (adjustPanel) adjustPanel.classList.remove('d-none');
                if (saveBtn) saveBtn.setAttribute('disabled', 'disabled');
                if (doorCatalog) {
                    doorCatalog.style.opacity = '0.5';
                    doorCatalog.style.pointerEvents = 'none';
                }
                if (editModes) editModes.style.display = 'none';
                
                if (prevPageBtn) {
                    prevPageBtn.setAttribute('disabled', 'disabled');
                    prevPageBtn.style.opacity = '0.3';
                    prevPageBtn.style.cursor = 'not-allowed';
                }
                if (nextPageBtn) {
                    nextPageBtn.setAttribute('disabled', 'disabled');
                    nextPageBtn.style.opacity = '0.3';
                    nextPageBtn.style.cursor = 'not-allowed';
                }
                
            } else if (this.workflowState === 'frame_setup') {
                if (framePanel) framePanel.classList.remove('d-none');
                if (saveBtn) saveBtn.setAttribute('disabled', 'disabled');
                if (doorCatalog) {
                    doorCatalog.style.opacity = '0.5';
                    doorCatalog.style.pointerEvents = 'none';
                }
                if (editModes) editModes.style.display = 'block';
                
                if (prevPageBtn) {
                    prevPageBtn.setAttribute('disabled', 'disabled');
                    prevPageBtn.style.opacity = '0.3';
                    prevPageBtn.style.cursor = 'not-allowed';
                }
                if (nextPageBtn) {
                    nextPageBtn.setAttribute('disabled', 'disabled');
                    nextPageBtn.style.opacity = '0.3';
                    nextPageBtn.style.cursor = 'not-allowed';
                }
                
                this.editMode = 'resize';
                $('[data-mode]').removeClass('active');
                $('[data-mode="resize"]').addClass('active');
                
                $('[data-mode]').not('[data-mode="resize"]').prop('disabled', true).addClass('disabled').css('opacity', '0.3');
                $('[data-mode="resize"]').prop('disabled', false).removeClass('disabled').css('opacity', '1');
                
            } else if (this.workflowState === 'door_selection') {
                if (brightnessControl) brightnessControl.classList.remove('d-none');
                if (saveBtn) saveBtn.removeAttribute('disabled');
                if (doorCatalog) {
                    doorCatalog.style.opacity = '1';
                    doorCatalog.style.pointerEvents = 'auto';
                }
                if (editModes) editModes.style.display = 'block';
                
                if (catalogOverlay) catalogOverlay.style.display = 'none';
                
                if (prevPageBtn) {
                    prevPageBtn.style.opacity = '1';
                    prevPageBtn.style.cursor = 'pointer';
                    if (this.currentPage > 1) {
                        prevPageBtn.removeAttribute('disabled');
                    } else {
                        prevPageBtn.setAttribute('disabled', 'disabled');
                    }
                }
                if (nextPageBtn) {
                    nextPageBtn.style.opacity = '1';
                    nextPageBtn.style.cursor = 'pointer';
                    if (this.currentPage < this.totalPages) {
                        nextPageBtn.removeAttribute('disabled');
                    } else {
                        nextPageBtn.setAttribute('disabled', 'disabled');
                    }
                }
                
                $('.door-item-disabled').removeClass('door-item-disabled').css({
                    'pointer-events': 'auto',
                    'opacity': '1'
                }).find('img').css('filter', 'none');
                
                $('[data-mode]').prop('disabled', false).removeClass('disabled').css('opacity', '1');
                
                this.editMode = 'view';
                $('[data-mode]').removeClass('active');
                $('[data-mode="view"]').addClass('active');
            }
        },

        _advancedDoorDetection: function() {
            var self = this;
            
            this._showNotification('🔍 Menganalisis gambar dengan deteksi perspektif', 'info');
            
            setTimeout(function() {
                var result = self._mlKitStyleDetection();
                
                if (result.success && result.confidence > 0.70) {
                    self.detectedDoorRegion = result;
                    self.doorPosition.corners = result.corners;
                    self.detectionConfidence = result.confidence;
                    self.perspectiveAngle = result.perspectiveAngle || 0;
                    self.doorOrientation = result.orientation || 'front';
                    
                    self._renderCanvas();
                    
                    var orientationText = self.doorOrientation === 'front' ? 'Frontal' : 
                                        (self.doorOrientation === 'left' ? 'Left Angle' : 'Right Angle');
                    var angleText = Math.abs(self.perspectiveAngle) > 5 ? 
                                   ' | Angle: ' + Math.abs(self.perspectiveAngle).toFixed(1) + '°' : '';
                    
                    self._showNotification(
                        '✅ Frame pintu terdeteksi!\n' +
                        'Keyakinan: ' + (result.confidence * 100).toFixed(1) + '%\n' +
                        'Tampilan: ' + orientationText + angleText + '\n' +
                        'Sesuaikan sudut menggunakan mode Reshape.', 
                        'success'
                    );
                } else {
                    self._setIntelligentDefault();
                    self._renderCanvas();
                    self._showNotification(
                        '⚠️ Deteksi pintu tidak pasti (Keyakinan: ' + (result.confidence * 100).toFixed(1) + '%)\n' +
                        'Menggunakan default pintar. Sesuaikan sudut frame secara manual.', 
                        'warning'
                    );
                }
            }, 1000);
        },

        _mlKitStyleDetection: function() {
            if (!this.houseImage) {
                return {success: false, confidence: 0};
            }
            
            var w = this.CANVAS_WIDTH;
            var h = this.CANVAS_HEIGHT;
            
            var tempCanvas = document.createElement('canvas');
            tempCanvas.width = w;
            tempCanvas.height = h;
            var tempCtx = tempCanvas.getContext('2d');
            tempCtx.drawImage(this.houseImage, 0, 0);
            
            var imageData = tempCtx.getImageData(0, 0, w, h);
            
            var stage1 = this._detectEdgesMultiScale(imageData);
            var stage2 = this._findRectangularRegions(stage1, w, h);
            var stage3 = this._analyzePerspective(stage2, w, h);
            var stage4 = this._classifyDoorCandidates(stage3, imageData, w, h);
            var stage5 = this._refineDoorBoundaries(stage4, imageData, w, h);
            
            if (stage5.length > 0) {
                var bestDoor = stage5[0];
                return {
                    success: true,
                    confidence: bestDoor.confidence,
                    corners: bestDoor.corners,
                    doorType: bestDoor.type,
                    features: bestDoor.features,
                    perspectiveAngle: bestDoor.perspectiveAngle,
                    orientation: bestDoor.orientation
                };
            }
            
            return {success: false, confidence: 0.5};
        },

        _detectEdgesMultiScale: function(imageData) {
            var w = imageData.width;
            var h = imageData.height;
            var data = imageData.data;
            var edges = [];
            
            for (var y = 3; y < h - 3; y += 2) {
                for (var x = 3; x < w - 3; x += 2) {
                    var gx = 0, gy = 0;
                    
                    for (var ky = -2; ky <= 2; ky++) {
                        for (var kx = -2; kx <= 2; kx++) {
                            var idx = ((y + ky) * w + (x + kx)) * 4;
                            var gray = (data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114);
                            
                            var weight = Math.exp(-(kx * kx + ky * ky) / 8);
                            gx += gray * kx * weight;
                            gy += gray * ky * weight;
                        }
                    }
                    
                    var magnitude = Math.sqrt(gx * gx + gy * gy);
                    var angle = Math.atan2(gy, gx) * 180 / Math.PI;
                    
                    var isVertical = Math.abs(Math.abs(angle) - 90) < 30;
                    var isHorizontal = Math.abs(angle) < 30 || Math.abs(angle) > 150;
                    
                    if (magnitude > 25) {
                        edges.push({
                            x: x,
                            y: y,
                            magnitude: magnitude,
                            angle: angle,
                            isVertical: isVertical,
                            isHorizontal: isHorizontal,
                            strength: magnitude * (isVertical ? 1.8 : (isHorizontal ? 1.3 : 1.0))
                        });
                    }
                }
            }
            
            return edges;
        },

        _findRectangularRegions: function(edges, w, h) {
            var regions = [];
            
            var verticalEdges = edges.filter(function(e) { return e.isVertical; });
            var horizontalEdges = edges.filter(function(e) { return e.isHorizontal; });
            
            var verticalLines = this._groupEdgesIntoLines(verticalEdges, w, h, true);
            var horizontalLines = this._groupEdgesIntoLines(horizontalEdges, w, h, false);
            
            for (var i = 0; i < verticalLines.length; i++) {
                for (var j = i + 1; j < verticalLines.length; j++) {
                    var left = verticalLines[i];
                    var right = verticalLines[j];
                    
                    var width = Math.abs(left.x - right.x);
                    if (width < w * 0.06) continue;
                    if (width > w * 0.7) continue;
                    
                    var topLine = this._findClosestHorizontalLine(horizontalLines, Math.min(left.y1, right.y1), 'above');
                    var bottomLine = this._findClosestHorizontalLine(horizontalLines, Math.max(left.y2, right.y2), 'below');
                    
                    if (topLine && bottomLine) {
                        var height = Math.abs(bottomLine.y - topLine.y);
                        
                        var region = {
                            left: left,
                            right: right,
                            top: topLine,
                            bottom: bottomLine,
                            width: width,
                            height: height,
                            centerX: (left.x + right.x) / 2,
                            centerY: (topLine.y + bottomLine.y) / 2,
                            strength: (left.strength + right.strength + topLine.strength + bottomLine.strength) / 4
                        };
                        
                        region.aspectRatio = height / width;
                        regions.push(region);
                    }
                }
            }
            
            return regions;
        },

        _groupEdgesIntoLines: function(edges, w, h, isVertical) {
            var lines = [];
            var gridSize = 10;
            var grid = {};
            
            edges.forEach(function(edge) {
                var key = isVertical ? 
                    Math.floor(edge.x / gridSize) : 
                    Math.floor(edge.y / gridSize);
                
                if (!grid[key]) grid[key] = [];
                grid[key].push(edge);
            });
            
            Object.keys(grid).forEach(function(key) {
                var points = grid[key];
                var minPoints = isVertical ? h / (gridSize * 2) : w / (gridSize * 2);
                
                if (points.length > minPoints) {
                    if (isVertical) {
                        var avgX = points.reduce(function(sum, p) { return sum + p.x; }, 0) / points.length;
                        var minY = Math.min.apply(null, points.map(function(p) { return p.y; }));
                        var maxY = Math.max.apply(null, points.map(function(p) { return p.y; }));
                        var totalStrength = points.reduce(function(sum, p) { return sum + p.strength; }, 0);
                        
                        lines.push({
                            x: avgX,
                            y1: minY,
                            y2: maxY,
                            height: maxY - minY,
                            strength: totalStrength / points.length,
                            continuity: points.length
                        });
                    } else {
                        var avgY = points.reduce(function(sum, p) { return sum + p.y; }, 0) / points.length;
                        var minX = Math.min.apply(null, points.map(function(p) { return p.x; }));
                        var maxX = Math.max.apply(null, points.map(function(p) { return p.x; }));
                        var totalStrength = points.reduce(function(sum, p) { return sum + p.strength; }, 0);
                        
                        lines.push({
                            y: avgY,
                            x1: minX,
                            x2: maxX,
                            width: maxX - minX,
                            strength: totalStrength / points.length,
                            continuity: points.length
                        });
                    }
                }
            });
            
            lines.sort(function(a, b) { return b.strength - a.strength; });
            return lines;
        },

        _findClosestHorizontalLine: function(lines, targetY, direction) {
            var closest = null;
            var minDistance = Infinity;
            
            for (var i = 0; i < lines.length; i++) {
                var line = lines[i];
                var distance = direction === 'above' ? 
                    targetY - line.y : 
                    line.y - targetY;
                
                if (distance > 0 && distance < minDistance && distance < 200) {
                    minDistance = distance;
                    closest = line;
                }
            }
            
            return closest;
        },

        _analyzePerspective: function(regions, w, h) {
            var analyzedRegions = [];
            
            for (var i = 0; i < regions.length; i++) {
                var region = regions[i];
                
                var leftHeight = region.left.height;
                var rightHeight = region.right.height;
                var heightDiff = Math.abs(leftHeight - rightHeight);
                var avgHeight = (leftHeight + rightHeight) / 2;
                
                var perspectiveRatio = heightDiff / avgHeight;
                var hasPerspective = perspectiveRatio > 0.1;
                
                var perspectiveAngle = 0;
                var orientation = 'front';
                
                if (hasPerspective) {
                    perspectiveAngle = Math.atan(heightDiff / region.width) * 180 / Math.PI;
                    
                    if (leftHeight > rightHeight) {
                        orientation = 'left';
                        perspectiveAngle = -perspectiveAngle;
                    } else {
                        orientation = 'right';
                    }
                }
                
                var topWidth = Math.abs(region.top.x2 - region.top.x1);
                var bottomWidth = Math.abs(region.bottom.x2 - region.bottom.x1);
                var widthDiff = Math.abs(topWidth - bottomWidth);
                var isTrapezoid = widthDiff > region.width * 0.15;
                
                analyzedRegions.push({
                    region: region,
                    hasPerspective: hasPerspective,
                    perspectiveAngle: perspectiveAngle,
                    orientation: orientation,
                    isTrapezoid: isTrapezoid,
                    perspectiveScore: hasPerspective ? 0.9 : 1.0
                });
            }
            
            return analyzedRegions;
        },

        _classifyDoorCandidates: function(analyzedRegions, imageData, w, h) {
            var candidates = [];
            var data = imageData.data;
            
            for (var i = 0; i < analyzedRegions.length; i++) {
                var analyzed = analyzedRegions[i];
                var region = analyzed.region;
                
                var widthRatio = region.width / w;
                var heightRatio = region.height / h;
                var aspectRatio = region.aspectRatio;
                
                if (widthRatio < 0.06 || widthRatio > 0.65) continue;
                if (heightRatio < 0.2 || heightRatio > 0.9) continue;
                if (aspectRatio < 1.2 || aspectRatio > 4.5) continue;
                
                var analysis = this._analyzeRegionContent(
                    data, w, h,
                    region.left.x, region.right.x,
                    region.top.y, region.bottom.y
                );
                
                var doorType = 'standard';
                if (aspectRatio > 3.0) doorType = 'tall';
                else if (aspectRatio < 1.8) doorType = 'wide';
                else if (analysis.hasPanels) doorType = 'paneled';
                else if (analysis.hasGlass) doorType = 'glass';
                
                var positionScore = this._calculatePositionScore(region, w, h);
                var dimensionScore = this._calculateDimensionScore(region, aspectRatio);
                var contentScore = analysis.doorLikelihood;
                var edgeScore = Math.min(1.0, region.strength / 100);
                var perspectiveScore = analyzed.perspectiveScore;
                
                var confidence = (
                    positionScore * 0.25 +
                    dimensionScore * 0.25 +
                    contentScore * 0.30 +
                    edgeScore * 0.15 +
                    perspectiveScore * 0.05
                );
                
                if (region.left.continuity > h * 0.35 && region.right.continuity > h * 0.35) {
                    confidence *= 1.12;
                }
                
                var corners = this._calculatePerspectiveCorners(
                    region, 
                    analyzed.hasPerspective,
                    analyzed.orientation
                );
                
                candidates.push({
                    region: region,
                    confidence: Math.min(0.98, confidence),
                    type: doorType,
                    features: analysis,
                    corners: corners,
                    perspectiveAngle: analyzed.perspectiveAngle,
                    orientation: analyzed.orientation,
                    hasPerspective: analyzed.hasPerspective
                });
            }
            
            candidates.sort(function(a, b) { return b.confidence - a.confidence; });
            
            return candidates;
        },

        _calculatePerspectiveCorners: function(region, hasPerspective, orientation) {
            var corners = [
                {x: region.left.x, y: region.top.y},
                {x: region.right.x, y: region.top.y},
                {x: region.right.x, y: region.bottom.y},
                {x: region.left.x, y: region.bottom.y}
            ];
            
            if (hasPerspective) {
                if (orientation === 'left') {
                    corners[0].y = region.left.y1;
                    corners[3].y = region.left.y2;
                    corners[1].y = region.right.y1;
                    corners[2].y = region.right.y2;
                } else if (orientation === 'right') {
                    corners[1].y = region.right.y1;
                    corners[2].y = region.right.y2;
                    corners[0].y = region.left.y1;
                    corners[3].y = region.left.y2;
                }
            }
            
            return corners;
        },

        _analyzeRegionContent: function(data, w, h, x1, x2, y1, y2) {
            var samples = 0;
            var darkPixels = 0;
            var totalBrightness = 0;
            var colorVariance = 0;
            var verticalEdges = 0;
            var horizontalEdges = 0;
            
            var sampleStep = 4;
            var prevGray = 0;
            
            for (var y = Math.max(0, Math.floor(y1)); y < Math.min(h, Math.ceil(y2)); y += sampleStep) {
                for (var x = Math.max(0, Math.floor(x1)); x < Math.min(w, Math.ceil(x2)); x += sampleStep) {
                    var idx = (y * w + x) * 4;
                    var r = data[idx];
                    var g = data[idx + 1];
                    var b = data[idx + 2];
                    
                    var gray = r * 0.299 + g * 0.587 + b * 0.114;
                    totalBrightness += gray;
                    
                    if (gray < 100) darkPixels++;
                    
                    var colorDiff = Math.abs(r - g) + Math.abs(g - b) + Math.abs(b - r);
                    colorVariance += colorDiff;
                    
                    if (samples > 0) {
                        var grayDiff = Math.abs(gray - prevGray);
                        if (grayDiff > 30) {
                            if (x % sampleStep === 0) verticalEdges++;
                            else horizontalEdges++;
                        }
                    }
                    prevGray = gray;
                    
                    samples++;
                }
            }
            
            if (samples === 0) samples = 1;
            
            var avgBrightness = totalBrightness / samples;
            var darkRatio = darkPixels / samples;
            var avgColorVariance = colorVariance / samples;
            
            var isDark = avgBrightness < 120;
            var hasContrast = avgColorVariance > 15;
            var hasPanels = horizontalEdges > samples * 0.08;
            var hasGlass = avgBrightness > 140 && hasContrast;
            var hasFrame = verticalEdges > samples * 0.12;
            
            var doorLikelihood = 0;
            if (isDark) doorLikelihood += 0.3;
            if (hasFrame) doorLikelihood += 0.3;
            if (hasPanels) doorLikelihood += 0.2;
            if (darkRatio > 0.4) doorLikelihood += 0.2;
            
            return {
                doorLikelihood: Math.min(1.0, doorLikelihood),
                avgBrightness: avgBrightness,
                darkRatio: darkRatio,
                hasPanels: hasPanels,
                hasGlass: hasGlass,
                hasFrame: hasFrame,
                contrast: avgColorVariance
            };
        },

        _calculatePositionScore: function(region, w, h) {
            var centerX = region.centerX;
            var centerY = region.centerY;
            var bottom = region.bottom.y;
            
            var horizontalScore = 1 - Math.abs(centerX - w/2) / (w/2);
            var verticalScore = bottom > h * 0.5 ? 1.0 : bottom / (h * 0.5);
            var centerVerticalScore = centerY > h * 0.4 ? 1.0 : centerY / (h * 0.4);
            
            return (horizontalScore * 0.4 + verticalScore * 0.4 + centerVerticalScore * 0.2);
        },

        _calculateDimensionScore: function(region, aspectRatio) {
            var idealAspectRatio = 2.2;
            var aspectScore = 1 - Math.abs(aspectRatio - idealAspectRatio) / 2.0;
            aspectScore = Math.max(0, Math.min(1, aspectScore));
            
            var widthScore = 1.0;
            if (region.width < 60) widthScore *= 0.7;
            if (region.width > 450) widthScore *= 0.8;
            
            return (aspectScore * 0.7 + widthScore * 0.3);
        },

        _refineDoorBoundaries: function(candidates, imageData, w, h) {
            var refined = [];
            
            for (var i = 0; i < Math.min(3, candidates.length); i++) {
                var candidate = candidates[i];
                var corners = candidate.corners;
                
                var refinedCorners = [];
                for (var j = 0; j < 4; j++) {
                    var corner = corners[j];
                    var refinedCorner = this._refineCorner(
                        imageData, w, h, 
                        corner.x, corner.y, 
                        j
                    );
                    refinedCorners.push(refinedCorner);
                }
                
                var margin = candidate.region.width * 0.015;
                refinedCorners[0].x = Math.max(0, refinedCorners[0].x - margin);
                refinedCorners[0].y = Math.max(0, refinedCorners[0].y - margin);
                refinedCorners[1].x = Math.min(w, refinedCorners[1].x + margin);
                refinedCorners[1].y = Math.max(0, refinedCorners[1].y - margin);
                refinedCorners[2].x = Math.min(w, refinedCorners[2].x + margin);
                refinedCorners[2].y = Math.min(h, refinedCorners[2].y + margin);
                refinedCorners[3].x = Math.max(0, refinedCorners[3].x - margin);
                refinedCorners[3].y = Math.min(h, refinedCorners[3].y + margin);
                
                refined.push({
                    confidence: candidate.confidence,
                    corners: refinedCorners,
                    type: candidate.type,
                    features: candidate.features,
                    perspectiveAngle: candidate.perspectiveAngle,
                    orientation: candidate.orientation
                });
            }
            
            return refined;
        },

        _refineCorner: function(imageData, w, h, x, y, cornerIndex) {
            var data = imageData.data;
            var searchRadius = 18;
            var bestX = x;
            var bestY = y;
            var maxGradient = 0;
            
            for (var dy = -searchRadius; dy <= searchRadius; dy += 2) {
                for (var dx = -searchRadius; dx <= searchRadius; dx += 2) {
                    var nx = Math.round(x + dx);
                    var ny = Math.round(y + dy);
                    
                    if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                    
                    var gradient = this._calculateGradientAt(data, w, h, nx, ny);
                    
                    if (gradient > maxGradient) {
                        maxGradient = gradient;
                        bestX = nx;
                        bestY = ny;
                    }
                }
            }
            
            return {x: bestX, y: bestY};
        },

        _calculateGradientAt: function(data, w, h, x, y) {
            if (x < 1 || x >= w - 1 || y < 1 || y >= h - 1) return 0;
            
            var idx = (y * w + x) * 4;
            var gray = data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
            
            var gx = 0, gy = 0;
            for (var dy = -1; dy <= 1; dy++) {
                for (var dx = -1; dx <= 1; dx++) {
                    var nidx = ((y + dy) * w + (x + dx)) * 4;
                    var ngray = data[nidx] * 0.299 + data[nidx + 1] * 0.587 + data[nidx + 2] * 0.114;
                    gx += ngray * dx;
                    gy += ngray * dy;
                }
            }
            
            return Math.sqrt(gx * gx + gy * gy);
        },

        _setIntelligentDefault: function() {
            var w = this.CANVAS_WIDTH;
            var h = this.CANVAS_HEIGHT;
            
            var doorWidth = w * 0.20;
            var doorHeight = doorWidth * 2.4;
            var doorX = (w - doorWidth) / 2;
            var doorY = h * 0.52 - doorHeight / 2;
            
            this.doorPosition.corners = [
                {x: doorX, y: doorY},
                {x: doorX + doorWidth, y: doorY},
                {x: doorX + doorWidth, y: doorY + doorHeight},
                {x: doorX, y: doorY + doorHeight}
            ];
            
            this.detectionConfidence = 0.5;
            this.perspectiveAngle = 0;
            this.doorOrientation = 'front';
        },

        _onSaveClick: function (ev) {
            ev.preventDefault();
            
            if (!this.originalHouseImage || !this.selectedDoor) {
                this._showNotification('⚠️ Silakan unggah gambar dan pilih pintu!', 'warning');
                return;
            }
            
            var saveCanvas = document.createElement('canvas');
            saveCanvas.width = this.imageTransform.originalWidth;
            saveCanvas.height = this.imageTransform.originalHeight;
            var saveCtx = saveCanvas.getContext('2d');
            
            saveCtx.imageSmoothingEnabled = true;
            saveCtx.imageSmoothingQuality = 'high';
            
            saveCtx.drawImage(
                this.originalHouseImage,
                0, 0,
                saveCanvas.width,
                saveCanvas.height
            );

            var scaleToOriginalX = this.imageTransform.originalWidth / this.imageTransform.displayWidth;
            var scaleToOriginalY = this.imageTransform.originalHeight / this.imageTransform.displayHeight;
            
            var offsetInOriginalX = -this.imageTransform.offsetX * scaleToOriginalX;
            var offsetInOriginalY = -this.imageTransform.offsetY * scaleToOriginalY;
            
            var scaledCorners = [];
            for (var i = 0; i < 4; i++) {
                var corner = this.doorPosition.corners[i];
                var originalX = (corner.x * scaleToOriginalX) + offsetInOriginalX;
                var originalY = (corner.y * scaleToOriginalY) + offsetInOriginalY;
                scaledCorners.push({ x: originalX, y: originalY });
            }
            
            this._drawDoorWithPerspectiveOnSaveCanvas(
                saveCtx, 
                this.selectedDoor, 
                scaledCorners,
                saveCanvas.width,
                saveCanvas.height,
                this.doorBrightness
            );

            if (this.selectedDoorData) {
                var detailsScale = Math.max(saveCanvas.width / this.CANVAS_WIDTH, saveCanvas.height / this.CANVAS_HEIGHT);
                this._drawProductDetailsOnCanvas(saveCtx, detailsScale);
            }
            
            var link = document.createElement('a');
            var timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
            link.download = 'fortress_tryon_' + timestamp + '.png';
            link.href = saveCanvas.toDataURL('image/png', 1.0);
            link.click();
            
            this._showNotification('✅ Gambar berhasil disimpan ' + saveCanvas.width + 'x' + saveCanvas.height + 'px!', 'success');
        },
        
        _drawProductDetailsOnCanvas: function(ctx, scale) {
            if (!this.selectedDoorData) return;
            
            var padding = 15 * scale;
            var x = padding;
            var y = padding;
            var maxWidth = 280 * scale;
            var boxHeight = ((this.selectedDoorData.color || this.selectedDoorData.handle) ? 105 : 85) * scale;
            
            ctx.save();
            ctx.fillStyle = 'rgba(26, 26, 26, 0.85)';
            ctx.strokeStyle = '#d4af37';
            ctx.lineWidth = 2 * scale;
            
            ctx.fillRect(x, y, maxWidth, boxHeight);
            ctx.strokeRect(x, y, maxWidth, boxHeight);
            
            var currentY = y + (25 * scale);
            
            // Product alias name
            ctx.fillStyle = '#d4af37';
            ctx.font = 'bold ' + (16 * scale) + 'px Arial';
            ctx.textAlign = 'left';
            ctx.fillText(this.selectedDoorData.alias_name || this.selectedDoorData.name, x + (10 * scale), currentY);
            currentY += (20 * scale);
            
            // Variant info
            if (this.selectedDoorData.color || this.selectedDoorData.handle) {
                var variantText = [this.selectedDoorData.color, this.selectedDoorData.handle].filter(Boolean).join(' | ');
                ctx.fillStyle = '#ffd700';
                ctx.font = (11 * scale) + 'px Arial';
                ctx.fillText(variantText, x + (10 * scale), currentY);
                currentY += (20 * scale);
            }
            
            // Category
            ctx.fillStyle = '#ffffff';
            ctx.font = (12 * scale) + 'px Arial';
            ctx.fillText('Kategori: ' + this.selectedDoorData.category, x + (10 * scale), currentY);
            currentY += (25 * scale);
            
            // Price
            ctx.fillStyle = '#ffd700';
            ctx.font = 'bold ' + (18 * scale) + 'px Arial';
            var priceText = this.selectedDoorData.currency + ' ' + this.selectedDoorData.price.toFixed(2);
            ctx.fillText(priceText, x + (10 * scale), currentY);
            
            ctx.restore();
        },

        _drawDoorWithPerspectiveOnSaveCanvas: function(ctx, doorImage, corners, canvasWidth, canvasHeight, brightness) {
            var tempCanvas = document.createElement('canvas');
            tempCanvas.width = canvasWidth;
            tempCanvas.height = canvasHeight;
            var tempCtx = tempCanvas.getContext('2d');
            
            tempCtx.imageSmoothingEnabled = true;
            tempCtx.imageSmoothingQuality = 'high';
            
            var doorWidth = doorImage.width;
            var doorHeight = doorImage.height;
            
            var frameHeight = Math.max(
                Math.abs(corners[3].y - corners[0].y),
                Math.abs(corners[2].y - corners[1].y)
            );
            
            var scaleFactor = Math.max(canvasWidth / 800, canvasHeight / 600);
            var stripsPerPixel = 2.5 * scaleFactor; 
            var strips = Math.floor(frameHeight * stripsPerPixel);
            strips = Math.max(500, Math.min(4000, strips)); 
            
            var stripHeight = doorHeight / strips;
            
            tempCtx.globalCompositeOperation = 'source-over';
            
            for (var i = 0; i < strips; i++) {
                var t1 = i / strips;
                var t2 = (i + 1) / strips;
                
                var overlap = 4.0; 
                t2 = Math.min(1, t2 + overlap / strips);
                
                var topLeft = {
                    x: corners[0].x + (corners[3].x - corners[0].x) * t1,
                    y: corners[0].y + (corners[3].y - corners[0].y) * t1
                };
                var topRight = {
                    x: corners[1].x + (corners[2].x - corners[1].x) * t1,
                    y: corners[1].y + (corners[2].y - corners[1].y) * t1
                };
                var bottomLeft = {
                    x: corners[0].x + (corners[3].x - corners[0].x) * t2,
                    y: corners[0].y + (corners[3].y - corners[0].y) * t2
                };
                
                var sx = 0;
                var sy = i * stripHeight;
                var sw = doorWidth;
                var sh = stripHeight * (1 + overlap / strips);
                
                if (sy + sh > doorHeight) {
                    sh = doorHeight - sy;
                }
                
                tempCtx.save();
                
                tempCtx.globalAlpha = 1.0;
                
                var dx1 = topRight.x - topLeft.x;
                var dy1 = topRight.y - topLeft.y;
                var dx2 = bottomLeft.x - topLeft.x;
                var dy2 = bottomLeft.y - topLeft.y;
                
                tempCtx.transform(
                    dx1 / doorWidth,
                    dy1 / doorWidth,
                    dx2 / (stripHeight * (1 + overlap / strips)),
                    dy2 / (stripHeight * (1 + overlap / strips)),
                    topLeft.x,
                    topLeft.y
                );
                
                tempCtx.imageSmoothingEnabled = true;
                tempCtx.imageSmoothingQuality = 'high';
                
                tempCtx.drawImage(
                    this.selectedDoor,
                    sx, sy, sw, sh,
                    0, 0, doorWidth, stripHeight * (1 + overlap / strips)
                );

                tempCtx.restore();
            }
            
            if (brightness !== undefined && brightness !== 1.0) {
                var saveImageData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
                var savePixels = saveImageData.data;
                
                for (var p = 0; p < savePixels.length; p += 4) {
                    if (savePixels[p + 3] > 0) {
                        savePixels[p] = Math.min(255, savePixels[p] * brightness);
                        savePixels[p + 1] = Math.min(255, savePixels[p + 1] * brightness);
                        savePixels[p + 2] = Math.min(255, savePixels[p + 2] * brightness);
                    }
                }
                
                tempCtx.putImageData(saveImageData, 0, 0);
            }

            ctx.save();

            var shadowIntensity = 0.3;
            if (this.doorOrientation === 'left' || this.doorOrientation === 'right') {
                shadowIntensity = 0.4;
            }

            var shadowScale = Math.max(canvasWidth, canvasHeight) / 800;

            ctx.shadowColor = 'rgba(0, 0, 0, ' + shadowIntensity + ')';
            ctx.shadowBlur = 30 * shadowScale;
            ctx.shadowOffsetX = (this.doorOrientation === 'left' ? -8 : 12) * shadowScale;
            ctx.shadowOffsetY = 12 * shadowScale;

            ctx.globalAlpha = 1.0;
            ctx.globalCompositeOperation = 'source-over';

            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';

            ctx.drawImage(tempCanvas, 0, 0);

            ctx.restore();
        },

        _onDoorSelect: function (ev) {
            var self = this;
            var $target = $(ev.currentTarget);

            if (this.workflowState !== 'door_selection') {
                this._showNotification('⚠️ Silakan konfirmasi frame pintu terlebih dahulu!', 'warning');
                return;
            }

            $('.door-item').removeClass('selected');
            $target.addClass('selected');

            var doorImageUrl = $target.data('door-image');
            var doorName = $target.data('door-name');
            var doorAlias = $target.data('door-alias') || doorName;
            var doorPrice = parseFloat($target.data('door-price')) || 0;
            var doorCurrency = $target.data('door-currency') || '';
            var doorCategory = $target.data('door-category') || '';
            var doorCategoryId = $target.data('door-category-id') || '';
            var doorColor = $target.data('door-color') || '';
            var doorHandle = $target.data('door-handle') || '';
            var doorColorId = $target.data('door-color-id') || '';
            var doorHandleId = $target.data('door-handle-id') || '';

            // Set placeholder selection data immediately (include id)
            self.selectedDoorData = {
                id: $target.data('door-id') || null,
                name: doorName,
                alias_name: doorAlias,
                price: doorPrice,
                currency: doorCurrency,
                category: doorCategory,
                category_id: doorCategoryId,
                color: doorColor,
                handle: doorHandle,
                color_id: doorColorId,
                handle_id: doorHandleId
            };

            console.log('[TryOn] _onDoorSelect - initial', {
                alias: doorAlias,
                doorId: $target.data('door-id'),
                colorId: doorColorId,
                handleId: doorHandleId,
                workflowState: this.workflowState
            });

            self.selectedDoorAliasName = doorAlias;
            self.currentColor = doorColorId || null;
            self.currentHandle = doorHandleId || null;
            self.currentCategory = doorCategoryId || null;

            // We're about to fetch authoritative door detail from server — mark dropdown updating
            // Do NOT set active classes here to avoid showing incorrect temporary defaults.
            self.isUpdatingDropdown = true;
            $('#variantSelector').slideDown(300);

            $('#variantSelector').slideDown(300);

            setTimeout(function() {
                self.isUpdatingDropdown = false;
            }, 100);

            // Fetch available variants for this alias and hide/show buttons
            try {
                self._rpc({
                    route: '/tryon/api/alias_variants',
                    params: { alias_name: self.selectedDoorData.alias_name }
                }).then(function (res) {
                    if (res && res.success) {
                        var availableColors = res.colors || [];
                        var availableHandles = res.handles || [];

                        if (!availableColors || availableColors.length === 0) {
                            $('#colorButtons').hide();
                        } else {
                            $('#colorButtons').show();
                            $('#colorButtons .btn-variant').each(function () {
                                var $b = $(this);
                                var cid = $b.data('color-id');
                                if (!cid || cid === '') return; // keep default/all
                                if (availableColors.indexOf(parseInt(cid)) === -1) {
                                    $b.hide();
                                } else {
                                    $b.show();
                                }
                            });
                        }

                        if (!availableHandles || availableHandles.length === 0) {
                            $('#handleButtons').hide();
                        } else {
                            $('#handleButtons').show();
                            $('#handleButtons .btn-variant').each(function () {
                                var $b = $(this);
                                var hid = $b.data('handle-id');
                                if (!hid || hid === '') return;
                                if (availableHandles.indexOf(parseInt(hid)) === -1) {
                                    $b.hide();
                                } else {
                                    $b.show();
                                }
                            });
                        }

                        console.log('[TryOn] alias_variants response (catalog click)', {
                            alias: self.selectedDoorData.alias_name,
                            currentColor: self.currentColor,
                            currentHandle: self.currentHandle,
                            visibleColors: $('#colorButtons .btn-variant:visible').length,
                            visibleHandles: $('#handleButtons .btn-variant:visible').length,
                            availableColors: availableColors,
                            availableHandles: availableHandles
                        });

                        // Try to activate the selected color/handle if available and visible
                        if (self.currentColor) {
                            var $selColor = $('#colorButtons .btn-variant[data-color-id="' + self.currentColor + '"]');
                            if ($selColor.length && $selColor.is(':visible')) {
                                $('#colorButtons .btn-variant').removeClass('active');
                                $selColor.addClass('active');
                            }
                        }
                        if (self.currentHandle) {
                            var $selHandle = $('#handleButtons .btn-variant[data-handle-id="' + self.currentHandle + '"]');
                            if ($selHandle.length && $selHandle.is(':visible')) {
                                $('#handleButtons .btn-variant').removeClass('active');
                                $selHandle.addClass('active');
                            }
                        }

                        // Fallback: if nothing active/visible, pick the first visible option
                        if ($('#colorButtons .btn-variant.active:visible').length === 0) {
                            $('#colorButtons .btn-variant').removeClass('active');
                            var $firstColor = $('#colorButtons .btn-variant:visible').first();
                            if ($firstColor.length) { $firstColor.addClass('active'); self.currentColor = $firstColor.data('color-id') || null; } else { self.currentColor = null; }
                        }
                        if ($('#handleButtons .btn-variant.active:visible').length === 0) {
                            $('#handleButtons .btn-variant').removeClass('active');
                            var $firstHandle = $('#handleButtons .btn-variant:visible').first();
                            if ($firstHandle.length) { $firstHandle.addClass('active'); self.currentHandle = $firstHandle.data('handle-id') || null; } else { self.currentHandle = null; }
                        }
                    }
                }).catch(function () {});
            } catch (e) {}

            // Fetch full door detail from server by ID to ensure alias + variant names and image
            try {
                var doorId = $target.data('door-id');
                if (doorId) {
                    ajax.jsonRpc('/tryon/api/door/' + doorId, 'call', {}).then(function (res) {
                        if (res && res.success && res.data) {
                            var d = res.data;
                            self.selectedDoorData = {
                                id: d.id || doorId,
                                name: d.name,
                                alias_name: d.alias_name || d.name,
                                price: d.price,
                                currency: d.currency,
                                category: d.category,
                                category_id: d.category_id,
                                color: d.color_name,
                                handle: d.handle_name,
                                color_id: d.color_id,
                                handle_id: d.handle_id
                            };
    
                            var img = new Image();
                            img.crossOrigin = 'anonymous';
                            img.onload = function () {
                                self.selectedDoor = img;
                                self._renderCanvas();
                            };
                            img.onerror = function () { self._renderCanvas(); };
                            img.src = d.image_url;

                            // ensure variant buttons visibility updated
                            // update current color/handle from server-provided data
                            self.currentColor = d.color_id || null;
                            self.currentHandle = d.handle_id || null;
                            try {
                                self._rpc({ route: '/tryon/api/alias_variants', params: { alias_name: self.selectedDoorData.alias_name } })
                                .then(function(av) {
                                    if (av && av.success) {
                                        var availableColors = av.colors || [];
                                        var availableHandles = av.handles || [];
                                        if (!availableColors || availableColors.length === 0) { $('#colorButtons').hide(); } else { $('#colorButtons').show(); $('#colorButtons .btn-variant').each(function(){ var $b=$(this); var cid=$b.data('color-id'); if(!cid||cid==='') return; if(availableColors.indexOf(parseInt(cid))===-1) $b.hide(); else $b.show(); }); }
                                        if (!availableHandles || availableHandles.length === 0) { $('#handleButtons').hide(); } else { $('#handleButtons').show(); $('#handleButtons .btn-variant').each(function(){ var $b=$(this); var hid=$b.data('handle-id'); if(!hid||hid==='') return; if(availableHandles.indexOf(parseInt(hid))===-1) $b.hide(); else $b.show(); }); }
                                            // After updating available variants, ensure the selected variant is applied
                                                            if (self.selectedDoorData && self.selectedDoorData.alias_name) {
                                                                // When user clicked directly from catalog, suppress reloading the door grid
                                                                self._suppressDoorReload = true;
                                                                self._findAndApplyVariant(self.selectedDoorData.alias_name, self.currentColor, self.currentHandle);
                                                            }
                                    }
                                }).catch(function(){});
                            } catch(e){}
                        } else {
                            self._renderCanvas();
                        }
                    }).catch(function() { self._renderCanvas(); });
                } else {
                    self._renderCanvas();
                }
            } catch (e) {
                self._renderCanvas();
            }
        },

        _onCategoryChange: function (ev) {
            var categoryId = $(ev.target).val();
            var self = this;
            
            this.currentCategory = categoryId || null;
            this.currentPage = 1;
            
            if (this.selectedDoorData && this.selectedDoorData.category_id && 
                categoryId && categoryId !== this.selectedDoorData.category_id) {
                this.selectedDoorAliasName = null;
                this.currentColor = null;
                this.currentHandle = null;
                this.selectedDoorData = null;
                
                $('#colorButtons .btn-variant').removeClass('active');
                var $firstColor = $('#colorButtons .btn-variant:visible').first();
                if ($firstColor.length) { $firstColor.addClass('active'); self.currentColor = $firstColor.data('color-id') || null; } else { self.currentColor = null; }
                $('#handleButtons .btn-variant').removeClass('active');
                var $firstHandle = $('#handleButtons .btn-variant:visible').first();
                if ($firstHandle.length) { $firstHandle.addClass('active'); self.currentHandle = $firstHandle.data('handle-id') || null; } else { self.currentHandle = null; }
                $('#variantSelector').slideUp(300);
            } else if (!categoryId) {
                this.selectedDoorAliasName = null;
                this.currentColor = null;
                this.currentHandle = null;
                this.selectedDoorData = null;
                
                $('#colorFilter').val('');
                $('#handleFilter').val('');
                $('#variantSelector').slideUp(300);
            }
            
            this._loadDoorsPage();
        },

        _drawDoorWithPerspectiveOnCanvas: function(ctx, doorImage, corners, canvasWidth, canvasHeight) {
            ctx.save();
            
            var shadowIntensity = this.shadowOpacity; 
            if (this.doorOrientation === 'left' || this.doorOrientation === 'right') {
                shadowIntensity = this.shadowOpacity + 0.1;
            }
            
            ctx.shadowColor = 'rgba(212, 175, 55, ' + shadowIntensity + ')';
            ctx.shadowBlur = 30;
            ctx.shadowOffsetX = this.doorOrientation === 'left' ? -8 : 12;
            ctx.shadowOffsetY = 12;
            
            ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
            ctx.beginPath();
            ctx.moveTo(corners[0].x, corners[0].y);
            ctx.lineTo(corners[1].x, corners[1].y);
            ctx.lineTo(corners[2].x, corners[2].y);
            ctx.lineTo(corners[3].x, corners[3].y);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
            
            var tempCanvas = document.createElement('canvas');
            tempCanvas.width = canvasWidth;
            tempCanvas.height = canvasHeight;
            var tempCtx = tempCanvas.getContext('2d');
            
            tempCtx.imageSmoothingEnabled = true;
            tempCtx.imageSmoothingQuality = 'high';
            
            var doorWidth = doorImage.width;
            var doorHeight = doorImage.height;
            var strips = 400;
            var stripHeight = doorHeight / strips;
            
            for (var i = 0; i < strips; i++) {
                var t1 = i / strips;
                var t2 = (i + 1) / strips;
                
                var overlap = 0.5;
                t2 = Math.min(1, t2 + overlap / strips);
                
                var topLeft = {
                    x: corners[0].x + (corners[3].x - corners[0].x) * t1,
                    y: corners[0].y + (corners[3].y - corners[0].y) * t1
                };
                var topRight = {
                    x: corners[1].x + (corners[2].x - corners[1].x) * t1,
                    y: corners[1].y + (corners[2].y - corners[1].y) * t1
                };
                var bottomLeft = {
                    x: corners[0].x + (corners[3].x - corners[0].x) * t2,
                    y: corners[0].y + (corners[3].y - corners[0].y) * t2
                };
                
                var sx = 0;
                var sy = i * stripHeight;
                var sw = doorWidth;
                var sh = stripHeight * (1 + overlap / strips);
                
                tempCtx.save();
                
                var dx1 = topRight.x - topLeft.x;
                var dy1 = topRight.y - topLeft.y;
                var dx2 = bottomLeft.x - topLeft.x;
                var dy2 = bottomLeft.y - topLeft.y;
                
                tempCtx.transform(
                    dx1 / doorWidth,
                    dy1 / doorWidth,
                    dx2 / (stripHeight * (1 + overlap / strips)),
                    dy2 / (stripHeight * (1 + overlap / strips)),
                    topLeft.x,
                    topLeft.y
                );
                
                tempCtx.drawImage(
                    doorImage,
                    sx, sy, sw, sh,
                    0, 0, doorWidth, stripHeight * (1 + overlap / strips)
                );
                
                tempCtx.restore();
            }
            
            ctx.save();
            ctx.globalAlpha = 1.0;
            ctx.drawImage(tempCanvas, 0, 0);
            ctx.restore();
        },

        _onEditModeChange: function (ev) {
            var $btn = $(ev.currentTarget);
            var mode = $btn.data('mode');
            
            if (this.workflowState === 'frame_setup' && mode !== 'resize') {
                this._showNotification('⚠️ Hanya mode Reshape yang tersedia selama pengaturan frame!', 'warning');
                return;
            }
            
            if (this.isAdjustingImage) {
                return;
            }
            
            if (!this.houseImage) {
                this._showNotification('⚠️ Silahkan unggah gambar terlebih dahulu!', 'warning');
                return;
            }
            
            $('[data-mode]').removeClass('active');
            $btn.addClass('active');
            
            this.editMode = mode;
            
            if (mode === 'resize' && this.workflowState === 'door_selection') {
                this.hideDoorInReshape = true;
            } else {
                this.hideDoorInReshape = false;
            }

            this._renderCanvas();
            
            var instructions = {
                'view': '👁️ Mode lihat saja - tidak ada pengeditan',
                'move': '↔️ Seret di mana saja pada pintu untuk memposisikan ulang',
                'resize': '🔲 Seret sudut untuk membentuk ulang (mendukung perspektif)',
                'size': '🔍 Seret untuk menskalakan secara proporsional'
            };
            
            var $instructionDiv = $('#editInstructions');
            var $instructionText = $('#editInstructionText');
            
            if (mode === 'view') {
                $instructionDiv.addClass('d-none');
            } else {
                $instructionDiv.removeClass('d-none');
                $instructionText.text(instructions[mode]);
            }
        },

        _renderDoorGrid: function (doors) {
            var $grid = $('#doorGrid');
            if (!$grid.length) return;

            $grid.empty();

            if (!doors || doors.length === 0) {
                $grid.html('<div class="col-12 text-center text-muted py-5">' +
                    '<i class="fa fa-box-open fa-3x mb-3" style="color: #d4af37; opacity: 0.3;"></i>' +
                    '<p class="font-weight-bold">Tidak ada pintu ditemukan</p>' +
                    '<small>Coba pilih filter yang berbeda</small>' +
                    '</div>');
                return;
            }

            var self = this;
            doors.forEach(function (door) {
                // Determine if this door should be marked as selected
                var isSelected = false;
                try {
                    if (self.selectedDoorData) {
                        if (self.selectedDoorData.id && parseInt(self.selectedDoorData.id) === parseInt(door.id)) {
                            isSelected = true;
                        } else if (self.selectedDoorData.alias_name && (self.selectedDoorData.alias_name === (door.alias_name || door.name))) {
                            var selColor = self.selectedDoorData.color_id || null;
                            var selHandle = self.selectedDoorData.handle_id || null;
                            if ((selColor == null || selColor == door.color_id) && (selHandle == null || selHandle == door.handle_id)) {
                                isSelected = true;
                            }
                        }
                    }
                } catch (e) { /* ignore matching errors */ }

                var selectedClass = isSelected ? ' selected' : '';

                var $item = $('<div class="col-12 col-sm-6 col-md-4 mb-3">' +
                    '<div class="door-item card' + selectedClass + '" ' +
                    'data-door-id="' + door.id + '" ' +
                    'data-door-image="' + door.image_url + '" ' +
                    'data-door-name="' + door.name + '" ' +
                    'data-door-alias="' + (door.alias_name || door.name) + '" ' +
                    'data-door-price="' + door.price + '" ' +
                    'data-door-currency="' + door.currency + '" ' +
                    'data-door-category="' + door.category + '" ' +
                    'data-door-category-id="' + (door.category_id || '') + '" ' +
                    'data-door-color="' + (door.color_name || '') + '" ' +
                    'data-door-handle="' + (door.handle_name || '') + '" ' +
                    'data-door-color-id="' + (door.color_id || '') + '" ' +
                    'data-door-handle-id="' + (door.handle_id || '') + '">' +
                    '<div class="position-relative">' +
                    '<img src="' + door.image_url + '" class="card-img-top" alt="' + door.name + '" ' +
                    'style="height: 200px; object-fit: contain; padding: 10px; background: #f8f9fa;"/>' +
                    '</div></div></div>');
                $grid.append($item);
            });
            },

        _renderCanvas: function () {
            if (!this.canvas || !this.houseImage) return;
            
            this.ctx.clearRect(0, 0, this.CANVAS_WIDTH, this.CANVAS_HEIGHT);
            this.ctx.drawImage(this.houseImage, 0, 0, this.CANVAS_WIDTH, this.CANVAS_HEIGHT);
            
            if (this.workflowState === 'frame_setup') {
                this._drawFrameOutline();
            } else if (this.selectedDoor && this.doorPosition.corners.length === 4 && this.workflowState === 'door_selection') {
                if (!this.hideDoorInReshape) {
                    this._drawDoorWithPerspective();
                }
                
                if (this.editMode !== 'view') {
                    this._drawControls();
                }
            }

            if (this.selectedDoorData && this.workflowState === 'door_selection' && !this.hideDoorInReshape) {
                this._drawProductDetails();
            }
        },

        _drawFrameOutline: function() {
            var ctx = this.ctx;
            var corners = this.doorPosition.corners;
            
            ctx.strokeStyle = '#d4af37';
            ctx.lineWidth = 4;
            ctx.setLineDash([15, 8]);
            ctx.shadowColor = 'rgba(212, 175, 55, 0.6)';
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.moveTo(corners[0].x, corners[0].y);
            for (var i = 1; i < 4; i++) {
                ctx.lineTo(corners[i].x, corners[i].y);
            }
            ctx.closePath();
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.shadowBlur = 0;
            
            corners.forEach(function(corner, idx) {
                ctx.strokeStyle = '#d4af37';
                ctx.lineWidth = 5; 
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                
                ctx.shadowColor = 'rgba(212, 175, 55, 0.8)';
                ctx.shadowBlur = 8;
                
                var cornerSize = 25; 
                
                ctx.beginPath();
                
                if (idx === 0) { 
                    ctx.moveTo(corner.x, corner.y + cornerSize);
                    ctx.lineTo(corner.x, corner.y);
                    ctx.lineTo(corner.x + cornerSize, corner.y);
                } else if (idx === 1) {
                    ctx.moveTo(corner.x - cornerSize, corner.y);
                    ctx.lineTo(corner.x, corner.y);
                    ctx.lineTo(corner.x, corner.y + cornerSize);
                } else if (idx === 2) { 
                    ctx.moveTo(corner.x, corner.y - cornerSize);
                    ctx.lineTo(corner.x, corner.y);
                    ctx.lineTo(corner.x - cornerSize, corner.y);
                } else if (idx === 3) { 
                    ctx.moveTo(corner.x + cornerSize, corner.y);
                    ctx.lineTo(corner.x, corner.y);
                    ctx.lineTo(corner.x, corner.y - cornerSize);
                }
                
                ctx.stroke();
                ctx.shadowBlur = 0; 
            });
            
            var center = this._getCenter();
            ctx.fillStyle = 'rgba(26, 26, 26, 0.90)';
            ctx.fillRect(center.x - 120, center.y - 35, 240, 70);
            ctx.strokeStyle = '#d4af37';
            ctx.lineWidth = 3;
            ctx.strokeRect(center.x - 120, center.y - 35, 240, 70);

            ctx.fillStyle = '#d4af37';
            ctx.font = 'bold 18px Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('DRAG CORNERS', center.x, center.y - 8);
            ctx.fillStyle = 'white';
            ctx.font = '14px Arial';
            ctx.fillText('to adjust door frame', center.x, center.y + 15);
        },

        _drawDoorWithPerspective: function () {
            var corners = this.doorPosition.corners;
            
            this.ctx.save();
            
            var shadowIntensity = this.shadowOpacity;
            if (this.doorOrientation === 'left' || this.doorOrientation === 'right') {
                shadowIntensity = this.shadowOpacity + 0.1;
            }
            
            this.ctx.shadowColor = 'rgba(212, 175, 55, ' + shadowIntensity + ')';
            this.ctx.shadowBlur = 30;
            this.ctx.shadowOffsetX = this.doorOrientation === 'left' ? -8 : 12;
            this.ctx.shadowOffsetY = 12;
            
            this.ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
            this.ctx.beginPath();
            this.ctx.moveTo(corners[0].x, corners[0].y);
            this.ctx.lineTo(corners[1].x, corners[1].y);
            this.ctx.lineTo(corners[2].x, corners[2].y);
            this.ctx.lineTo(corners[3].x, corners[3].y);
            this.ctx.closePath();
            this.ctx.fill();
            this.ctx.restore();
            
            var tempCanvas = document.createElement('canvas');
            tempCanvas.width = this.CANVAS_WIDTH;
            tempCanvas.height = this.CANVAS_HEIGHT;
            var tempCtx = tempCanvas.getContext('2d');
            
            tempCtx.imageSmoothingEnabled = true;
            tempCtx.imageSmoothingQuality = 'high';
            
            var doorWidth = this.selectedDoor.width;
            var doorHeight = this.selectedDoor.height;
            
            var frameHeight = Math.max(
                Math.abs(corners[3].y - corners[0].y),
                Math.abs(corners[2].y - corners[1].y)
            );
            
            var stripsPerPixel = 1.5; 
            var strips = Math.floor(frameHeight * stripsPerPixel);
            strips = Math.max(300, Math.min(2000, strips)); 
            
            if (Math.abs(this.perspectiveAngle) > 10) {
                strips = Math.floor(strips * 1.3); 
            }
            
            var stripHeight = doorHeight / strips;
            
            for (var i = 0; i < strips; i++) {
                var t1 = i / strips;
                var t2 = (i + 1) / strips;
                
                var overlap = 3.5; 
                t2 = Math.min(1, t2 + overlap / strips);
                
                var topLeft = {
                    x: corners[0].x + (corners[3].x - corners[0].x) * t1,
                    y: corners[0].y + (corners[3].y - corners[0].y) * t1
                };
                var topRight = {
                    x: corners[1].x + (corners[2].x - corners[1].x) * t1,
                    y: corners[1].y + (corners[2].y - corners[1].y) * t1
                };
                var bottomLeft = {
                    x: corners[0].x + (corners[3].x - corners[0].x) * t2,
                    y: corners[0].y + (corners[3].y - corners[0].y) * t2
                };
                
                var sx = 0;
                var sy = i * stripHeight;
                var sw = doorWidth;
                var sh = stripHeight * (1 + overlap / strips);
                
                if (sy + sh > doorHeight) {
                    sh = doorHeight - sy;
                }
                
                tempCtx.save();
                tempCtx.globalAlpha = 1.0;
                
                var dx1 = topRight.x - topLeft.x;
                var dy1 = topRight.y - topLeft.y;
                var dx2 = bottomLeft.x - topLeft.x;
                var dy2 = bottomLeft.y - topLeft.y;
                
                tempCtx.transform(
                    dx1 / doorWidth,
                    dy1 / doorWidth,
                    dx2 / (stripHeight * (1 + overlap / strips)),
                    dy2 / (stripHeight * (1 + overlap / strips)),
                    topLeft.x,
                    topLeft.y
                );
                
                tempCtx.imageSmoothingEnabled = true;
                tempCtx.imageSmoothingQuality = 'high';
                
                tempCtx.drawImage(
                    this.selectedDoor,
                    sx, sy, sw, sh,
                    0, 0, doorWidth, stripHeight * (1 + overlap / strips)
                );

                tempCtx.restore();
            }
            
            if (this.doorBrightness !== 1.0) {
                var finalImageData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
                var pixels = finalImageData.data;
                
                for (var p = 0; p < pixels.length; p += 4) {
                    if (pixels[p + 3] > 0) {
                        pixels[p] = Math.min(255, pixels[p] * this.doorBrightness);     // R
                        pixels[p + 1] = Math.min(255, pixels[p + 1] * this.doorBrightness); // G
                        pixels[p + 2] = Math.min(255, pixels[p + 2] * this.doorBrightness); // B
                    }
                }
                
                tempCtx.putImageData(finalImageData, 0, 0);
            }

            this.ctx.save();
            this.ctx.globalAlpha = this.doorOpacity;
            this.ctx.imageSmoothingEnabled = true;
            this.ctx.imageSmoothingQuality = 'high';
            this.ctx.drawImage(tempCanvas, 0, 0);
            this.ctx.restore();
        },

        _drawControls: function () {
            var ctx = this.ctx;
            var corners = this.doorPosition.corners;
            
            ctx.strokeStyle = '#d4af37';
            ctx.lineWidth = 3;
            ctx.setLineDash([10, 5]);
            ctx.shadowColor = 'rgba(212, 175, 55, 0.5)';
            ctx.shadowBlur = 8;
            ctx.beginPath();
            ctx.moveTo(corners[0].x, corners[0].y);
            for (var i = 1; i < 4; i++) {
                ctx.lineTo(corners[i].x, corners[i].y);
            }
            ctx.closePath();
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.shadowBlur = 0;
            
            if (this.editMode === 'resize') {
                corners.forEach(function(corner, idx) {
                    ctx.strokeStyle = '#d4af37';
                    ctx.lineWidth = 5;
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';
                    
                    ctx.shadowColor = 'rgba(212, 175, 55, 0.8)';
                    ctx.shadowBlur = 8;
                    
                    var cornerSize = 25; 
                    
                    ctx.beginPath();
                    
                    if (idx === 0) { 
                        ctx.moveTo(corner.x, corner.y + cornerSize);
                        ctx.lineTo(corner.x, corner.y);
                        ctx.lineTo(corner.x + cornerSize, corner.y);
                    } else if (idx === 1) { 
                        ctx.moveTo(corner.x - cornerSize, corner.y);
                        ctx.lineTo(corner.x, corner.y);
                        ctx.lineTo(corner.x, corner.y + cornerSize);
                    } else if (idx === 2) { 
                        ctx.moveTo(corner.x, corner.y - cornerSize);
                        ctx.lineTo(corner.x, corner.y);
                        ctx.lineTo(corner.x - cornerSize, corner.y);
                    } else if (idx === 3) { 
                        ctx.moveTo(corner.x + cornerSize, corner.y);
                        ctx.lineTo(corner.x, corner.y);
                        ctx.lineTo(corner.x, corner.y - cornerSize);
                    }
                    
                    ctx.stroke();
                    ctx.shadowBlur = 0; 
                });
                
            } else if (this.editMode === 'move' || this.editMode === 'size') {
                var center = this._getCenter();
                var color = this.editMode === 'move' ? '#28a745' : '#d4af37';
                
                ctx.fillStyle = 'rgba(212, 175, 55, 0.3)';
                ctx.beginPath();
                ctx.arc(center.x, center.y, 20, 0, 2 * Math.PI);
                ctx.fill();
                
                ctx.fillStyle = 'white';
                ctx.beginPath();
                ctx.arc(center.x, center.y, 16, 0, 2 * Math.PI);
                ctx.fill();
                
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(center.x, center.y, 12, 0, 2 * Math.PI);
                ctx.fill();
            }
        },

        _drawProductDetails: function() {
            if (!this.selectedDoorData) return;
            
            var ctx = this.ctx;
            var scale = 1; 
            var padding = 15 * scale;
            var x = padding;
            var y = padding;
            var maxWidth = 280 * scale;
            var boxHeight = ((this.selectedDoorData.color || this.selectedDoorData.handle) ? 105 : 85) * scale;
            
            ctx.save();
            ctx.fillStyle = 'rgba(26, 26, 26, 0.85)';
            ctx.strokeStyle = '#d4af37';
            ctx.lineWidth = 2 * scale;
            
            ctx.fillRect(x, y, maxWidth, boxHeight);
            ctx.strokeRect(x, y, maxWidth, boxHeight);
            
            var currentY = y + (25 * scale);
            
            // Product alias name
            ctx.fillStyle = '#d4af37';
            ctx.font = 'bold ' + (16 * scale) + 'px Arial';
            ctx.textAlign = 'left';
            ctx.fillText(this.selectedDoorData.alias_name || this.selectedDoorData.name, x + (10 * scale), currentY);
            currentY += (20 * scale);
            
            // Variant info
            if (this.selectedDoorData.color || this.selectedDoorData.handle) {
                var variantText = [this.selectedDoorData.color, this.selectedDoorData.handle].filter(Boolean).join(' | ');
                ctx.fillStyle = '#ffd700';
                ctx.font = (11 * scale) + 'px Arial';
                ctx.fillText(variantText, x + (10 * scale), currentY);
                currentY += (20 * scale);
            }
            
            // Category
            ctx.fillStyle = '#ffffff';
            ctx.font = (12 * scale) + 'px Arial';
            ctx.fillText('Kategori: ' + this.selectedDoorData.category, x + (10 * scale), currentY);
            currentY += (25 * scale);
            
            // Price
            ctx.fillStyle = '#ffd700';
            ctx.font = 'bold ' + (18 * scale) + 'px Arial';
            var priceText = this.selectedDoorData.currency + ' ' + this.selectedDoorData.price.toFixed(2);
            ctx.fillText(priceText, x + (10 * scale), currentY);
            
            ctx.restore();
        },

        _showNotification: function (message, type) {
            var typeConfig = {
                'success': {
                    bg: 'linear-gradient(135deg, #28a745 0%, #20c997 100%)',
                    icon: 'fa-check-circle',
                    border: '#28a745'
                },
                'danger': {
                    bg: 'linear-gradient(135deg, #dc3545 0%, #c82333 100%)',
                    icon: 'fa-exclamation-circle',
                    border: '#dc3545'
                },
                'warning': {
                    bg: 'linear-gradient(135deg, #d4af37 0%, #ffd700 100%)',
                    icon: 'fa-exclamation-triangle',
                    border: '#d4af37'
                },
                'info': {
                    bg: 'linear-gradient(135deg, #17a2b8 0%, #138496 100%)',
                    icon: 'fa-info-circle',
                    border: '#17a2b8'
                }
            };
            
            var config = typeConfig[type] || typeConfig['info'];
            
            var $alert = $('<div class="position-fixed animate-fade-in-up" ' +
                'style="top: 90px; right: 20px; z-index: 9999; max-width: 400px; ' +
                'background: ' + config.bg + '; color: white; padding: 16px 20px; ' +
                'border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.3); ' +
                'border-left: 5px solid ' + config.border + '; font-weight: 600; white-space: pre-line;">' +
                '<i class="fa ' + config.icon + ' mr-2"></i>' + message +
                '<button type="button" class="close ml-3" style="color: white; opacity: 1; font-size: 1.5rem; background: none; border: none; cursor: pointer;" onclick="this.parentElement.remove()">&times;</button>' +
                '</div>');
            
            $('body').append($alert);
            
            setTimeout(function () {
                $alert.fadeOut(400, function() {
                    $(this).remove();
                });
            }, 5000);
        },

        _setDoorOpacity: function(opacity) {
            this.doorOpacity = Math.max(0.1, Math.min(1.0, opacity));
            this._renderCanvas();
        },

        _setShadowOpacity: function(opacity) {
            this.shadowOpacity = Math.max(0.1, Math.min(0.8, opacity));
            this._renderCanvas();
        }
    });

    return publicWidget.registry.FortressTryOn;
});
