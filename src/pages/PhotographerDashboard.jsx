
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import Button from '../components/ui/Button';
import { Copy, Check, MessageSquare, Eye, FileCheck, Image as ImageIcon, Share2, HelpCircle, Wallet, Search, Settings } from 'lucide-react';
import ConnectStripe from '../components/stripe/ConnectStripe';
import Toast from '../components/ui/Toast';
import PaymentSettingsModal from '../components/PaymentSettingsModal';
import ShareModal from '../components/ShareModal';
import DashboardSetupModal from '../components/DashboardSetupModal';
import WithdrawalModal from '../components/WithdrawalModal';
import SkeletonPage from '../components/ui/SkeletonPage';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { formatPrice } from '../utils/currencies';
import { useLanguage } from '../context/LanguageContext';
import '../components/ui/ui.css';

const PhotographerDashboard = () => {
    const { user, profile, refreshProfile } = useAuth();
    const { t } = useLanguage();
    const [activeTab, setActiveTab] = useState('albums'); // 'albums' or 'sales'
    const [toast, setToast] = useState(null);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [inspectingTx, setInspectingTx] = useState(null);
    const [inspectingProofUrl, setInspectingProofUrl] = useState(null);
    const [photogMsg, setPhotogMsg] = useState('');

    useEffect(() => {
        let active = true;
        const loadProofUrl = async () => {
            const raw = inspectingTx?.payment_proof_url;
            if (!raw) {
                if (active) setInspectingProofUrl(null);
                return;
            }
            try {
                let objectPath = raw;
                const marker = '/payment-proofs/';
                if (raw.includes(marker)) {
                    objectPath = decodeURIComponent(raw.split(marker)[1].split('?')[0]);
                }
                const { data, error } = await supabase.storage
                    .from('payment-proofs')
                    .createSignedUrl(objectPath, 3600);
                if (active) {
                    setInspectingProofUrl(!error && data?.signedUrl ? data.signedUrl : raw);
                }
            } catch {
                if (active) setInspectingProofUrl(raw);
            }
        };
        loadProofUrl();
        return () => { active = false; };
    }, [inspectingTx]);
    const [savingMsg, setSavingMsg] = useState(false);

    // Share Modal State
    const [shareModalOpen, setShareModalOpen] = useState(false);
    const [shareModalAlbum, setShareModalAlbum] = useState(null);
    const [setupModalOpen, setSetupModalOpen] = useState(false);
    const [withdrawalModalOpen, setWithdrawalModalOpen] = useState(false);

    // Albums State
    const [albums, setAlbums] = useState([]);
    const [loadingAlbums, setLoadingAlbums] = useState(true);

    // Sales State
    const [sales, setSales] = useState([]);
    const [loadingSales, setLoadingSales] = useState(false);
    const [salesStats, setSalesStats] = useState({ total: 0, net: 0, count: 0 });
    const [copiedAlbumId, setCopiedAlbumId] = useState(null);
    const [paymentFilter, setPaymentFilter] = useState('all'); // 'all', 'stripe', 'bank_transfer'
    const [dateFilter, setDateFilter] = useState('all'); // 'all', 'today', '7days', '30days', '90days'
    const [albumFilter, setAlbumFilter] = useState('all'); // 'all' or album_id
    const [statusFilter, setStatusFilter] = useState('all'); // 'all', 'paid', 'manual_pending'
    const [orderSearch, setOrderSearch] = useState('');

    // Runner Details Modal State
    const [selectedRunner, setSelectedRunner] = useState(null);
    const [runnerPurchases, setRunnerPurchases] = useState([]);
    const [loadingRunnerData, setLoadingRunnerData] = useState(false);

    useEffect(() => {
        if (user) {
            fetchAlbums();
            fetchSales();
        }
    }, [user]);

    const fetchAlbums = async () => {
        try {
            const { data, error } = await supabase
                .from('albums')
                .select('*, photos(count)')
                .eq('photographer_id', user.id)
                .order('created_at', { ascending: false });

            if (error) throw error;
            setAlbums(data);
        } catch (error) {
            console.error('Error fetching albums:', error);
        } finally {
            setLoadingAlbums(false);
        }
    };

    const fetchSales = async () => {
        setLoadingSales(true);
        try {
            const { data, error } = await supabase
                .from('transactions')
                .select(`
                    *,
                    albums:album_id (title),
                    profiles:buyer_id (full_name, email, phone, whatsapp)
                `)
                .eq('photographer_id', user.id)
                .order('created_at', { ascending: false });

            if (error) {
                console.error("Supabase Sales Fetch Error:", error);
                throw error;
            }
            console.log("Sales Data Fetched:", data);
            setSales(data);

            // Calculate Stats
            const total = data.reduce((sum, t) => sum + Number(t.amount || 0), 0);
            const net = data.reduce((sum, t) => sum + (Number(t.amount || 0) - Number(t.commission_amount || 0)), 0);
            setSalesStats({
                total,
                net,
                count: data.length
            });

        } catch (error) {
            console.error('Error fetching sales:', error);
        } finally {
            setLoadingSales(false);
        }
    };

    const fetchRunnerPurchases = async (runnerId, runnerName, runnerEmail) => {
        setLoadingRunnerData(true);
        setSelectedRunner({ id: runnerId, name: runnerName, email: runnerEmail });

        try {
            const { data, error } = await supabase
                .from('transactions')
                .select(`
                    *,
                    albums:album_id (id, title, slug)
                `)
                .eq('buyer_id', runnerId)
                .eq('photographer_id', user.id)
                .order('created_at', { ascending: false });

            if (error) throw error;

            // count photos from unlocked_photo_ids array
            const purchasesWithPhotoCounts = data.map(purchase => ({
                ...purchase,
                photo_count: purchase.unlocked_photo_ids?.length || 0
            }));

            setRunnerPurchases(purchasesWithPhotoCounts);
        } catch (error) {
            console.error('Error fetching runner purchases:', error);
            setToast({ message: 'Failed to load runner details', type: 'error' });
        } finally {
            setLoadingRunnerData(false);
        }
    };

    const handleShare = (album) => {
        setShareModalAlbum(album);
        setShareModalOpen(true);
    };

    const handleApprovePayment = async (txId) => {
        try {
            const { error } = await supabase
                .from('transactions')
                .update({ status: 'paid' })
                .eq('id', txId);

            if (error) throw error;

            // Send purchase confirmation email (non-blocking)
            supabase.functions.invoke('send-order-confirmation', {
                body: { transactionId: txId }
            }).catch(emailErr => console.warn('Order confirmation email skipped:', emailErr));

            setToast({ message: 'Payment approved! Photos unlocked & confirmation email sent.', type: 'success' });
            fetchSales(); // Refresh the list
        } catch (error) {
            console.error('Error approving payment:', error);
            setToast({ message: 'Error approving payment.', type: 'error' });
        }
    };

    const handleSaveMessage = async () => {
        if (!inspectingTx) return;
        setSavingMsg(true);
        try {
            const { error } = await supabase
                .from('transactions')
                .update({ photographer_message: photogMsg })
                .eq('id', inspectingTx.id);

            if (error) throw error;

            setToast({ message: 'Message saved!', type: 'success' });
            fetchSales(); // Refresh list
        } catch (error) {
            console.error("Error saving message:", error);
            setToast({ message: 'Error saving message', type: 'error' });
        } finally {
            setSavingMsg(false);
        }
    };

    // Filter sales based on payment method, date, and album
    const filteredSales = sales.filter(sale => {
        // Payment method filter
        if (paymentFilter === 'stripe' && sale.payment_method === 'bank_transfer') return false;
        if (paymentFilter === 'bank_transfer' && sale.payment_method !== 'bank_transfer') return false;

        // Date filter
        if (dateFilter !== 'all') {
            const saleDate = new Date(sale.created_at);
            const now = new Date();

            if (dateFilter === 'today') {
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const saleDateOnly = new Date(saleDate);
                saleDateOnly.setHours(0, 0, 0, 0);
                if (saleDateOnly.getTime() !== today.getTime()) return false;
            } else {
                const daysDiff = Math.floor((now - saleDate) / (1000 * 60 * 60 * 24));
                if (dateFilter === '7days' && daysDiff > 7) return false;
                if (dateFilter === '30days' && daysDiff > 30) return false;
                if (dateFilter === '90days' && daysDiff > 90) return false;
            }
        }

        // Album filter
        if (albumFilter !== 'all' && sale.album_id !== albumFilter) return false;

        // Status filter
        if (statusFilter === 'manual_pending' && sale.status !== 'manual_pending') return false;
        if (statusFilter === 'paid' && sale.status !== 'paid') return false;

        // Order number search
        if (orderSearch && !sale.order_number?.toLowerCase().includes(orderSearch.toLowerCase())) return false;

        return true;
    });

    // Calculate filtered stats
    const filteredStats = {
        total: filteredSales.reduce((sum, t) => sum + Number(t.amount || 0), 0),
        net: filteredSales.reduce((sum, t) => sum + (Number(t.amount || 0) - Number(t.commission_amount || 0)), 0),
        count: filteredSales.length
    };

    if (loadingAlbums) return <SkeletonPage />;

    return (
        <div className="dashboard-container">
            <header className="dashboard-header">
                <h1>{profile?.role === 'admin' ? `${t('dashboard')} (Admin Mode)` : t('dashboard')}</h1>
                <div className="dashboard-actions">
                    <Button
                        variant="secondary"
                        onClick={() => setSetupModalOpen(true)}
                        style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: '#F5A623', color: 'white', border: 'none' }}
                    >
                        <HelpCircle size={18} />
                        {t('db_setup_guide').toUpperCase()}
                    </Button>
                    <Button className="action-btn" onClick={() => setIsSettingsOpen(true)}>{t('db_payment_options').toUpperCase()}</Button>
                    <Link to="/photographer/packages">
                        <Button className="action-btn">{t('nav_pricing').toUpperCase()} {t('settings').toUpperCase()}</Button>
                    </Link>
                    <Link to="/photographer/albums/new">
                        <Button className="action-btn">+ {t('db_create_album').toUpperCase()}</Button>
                    </Link>
                    <Link to="/photographer/settings" title="General Settings" className="settings-icon-link">
                        <Settings size={24} className="settings-icon" />
                    </Link>
                </div>
            </header>

            <PaymentSettingsModal
                isOpen={isSettingsOpen}
                onClose={() => setIsSettingsOpen(false)}
                profile={profile}
                onSave={() => {
                    setToast({ message: 'Payment settings saved!', type: 'success' });
                    if (refreshProfile) refreshProfile();
                }}
            />

            <ConnectStripe />

            {['creator', 'photographer'].includes(profile?.role) && profile?.is_approved === false && (
                <div
                    style={{
                        background: profile?.approval_status === 'rejected' ? '#fef2f2' : '#fff7ed',
                        border: `1px solid ${profile?.approval_status === 'rejected' ? '#fecaca' : '#fed7aa'}`,
                        borderLeft: `4px solid ${profile?.approval_status === 'rejected' ? '#dc2626' : '#f5a623'}`,
                        borderRadius: '6px',
                        padding: '1rem 1.25rem',
                        margin: '1rem 0 1.5rem 0',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.35rem'
                    }}
                >
                    <strong style={{
                        color: profile?.approval_status === 'rejected' ? '#991b1b' : '#9a3412',
                        fontSize: '0.95rem',
                        fontFamily: "'Montserrat', sans-serif",
                        textTransform: 'uppercase',
                        letterSpacing: '0.03em'
                    }}>
                        {profile?.approval_status === 'rejected'
                            ? 'Account Not Approved for Selling'
                            : 'Account Pending Admin Approval'}
                    </strong>
                    <p style={{
                        margin: 0,
                        fontSize: '0.875rem',
                        color: profile?.approval_status === 'rejected' ? '#7f1d1d' : '#7c2d12',
                        lineHeight: 1.5
                    }}>
                        {profile?.approval_status === 'rejected'
                            ? 'Your photographer account has not been approved to publish or sell albums yet. Please contact support if you believe this is a mistake.'
                            : 'You can prepare your profile, payment settings, and draft albums now. Once an administrator approves your account, you will be able to publish albums and start selling.'}
                    </p>
                </div>
            )}

            {/* Tabs */}
            <div className="dashboard-tabs">
                <button
                    onClick={() => setActiveTab('albums')}
                    className={`tab-button ${activeTab === 'albums' ? 'active' : ''}`}
                >
                    {t('db_my_albums')}
                </button>
                <button
                    onClick={() => setActiveTab('sales')}
                    className={`tab-button ${activeTab === 'sales' ? 'active' : ''}`}
                >
                    {t('nav_sales')}
                </button>
            </div>

            {/* TAB CONTENT: ALBUMS */}
            {
                activeTab === 'albums' && (
                    <div className="tab-content">
                        {loadingAlbums ? (
                            <p className="loading-text">{t('db_loading_albums')}</p>
                        ) : albums.length === 0 ? (
                            <div className="empty-dashboard-state">
                                <p>{t('db_no_albums')}</p>
                                <Link to="/photographer/albums/new">
                                    <Button variant="orange">{t('db_create_first')}</Button>
                                </Link>
                            </div>
                        ) : (
                            <div className="dashboard-albums-grid">
                                {albums.map((album) => (
                                    <div key={album.id} className="album-card-mini">
                                        <div className="album-card-mini-image">
                                            {album.cover_image_url ? (
                                                <img src={album.cover_image_url} alt={album.title} />
                                            ) : (
                                                <div className="no-cover-placeholder">
                                                    <div className="placeholder-logo">RUN CAPTURES</div>
                                                    <span className="no-cover-badge">{t('db_no_cover')}</span>
                                                </div>
                                            )}
                                            {album.pre_inscription_enabled && (
                                                <div className="pre-inscription-label">{t('db_pre_registration')}</div>
                                            )}
                                            {album.is_free && (
                                                <div className="free-album-label">{t('db_free_album')}</div>
                                            )}
                                        </div>
                                        <div className="album-card-mini-body">
                                            <h3>{album.title}</h3>
                                            <div className="album-card-stats">
                                                <span className="photo-count">
                                                    <ImageIcon size={14} />
                                                    {album.photos?.[0]?.count || 0} {t('photos')}
                                                </span>
                                                <span className={`album-meta-badge ${album.is_published ? 'published' : ''}`}>
                                                    {album.is_published ? t('db_published') : t('db_draft')}
                                                </span>
                                            </div>
                                            <div style={{ display: 'flex', gap: '1rem', marginTop: 'auto' }}>
                                                <Link to={`/photographer/albums/${encodeURIComponent(album.slug || album.title)}/edit`} style={{ flex: 1 }}>
                                                    <Button className="w-full action-btn">{t('edit')}</Button>
                                                </Link>
                                                <Button
                                                    variant="orange"
                                                    onClick={() => handleShare(album)}
                                                    style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', padding: '0 1rem', background: '#F5A623', color: '#0A162B', border: 'none', fontWeight: 700 }}
                                                    title={t('share')}
                                                >
                                                    <Share2 size={16} />
                                                    {t('share')}
                                                </Button>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )
            }

            {/* TAB CONTENT: SALES */}
            {
                activeTab === 'sales' && (
                    <div className="tab-content sales-content">
                        {/* Sales Top Section: Trend Chart */}
                        <div className="sales-top-layout">
                            <div className="sales-chart-container">
                                <h3 className="chart-title">{t('db_revenue_trend')}</h3>
                                <ResponsiveContainer width="100%" height={240}>
                                    <AreaChart data={(() => {
                                        // Group sales by date for chart
                                        const salesByDate = {};
                                        filteredSales.forEach(sale => {
                                            const date = new Date(sale.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                                            if (!salesByDate[date]) {
                                                salesByDate[date] = 0;
                                            }
                                            salesByDate[date] += Number(sale.amount || 0);
                                        });
                                        return Object.entries(salesByDate).map(([date, amount]) => ({ date, amount })).slice(-10);
                                    })()}>
                                        <defs>
                                            <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#F5A623" stopOpacity={0.8} />
                                                <stop offset="95%" stopColor="#F5A623" stopOpacity={0.1} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                                        <XAxis
                                            dataKey="date"
                                            stroke="#64748b"
                                            style={{ fontSize: '0.65rem', fontWeight: 600 }}
                                            axisLine={false}
                                            tickLine={false}
                                        />
                                        <YAxis
                                            stroke="#64748b"
                                            style={{ fontSize: '0.65rem', fontWeight: 600 }}
                                            tickFormatter={(value) => formatPrice(value, profile?.currency)}
                                            axisLine={false}
                                            tickLine={false}
                                        />
                                        <Tooltip
                                            contentStyle={{
                                                backgroundColor: 'white',
                                                border: 'none',
                                                borderRadius: '12px',
                                                boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)'
                                            }}
                                            formatter={(value) => [formatPrice(value, profile?.currency), 'Revenue']}
                                        />
                                        <Area
                                            type="monotone"
                                            dataKey="amount"
                                            stroke="#F5A623"
                                            strokeWidth={3}
                                            fillOpacity={1}
                                            fill="url(#colorRevenue)"
                                        />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>
                        </div>

                        {/* Stats Overview */}
                        <div className="stats-grid">
                            <div className="stat-card">
                                <div className="stat-label">{t('db_total_volume')}</div>
                                <div className="stat-value">{formatPrice(filteredStats.total, profile?.currency)}</div>
                            </div>
                            <div className="stat-card highlight">
                                <div className="stat-label">{t('db_net_revenue')}</div>
                                <div className="stat-value">{formatPrice(filteredStats.net, profile?.currency)}</div>
                                <div className="stat-note">Payments via Stripe</div>
                                {profile?.stripe_account_id && (
                                    <Button
                                        onClick={() => setWithdrawalModalOpen(true)}
                                        style={{
                                            marginTop: '1rem',
                                            width: '100%',
                                            background: '#059669',
                                            color: 'white',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '0.5rem',
                                            fontWeight: 700,
                                            border: 'none'
                                        }}
                                    >
                                        <Wallet size={18} />
                                        {t('db_withdraw')}
                                    </Button>
                                )}
                            </div>
                            <div className="stat-card">
                                <div className="stat-label">{t('db_total_orders')}</div>
                                <div className="stat-value">{filteredStats.count}</div>
                            </div>
                        </div>

                        {/* Enhanced Filters Section */}
                        <div className="filters-section">
                            {/* Payment Method Filter */}
                            <div className="filter-group">
                                <label className="filter-label">{t('db_payment_method')}</label>
                                <div className="filter-buttons">
                                    <button className={`filter-btn ${paymentFilter === 'all' ? 'active' : ''}`} onClick={() => setPaymentFilter('all')}>{t('all')}</button>
                                    <button className={`filter-btn ${paymentFilter === 'stripe' ? 'active' : ''}`} onClick={() => setPaymentFilter('stripe')}>Stripe</button>
                                    <button className={`filter-btn ${paymentFilter === 'bank_transfer' ? 'active' : ''}`} onClick={() => setPaymentFilter('bank_transfer')}>{t('db_bank_transfer')}</button>
                                </div>
                            </div>

                            {/* Date Range Filter */}
                            <div className="filter-group">
                                <label className="filter-label">{t('db_date_range')}</label>
                                <div className="filter-buttons">
                                    <button className={`filter-btn ${dateFilter === 'all' ? 'active' : ''}`} onClick={() => setDateFilter('all')}>{t('all_time')}</button>
                                    <button className={`filter-btn ${dateFilter === 'today' ? 'active' : ''}`} onClick={() => setDateFilter('today')}>{t('today')}</button>
                                    <button className={`filter-btn ${dateFilter === '7days' ? 'active' : ''}`} onClick={() => setDateFilter('7days')}>{t('days_7')}</button>
                                    <button className={`filter-btn ${dateFilter === '30days' ? 'active' : ''}`} onClick={() => setDateFilter('30days')}>{t('days_30')}</button>
                                    <button className={`filter-btn ${dateFilter === '90days' ? 'active' : ''}`} onClick={() => setDateFilter('90days')}>{t('days_90')}</button>
                                </div>
                            </div>

                            {/* Status Filter */}
                            <div className="filter-group">
                                <label className="filter-label">{t('db_approval_status')}</label>
                                <div className="filter-buttons">
                                    <button className={`filter-btn ${statusFilter === 'all' ? 'active' : ''}`} onClick={() => setStatusFilter('all')}>{t('all')}</button>
                                    <button className={`filter-btn ${statusFilter === 'manual_pending' ? 'active' : ''}`} onClick={() => setStatusFilter('manual_pending')} style={{ color: statusFilter === 'manual_pending' ? 'white' : '#9a3412', borderColor: statusFilter === 'manual_pending' ? '#F5A623' : '#ffedd5' }}>{t('db_pending_approval')}</button>
                                    <button className={`filter-btn ${statusFilter === 'paid' ? 'active' : ''}`} onClick={() => setStatusFilter('paid')}>{t('db_approved')}</button>
                                </div>
                            </div>

                            {/* Album Filter */}
                            <div className="filter-group">
                                <label className="filter-label">{t('db_album')}</label>
                                <select className="album-filter-select" value={albumFilter} onChange={(e) => setAlbumFilter(e.target.value)}>
                                    <option value="all">{t('db_all_albums')}</option>
                                    {albums.map(album => (
                                        <option key={album.id} value={album.id}>
                                            {album.title}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* Order Search */}
                            <div className="filter-group">
                                <label className="filter-label">{t('db_search_order')}</label>
                                <div className="search-input-wrapper">
                                    <Search size={16} className="search-icon" />
                                    <input type="text" placeholder={t('db_order_number')} value={orderSearch} onChange={(e) => setOrderSearch(e.target.value)} className="order-search-input" />
                                </div>
                            </div>
                        </div>

                        {/* Desktop Transactions Table */}
                        <div className="transactions-table-wrapper hide-mobile">
                            <table className="transactions-table">
                                <thead>
                                    <tr>
                                        <th>{t('date')}</th>
                                        <th>{t('db_order_hash')}</th>
                                        <th>{t('db_album')}</th>
                                        <th>{t('db_runner')}</th>
                                        <th style={{ textAlign: 'right' }}>{t('db_gross')}</th>
                                        <th style={{ textAlign: 'right' }}>{t('db_commission')}</th>
                                        <th style={{ textAlign: 'right' }}>{t('db_net')}</th>
                                        <th style={{ textAlign: 'center' }}>{t('status')}</th>
                                        <th style={{ textAlign: 'center' }}>{t('actions')}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredSales.length === 0 ? (
                                        <tr>
                                            <td colSpan="8" className="empty-table-cell">
                                                {t('db_no_sales')}
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredSales.map(tx => (
                                            <tr key={tx.id}>
                                                <td>{new Date(tx.created_at).toLocaleDateString()}</td>
                                                <td style={{ fontWeight: 700, color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                        {tx.order_number || 'N/A'}
                                                        {tx.order_number && (
                                                            <button
                                                                onClick={() => {
                                                                    navigator.clipboard.writeText(tx.order_number);
                                                                    setToast({ message: 'Order # copied!', type: 'success' });
                                                                }}
                                                                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: '2px', display: 'flex' }}
                                                                title="Copy Order #"
                                                            >
                                                                <Copy size={12} />
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                                <td>{tx.albums?.title || 'Unknown Album'}</td>
                                                <td>
                                                    <button
                                                        onClick={() => fetchRunnerPurchases(tx.buyer_id, tx.profiles?.full_name || 'Guest', tx.profiles?.email)}
                                                        className="runner-name-btn"
                                                        style={{
                                                            background: 'none',
                                                            border: 'none',
                                                            color: '#F5A623',
                                                            cursor: 'pointer',
                                                            textDecoration: 'underline',
                                                            fontWeight: 600,
                                                            padding: 0
                                                        }}
                                                    >
                                                        {tx.profiles?.full_name || 'Guest'}
                                                    </button>
                                                </td>
                                                <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatPrice(tx.amount, tx.currency || profile?.currency)}</td>
                                                <td className="commission-text" style={{ textAlign: 'right' }}>-{formatPrice(tx.commission_amount, tx.currency || profile?.currency)}</td>
                                                <td className="net-text" style={{ textAlign: 'right' }}>
                                                    {formatPrice(Number(tx.amount) - Number(tx.commission_amount), tx.currency || profile?.currency)}
                                                </td>
                                                <td style={{ textAlign: 'center' }}>
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'center' }}>
                                                        <span className={`status-badge ${tx.status}`}>
                                                            {tx.status === 'manual_pending'
                                                                ? 'PENDING'
                                                                : tx.status === 'paid'
                                                                    ? 'PAID'
                                                                    : (tx.status || '').replace(/_/g, ' ').toUpperCase()}
                                                        </span>
                                                        {tx.payment_method === 'bank_transfer' && (
                                                            <span style={{ fontSize: '10px', fontWeight: 800, color: '#94a3b8' }}>BANK</span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td style={{ minWidth: '240px' }}>
                                                    {tx.status === 'manual_pending' ? (
                                                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', justifyContent: 'center' }}>
                                                            <Button
                                                                size="sm"
                                                                variant="outline"
                                                                onClick={() => {
                                                                    setInspectingTx(tx);
                                                                    setPhotogMsg(tx.photographer_message || '');
                                                                }}
                                                                className="verify-btn"
                                                                style={{ height: '32px', padding: '0 8px', fontSize: '12px' }}
                                                            >
                                                                <Eye size={13} />
                                                                {t('verify')}
                                                            </Button>
                                                            <Button size="sm" className="approve-btn" onClick={() => handleApprovePayment(tx.id)} style={{ height: '32px', padding: '0 8px', fontSize: '12px' }}>
                                                                {t('approve')}
                                                            </Button>
                                                        </div>
                                                    ) : (
                                                        <div style={{ textAlign: 'center', color: '#cbd5e1' }}>—</div>
                                                    )}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Mobile Transactions List */}
                        <div className="transactions-mobile-list hide-desktop">
                            {filteredSales.length === 0 ? (
                                <p className="empty-text">{t('db_no_sales')}</p>
                            ) : (
                                filteredSales.map(tx => (
                                    <div key={tx.id} className="transaction-card">
                                        <div className="tx-header">
                                            <span className="tx-date">{new Date(tx.created_at).toLocaleDateString()}</span>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <span style={{ fontWeight: 700, fontSize: '0.75rem', color: '#64748b' }}>{tx.order_number || 'N/A'}</span>
                                                {tx.order_number && (
                                                    <button
                                                        onClick={() => {
                                                            navigator.clipboard.writeText(tx.order_number);
                                                            setToast({ message: 'Order # copied!', type: 'success' });
                                                        }}
                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: '2px', display: 'flex' }}
                                                    >
                                                        <Copy size={12} />
                                                    </button>
                                                )}
                                            </div>
                                            <span className={`status-badge ${tx.status}`}>
                                                {tx.status === 'manual_pending'
                                                    ? 'PENDING'
                                                    : tx.status === 'paid'
                                                        ? 'PAID'
                                                        : (tx.status || '').replace(/_/g, ' ').toUpperCase()}
                                                {tx.payment_method === 'bank_transfer' ? ' (Bank)' : ''}
                                            </span>
                                        </div>
                                        <div className="tx-row">
                                            <span className="tx-label">Album:</span>
                                            <span className="tx-value">{tx.albums?.title || 'Unknown'}</span>
                                        </div>
                                        <div className="tx-row">
                                            <span className="tx-label">Runner:</span>
                                            <button
                                                onClick={() => fetchRunnerPurchases(tx.buyer_id, tx.profiles?.full_name || 'Guest', tx.profiles?.email)}
                                                className="runner-name-btn"
                                                style={{
                                                    background: 'none',
                                                    border: 'none',
                                                    color: '#F5A623',
                                                    cursor: 'pointer',
                                                    textDecoration: 'underline',
                                                    fontWeight: 600,
                                                    padding: 0,
                                                    fontSize: 'inherit'
                                                }}
                                            >
                                                {tx.profiles?.full_name || 'Guest'}
                                            </button>
                                        </div>
                                        <div className="tx-footer">
                                            <div className="tx-amount-group">
                                                <span className="tx-label">Net:</span>
                                                <span className="tx-net-amount">{formatPrice(Number(tx.amount) - Number(tx.commission_amount), tx.currency || profile?.currency)}</span>
                                            </div>
                                            <div className="btn-group-mini">
                                                {tx.status === 'manual_pending' && (
                                                    <div style={{ display: 'flex', gap: '8px', width: '100%' }}>
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            className="flex-1"
                                                            onClick={() => {
                                                                setInspectingTx(tx);
                                                                setPhotogMsg(tx.photographer_message || '');
                                                            }}
                                                        >
                                                            Verify
                                                        </Button>
                                                        <Button
                                                            size="sm"
                                                            className="approve-btn flex-1"
                                                            onClick={() => handleApprovePayment(tx.id)}
                                                        >
                                                            Approve
                                                        </Button>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )
            }

            {/* INSPECTION MODAL */}
            {inspectingTx && (
                <div className="inspection-modal-overlay" onClick={() => setInspectingTx(null)}>
                    <div className="inspection-modal-content" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <div className="mobile-handle show-mobile"></div>
                            <h3>Payment Verification</h3>
                            <button className="close-x" onClick={() => setInspectingTx(null)}>&times;</button>
                        </div>

                        <div className="modal-body">
                            <div className="tx-overview">
                                <div className="overview-item">
                                    <label>Album</label>
                                    <span>{inspectingTx.albums?.title}</span>
                                </div>
                                <div className="overview-item">
                                    <label>Buyer</label>
                                    <span>{inspectingTx.profiles?.full_name || 'Guest'} ({inspectingTx.profiles?.email || inspectingTx.buyer_email || 'N/A'})</span>
                                </div>
                                <div className="overview-item">
                                    <label>WhatsApp / Phone</label>
                                    {(() => {
                                        const rawPhone = inspectingTx.profiles?.whatsapp || inspectingTx.profiles?.phone || '';
                                        const digits = rawPhone.replace(/[^\d]/g, '');
                                        if (!digits) {
                                            return (
                                                <span style={{ color: '#94a3b8', fontSize: '0.85rem', fontWeight: 600 }}>
                                                    No phone number added
                                                </span>
                                            );
                                        }
                                        const prefill = encodeURIComponent(
                                            `Hello ${inspectingTx.profiles?.full_name || ''}, regarding your order #${inspectingTx.order_number || inspectingTx.id.slice(0, 8)} for "${inspectingTx.albums?.title || 'album'}" on RUN CAPTURES:`
                                        );
                                        return (
                                            <a
                                                href={`https://wa.me/${digits}?text=${prefill}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '0.45rem',
                                                    background: '#25D366',
                                                    color: '#ffffff',
                                                    padding: '0.45rem 0.85rem',
                                                    borderRadius: '6px',
                                                    fontSize: '0.8rem',
                                                    fontWeight: 700,
                                                    textDecoration: 'none',
                                                    width: 'fit-content'
                                                }}
                                            >
                                                <MessageSquare size={15} />
                                                Contact on WhatsApp ({rawPhone})
                                            </a>
                                        );
                                    })()}
                                </div>
                                <div className="overview-item highlight">
                                    <label>Net Amount to Receive</label>
                                    <span>${(Number(inspectingTx.amount) - Number(inspectingTx.commission_amount)).toFixed(2)}</span>
                                </div>
                            </div>

                            <hr className="modal-divider" />

                            <div className="proof-viewer">
                                <label className="section-label">Payment Proof (Screenshot)</label>
                                {inspectingTx.payment_proof_url ? (
                                    <div className="proof-image-container">
                                        {inspectingProofUrl && (
                                            <>
                                                <img src={inspectingProofUrl} alt="Proof of Payment" />
                                                <a href={inspectingProofUrl} target="_blank" rel="noopener noreferrer" className="zoom-btn">
                                                    <Eye size={16} /> Open full size
                                                </a>
                                            </>
                                        )}
                                    </div>
                                ) : (
                                    <div className="no-proof-state">
                                        <ImageIcon size={48} strokeWidth={1} />
                                        <p>No payment proof sent by runner yet.</p>
                                    </div>
                                )}
                            </div>

                            <div className="message-sender">
                                <label className="section-label">Message to Runner</label>
                                <textarea
                                    placeholder="Write a message to the runner (ex: 'Payment received' or 'Wrong bank details'...)"
                                    value={photogMsg}
                                    onChange={(e) => setPhotogMsg(e.target.value)}
                                    className="message-textarea"
                                />
                                <Button
                                    className="save-msg-btn"
                                    onClick={handleSaveMessage}
                                    disabled={savingMsg}
                                >
                                    {savingMsg ? 'Sending...' : 'Save Message'}
                                </Button>
                            </div>
                        </div>

                        <div className="modal-footer">
                            <Button variant="outline" onClick={() => setInspectingTx(null)}>Close</Button>
                            <Button
                                className="approve-btn-large"
                                onClick={() => {
                                    handleApprovePayment(inspectingTx.id);
                                    setInspectingTx(null);
                                }}
                            >
                                <FileCheck size={20} />
                                Confirm Payment Receipt
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            <ShareModal
                isOpen={shareModalOpen}
                onClose={() => setShareModalOpen(false)}
                album={shareModalAlbum}
                profile={profile}
            />

            <DashboardSetupModal
                isOpen={setupModalOpen}
                onClose={() => setSetupModalOpen(false)}
            />

            <WithdrawalModal
                isOpen={withdrawalModalOpen}
                onClose={() => setWithdrawalModalOpen(false)}
                profile={profile}
            />

            <style>{`
                .dashboard-container {
                    padding: 2rem 4rem;
                    width: 100%;
                    max-width: 100%;
                    margin: 0;
                }

                .dashboard-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 2.5rem;
                }

                .dashboard-header h1 {
                    font-size: 1.8rem;
                    font-weight: 800;
                    margin: 0;
                    line-height: 1.1;
                }

                .dashboard-actions {
                    display: flex;
                    align-items: center;
                    gap: 1rem;
                }
                
                .dashboard-actions button {
                    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
                }

                .dashboard-tabs {
                    display: flex;
                    border-bottom: 1px solid var(--border-subtle);
                    margin-bottom: 2.5rem;
                    gap: 2rem;
                }

                .tab-button {
                    padding: 1rem 0;
                    cursor: pointer;
                    background: none;
                    border: none;
                    border-bottom: 2px solid transparent;
                    color: var(--text-secondary);
                    font-weight: 600;
                    font-size: 1rem;
                    transition: all 0.2s ease;
                }

                .tab-button.active {
                    border-bottom-color: var(--primary-blue);
                    color: var(--text-primary);
                }

                .sales-top-layout {
                    margin-bottom: 2rem;
                }

                .filters-section {
                    background: #ffffff;
                    border: 1px solid #e2e8f0;
                    border-radius: 16px;
                    padding: 1.5rem;
                    margin-bottom: 2rem;
                    display: grid;
                    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
                    gap: 1.5rem;
                }

                .filter-group {
                    display: flex;
                    flex-direction: column;
                    gap: 0.75rem;
                }

                .filter-label {
                    font-size: 0.875rem;
                    font-weight: 700;
                    color: #1e293b;
                    margin: 0;
                    text-transform: uppercase;
                    letter-spacing: 0.05em;
                }

                .filter-buttons {
                    display: flex;
                    gap: 0.5rem;
                    flex-wrap: wrap;
                }

                .filter-btn {
                    padding: 0.625rem 1rem;
                    background: #f8fafc;
                    border: 2px solid #e2e8f0;
                    border-radius: 8px;
                    font-size: 0.8rem;
                    font-weight: 600;
                    color: #64748b;
                    cursor: pointer;
                    transition: all 0.2s ease;
                    white-space: nowrap;
                }

                .filter-btn:hover {
                    background: #f1f5f9;
                    border-color: #cbd5e1;
                    transform: translateY(-1px);
                }

                .filter-btn.active {
                    background: #F5A623;
                    border-color: #F5A623;
                    color: white;
                    box-shadow: 0 2px 4px rgba(245, 166, 35, 0.3);
                }

                .filter-btn.active:hover {
                    background: #E09616;
                    border-color: #E09616;
                }

                .album-filter-select {
                    padding: 0.75rem 1rem;
                    background: white;
                    border: 2px solid #e2e8f0;
                    border-radius: 8px;
                    font-size: 0.875rem;
                    font-weight: 600;
                    color: #475569;
                    cursor: pointer;
                    transition: all 0.2s ease;
                }

                .album-filter-select:hover {
                    border-color: #cbd5e1;
                }

                .album-filter-select:focus {
                    outline: none;
                    border-color: #F5A623;
                    box-shadow: 0 0 0 3px rgba(245, 166, 35, 0.1);
                }

                .search-input-wrapper {
                    position: relative;
                    display: flex;
                    align-items: center;
                }

                .search-icon {
                    position: absolute;
                    left: 12px;
                    color: #94a3b8;
                    pointer-events: none;
                }

                .order-search-input {
                    width: 100%;
                    padding: 0.75rem 1rem 0.75rem 3rem !important;
                    box-sizing: border-box !important;
                    background: white;
                    border: 2px solid #e2e8f0;
                    border-radius: 8px;
                    font-size: 0.875rem;
                    font-weight: 600;
                    color: #475569;
                    transition: all 0.2s ease;
                }

                .order-search-input:hover {
                    border-color: #cbd5e1;
                }

                .order-search-input:focus {
                    outline: none;
                    border-color: #F5A623;
                    box-shadow: 0 0 0 3px rgba(245, 166, 35, 0.1);
                }

                .sales-chart-container {
                    background: white;
                    border: 1px solid #e2e8f0;
                    border-radius: 16px;
                    padding: 1.5rem;
                    display: flex;
                    flex-direction: column;
                }

                .chart-title {
                    font-size: 1.125rem;
                    font-weight: 700;
                    color: #1e293b;
                    margin: 0 0 1.5rem 0;
                }

                .dashboard-albums-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
                    gap: 1.5rem;
                    align-items: stretch;
                }

                .album-card-mini {
                    background: #ffffff;
                    border: 1px solid #f1f5f9;
                    border-radius: 16px;
                    overflow: hidden;
                    transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
                    display: flex;
                    flex-direction: column;
                    box-shadow: 0 2px 4px -1px rgba(0, 0, 0, 0.05);
                }

                .album-card-mini:hover {
                    border-color: #cbd5e1;
                    transform: translateY(-4px);
                    box-shadow: 0 12px 24px -6px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05);
                }

                .album-card-mini-image {
                    width: 100%;
                    aspect-ratio: 16 / 9;
                    background: #f1f5f9;
                    position: relative;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    overflow: hidden;
                    border-bottom: 1px solid #f1f5f9;
                }

                .album-card-mini-image img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    display: block;
                    transition: transform 0.6s ease;
                }

                .album-card-mini:hover .album-card-mini-image img {
                    transform: scale(1.08);
                }

                .album-placeholder {
                    width: 100%;
                    height: 100%;
                    background: linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%);
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    gap: 0.5rem;
                }

                .placeholder-logo {
                    font-weight: 900;
                    font-size: 1.25rem;
                    color: #cbd5e1;
                    letter-spacing: 0.1em;
                    text-transform: uppercase;
                }

                .no-cover-badge {
                    font-size: 0.7rem;
                    color: #94a3b8;
                    font-weight: 500;
                }

                .pre-inscription-label, .free-album-label {
                    position: absolute;
                    bottom: 0.75rem;
                    padding: 0.35rem 0.75rem;
                    font-size: 0.7rem;
                    font-weight: 800;
                    letter-spacing: 0.05em;
                    color: white;
                    border-radius: 50px;
                    z-index: 5;
                    box-shadow: 0 2px 4px rgba(0,0,0,0.1);
                }

                .pre-inscription-label {
                    background: #f97316;
                    left: 0.75rem;
                }

                .free-album-label {
                    background: #10b981;
                    right: 0.75rem;
                }

                .album-card-mini-body {
                    padding: 1.5rem;
                    text-align: center;
                    flex: 1;
                    display: flex;
                    flex-direction: column;
                }

                .album-card-mini-body h3 {
                    margin-bottom: 0.75rem;
                    font-size: 1.15rem;
                    font-weight: 800;
                    color: #1e293b;
                    letter-spacing: -0.01em;
                }

                .album-card-stats {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 0.75rem;
                    margin-bottom: 1.5rem;
                }

                .photo-count {
                    display: flex;
                    align-items: center;
                    gap: 0.35rem;
                    font-size: 0.85rem;
                    color: #64748b;
                    font-weight: 600;
                    background: #f1f5f9;
                    padding: 0.25rem 0.6rem;
                    border-radius: 6px;
                }

                .album-meta-badge {
                    font-size: 0.7rem;
                    font-weight: 800;
                    text-transform: uppercase;
                    letter-spacing: 0.05em;
                    padding: 0.25rem 0.6rem;
                    border-radius: 6px;
                    background: #f8fafc;
                    color: #94a3b8;
                    border: 1px solid #e2e8f0;
                }

                .album-meta-badge.published {
                    background: #ecfdf5;
                    color: #059669;
                    border-color: #d1fae5;
                }

                .stats-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
                    gap: 1.5rem;
                    margin-bottom: 2.5rem;
                }

                .stat-card {
                    background: #ffffff;
                    padding: 1.75rem;
                    border-radius: 12px;
                    border: 1px solid var(--border-subtle);
                }

                .stat-card.highlight {
                    border-color: #dcfce7;
                    background: #f0fdf4;
                }

                .stat-label {
                    color: var(--text-secondary);
                    font-size: 0.95rem;
                    margin-bottom: 0.75rem;
                    font-weight: 500;
                }

                .stat-value {
                    font-size: 2rem;
                    font-weight: 800;
                    color: var(--text-primary);
                }

                .stat-note {
                    font-size: 0.85rem;
                    color: #16a34a;
                    margin-top: 0.25rem;
                    font-weight: 600;
                }

                .transactions-table-wrapper {
                    background: #ffffff;
                    border-radius: 12px;
                    border: 1px solid var(--border-subtle);
                    overflow-x: auto;
                }

                .transactions-table {
                    width: 100%;
                    border-collapse: collapse;
                }

                .transactions-table th {
                    background: #f8fafc;
                    padding: 1rem 1.25rem;
                    font-size: 0.8rem;
                    text-align: left;
                    font-weight: 800;
                    color: #64748b;
                    text-transform: uppercase;
                    letter-spacing: 0.05em;
                    border-bottom: 1px solid #f1f5f9;
                }

                .transactions-table td {
                    padding: 1rem;
                    font-size: 0.95rem;
                    color: #1e293b;
                    border-bottom: 1px solid #f1f5f9;
                    vertical-align: middle;
                }

                .transactions-table tr:hover {
                    background: #fdfdfd;
                }

                .verify-btn {
                    display: flex;
                    align-items: center;
                    gap: 0.4rem;
                    background: #f1f5f9 !important;
                    border-color: #e2e8f0 !important;
                    color: #475569 !important;
                }

                .verify-btn:hover {
                    background: #e2e8f0 !important;
                    color: #1e293b !important;
                }

                /* Inspection Modal */
                .inspection-modal-overlay {
                    position: fixed;
                    inset: 0;
                    background: rgba(15, 23, 42, 0.75);
                    backdrop-filter: blur(8px);
                    z-index: 10000;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    padding: 0; /* Important for mobile */
                    animation: fadeIn 0.2s ease-out;
                }

                @keyframes fadeIn {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }

                .inspection-modal-content {
                    background: white;
                    width: 100%;
                    max-width: 650px;
                    max-height: 90vh;
                    border-radius: 24px 24px 24px 24px;
                    display: flex;
                    flex-direction: column;
                    box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
                    overflow: hidden;
                    animation: slideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1);
                    position: relative;
                }

                /* Mobile Bottom Sheet */
                @media (max-width: 768px) {
                    .inspection-modal-overlay {
                        align-items: flex-end;
                    }
                    .inspection-modal-content {
                        max-height: 95vh;
                        border-radius: 20px 20px 0 0;
                        animation: slideFromBottom 0.3s cubic-bezier(0.16, 1, 0.3, 1);
                    }
                }

                @keyframes slideFromBottom {
                    from { transform: translateY(100%); }
                    to { transform: translateY(0); }
                }

                .mobile-handle {
                    width: 40px;
                    height: 4px;
                    background: #e2e8f0;
                    border-radius: 2px;
                    margin: 0 auto 0.5rem auto;
                }

                .inspection-modal-content .modal-header {
                    padding: 1.5rem 2rem;
                    border-bottom: 1px solid #f1f5f9;
                    display: flex;
                    flex-direction: column;
                    justify-content: center;
                    position: relative;
                }

                .inspection-modal-content .modal-header h3 {
                    margin: 0;
                    text-align: center;
                    font-size: 1.15rem;
                }

                .inspection-modal-content .modal-header .close-x {
                    position: absolute;
                    right: 1.5rem;
                    top: 50%;
                    transform: translateY(-50%);
                    background: #f1f5f9;
                    width: 32px;
                    height: 32px;
                    border-radius: 50%;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 1.25rem;
                    color: #64748b;
                    transition: all 0.2s;
                }

                .inspection-modal-content .modal-header .close-x:hover {
                    background: #e2e8f0;
                    color: #0f172a;
                }

                .inspection-modal-content .modal-body {
                    padding: 1.5rem;
                    overflow-y: auto;
                    flex: 1;
                }

                .tx-overview {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 1rem;
                    background: #f8fafc;
                    padding: 1.25rem;
                    border-radius: 16px;
                    border: 1px solid #f1f5f9;
                }

                @media (max-width: 480px) {
                    .tx-overview {
                        grid-template-columns: 1fr;
                        gap: 0.75rem;
                    }
                }

                .overview-item label {
                    display: block;
                    font-size: 0.65rem;
                    font-weight: 800;
                    color: #94a3b8;
                    text-transform: uppercase;
                    margin-bottom: 0.15rem;
                }

                .overview-item span {
                    font-size: 0.9rem;
                    font-weight: 700;
                    color: #1e293b;
                    word-break: break-word;
                }

                .overview-item.highlight span {
                    color: #166534;
                    font-size: 1.1rem;
                }

                .modal-divider {
                    margin: 1.5rem 0;
                    border: none;
                    border-top: 1px solid #f1f5f9;
                }

                .section-label {
                    display: block;
                    font-size: 0.8rem;
                    font-weight: 800;
                    color: #1e293b;
                    margin-bottom: 0.75rem;
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                }

                .section-label::before {
                    content: '';
                    display: inline-block;
                    width: 3px;
                    height: 12px;
                    background: var(--primary-blue);
                    border-radius: 2px;
                }

                .proof-viewer {
                    margin-bottom: 1.5rem;
                }

                .proof-image-container {
                    background: #f1f5f9;
                    border-radius: 16px;
                    padding: 0.5rem;
                    border: 1px solid #e2e8f0;
                    position: relative;
                    overflow: hidden;
                    min-height: 151px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }

                .proof-image-container img {
                    width: 100%;
                    max-height: 350px;
                    object-fit: contain;
                    border-radius: 12px;
                }

                .zoom-btn {
                    position: absolute;
                    bottom: 1rem;
                    right: 1rem;
                    background: rgba(255,255,255,0.95);
                    backdrop-filter: blur(4px);
                    padding: 8px 16px;
                    border-radius: 12px;
                    font-size: 0.75rem;
                    font-weight: 700;
                    color: #0f172a;
                    text-decoration: none;
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.1);
                    border: 1px solid rgba(0,0,0,0.05);
                }

                .no-proof-state {
                    background: #f8fafc;
                    border: 2px dashed #cbd5e1;
                    border-radius: 16px;
                    padding: 2.5rem 1.5rem;
                    text-align: center;
                    color: #64748b;
                }

                .message-sender {
                    margin-top: 1.5rem;
                }

                .message-textarea {
                    width: 100%;
                    min-height: 90px;
                    background: #ffffff;
                    border: 1px solid #e2e8f0;
                    border-radius: 14px;
                    padding: 1rem;
                    font-family: inherit;
                    font-size: 0.9rem;
                    resize: vertical;
                    margin-bottom: 0.75rem;
                    transition: all 0.2s;
                    box-shadow: 0 1px 2px rgba(0,0,0,0.03);
                }

                .message-textarea:focus {
                    outline: none;
                    border-color: var(--primary-blue);
                    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
                }

                .save-msg-btn {
                    background: var(--primary-blue) !important;
                    width: auto !important;
                    font-size: 0.8rem !important;
                    padding: 0.6rem 1.25rem !important;
                    border-radius: 10px !important;
                }

                .inspection-modal-content .modal-footer {
                    padding: 1.25rem 1.5rem;
                    background: #f8fafc;
                    border-top: 1px solid #f1f5f9;
                    display: flex;
                    flex-direction: row;
                    justify-content: flex-end;
                    gap: 0.75rem;
                }

                @media (max-width: 480px) {
                    .inspection-modal-content .modal-footer {
                        flex-direction: column-reverse;
                    }
                    .inspection-modal-content .modal-footer button {
                        width: 100% !important;
                    }
                }

                .approve-btn-large {
                    background: #16a34a !important;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 0.5rem;
                    font-weight: 700 !important;
                    padding-left: 1.5rem !important;
                    padding-right: 1.5rem !important;
                    border-radius: 12px !important;
                }

                .show-mobile { display: block; }
                .hide-mobile { display: block; }

                @media (max-width: 768px) {
                    .show-mobile { display: block; }
                    .hide-mobile { display: none; }
                }

                @media (min-width: 769px) {
                    .show-mobile { display: none; }
                    .hide-mobile { display: block; }
                }

                .commission-text { color: #ef4444; font-weight: 600; }
                .net-text { font-weight: 800; color: #16a34a; }

                .status-badge {
                    padding: 0.25rem 0.6rem;
                    border-radius: 50px;
                    font-size: 0.7rem;
                    font-weight: 700;
                    display: inline-flex;
                    align-items: center;
                    gap: 0.35rem;
                }

                .status-badge.paid { background: #ecfdf5; color: #065f46; }
                .status-badge.pending { background: #fffbeb; color: #92400e; }
                .status-badge.manual_pending { background: #fff7ed; color: #9a3412; border: 1px solid #ffedd5; }

                .approve-btn {
                    background: #10b981 !important;
                    border: none !important;
                    color: white !important;
                    font-weight: 700 !important;
                }

                .approve-btn:hover {
                    background: #059669 !important;
                    transform: translateY(-1px);
                }

                .transaction-card {
                    background: #ffffff;
                    border: 1px solid var(--border-subtle);
                    border-radius: 12px;
                    padding: 1.25rem;
                    margin-bottom: 1rem;
                }

                .tx-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 1rem;
                    border-bottom: 1px solid var(--bg-tertiary);
                    padding-bottom: 0.75rem;
                }

                .tx-date { font-weight: 700; font-size: 0.9rem; }

                .tx-row {
                    display: flex;
                    justify-content: space-between;
                    margin-bottom: 0.5rem;
                    font-size: 0.95rem;
                }

                .tx-label { color: var(--text-secondary); }
                .tx-value { font-weight: 600; text-align: right; }

                .tx-footer {
                    margin-top: 1rem;
                    padding-top: 1rem;
                    border-top: 1px dashed var(--border-subtle);
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                }

                .tx-net-amount {
                    font-size: 1.25rem;
                    font-weight: 800;
                    color: #16a34a;
                    margin-left: 0.5rem;
                }

                .tx-gross-info {
                    font-size: 0.8rem;
                    color: var(--text-tertiary);
                }

                @media (max-width: 768px) {
                    .dashboard-container { 
                        padding: 1rem; 
                    }
                    .dashboard-header { 
                        flex-direction: column; 
                        align-items: flex-start; 
                        gap: 1rem;
                        margin-bottom: 1.5rem;
                    }
                    .dashboard-header h1 {
                        font-size: 1.5rem;
                    }
                    .dashboard-actions { 
                        width: 100%; 
                        flex-direction: column;
                        gap: 0.75rem;
                    }
                    .dashboard-actions a { 
                        flex: 1; 
                        width: 100%;
                    }
                    .dashboard-actions button { 
                        width: 100%; 
                    }
                    .dashboard-tabs { 
                        gap: 0.5rem; 
                        overflow-x: auto; 
                        white-space: nowrap;
                        margin-bottom: 1.5rem;
                        -webkit-overflow-scrolling: touch;
                        padding-bottom: 0.5rem;
                    }
                    .tab-button { 
                        padding: 0.75rem 1rem; 
                        font-size: 0.875rem;
                        min-width: fit-content;
                    }
                    .stats-grid { 
                        grid-template-columns: 1fr; 
                        gap: 1rem;
                        margin-bottom: 1.5rem;
                    }
                    .stat-card { 
                        padding: 1.25rem; 
                    }
                    .stat-value {
                        font-size: 1.75rem;
                    }
                    .dashboard-albums-grid {
                        grid-template-columns: 1fr;
                        gap: 1rem;
                    }
                    .album-card-mini-body {
                        padding: 1.25rem;
                    }
                    .transactions-table-wrapper {
                        overflow-x: auto;
                        -webkit-overflow-scrolling: touch;
                        margin: 0 -1rem;
                        padding: 0 1rem;
                    }
                    .transactions-table {
                        min-width: 600px;
                    }
                    .transactions-table th,
                    .transactions-table td {
                        padding: 0.75rem 0.5rem;
                        font-size: 0.875rem;
                    }
                    .filters-section {
                        grid-template-columns: 1fr;
                        padding: 1.25rem;
                        gap: 1.5rem;
                        border-radius: 12px;
                    }
                    .filter-group {
                        gap: 0.875rem;
                    }
                    .filter-label {
                        font-size: 0.8rem;
                        letter-spacing: 0.03em;
                    }
                    .filter-buttons {
                        gap: 0.625rem;
                    }
                    .filter-btn {
                        flex: 1 1 auto;
                        min-width: fit-content;
                        padding: 0.75rem 0.875rem;
                        font-size: 0.8rem;
                        min-height: 44px;
                        white-space: nowrap;
                    }
                    .album-filter-select {
                        width: 100%;
                        padding: 0.875rem 1rem;
                        font-size: 0.875rem;
                        min-height: 48px;
                    }
                    .sales-chart-container {
                        padding: 1.25rem;
                        border-radius: 12px;
                    }
                    .chart-title {
                        font-size: 1.05rem;
                        margin-bottom: 1.25rem;
                    }
                }
                
                @media (max-width: 480px) {
                    .dashboard-container {
                        padding: 0.75rem;
                    }
                    .dashboard-header h1 {
                        font-size: 1.35rem;
                    }
                    .dashboard-actions {
                        gap: 0.5rem;
                    }
                    .tab-button {
                        font-size: 0.8rem;
                        padding: 0.65rem 0.85rem;
                    }
                    .stat-card {
                        padding: 1rem;
                    }
                    .stat-value {
                        font-size: 1.5rem;
                    }
                    .stat-label {
                        font-size: 0.85rem;
                    }
                    .filters-section {
                        padding: 1rem;
                        gap: 1.25rem;
                    }
                    .filter-label {
                        font-size: 0.75rem;
                    }
                    .filter-btn {
                        padding: 0.625rem 0.625rem;
                        font-size: 0.75rem;
                        min-height: 42px;
                    }
                    .album-filter-select {
                        padding: 0.75rem 0.875rem;
                        font-size: 0.8rem;
                    }
                    .sales-chart-container {
                        padding: 1rem;
                    }
                }
                .pre-inscription-label {
                    position: absolute;
                    bottom: 0;
                    left: 0;
                    right: 0;
                    background: #f97316;
                    color: white;
                    font-size: 0.65rem;
                    font-weight: 800;
                    text-align: center;
                    padding: 4px;
                    letter-spacing: 0.05em;
                }

                /* Runner Modal Styles */
                .runner-modal-overlay {
                    position: fixed;
                    top: 0;
                    left: 0;
                    right: 0;
                    bottom: 0;
                    background: rgba(0, 0, 0, 0.5);
                    backdrop-filter: blur(4px);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    z-index: 1000;
                    padding: 1rem;
                }

                .runner-modal {
                    background: white;
                    border-radius: 16px;
                    width: 100%;
                    max-width: 600px;
                    max-height: 90vh;
                    display: flex;
                    flex-direction: column;
                    box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
                    animation: modalAppear 0.3s ease-out;
                }

                @keyframes modalAppear {
                    from { opacity: 0; transform: translateY(20px); }
                    to { opacity: 1; transform: translateY(0); }
                }

                .runner-modal-header {
                    padding: 1.5rem;
                    border-bottom: 1px solid var(--border-subtle);
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                }

                .runner-modal-header h2 {
                    margin: 0;
                    font-size: 1.5rem;
                    font-weight: 800;
                    color: var(--text-primary);
                }

                .runner-email {
                    margin: 0.25rem 0 0;
                    color: var(--text-secondary);
                    font-size: 0.9rem;
                }

                .modal-close-btn {
                    background: none;
                    border: none;
                    font-size: 2rem;
                    line-height: 1;
                    color: var(--text-tertiary);
                    cursor: pointer;
                    padding: 0;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    width: 32px;
                    height: 32px;
                    border-radius: 8px;
                    transition: all 0.2s;
                }

                .modal-close-btn:hover {
                    background: var(--bg-secondary);
                    color: var(--text-primary);
                }

                .runner-modal-body {
                    padding: 1.5rem;
                    overflow-y: auto;
                    flex: 1;
                }

                .purchases-list h3 {
                    font-size: 1.1rem;
                    font-weight: 700;
                    margin-bottom: 1rem;
                    color: var(--text-primary);
                }

                .purchase-card {
                    background: var(--bg-secondary);
                    border-radius: 12px;
                    padding: 1rem;
                    margin-bottom: 1rem;
                    border: 1px solid var(--border-subtle);
                }

                .purchase-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    margin-bottom: 0.75rem;
                }

                .album-link {
                    color: var(--primary-color);
                    font-weight: 700;
                    text-decoration: none;
                    font-size: 1rem;
                }

                .album-link:hover {
                    text-decoration: underline;
                }

                .purchase-status {
                    font-size: 0.7rem;
                    font-weight: 800;
                    padding: 2px 8px;
                    border-radius: 6px;
                }

                .purchase-status.paid { background: #dcfce7; color: #166534; }
                .purchase-status.manual_pending { background: #fef9c3; color: #854d0e; }

                .purchase-details {
                    display: grid;
                    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
                    gap: 0.75rem;
                }

                .detail-row {
                    display: flex;
                    flex-direction: column;
                    gap: 0.125rem;
                }

                .detail-label {
                    font-size: 0.75rem;
                    color: var(--text-tertiary);
                    text-transform: uppercase;
                    letter-spacing: 0.025em;
                }

                .detail-value {
                    font-size: 0.9rem;
                    font-weight: 600;
                    color: var(--text-secondary);
                }

                .detail-value.amount {
                    color: var(--text-primary);
                    font-weight: 700;
                }

                .loading-state, .empty-state {
                    text-align: center;
                    padding: 3rem 0;
                    color: var(--text-tertiary);
                }

                .settings-icon-link {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    width: 44px;
                    height: 44px;
                    background: white;
                    border: 1px solid #e2e8f0;
                    border-radius: 12px;
                    color: #64748b;
                    transition: all 0.2s ease;
                    margin-left: 0.5rem;
                }

                .settings-icon-link:hover {
                    color: #F5A623;
                    border-color: #F5A623;
                    transform: rotate(30deg);
                    box-shadow: 0 4px 12px rgba(245, 166, 35, 0.15);
                }

                @media (max-width: 640px) {
                    .runner-modal {
                        max-height: 100vh;
                        height: 100%;
                        border-radius: 0;
                    }
                    .runner-modal-header {
                        padding: 1rem;
                    }
                    .runner-modal-body {
                        padding: 1rem;
                    }
                    .purchase-details {
                        grid-template-columns: 1fr 1fr;
                    }
                }
            `}</style>
            {
                toast && (
                    <Toast
                        message={toast.message}
                        type={toast.type}
                        onClose={() => setToast(null)}
                    />
                )
            }
            {/* Runner Details Modal */}
            {selectedRunner && (
                <div className="runner-modal-overlay" onClick={() => setSelectedRunner(null)}>
                    <div className="runner-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="runner-modal-header">
                            <div>
                                <h2>{selectedRunner.name}</h2>
                                <p className="runner-email">{selectedRunner.email}</p>
                            </div>
                            <button className="modal-close-btn" onClick={() => setSelectedRunner(null)}>
                                ×
                            </button>
                        </div>

                        <div className="runner-modal-body">
                            {loadingRunnerData ? (
                                <div className="loading-state">
                                    <p>Loading purchase history...</p>
                                </div>
                            ) : runnerPurchases.length === 0 ? (
                                <p className="empty-state">No purchases found for this runner.</p>
                            ) : (
                                <div className="purchases-list">
                                    <h3>Purchase History ({runnerPurchases.length})</h3>
                                    {runnerPurchases.map((purchase) => (
                                        <div key={purchase.id} className="purchase-card">
                                            <div className="purchase-header">
                                                <Link
                                                    to={`/photographer/albums/${encodeURIComponent(purchase.albums?.slug || purchase.albums?.title)}/edit`}
                                                    className="album-link"
                                                >
                                                    {purchase.albums?.title || 'Unknown Album'}
                                                </Link>
                                                <span className={`purchase-status ${purchase.status}`}>
                                                    {purchase.status?.toUpperCase()}
                                                </span>
                                            </div>
                                            <div className="purchase-details">
                                                <div className="detail-row">
                                                    <span className="detail-label">Date:</span>
                                                    <span className="detail-value">{new Date(purchase.created_at).toLocaleDateString()}</span>
                                                </div>
                                                <div className="detail-row">
                                                    <span className="detail-label">Photos:</span>
                                                    <span className="detail-value">{purchase.photo_count} photo{purchase.photo_count !== 1 ? 's' : ''}</span>
                                                </div>
                                                <div className="detail-row">
                                                    <span className="detail-label">Amount:</span>
                                                    <span className="detail-value amount">${Number(purchase.amount).toFixed(2)}</span>
                                                </div>
                                                {purchase.payment_method === 'bank_transfer' && (
                                                    <div className="detail-row">
                                                        <span className="detail-label">Method:</span>
                                                        <span className="detail-value">Bank Transfer</span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div >
    );
};

export default PhotographerDashboard;
