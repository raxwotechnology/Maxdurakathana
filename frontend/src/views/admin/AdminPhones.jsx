'use client';

import React, { useEffect, useState, useRef } from 'react';
import { Plus, Edit2, Trash2, Search, X, ChevronDown, ChevronUp, Package, Eye, Smartphone, Cpu, HardDrive, Palette, ShieldCheck, Tag, Upload, ImageIcon, PackagePlus } from 'lucide-react';
import DashboardLayout from '../../components/DashboardLayout';
import { getAdminProducts, getCategories, getStores, createProduct, updateProduct, deleteProduct, getSuppliers, uploadImage, getNextSku, verifyAdminPassword } from '../../services/api';
import { toast } from 'react-toastify';
import { adminNavGroups as navItems } from './adminNavItems';
import useAdminStoreStore from '../../store/adminStoreStore';
import ExcelImportPanel from '../inventory/ExcelImportPanel';
import SuppliersPanel from '../inventory/SuppliersPanel';
import StockReceivingPanel from '../inventory/StockReceivingPanel';
import SupplierReturnsPanel from '../inventory/SupplierReturnsPanel';
import { getImageUrl, handleImageError, isDirectImageUrl, convertExternalUrl } from '../../utils/imageHelper';
import DeleteConfirmationModal from '../../components/DeleteConfirmationModal';

const DEFAULT_BRANDS = ['Apple', 'Samsung', 'Xiaomi', 'Google Pixel', 'OnePlus', 'Vivo', 'Oppo', 'Realme', 'Infinix', 'Huawei', 'Tecno', 'ZTE', 'Nokia', 'Honor', 'Sony', 'HTC', 'LG'];

const emptyForm = {
  name: '', categoryId: '', description: '', price: '', minPrice: '', mrp: '', discount: '', unit: 'pcs',
  stock: '', purchasePrice: '', images: '', isFeatured: false, isOnSale: false, status: 'active', storeId: '',
  brand: '', modelNumber: '', ram: '', storage: '', color: '', condition: 'new', imei: '', warranty: '', supplierId: '', productLink: '', barcode: ''
};

const AdminPhones = () => {
  const [products, setProducts] = useState([]);
  const [allBrands, setAllBrands] = useState([]);
  const [categories, setCategories] = useState([]);
  const [stores, setStores] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { selectedStoreId, setSelectedStoreId } = useAdminStoreStore();
  const [search, setSearch] = useState('');
  const [brandFilter, setBrandFilter] = useState('all');
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [expandedProduct, setExpandedProduct] = useState(null);
  const [activeTab, setActiveTab] = useState('phones');
  const [pwProduct, setPwProduct] = useState(null);
  const [pw, setPw] = useState('');
  const [pwChecking, setPwChecking] = useState(false);
  const handlePasswordConfirm = async (e) => {
    e.preventDefault();
    setPwChecking(true);
    try {
      await verifyAdminPassword(pw.trim());
      const p = pwProduct;
      setPwProduct(null);
      setPw('');
      openEdit(p);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Incorrect admin password');
    } finally {
      setPwChecking(false);
    }
  };
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadedImages, setUploadedImages] = useState([]);
  const [autoSku, setAutoSku] = useState('');
  const imageInputRef = useRef();

  // Password confirmation states
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState(null);

  const fetchData = async () => {
    try {
      setLoading(true);
      setError('');
      const storeParam = selectedStoreId !== 'all' ? selectedStoreId : undefined;
      const [prodRes, catRes, storesRes, suppRes] = await Promise.all([
        getAdminProducts({ storeId: storeParam }), 
        getCategories(), 
        getStores(),
        getSuppliers()
      ]);
      
      // Filter only phones: real device specs (imei/ram/storage — accessories
      // never have these) or a category that IS a phone category, not one
      // that merely mentions "phone" (e.g. "Phone Cases" shouldn't match).
      const allProds = prodRes.data || [];
      const phoneCategoryPattern = /^((smart|mobile) ?)?phones?$/i;
      const phones = allProds.filter(p =>
        !!(p.imei?.length || p.ram || p.storage) ||
        phoneCategoryPattern.test(p.categoryId?.name?.trim() || '')
      );

      setProducts(phones);
      setAllBrands(allProds.map(p => p.brand));
      setCategories(catRes.data || []);
      setStores(storesRes.data.stores || storesRes.data || []);
      setSuppliers(suppRes.data || []);
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to load mobile phones';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [selectedStoreId]);

  const openCreate = () => {
    setEditingId(null);
    const phoneCat = categories.find(c => /^((smart|mobile) ?)?phones?$/i.test(c.name.trim())) || categories.find(c => c.name.toLowerCase().includes('phone'));
    const initialCatId = phoneCat ? phoneCat._id : '';
    setForm({ 
      ...emptyForm, 
      storeId: selectedStoreId !== 'all' ? selectedStoreId : '',
      categoryId: initialCatId
    });
    setUploadedImages([]);
    setAutoSku('');
    // Fetch next SKU for this category
    if (initialCatId) {
      getNextSku(initialCatId).then(({ data }) => setAutoSku(data.sku || '')).catch(() => {});
    }
    setShowModal(true);
  };


  const openEdit = (product) => {
    setEditingId(product._id);
    setForm({
      name: product.name || '',
      categoryId: product.categoryId?._id || '',
      description: product.description || '',
      price: product.price || '',
      minPrice: product.minPrice || '',
      mrp: product.mrp || '',
      discount: product.discount || '',
      unit: product.unit || 'pcs',
      // If IMEIs are tracked, stock must always equal the IMEI count — self-heals
      // any pre-existing drift the moment the product is opened for edit.
      stock: (product.imei || []).length > 0 ? (product.imei || []).length : (product.stock || 0),
      purchasePrice: product.avgCost || product.lastCost || '',
      images: (product.images || []).join(', '),
      isFeatured: !!product.isFeatured,
      isOnSale: !!product.isOnSale,
      status: product.status || 'active',
      storeId: product.storeId?._id || product.storeId || '',

      brand: product.brand || '',
      modelNumber: product.modelNumber || '',
      ram: product.ram || '',
      storage: product.storage || '',
      color: product.color || '',
      condition: product.condition || 'new',
      imei: (product.imei || []).join(', '),
      warranty: product.warranty || '',
      supplierId: product.supplierId?._id || product.supplierId || '',
      productLink: product.productLink || '',
      barcode: product.barcode || '',
    });
    const existingImages = (product.images || []).filter(Boolean);
    // Don't duplicate productLink in the uploadedImages list — it's shown separately
    const filtered = existingImages.filter(url => url !== (product.productLink || ''));
    setUploadedImages(filtered);
    setShowModal(true);
  };

  // Image upload logic removed as per user request to use links only
  const addImageUrl = (url) => {
    if (!url) return;
    const converted = convertExternalUrl(url);
    if (converted && converted !== url) {
      toast.info('External link auto-converted');
    }
    setUploadedImages(prev => [...prev, converted].filter(Boolean));
    toast.success('Image URL added!');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      let finalImages = [...uploadedImages].filter(Boolean);
      // Ensure productLink is always the first image in the array if it exists
      if (form.productLink) {
        // Remove it if it's already in the secondary list to avoid duplicates
        finalImages = finalImages.filter(url => url !== form.productLink);
        // Put it at the front
        finalImages.unshift(form.productLink);
      }

      // Validate store
      const storeExists = stores.find(s => s._id === form.storeId);
      if (!storeExists) {
        toast.error('Please select a valid store from the suggestions');
        setSaving(false);
        return;
      }

      // Validate supplier if configured
      let supplierId = form.supplierId;
      if (supplierId && supplierId !== 'none') {
        const supplierExists = suppliers.find(s => s._id === supplierId);
        if (!supplierExists) {
          toast.error('Please select a valid supplier from the suggestions, or select "None"');
          setSaving(false);
          return;
        }
      } else {
        supplierId = null;
      }

      // Enforce minimum price check
      if (form.minPrice && Number(form.price) < Number(form.minPrice)) {
        toast.error('Selling price cannot be lower than the configured minimum price');
        setSaving(false);
        return;
      }

      const payload = {
        ...form,
        price: Number(form.price),
        minPrice: Number(form.minPrice) || 0,
        mrp: Number(form.mrp) || Number(form.price),
        discount: Number(form.discount) || 0,
        stock: Number(form.stock),
        purchasePrice: Number(form.purchasePrice) || 0,
        images: finalImages,
        supplierId,
        imei: form.imei ? form.imei.split(/[,\n]/).map((s) => s.trim()).filter(Boolean) : [],
      };
      
      if (editingId) {
        const orig = products.find((p) => p._id === editingId);
        const oldImei = orig?.imei || [];
        const newImei = payload.imei.filter((i) => !oldImei.includes(i));
        // New units at a different price → separate listing, old units keep the old price
        if (orig && newImei.length > 0 && oldImei.length > 0 && Number(orig.price) !== payload.price) {
          const keptImei = payload.imei.filter((i) => oldImei.includes(i));
          await updateProduct(editingId, { ...payload, price: Number(orig.price), imei: keptImei, stock: keptImei.length });
          await createProduct({ ...payload, imei: newImei, stock: newImei.length, barcode: '', sku: '' });
          toast.success(`New listing created for ${newImei.length} new unit(s) at the new price; old stock keeps the old price`);
        } else {
          await updateProduct(editingId, payload);
          toast.success('Mobile phone updated');
        }
      } else {
        await createProduct(payload);
        toast.success('Mobile phone added');
      }
      setShowModal(false);
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save product');
    } finally {
      setSaving(false);
    }
  };

  const [stockFor, setStockFor] = useState(null);
  const [stockForm, setStockForm] = useState({ imei: '', qty: '', price: '', cost: '' });

  const openAddStock = (product) => {
    setStockFor(product);
    setStockForm({ imei: '', qty: '', price: product.price || '', cost: product.avgCost || product.lastCost || '' });
  };

  const parseImeis = (v) => v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

  const handleAddStock = async (e) => {
    e.preventDefault();
    const p = stockFor;
    const imeis = parseImeis(stockForm.imei);
    const qty = imeis.length || Number(stockForm.qty);
    const price = Number(stockForm.price);
    if (!qty || qty < 1) return toast.error('Enter IMEI numbers or a quantity');
    if (!price) return toast.error('Enter the selling price');
    if (p.minPrice && price < Number(p.minPrice)) return toast.error('Selling price cannot be lower than the minimum price');
    const oldImei = p.imei || [];
    if (imeis.some((i) => oldImei.includes(i))) return toast.error('Some IMEI numbers already exist on this phone');
    setSaving(true);
    try {
      if (price === Number(p.price)) {
        await updateProduct(p._id, { imei: [...oldImei, ...imeis], stock: (p.stock || 0) + qty });
        toast.success(`${qty} unit(s) added`);
      } else {
        // Different price → separate listing so old stock keeps the old price
        await createProduct({
          name: p.name, categoryId: p.categoryId?._id || p.categoryId, description: p.description, unit: p.unit,
          storeId: p.storeId?._id || p.storeId, supplierId: p.supplierId?._id || p.supplierId || null,
          brand: p.brand, modelNumber: p.modelNumber, ram: p.ram, storage: p.storage, color: p.color,
          condition: p.condition, warranty: p.warranty, images: p.images, status: 'active',
          minPrice: p.minPrice || 0, price, mrp: price, purchasePrice: Number(stockForm.cost) || 0,
          imei: imeis, stock: qty,
        });
        toast.success(`New listing created for ${qty} unit(s) at the new price`);
      }
      setStockFor(null);
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add stock');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClick = (product) => {
    setItemToDelete({ id: product._id, name: product.name });
    setDeleteModalOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!itemToDelete) return;
    try {
      await deleteProduct(itemToDelete.id);
      toast.success('Product deleted');
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete product');
    }
  };

  // "Tecno" / "TECNO " / "tecno" are the same brand: dedupe and compare case-insensitively
  const normBrand = (b) => (b || '').trim().toLowerCase();
  const uniqBrands = (list) => [...new Map(list.filter(Boolean).map(b => [normBrand(b), b.trim()])).values()];
  const brands = uniqBrands(products.map(p => p.brand));
  // default brands plus every brand already used by any product (not only phones)
  const brandOptions = uniqBrands([...DEFAULT_BRANDS, ...allBrands]);

  const filtered = products.filter((p) => {
    const matchesSearch = (p?.name || '').toLowerCase().includes(search.toLowerCase()) || 
                          (p?.modelNumber || '').toLowerCase().includes(search.toLowerCase()) ||
                          (p?.imei || []).some(i => i.includes(search));
    const matchesBrand = brandFilter === 'all' || normBrand(p.brand) === normBrand(brandFilter);
    return matchesSearch && matchesBrand;
  });

  if (loading) {
    return (
      <DashboardLayout navItems={navItems} title="Mobile Inventory">
        <div className="flex items-center justify-center h-64">
          <div className="w-10 h-10 border-4 border-primary-blue border-t-transparent rounded-full animate-spin" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout navItems={navItems} title="Mobile Inventory">
      <div className="animate-fade-in">
        {/* Header */}
        <div className="ds-page-header mb-6">
          <div className="ds-page-header-left">
            <div className="ds-page-header-icon">
              <Smartphone size={20} strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="ds-page-title">Mobile Phones</h1>
              <p className="ds-page-subtitle">{products.length} devices in inventory</p>
            </div>
          </div>
          <div className="ds-page-header-right">
            <div className="flex gap-2 overflow-x-auto pb-2 sm:pb-0 scrollbar-hide max-w-full">
              {[
                { id: 'phones', label: 'Phones' }, 
                { id: 'suppliers', label: 'Suppliers' },
                { id: 'receiving', label: 'Stock Receiving (GRN)' },
                { id: 'supplierReturns', label: 'Returns' },
                { id: 'import', label: 'Import CSV' }
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`px-4 py-2.5 text-xs uppercase tracking-wider font-bold rounded-xl transition-all whitespace-nowrap ${
                    activeTab === t.id ? 'bg-slate-800 text-white shadow-md' : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-700'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {activeTab === 'phones' && (
              <button onClick={openCreate} className="flex shrink-0 items-center gap-2 bg-gradient-to-r from-brand-indigo to-brand-violet text-white px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider hover:opacity-95 shadow-lg shadow-brand-indigo/20 transition-all">
                <Plus size={16} /> Add New Phone
              </button>
            )}
          </div>
        </div>

        {activeTab === 'suppliers' && (
          <SuppliersPanel 
            storeId={selectedStoreId !== 'all' ? selectedStoreId : undefined} 
            stores={stores}
            onStoreChange={(id) => setSelectedStoreId(id)}
          />
        )}

        {/* Stock Receiving Tab */}
        {activeTab === 'receiving' && (
          <StockReceivingPanel 
            storeId={selectedStoreId !== 'all' ? selectedStoreId : undefined} 
            products={products} 
          />
        )}

        {/* Supplier Returns Tab */}
        {activeTab === 'supplierReturns' && (
          <SupplierReturnsPanel 
            storeId={selectedStoreId !== 'all' ? selectedStoreId : undefined} 
            products={products} 
          />
        )}

        {/* Import Tab */}
        {activeTab === 'import' && (
          <ExcelImportPanel
            storeId={selectedStoreId !== 'all' ? selectedStoreId : stores[0]?._id}
            categories={categories}
            onImportComplete={() => { setActiveTab('phones'); fetchData(); }}
          />
        )}

        {activeTab === 'phones' && (
          <div>
            <div className="flex flex-col sm:flex-row gap-4 mb-6">
              <div className="relative flex-1">
                <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search by name, model, IMEI..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl py-3 pl-11 pr-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all shadow-sm"
                />
              </div>
              <div className="flex gap-2 overflow-x-auto pb-2 sm:pb-0 scrollbar-hide">
                <button
                  onClick={() => setBrandFilter('all')}
                  className={`px-5 py-3 text-xs uppercase tracking-wider font-bold rounded-xl whitespace-nowrap transition-all ${
                    brandFilter === 'all' ? 'bg-slate-800 text-white shadow-md' : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-700'
                  }`}
                >
                  All Brands
                </button>
                {brands.map((brand) => (
                  <button
                    key={brand}
                    onClick={() => setBrandFilter(brand)}
                    className={`px-5 py-3 text-xs uppercase tracking-wider font-bold rounded-xl whitespace-nowrap transition-all ${
                      brandFilter === brand ? 'bg-slate-800 text-white shadow-md' : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-700'
                    }`}
                  >
                    {brand}
                  </button>
                ))}
              </div>
            </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="ds-table">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="text-left px-6 py-4 text-xs uppercase font-bold tracking-wider text-slate-500">Device Details</th>
                  <th className="text-left px-6 py-4 text-xs uppercase font-bold tracking-wider text-slate-500">Specs</th>
                  <th className="text-left px-6 py-4 text-xs uppercase font-bold tracking-wider text-slate-500">Price & Stock</th>
                  <th className="text-left px-6 py-4 text-xs uppercase font-bold tracking-wider text-slate-500">Supplier</th>
                  <th className="text-left px-6 py-4 text-xs uppercase font-bold tracking-wider text-slate-500">Status</th>
                  <th className="text-right px-6 py-4 text-xs uppercase font-bold tracking-wider text-slate-500">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((product) => {
                  const isExpanded = expandedProduct === product._id;
                  return (
                    <React.Fragment key={product._id}>
                      <tr className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-4">
                            <button
                              onClick={() => setExpandedProduct(isExpanded ? null : product._id)}
                              className="p-1 rounded hover:bg-slate-200 text-slate-400 transition-colors"
                            >
                              {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            </button>
                            <div className="w-12 h-12 rounded-xl bg-slate-100 border-2 border-slate-200 flex items-center justify-center text-slate-400 overflow-hidden shadow-sm shrink-0">
                              {(product.productLink || product.images?.[0]) ? (
                                <img 
                                  src={getImageUrl(product.productLink || product.images?.[0])} 
                                  className="w-full h-full object-cover" 
                                  alt="" 
                                  onError={(e) => handleImageError(e, 'Phone')}
                                />
                              ) : <Smartphone size={20} />}
                            </div>
                            <div>
                              <div className="font-bold text-slate-800 text-sm mb-1">{product.name}</div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="bg-slate-100 border border-slate-200/60 text-slate-600 px-2 py-0.5 rounded-md text-xs uppercase font-bold tracking-wider">{product.brand || 'No Brand'}</span>
                                <span className="text-xs font-bold text-slate-400">{product.modelNumber || '-'}</span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-wrap gap-2">
                            {product.ram && <span className="bg-brand-indigo/10 border border-brand-indigo/20 text-brand-indigo text-xs uppercase tracking-wider font-bold px-2 py-1 rounded-md flex items-center gap-1.5"><Cpu size={10} /> {product.ram}</span>}
                            {product.storage && <span className="bg-brand-indigo/10 border border-brand-indigo/20 text-brand-indigo text-xs uppercase tracking-wider font-bold px-2 py-1 rounded-md flex items-center gap-1.5"><HardDrive size={10} /> {product.storage}</span>}
                            {product.condition && <span className={`text-xs uppercase tracking-wider font-bold px-2 py-1 rounded-md border ${product.condition === 'new' ? 'bg-emerald-50 text-emerald-600 border-emerald-200' : 'bg-amber-50 text-amber-600 border-amber-200'}`}>{product.condition}</span>}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="font-bold text-slate-800 mb-1">Rs. {Number(product.price || 0).toLocaleString()}</div>
                          {Number(product.minPrice || 0) > 0 && (
                            <div className="text-xs uppercase tracking-wider font-bold text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md mb-1 inline-block">
                              Min Rs. {Number(product.minPrice || 0).toLocaleString()}
                            </div>
                          )}
                          <div className="text-xs font-bold text-slate-400">Stock: <span className={`font-bold ${product.stock <= 5 ? 'text-rose-500' : 'text-emerald-500'}`}>{product.stock}</span></div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="font-bold text-slate-700 text-xs mb-0.5">{product.supplierId?.name || '—'}</div>
                          <div className="text-xs font-bold text-slate-400">{product.supplierId?.company || ''}</div>
                        </td>
                        <td className="px-6 py-4">
                          <span className={`text-xs uppercase tracking-wider font-bold px-2.5 py-1 rounded-lg border ${product.status === 'active' ? 'bg-emerald-50 text-emerald-600 border-emerald-200' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>{product.status}</span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button onClick={() => openAddStock(product)} className="p-2 rounded-xl hover:bg-emerald-50 text-slate-400 hover:text-emerald-600 transition-colors" title="Add Stock"><PackagePlus size={16} /></button>
                            <button onClick={() => setPwProduct(product)} className="p-2 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-brand-indigo transition-colors" title="Edit Device"><Edit2 size={16} /></button>
                            <button onClick={() => handleDeleteClick(product)} className="p-2 rounded-xl hover:bg-rose-50 text-slate-400 hover:text-rose-500 transition-colors" title="Delete"><Trash2 size={16} /></button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={6} className="px-6 py-6 bg-slate-50/50 text-xs border-y border-slate-100/50 relative overflow-hidden">
                            <div className="absolute left-0 top-0 bottom-0 w-1 bg-brand-indigo/20"></div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                                <h4 className="font-bold text-slate-400 uppercase tracking-widest mb-4 text-xs flex items-center gap-2"><Cpu size={12} className="text-brand-indigo"/> Hardware & Specs</h4>
                                <div className="space-y-3">
                                  <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">RAM</span> <span className="font-bold text-slate-800">{product.ram || '-'}</span></div>
                                  <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Storage</span> <span className="font-bold text-slate-800">{product.storage || '-'}</span></div>
                                  <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Color</span> <span className="font-bold text-slate-800">{product.color || '-'}</span></div>
                                  <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Condition</span> <span className="font-bold uppercase text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 text-xs tracking-wider">{product.condition}</span></div>
                                </div>
                              </div>
                              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                                <h4 className="font-bold text-slate-400 uppercase tracking-widest mb-4 text-xs flex items-center gap-2"><ShieldCheck size={12} className="text-brand-indigo"/> Warranty & Identity</h4>
                                <div className="space-y-3">
                                  <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Warranty</span> <span className="font-bold text-slate-800">{product.warranty || '-'}</span></div>
                                  <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">IMEI(s)</span> <span className="font-mono text-xs font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">{product.imei?.join(', ') || '-'}</span></div>
                                  <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Model No</span> <span className="font-bold text-slate-800">{product.modelNumber || '-'}</span></div>
                                  {product.sku && <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">SKU</span> <span className="font-mono font-bold bg-brand-indigo/10 text-brand-indigo px-2 py-0.5 rounded border border-brand-indigo/20">{product.sku}</span></div>}
                                  {product.barcode && <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Barcode</span> <span className="font-mono text-xs font-bold text-slate-500">{product.barcode}</span></div>}
                                </div>
                              </div>
                              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                                <h4 className="font-bold text-slate-400 uppercase tracking-widest mb-4 text-xs flex items-center gap-2"><Tag size={12} className="text-brand-indigo"/> Commercial Info</h4>
                                <div className="space-y-3">
                                  <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Purchase Price</span> <span className="font-bold text-slate-800">Rs. {Number(product.avgCost || 0).toLocaleString()}</span></div>
                                  <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Profit Est</span> <span className="font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">Rs. {(product.price - (product.avgCost || 0)).toLocaleString()}</span></div>
                                  <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Store</span> <span className="font-bold text-slate-800">{product.storeId?.name || '-'}</span></div>
                                  {product.productLink && (
                                    <div className="flex justify-between items-center mt-3 pt-3 border-t border-slate-100">
                                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Link</span> 
                                      <a href={product.productLink} target="_blank" rel="noopener noreferrer" className="text-xs uppercase font-bold tracking-wider text-brand-indigo hover:text-brand-violet transition-colors truncate max-w-[150px]">
                                        View External
                                      </a>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        </div>
        )}

        {/* Specialized Mobile Add/Edit Modal */}
        {showModal && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-[2px] z-[100] flex items-center justify-center p-4 animate-in fade-in duration-300" onClick={() => setShowModal(false)}>
            <div className="bg-white rounded-3xl w-full max-w-4xl max-h-[92vh] overflow-hidden shadow-2xl flex flex-col border border-slate-100" onClick={(e) => e.stopPropagation()}>
              <div className="px-8 py-5 border-b border-slate-100 flex items-center justify-between bg-white/80 backdrop-blur-md">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">{editingId ? 'Edit Mobile Device' : 'Register New Mobile Device'}</h2>
                  <p className="text-xs font-bold text-slate-400 mt-0.5">Enter technical specifications and stock details</p>
                </div>
                <button onClick={() => setShowModal(false)} className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"><X size={22} /></button>
              </div>

              <form onSubmit={handleSubmit} className="p-8 overflow-y-auto space-y-8">
                {/* Section 1: Basic Identity */}
                <div className="space-y-5">
                  <h3 className="text-xs font-bold text-brand-indigo uppercase tracking-widest flex items-center gap-2 border-b border-slate-100 pb-3">
                    <Smartphone size={16} /> Basic Identity
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="md:col-span-2">
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Product Display Name *</label>
                      <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" placeholder="e.g. Samsung Galaxy S24 Ultra" />
                    </div>
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Brand / Manufacturer *</label>
                      <select 
                        required 
                        value={brandOptions.includes(form.brand) ? form.brand : (form.brand ? 'Other' : '')} 
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === 'Other') {
                            setForm({ ...form, brand: '' });
                          } else {
                            setForm({ ...form, brand: val });
                          }
                        }} 
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all mb-2"
                      >
                        <option value="">Select Brand</option>
                        {brandOptions.map((b) => <option key={b} value={b}>{b}</option>)}
                        <option value="Other">Other / Custom Brand</option>
                      </select>
                      {(!brandOptions.includes(form.brand) || form.brand === '') && (
                        <input 
                          required 
                          value={form.brand} 
                          onChange={(e) => setForm({ ...form, brand: e.target.value })} 
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" 
                          placeholder="Type custom brand name..." 
                        />
                      )}
                    </div>
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Model Number</label>
                      <input value={form.modelNumber} onChange={(e) => setForm({ ...form, modelNumber: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" placeholder="e.g. SM-S928B" />
                    </div>
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Barcode / SKU</label>
                      <input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" placeholder="Scan or type Barcode" />
                    </div>
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Category *</label>
                      <input 
                        list="category-suggestions"
                        required
                        placeholder="Type or select category"
                        value={categories.find(c => c._id === form.categoryId)?.name || form.categoryId || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          const existing = categories.find(c => c.name.toLowerCase() === val.toLowerCase());
                          const catId = existing ? existing._id : val;
                          setForm({ ...form, categoryId: catId });
                          if (catId && !editingId) {
                            getNextSku(catId).then(({ data }) => setAutoSku(data.sku || '')).catch(() => {});
                          }
                        }}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" 
                      />
                      <datalist id="category-suggestions">
                        {categories.map((c) => <option key={c._id} value={c.name} />)}
                      </datalist>
                    </div>
                    {!editingId && autoSku && (
                      <div>
                        <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Auto SKU / Item Code</label>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 bg-brand-indigo/10 border border-brand-indigo/20 rounded-xl py-2.5 px-4 text-sm font-bold text-brand-indigo tracking-wider">
                            {autoSku}
                          </div>
                          <span className="text-xs bg-emerald-50 text-emerald-600 border border-emerald-200 px-2.5 py-1.5 rounded-lg font-bold uppercase tracking-wider"> Auto</span>
                        </div>
                        <p className="text-xs font-bold text-slate-400 mt-1">Auto-assigned on save</p>
                      </div>
                    )}
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Store Assignment *</label>
                      <input 
                        list="store-suggestions"
                        required
                        disabled={selectedStoreId !== 'all'}
                        placeholder="Type or select Store"
                        value={stores.find(s => s._id === form.storeId)?.name || form.storeId || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          const existing = stores.find(s => s.name.toLowerCase() === val.toLowerCase());
                          setForm({ ...form, storeId: existing ? existing._id : val });
                        }}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all disabled:opacity-50" 
                      />
                      <datalist id="store-suggestions">
                        {stores.map((s) => <option key={s._id} value={s.name} />)}
                      </datalist>
                      {selectedStoreId === 'all' && !form.storeId && (
                        <p className="text-xs font-bold text-rose-500 mt-1">Please select a store to register this device</p>
                      )}
                    </div>
                    <div className="md:col-span-3">
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Primary Product Image URL (External Link) *</label>
                      <div className="flex gap-4">
                        <div className="flex-1">
                          <input 
                            required
                            value={form.productLink} 
                            onChange={(e) => {
                              let val = e.target.value;
                                // Auto-convert external links on paste (Drive, Unsplash, etc.)
                                const converted = convertExternalUrl(val);
                                if (converted && converted !== val) {
                                  val = converted;
                                  toast.info('External link auto-converted to direct image URL');
                                }
                                setForm({ ...form, productLink: val });
                            }}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" 
                            placeholder="Paste the direct image link here (e.g. https://example.com/phone.jpg)" 
                          />
                          {form.productLink && !isDirectImageUrl(form.productLink) ? (
                            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mt-2 space-y-2">
                              <p className="text-xs text-amber-700 font-bold uppercase tracking-wider flex items-center gap-1">
                                 Not a Direct Image Link
                              </p>
                              <p className="text-xs font-bold text-amber-600 leading-relaxed">
                                This link leads to a <strong>web page</strong>, not an image file. To fix this:
                              </p>
                              <ul className="text-xs font-bold text-amber-600 list-disc ml-4 space-y-1">
                                <li><strong>For Unsplash/Websites:</strong> Right-click the image on the site and select <strong>"Copy image address"</strong>.</li>
                                <li><strong>For Google Drive:</strong> Use: Share → Change to "Anyone with link" → Copy link.</li>
                              </ul>
                            </div>
                          ) : (
                            <p className="text-xs font-bold text-slate-400 mt-1.5">This link will be used as the primary display image.</p>
                          )}
                        </div>
                        {form.productLink && (
                          <div className="w-20 h-20 rounded-xl border-2 border-brand-indigo/20 overflow-hidden shadow-sm flex-shrink-0 bg-slate-50">
                            <img 
                              src={getImageUrl(form.productLink)} 
                              alt="Preview" 
                              className="w-full h-full object-cover"
                              onError={(e) => handleImageError(e, 'Phone')}
                            />
                          </div>
                        )}
                      </div>
                    </div>

                  </div>
                </div>

                {/* Section 2: Technical Specifications */}
                <div className="space-y-5">
                  <h3 className="text-xs font-bold text-brand-indigo uppercase tracking-widest flex items-center gap-2 border-b border-slate-100 pb-3">
                    <Cpu size={16} /> Technical Specifications
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">RAM Capacity</label>
                      <input value={form.ram} onChange={(e) => setForm({ ...form, ram: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" placeholder="e.g. 8GB, 12GB" />
                    </div>
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Internal Storage</label>
                      <input value={form.storage} onChange={(e) => setForm({ ...form, storage: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" placeholder="e.g. 128GB, 256GB" />
                    </div>
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Color</label>
                      <input value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" placeholder="e.g. Titanium Gray" />
                    </div>
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Condition *</label>
                      <select value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all cursor-pointer">
                        <option value="new">Brand New</option>
                        <option value="used">Pre-Owned / Used</option>
                        <option value="refurbished">Refurbished</option>
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">IMEI Numbers <span className="font-bold text-slate-400 normal-case">(Comma or new line separated — one per unit, Stock Quantity auto-updates to match)</span></label>
                      <textarea rows={2} value={form.imei} onChange={(e) => {
                        const imeiValue = e.target.value;
                        const imeiCount = imeiValue.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).length;
                        setForm((f) => ({ ...f, imei: imeiValue, stock: imeiCount > 0 ? String(imeiCount) : f.stock }));
                      }} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all resize-none" placeholder="Enter IMEI numbers..." />
                    </div>
                    <div className="md:col-span-2">
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Warranty Details</label>
                      <textarea rows={2} value={form.warranty} onChange={(e) => setForm({ ...form, warranty: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all resize-none" placeholder="e.g. 1 Year Company Warranty" />
                    </div>
                  </div>
                </div>

                {/* Section 3: Pricing & Inventory */}
                <div className="space-y-5">
                  <h3 className="text-xs font-bold text-brand-indigo uppercase tracking-widest flex items-center gap-2 border-b border-slate-100 pb-3">
                    <Tag size={16} /> Pricing & Supplier Info
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Selling Price *</label>
                      <input type="number" required value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-bold text-brand-indigo focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" placeholder="0.00" />
                    </div>
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Minimum Price</label>
                      <input type="number" min="0" value={form.minPrice} onChange={(e) => setForm({ ...form, minPrice: e.target.value })} className="w-full bg-rose-50 border border-rose-200 rounded-xl py-3 px-4 text-sm font-bold text-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-all" placeholder="Cannot sell below" />
                    </div>
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Purchase/Cost Price</label>
                      <input type="number" value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" placeholder="0.00" />
                    </div>
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">
                        Stock Quantity *
                        {form.imei.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).length > 0 && (
                          <span className="font-bold text-emerald-500 normal-case ml-1">(auto-set from IMEI count)</span>
                        )}
                      </label>
                      <input
                        type="number"
                        required
                        readOnly={form.imei.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).length > 0}
                        value={form.stock}
                        onChange={(e) => setForm({ ...form, stock: e.target.value })}
                        className={`w-full border rounded-xl py-3 px-4 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all ${form.imei.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).length > 0 ? 'bg-emerald-50 border-emerald-200 text-emerald-700 cursor-not-allowed' : 'bg-slate-50 border-slate-200 text-slate-800'}`}
                        placeholder="0"
                      />
                    </div>
                    <div>
                      <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Supplier</label>
                      <input 
                        list="supplier-suggestions"
                        placeholder="Search or select supplier"
                        value={form.supplierId === 'none' ? 'None' : (suppliers.find(s => s._id === form.supplierId)?.name || form.supplierId || '')}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val.toLowerCase() === 'none' || val === '') {
                            setForm({ ...form, supplierId: 'none' });
                          } else {
                            const existing = suppliers.find(s => s.name.toLowerCase() === val.toLowerCase());
                            setForm({ ...form, supplierId: existing ? existing._id : val });
                          }
                        }}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all" 
                      />
                      <datalist id="supplier-suggestions">
                        <option value="None" />
                        {suppliers.map((s) => <option key={s._id} value={s.name}>{s.company}</option>)}
                      </datalist>
                    </div>
                  </div>
                </div>

                {/* Section 4: Product Images */}
                <div className="space-y-5">
                  <h3 className="text-xs font-bold text-brand-indigo uppercase tracking-widest flex items-center gap-2 border-b border-slate-100 pb-3">
                    <ImageIcon size={16} /> Product Images
                  </h3>

                  {/* Uploaded previews */}
                  <div className="flex flex-wrap gap-4">
                    {/* Show productLink as the first image if it exists */}
                    {form.productLink && (
                      <div className="relative group">
                        <img
                          src={getImageUrl(form.productLink)}
                          alt="Main"
                          className="w-24 h-24 object-cover rounded-xl border-2 border-brand-indigo shadow-md"
                          onError={(e) => handleImageError(e, 'Phone')}
                        />
                        <span className="absolute top-2 left-2 bg-brand-indigo text-white text-xs uppercase tracking-wider font-bold px-2 py-0.5 rounded-md shadow-sm">LINK</span>
                      </div>
                    )}
                    
                    {uploadedImages.filter(url => url !== form.productLink).map((url, i) => (
                        <div key={i} className="relative group">
                          <img
                            src={getImageUrl(url)}
                            alt={`img-${i}`}
                            className="w-24 h-24 object-cover rounded-xl border-2 border-slate-200 shadow-sm transition-all group-hover:border-slate-300"
                            onError={(e) => handleImageError(e, 'Image')}
                          />
                          <button
                            type="button"
                            onClick={() => setUploadedImages(prev => prev.filter(u => u !== url))}
                            className="absolute -top-2 -right-2 w-6 h-6 bg-rose-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all hover:bg-rose-600 shadow-sm shadow-rose-500/30 scale-90 group-hover:scale-100"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))}
                  </div>

                  <div className="flex gap-3">
                    <input 
                      id="secondary-image-input"
                      type="text" 
                      placeholder="Add another secondary image URL..." 
                      className="flex-1 bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 focus:border-brand-indigo transition-all shadow-sm"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addImageUrl(e.target.value.trim());
                          e.target.value = '';
                        }
                      }}
                    />
                    <button 
                      type="button"
                      onClick={() => {
                        const input = document.getElementById('secondary-image-input');
                        addImageUrl(input.value.trim());
                        input.value = '';
                      }}
                      className="bg-brand-indigo/10 text-brand-indigo font-bold text-xs uppercase tracking-wider px-6 rounded-xl hover:bg-brand-indigo/20 transition-all border border-brand-indigo/20"
                    >
                      Add Image
                    </button>
                  </div>
                </div>

                <div className="flex gap-4 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setShowModal(false)} className="px-8 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-bold text-xs uppercase tracking-wider transition-all">
                    Cancel
                  </button>
                  <button type="submit" disabled={saving} className="flex-1 bg-gradient-to-r from-brand-indigo to-brand-violet text-white py-4 rounded-2xl font-bold text-xs uppercase tracking-wider hover:opacity-95 shadow-lg shadow-brand-indigo/20 transition-all disabled:opacity-50">
                    {saving ? 'Processing...' : editingId ? 'Update Device Record' : 'Register Device'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>

      {stockFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={handleAddStock} className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex justify-between items-start">
              <div>
                <h3 className="text-lg font-bold text-slate-800">Add Stock</h3>
                <p className="text-xs font-bold text-slate-400">{stockFor.name} · current stock {stockFor.stock} · current price Rs. {stockFor.price}</p>
              </div>
              <button type="button" onClick={() => setStockFor(null)} className="text-slate-400 hover:text-slate-600"><X size={20} /></button>
            </div>
            <div>
              <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">IMEI Numbers <span className="font-bold text-slate-400 normal-case">(comma or new line — quantity auto-counts)</span></label>
              <textarea rows={3} value={stockForm.imei} onChange={(e) => setStockForm({ ...stockForm, imei: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20 resize-none" placeholder="Enter IMEI numbers..." />
            </div>
            {parseImeis(stockForm.imei).length > 0 ? (
              <p className="text-xs font-bold text-emerald-600">Quantity: {parseImeis(stockForm.imei).length}</p>
            ) : (
              <div>
                <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Quantity (if no IMEI)</label>
                <input type="number" min="1" value={stockForm.qty} onChange={(e) => setStockForm({ ...stockForm, qty: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20" />
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Selling Price *</label>
                <input type="number" required value={stockForm.price} onChange={(e) => setStockForm({ ...stockForm, price: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20" />
              </div>
              <div>
                <label className="text-xs uppercase font-bold tracking-wider text-slate-500 block mb-1.5">Cost Price</label>
                <input type="number" value={stockForm.cost} onChange={(e) => setStockForm({ ...stockForm, cost: e.target.value })} className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-indigo/20" />
              </div>
            </div>
            {Number(stockForm.price) !== Number(stockFor.price) && (
              <p className="text-xs font-bold text-amber-600">Price differs → a new listing is created; old stock keeps Rs. {stockFor.price}.</p>
            )}
            <button type="submit" disabled={saving} className="w-full bg-brand-indigo text-white font-bold rounded-xl py-3 disabled:opacity-60">{saving ? 'Processing...' : 'Add Stock'}</button>
          </form>
        </div>
      )}

      {pwProduct && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50" style={{ zIndex: 10000 }}>
          <form onSubmit={handlePasswordConfirm} className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <h3 className="text-base font-bold text-slate-900 mb-1">Confirm update</h3>
            <p className="text-xs text-slate-500 mb-4">Enter your admin password to edit this phone.</p>
            <input type="password" autoFocus required value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Admin password" className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm mb-4" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setPwProduct(null); setPw(''); }} className="px-4 py-2 text-sm font-bold text-slate-600 rounded-lg border border-slate-200">Cancel</button>
              <button type="submit" disabled={pwChecking} className="px-4 py-2 text-sm font-bold text-white bg-blue-600 rounded-lg">{pwChecking ? 'Checking...' : 'Confirm'}</button>
            </div>
          </form>
        </div>
      )}

      <DeleteConfirmationModal
        isOpen={deleteModalOpen}
        onClose={() => { setDeleteModalOpen(false); setItemToDelete(null); }}
        onConfirm={handleDeleteConfirm}
        itemName={itemToDelete?.name}
      />
    </DashboardLayout>
  );
};

export default AdminPhones;
