import React, { useEffect, useState, useMemo } from 'react';
import { supabase } from '../lib/supabase';
import Button from '../components/ui/Button';
import {
    AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
    BarChart, Bar, Legend
} from 'recharts';
import { format, subDays, isAfter, startOfDay, parseISO } from 'date-fns';
import {
    TrendingUp, Users, Image as ImageIcon, Briefcase,
    ChevronDown, Calendar, Filter, DollarSign, Search, Smile,
    FileText, Plus, Trash2, Edit, Video, Mail, ShieldCheck, Sparkles, CreditCard, Hash, ScanFace
} from 'lucide-react';
import SkeletonPage from '../components/ui/SkeletonPage';
import { testGeminiAPI, detectBibsBatch } from '../lib/gemini';
import { pingStripe } from '../lib/stripe/service';
import Modal from '../components/ui/Modal';
import AdminSmartDetector from '../components/admin/AdminSmartDetector';
import AdminBuyersDirectory from '../components/admin/AdminBuyersDirectory';
import AdminSelfieSearch from '../components/admin/AdminSelfieSearch';
import AdminYouCanPayTest from '../components/admin/AdminYouCanPayTest';
import { parseCsvList } from '../utils/geo';

const AdminDashboard = () => {
    const [photographers, setPhotographers] = useState([]);
    const [transactions, setTransactions] = useState([]);
    const [albums, setAlbums] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedPhotographer, setSelectedPhotographer] = useState(null);
    const [dateFilter, setDateFilter] = useState('7'); // '7', '30', 'all'
    const [searchTerm, setSearchTerm] = useState('');
    const [salesFilter, setSalesFilter] = useState('all'); // 'all', 'with-sales', 'no-sales'
    const [sortBy, setSortBy] = useState('name'); // 'name', 'revenue-desc', 'revenue-asc'
    const [orderStatusFilter, setOrderStatusFilter] = useState('all'); // 'all', 'paid', 'manual_pending', 'proof_sent', 'no_proof'
    const [orderMethodFilter, setOrderMethodFilter] = useState('all'); // 'all', 'stripe', 'bank_transfer', 'free'
    const [orderSearch, setOrderSearch] = useState('');

    // Blog State
    const [blogPosts, setBlogPosts] = useState([]);
    const [isEditingBlog, setIsEditingBlog] = useState(false);
    const [currentBlogPost, setCurrentBlogPost] = useState(null);
    const [blogForm, setBlogForm] = useState({
        title: '',
        content: '',
        excerpt: '',
        slug: '',
        video_url: '',
        featured_image: '',
        meta_title: '',
        meta_description: '',
        is_published: false
    });

    // Popup Management State
    const [popups, setPopups] = useState([]);
    const [isEditingPopup, setIsEditingPopup] = useState(false);
    const [currentPopup, setCurrentPopup] = useState(null);
    const [popupForm, setPopupForm] = useState({
        title: '',
        message: '',
        type: 'announcement',
        is_active: true,
        button_text: 'View Details',
        button_link: '',
        image_url: '',
        target_countries: '',
        target_cities: '',
        target_ips: ''
    });

    // Settings Tab State
    const [activeTab, setActiveTab] = useState('overview'); // 'overview', 'popups', 'blog', 'settings'
    const [resendStatus, setResendStatus] = useState('disconnected'); // 'disconnected', 'connected', 'testing'
    const [savingResend, setSavingResend] = useState(false);
    const [resendTestResult, setResendTestResult] = useState(null);
    const [showToast, setShowToast] = useState(false);
    const [toastMessage, setToastMessage] = useState('');
    const [geminiStatus, setGeminiStatus] = useState('disconnected'); // 'disconnected', 'connected', 'testing'
    const [testingGemini, setTestingGemini] = useState(false);
    const [geminiTestResult, setGeminiTestResult] = useState(null);
    const [testingStripe, setTestingStripe] = useState(false);
    const [stripeTestResult, setStripeTestResult] = useState(null);
    const [selfieLabEnabled, setSelfieLabEnabled] = useState(false);
    const [savingSelfieLab, setSavingSelfieLab] = useState(false);

    // Pricing Plans State
    const [plans, setPlans] = useState([]);
    const [isEditingPlan, setIsEditingPlan] = useState(false);
    const [currentPlan, setCurrentPlan] = useState(null);
    const [planForm, setPlanForm] = useState({
        name: '',
        price: 0,
        upload_limit: 100,
        commission_percent: 10
    });

    // Live AI Test State
    const [testImage, setTestImage] = useState(null);
    const [testPreview, setTestPreview] = useState(null);
    const [isDetectingTest, setIsDetectingTest] = useState(false);
    const [testResults, setTestResults] = useState(null);


    useEffect(() => {
        fetchAllData();
        fetchResendSettings();
        fetchGeminiSettings();
        fetchSelfieLabSetting();

        const params = new URLSearchParams(window.location.search);
        if (params.get('youcan_test')) {
            setActiveTab('settings');
        }
    }, []);

    const fetchSelfieLabSetting = async () => {
        try {
            const { data, error } = await supabase
                .from('platform_settings')
                .select('value')
                .eq('id', 'selfie_face_lab_enabled')
                .maybeSingle();

            if (!error && data) {
                setSelfieLabEnabled(data.value === 'true');
            }
        } catch (err) {
            console.warn('Could not load Selfie Face Lab setting:', err);
        }
    };

    const handleToggleSelfieLab = async (nextValue) => {
        setSavingSelfieLab(true);
        try {
            const { error } = await supabase
                .from('platform_settings')
                .upsert({
                    id: 'selfie_face_lab_enabled',
                    value: nextValue ? 'true' : 'false',
                    description: 'Enable Selfie Face Lab for photographers',
                    updated_at: new Date().toISOString()
                });

            if (error) throw error;
            setSelfieLabEnabled(nextValue);
            setToastMessage(
                nextValue
                    ? 'Selfie Face Lab enabled for photographers!'
                    : 'Selfie Face Lab disabled for photographers.'
            );
            setShowToast(true);
            setTimeout(() => setShowToast(false), 3000);
        } catch (err) {
            console.error('Error updating Selfie Face Lab setting:', err);
            alert('Failed to update Selfie Face Lab setting: ' + err.message);
        } finally {
            setSavingSelfieLab(false);
        }
    };

    const fetchAllData = async () => {
        try {
            const { data: pros, error: prosError } = await supabase
                .from('profiles')
                .select('*, photographer_private_data(*)')
                .eq('role', 'creator');

            if (prosError) throw prosError;

            const { data: txs, error: txsError } = await supabase
                .from('transactions')
                .select('*')
                .order('created_at', { ascending: true });

            if (txsError) throw txsError;
            setTransactions(txs);

            // Fetch pricing plans
            const { data: plansData, error: plansError } = await supabase
                .from('pricing_plans')
                .select('*')
                .order('price', { ascending: true });

            if (plansError) throw plansError;
            setPlans(plansData || []);

            const { data: albs, error: albsError } = await supabase
                .from('albums')
                .select('*');

            if (albsError) throw albsError;
            setAlbums(albs);

            const prosWithStats = pros.map(p => {
                // Flatten private data
                const flattenedPros = { ...p };
                if (p.photographer_private_data) {
                    Object.assign(flattenedPros, p.photographer_private_data);
                    // No need to delete yet if we want to keep it clean later
                }

                // Match with plan details
                const activePlan = plansData?.find(pl => pl.id === p.plan_id);

                const myAlbs = albs.filter(a => a.photographer_id === p.id);
                const myPaidSales = txs.filter(t => t.photographer_id === p.id && t.status === 'paid');
                const totalSalesAmount = myPaidSales.reduce((sum, t) => sum + Number(t.amount), 0);
                const totalCommission = myPaidSales.reduce((sum, t) => sum + Number(t.commission_amount), 0);

                return {
                    ...flattenedPros,
                    planName: activePlan ? activePlan.name : 'Free',
                    albumCount: myAlbs.length,
                    salesCount: myPaidSales.length,
                    totalRevenue: totalSalesAmount,
                    platformFees: totalCommission,
                    netEarnings: totalSalesAmount - totalCommission
                };
            });

            setPhotographers(prosWithStats);

            // Fetch Global Popups (where album_id is null)
            const { data: globalPopups, error: popupError } = await supabase
                .from('popups')
                .select('*')
                .is('album_id', null)
                .order('created_at', { ascending: false });

            if (!popupError) setPopups(globalPopups || []);

            // Fetch Blog Posts
            const { data: blogs, error: blogError } = await supabase
                .from('blog_posts')
                .select('*')
                .order('created_at', { ascending: false });

            if (!blogError) setBlogPosts(blogs || []);

        } catch (error) {
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    const fetchResendSettings = async () => {
        try {
            const { data, error } = await supabase.functions.invoke('sync-to-resend', {
                body: { action: 'test-connection', payload: {} }
            });

            if (!error && data?.success) {
                setResendStatus('connected');
            } else {
                setResendStatus('disconnected');
            }
        } catch (error) {
            console.error('Error checking Resend status:', error);
            setResendStatus('disconnected');
        }
    };

    const handleTestResend = async () => {
        setSavingResend(true);
        setResendTestResult(null);
        try {
            const { data, error } = await supabase.functions.invoke('sync-to-resend', {
                body: { action: 'test-connection', payload: {} }
            });

            if (error) throw error;
            setResendTestResult({ success: true, message: data.message || 'Resend.com Connection Test Successful!' });
            setResendStatus('connected');
        } catch (error) {
            console.error('Resend Test Error:', error);
            setResendStatus('disconnected');
            setResendTestResult({ success: false, message: `Failed: ${error.message}` });
        } finally {
            setSavingResend(false);
        }
    };

    const fetchGeminiSettings = async () => {
        try {
            const { data, error } = await supabase.functions.invoke('gemini-ai', {
                body: { action: 'test-connection', payload: {} }
            });

            if (!error && data?.success) {
                setGeminiStatus('connected');
            } else {
                setGeminiStatus('disconnected');
            }
        } catch (error) {
            console.error('Error checking Gemini status:', error);
            setGeminiStatus('disconnected');
        }
    };

    const handleTestGemini = async () => {
        setTestingGemini(true);
        setGeminiTestResult(null);
        try {
            const result = await testGeminiAPI();
            setGeminiTestResult(result);
            if (result.success) setGeminiStatus('connected');
        } catch (error) {
            console.error('Error testing Gemini:', error);
            setGeminiTestResult({ success: false, message: 'Failed to test connection' });
            setGeminiStatus('disconnected');
        } finally {
            setTestingGemini(false);
        }
    };

    const handleListModels = async () => {
        try {
            const { data: { session } } = await supabase.auth.getSession();
            const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/gemini-ai`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${session.access_token}`
                },
                body: JSON.stringify({ action: 'list-models', payload: {} })
            });
            const data = await response.json();
            console.log("Available Gemini Models:", data.results);
            alert("Available models logged to console. Please check the browser console.");
        } catch (err) {
            console.error("List Models Error:", err);
            alert("Failed to list models: " + err.message);
        }
    };

    const handleTestImageChange = (e) => {
        const file = e.target.files[0];
        if (file) {
            setTestImage(file);
            const reader = new FileReader();
            reader.onloadend = () => {
                setTestPreview(reader.result);
            };
            reader.readAsDataURL(file);
            setTestResults(null);
        }
    };

    const handleRunLiveTest = async () => {
        if (!testImage) return;

        setIsDetectingTest(true);
        setTestResults(null);

        try {
            // 0. Ensure valid session
            const { data: { session }, error: sessionError } = await supabase.auth.getSession();
            if (sessionError || !session) {
                throw new Error("Session expired. Please refresh the page or log in again.");
            }

            // 1. Upload to temporary storage in public-photos
            const fileExt = testImage.name.split('.').pop();
            const fileName = `temp-test-${Date.now()}.${fileExt}`;
            const filePath = `temp-tests/${fileName}`;

            const { error: uploadError } = await supabase.storage
                .from('public-photos')
                .upload(filePath, testImage);

            if (uploadError) throw uploadError;

            const { data: { publicUrl } } = supabase.storage
                .from('public-photos')
                .getPublicUrl(filePath);

            // 2. Run detection (via Gemini API now)
            const result = await detectBibsBatch([publicUrl]);

            // 3. Set results
            setTestResults(result["0"] || []);

            // 4. Cleanup (optional but good practice)
            await supabase.storage
                .from('public-photos')
                .remove([filePath]);

        } catch (error) {
            console.error('Live Test Error:', error);
            setGeminiTestResult({
                success: false,
                message: `Live Test Failed: ${error.message || 'Unknown error'}`
            });
        } finally {
            setIsDetectingTest(false);
        }
    };


    const handleTestStripe = async () => {
        setTestingStripe(true);
        setStripeTestResult(null);
        try {
            const result = await pingStripe();
            setStripeTestResult({ success: true, message: `Backend Connected! Server time: ${result.timestamp}` });
        } catch (error) {
            console.error('Error testing Stripe:', error);
            setStripeTestResult({ success: false, message: `Failed: ${error.message}` });
        } finally {
            setTestingStripe(false);
        }
    };

    // Pricing Plans CRUD Handlers
    const resetPlanForm = () => {
        setPlanForm({
            name: '',
            price: 0,
            upload_limit: 100,
            commission_percent: 10
        });
        setCurrentPlan(null);
    };

    const handleSavePlan = async () => {
        try {
            if (!planForm.name) {
                alert('Plan Name is required');
                return;
            }
            if (Number(planForm.commission_percent) < 0 || Number(planForm.commission_percent) > 100) {
                alert('Commission percentage must be between 0 and 100');
                return;
            }

            const payload = {
                name: planForm.name,
                price: Number(planForm.price),
                upload_limit: Number(planForm.upload_limit),
                commission_percent: Number(planForm.commission_percent)
            };

            if (currentPlan) {
                const { error } = await supabase
                    .from('pricing_plans')
                    .update(payload)
                    .eq('id', currentPlan.id);
                if (error) throw error;
            } else {
                const { error } = await supabase
                    .from('pricing_plans')
                    .insert([payload]);
                if (error) throw error;
            }
            fetchAllData();
            setIsEditingPlan(false);
            resetPlanForm();
        } catch (error) {
            console.error('Error saving plan:', error);
            alert('Failed to save plan: ' + error.message);
        }
    };

    const handleDeletePlan = async (id) => {
        if (!window.confirm('Are you sure you want to delete this subscription plan?')) return;
        try {
            const { error } = await supabase
                .from('pricing_plans')
                .delete()
                .eq('id', id);
            if (error) throw error;
            fetchAllData();
        } catch (error) {
            console.error('Error deleting plan:', error);
            alert('Failed to delete plan: ' + error.message);
        }
    };

    const handleSavePopup = async () => {
        try {
            const payload = {
                ...popupForm,
                target_countries: parseCsvList(popupForm.target_countries, { uppercase: true }),
                target_cities: parseCsvList(popupForm.target_cities),
                target_ips: parseCsvList(popupForm.target_ips),
                id: currentPopup?.id || undefined,
                photographer_id: null, // Admin popups are system-level
                album_id: null
            };

            const { data, error } = await supabase
                .from('popups')
                .upsert(payload)
                .select()
                .single();

            if (error) throw error;

            if (currentPopup) {
                setPopups(popups.map(p => p.id === data.id ? data : p));
            } else {
                setPopups([data, ...popups]);
            }

            setIsEditingPopup(false);
            setCurrentPopup(null);
            resetPopupForm();
        } catch (error) {
            console.error('Error saving popup:', error);
            alert('Failed to save popup');
        }
    };

    const handleDeletePopup = async (id) => {
        if (!window.confirm('Are you sure you want to delete this popup?')) return;
        try {
            const { error } = await supabase.from('popups').delete().eq('id', id);
            if (error) throw error;
            setPopups(popups.filter(p => p.id !== id));
        } catch (error) {
            console.error('Error deleting popup:', error);
        }
    };

    const resetPopupForm = () => {
        setPopupForm({
            title: '',
            message: '',
            type: 'announcement',
            is_active: true,
            button_text: 'View Details',
            button_link: '',
            image_url: '',
            target_countries: '',
            target_cities: '',
            target_ips: ''
        });
    };

    // Blog Management
    const resetBlogForm = () => {
        setBlogForm({
            title: '',
            content: '',
            excerpt: '',
            slug: '',
            video_url: '',
            featured_image: '',
            meta_title: '',
            meta_description: '',
            is_published: false
        });
        setCurrentBlogPost(null);
    };

    const handleSaveBlog = async () => {
        try {
            if (!blogForm.title || !blogForm.content || !blogForm.slug) {
                alert('Title, Content and Slug are required');
                return;
            }

            if (currentBlogPost) {
                const { error } = await supabase
                    .from('blog_posts')
                    .update(blogForm)
                    .eq('id', currentBlogPost.id);
                if (error) throw error;
            } else {
                const { error } = await supabase
                    .from('blog_posts')
                    .insert([blogForm]);
                if (error) throw error;
            }
            fetchAllData();
            setIsEditingBlog(false);
            resetBlogForm();
        } catch (error) {
            console.error(error);
            alert('Error saving blog post');
        }
    };

    const handleDeleteBlog = async (id) => {
        if (!window.confirm('Are you sure you want to delete this blog post?')) return;
        try {
            const { error } = await supabase
                .from('blog_posts')
                .delete()
                .eq('id', id);
            if (error) throw error;
            fetchAllData();
        } catch (error) {
            console.error(error);
            alert('Error deleting blog post');
        }
    };

    const generateSlug = (title) => {
        return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    };

    // Chart Data Processing
    // Filter Transactions by Date
    const filteredTransactions = useMemo(() => {
        if (!transactions.length) return [];
        let filtered = transactions;
        const now = new Date();

        if (dateFilter === 'today') {
            const startDate = startOfDay(now);
            filtered = transactions.filter(t => isAfter(parseISO(t.created_at), startDate));
        } else if (dateFilter !== 'all') {
            const daysToSub = parseInt(dateFilter);
            const startDate = startOfDay(subDays(now, daysToSub));
            filtered = transactions.filter(t => isAfter(parseISO(t.created_at), startDate));
        }
        return filtered;
    }, [transactions, dateFilter]);

    // Chart Data Processing — ONLY count confirmed (paid) transactions
    const paidFilteredTransactions = useMemo(
        () => filteredTransactions.filter(tx => tx.status === 'paid'),
        [filteredTransactions]
    );

    const pendingFilteredVolume = useMemo(
        () => filteredTransactions
            .filter(tx => tx.status !== 'paid')
            .reduce((sum, tx) => sum + Number(tx.amount || 0), 0),
        [filteredTransactions]
    );

    const chartData = useMemo(() => {
        if (!paidFilteredTransactions.length) return [];

        // Group by date
        const grouped = paidFilteredTransactions.reduce((acc, tx) => {
            const date = format(parseISO(tx.created_at), 'MMM dd');
            if (!acc[date]) {
                acc[date] = { date, sales: 0, commission: 0 };
            }
            acc[date].sales += Number(tx.amount);
            acc[date].commission += Number(tx.commission_amount);
            return acc;
        }, {});

        return Object.values(grouped).sort((a, b) => new Date(a.date) - new Date(b.date));
    }, [paidFilteredTransactions]);

    // Filter Orders table by status, proof, payment method, and search
    const filteredOrders = useMemo(() => {
        const q = orderSearch.trim().toLowerCase();
        return [...filteredTransactions]
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
            .filter(tx => {
                if (orderStatusFilter === 'paid' && tx.status !== 'paid') return false;
                if (orderStatusFilter === 'manual_pending' && tx.status !== 'manual_pending') return false;
                if (orderStatusFilter === 'proof_sent' && !(tx.status === 'manual_pending' && tx.payment_proof_url)) return false;
                if (orderStatusFilter === 'no_proof' && !(tx.status === 'manual_pending' && !tx.payment_proof_url)) return false;

                const method = (tx.payment_method || (tx.stripe_payment_intent_id ? 'stripe' : 'bank_transfer')).toLowerCase();
                if (orderMethodFilter !== 'all' && method !== orderMethodFilter) return false;

                if (q) {
                    const creatorName = (photographers.find(p => p.id === tx.photographer_id)?.full_name || '').toLowerCase();
                    const albumTitle = (albums.find(a => a.id === tx.album_id)?.title || '').toLowerCase();
                    const haystack = `${tx.order_number || ''} ${tx.buyer_email || ''} ${creatorName} ${albumTitle}`.toLowerCase();
                    if (!haystack.includes(q)) return false;
                }
                return true;
            });
    }, [filteredTransactions, orderStatusFilter, orderMethodFilter, orderSearch, photographers, albums]);

    const handleApprovalUpdate = async (photographerId, status) => {
        const isApproved = status === 'approved';
        try {
            const { error } = await supabase
                .from('profiles')
                .update({
                    is_approved: isApproved,
                    approval_status: status,
                    approved_at: isApproved ? new Date().toISOString() : null
                })
                .eq('id', photographerId);

            if (error) throw error;

            setPhotographers(prev => prev.map(p =>
                p.id === photographerId
                    ? { ...p, is_approved: isApproved, approval_status: status, approved_at: isApproved ? new Date().toISOString() : null }
                    : p
            ));
            setToastMessage(
                status === 'approved'
                    ? 'Photographer approved and can now sell!'
                    : status === 'rejected'
                        ? 'Photographer approval revoked.'
                        : 'Photographer moved to pending.'
            );
            setShowToast(true);
            setTimeout(() => setShowToast(false), 3000);
        } catch (err) {
            console.error('Error updating approval:', err);
            alert('Failed to update approval status: ' + err.message);
        }
    };

    const filteredPhotographers = useMemo(() => {
        let result = photographers.filter(p => {
            const matchesSearch = p.full_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                p.email?.toLowerCase().includes(searchTerm.toLowerCase());

            const matchesSales = salesFilter === 'all' ||
                (salesFilter === 'pending-approval' && p.is_approved === false && p.approval_status !== 'rejected') ||
                (salesFilter === 'approved' && p.is_approved !== false) ||
                (salesFilter === 'rejected' && p.approval_status === 'rejected') ||
                (salesFilter === 'with-sales' && p.salesCount > 0) ||
                (salesFilter === 'no-sales' && p.salesCount === 0);

            return matchesSearch && matchesSales;
        });

        if (sortBy === 'name') {
            result.sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''));
        } else if (sortBy === 'revenue-desc') {
            result.sort((a, b) => b.totalRevenue - a.totalRevenue);
        } else if (sortBy === 'revenue-asc') {
            result.sort((a, b) => a.totalRevenue - b.totalRevenue);
        }

        return result;
    }, [photographers, searchTerm, salesFilter, sortBy]);

    if (loading) return <SkeletonPage />;

    const totalPlatformRevenue = paidFilteredTransactions.reduce((sum, t) => sum + Number(t.commission_amount), 0);
    const totalSalesVolume = paidFilteredTransactions.reduce((sum, t) => sum + Number(t.amount), 0);

    return (
        <div className="admin-container">
            <header className="admin-header">
                <div>
                    <h1 className="admin-title">Admin Console</h1>
                    <p className="admin-subtitle">Marketplace real-time monitoring</p>
                </div>
                <div className="admin-actions">
                    <div className="filter-group">
                        <Calendar size={16} />
                        <select
                            value={dateFilter}
                            onChange={(e) => setDateFilter(e.target.value)}
                            className="date-select"
                        >
                            <option value="today">Today</option>
                            <option value="7">Last 7 Days</option>
                            <option value="30">Last 30 Days</option>
                            <option value="all">All Time</option>
                        </select>
                    </div>
                </div>
            </header>

            {/* Tab Navigation */}
            <div className="admin-tabs">
                <button
                    className={`admin-tab ${activeTab === 'overview' ? 'active' : ''}`}
                    onClick={() => setActiveTab('overview')}
                >
                    Overview
                </button>
                <button
                    className={`admin-tab ${activeTab === 'pricing-plans' ? 'active' : ''}`}
                    onClick={() => setActiveTab('pricing-plans')}
                >
                    Plans & Pricing
                </button>
                <button
                    className={`admin-tab ${activeTab === 'popups' ? 'active' : ''}`}
                    onClick={() => setActiveTab('popups')}
                >
                    Site Popups
                </button>
                <button
                    className={`admin-tab ${activeTab === 'blog' ? 'active' : ''}`}
                    onClick={() => setActiveTab('blog')}
                >
                    Blog Posts
                </button>
                <button
                    className={`admin-tab ${activeTab === 'settings' ? 'active' : ''}`}
                    onClick={() => setActiveTab('settings')}
                >
                    Settings
                </button>
                <button
                    className={`admin-tab ${activeTab === 'detector' ? 'active' : ''}`}
                    onClick={() => setActiveTab('detector')}
                >
                    Smart AI Detector
                </button>
                <button
                    className={`admin-tab ${activeTab === 'selfie-lab' ? 'active' : ''}`}
                    onClick={() => setActiveTab('selfie-lab')}
                >
                    Selfie Face Lab
                </button>
                <button
                    className={`admin-tab ${activeTab === 'buyers' ? 'active' : ''}`}
                    onClick={() => setActiveTab('buyers')}
                >
                    Buyers Directory
                </button>
            </div>

            {/* Overview Tab */}
            {activeTab === 'overview' && (
                <>
                    {/* Top Stats */}
                    <div className="stats-grid">
                        <div className="stat-card">
                            <div className="stat-icon revenue"><DollarSign size={20} /></div>
                            <div className="stat-info">
                                <span className="stat-label">Confirmed Volume</span>
                                <h2 className="stat-value">${totalSalesVolume.toLocaleString()}</h2>
                                {pendingFilteredVolume > 0 && (
                                    <span style={{ fontSize: '0.72rem', color: '#c2410c', fontWeight: 700 }}>
                                        +${pendingFilteredVolume.toLocaleString()} pending (unconfirmed)
                                    </span>
                                )}
                            </div>
                        </div>
                        <div className="stat-card">
                            <div className="stat-icon commission"><TrendingUp size={20} /></div>
                            <div className="stat-info">
                                <span className="stat-label">Platform Fees</span>
                                <h2 className="stat-value">${totalPlatformRevenue.toLocaleString()}</h2>
                            </div>
                        </div>
                        <div className="stat-card">
                            <div className="stat-icon members"><Users size={20} /></div>
                            <div className="stat-info">
                                <span className="stat-label">Creators</span>
                                <h2 className="stat-value">{photographers.length}</h2>
                            </div>
                        </div>
                        <div className="stat-card">
                            <div className="stat-icon active-albs"><ImageIcon size={20} /></div>
                            <div className="stat-info">
                                <span className="stat-label">Total Albums</span>
                                <h2 className="stat-value">{albums.length}</h2>
                            </div>
                        </div>
                    </div>

                    {/* Analytics Section */}
                    <div className="analytics-section">
                        <div className="chart-card">
                            <div className="chart-header">
                                <h3 className="chart-title">Revenue Analytics</h3>
                                <div className="chart-legend">
                                    <span className="legend-item sales">Sales</span>
                                    <span className="legend-item fees">Fees</span>
                                </div>
                            </div>
                            <div className="chart-container">
                                <ResponsiveContainer width="100%" height={350}>
                                    <AreaChart data={chartData}>
                                        <defs>
                                            <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="var(--primary-blue)" stopOpacity={0.1} />
                                                <stop offset="95%" stopColor="var(--primary-blue)" stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                        <XAxis
                                            dataKey="date"
                                            axisLine={false}
                                            tickLine={false}
                                            tick={{ fontSize: 12, fill: '#94a3b8' }}
                                            dy={10}
                                        />
                                        <YAxis
                                            axisLine={false}
                                            tickLine={false}
                                            tick={{ fontSize: 12, fill: '#94a3b8' }}
                                            tickFormatter={(val) => `$${val}`}
                                        />
                                        <Tooltip
                                            contentStyle={{
                                                borderRadius: '12px',
                                                border: 'none',
                                                boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)'
                                            }}
                                        />
                                        <Area
                                            type="monotone"
                                            dataKey="sales"
                                            stroke="var(--primary-blue)"
                                            strokeWidth={3}
                                            fillOpacity={1}
                                            fill="url(#colorSales)"
                                            animationDuration={1500}
                                        />
                                        <Area
                                            type="monotone"
                                            dataKey="commission"
                                            stroke="#10b981"
                                            strokeWidth={2}
                                            fill="transparent"
                                        />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>
                        </div>
                    </div>

                    {/* Orders & Payments Tracker with Filters */}
                    <div className="table-section" style={{ marginBottom: '2rem' }}>
                        <div className="table-header photographers-table-header">
                            <div className="table-title-group">
                                <h2 className="table-title">Orders &amp; Payments</h2>
                                <span className="results-count">{filteredOrders.length} orders</span>
                            </div>

                            <div className="table-controls" style={{ flexWrap: 'wrap' }}>
                                <div className="search-box-admin">
                                    <Search size={18} />
                                    <input
                                        type="text"
                                        placeholder="Order #, email, creator, album..."
                                        value={orderSearch}
                                        onChange={(e) => setOrderSearch(e.target.value)}
                                    />
                                </div>

                                <div className="filter-select-group">
                                    <Filter size={16} />
                                    <select
                                        value={orderStatusFilter}
                                        onChange={(e) => setOrderStatusFilter(e.target.value)}
                                    >
                                        <option value="all">All Statuses</option>
                                        <option value="paid">Confirmed (Paid)</option>
                                        <option value="manual_pending">Pending Approval</option>
                                        <option value="proof_sent">Pending — Proof Sent</option>
                                        <option value="no_proof">Pending — No Proof Yet</option>
                                    </select>
                                </div>

                                <div className="filter-select-group">
                                    <CreditCard size={16} />
                                    <select
                                        value={orderMethodFilter}
                                        onChange={(e) => setOrderMethodFilter(e.target.value)}
                                    >
                                        <option value="all">All Methods</option>
                                        <option value="stripe">Card (Stripe)</option>
                                        <option value="bank_transfer">Bank Transfer</option>
                                        <option value="free">Free</option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        <div className="table-wrapper">
                            <table className="admin-table">
                                <thead>
                                    <tr>
                                        <th>ORDER #</th>
                                        <th>DATE</th>
                                        <th>ALBUM / CREATOR</th>
                                        <th>BUYER</th>
                                        <th>METHOD</th>
                                        <th>PROOF</th>
                                        <th>STATUS</th>
                                        <th>AMOUNT</th>
                                        <th>FEE</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredOrders.length === 0 ? (
                                        <tr>
                                            <td colSpan="9" className="empty-results">
                                                No orders match your filters.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredOrders.map(tx => {
                                            const creator = photographers.find(p => p.id === tx.photographer_id);
                                            const album = albums.find(a => a.id === tx.album_id);
                                            const method = (tx.payment_method || (tx.stripe_payment_intent_id ? 'stripe' : 'bank_transfer')).toLowerCase();
                                            const methodLabel = method === 'stripe' ? 'Card' : method === 'bank_transfer' ? 'Bank Transfer' : method === 'free' ? 'Free' : method;
                                            const isPaid = tx.status === 'paid';
                                            return (
                                                <tr key={tx.id}>
                                                    <td style={{ fontWeight: 700, fontFamily: 'monospace', fontSize: '0.82rem' }}>
                                                        {tx.order_number || tx.id.slice(0, 8).toUpperCase()}
                                                    </td>
                                                    <td style={{ fontSize: '0.82rem', color: '#64748b' }}>
                                                        {format(parseISO(tx.created_at), 'MMM dd, HH:mm')}
                                                    </td>
                                                    <td>
                                                        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.3 }}>
                                                            <strong style={{ fontSize: '0.85rem', color: '#0A162B' }}>{album?.title || '—'}</strong>
                                                            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>{creator?.full_name || 'Unknown'}</span>
                                                        </div>
                                                    </td>
                                                    <td style={{ fontSize: '0.82rem', color: '#475569' }}>
                                                        {tx.buyer_email || 'Guest'}
                                                    </td>
                                                    <td>
                                                        <span style={{
                                                            fontSize: '0.72rem',
                                                            fontWeight: 700,
                                                            padding: '0.2rem 0.55rem',
                                                            borderRadius: '4px',
                                                            background: method === 'stripe' ? '#eff6ff' : method === 'free' ? '#ecfdf5' : '#f8fafc',
                                                            color: method === 'stripe' ? '#1d4ed8' : method === 'free' ? '#047857' : '#334155',
                                                            border: '1px solid #e2e8f0',
                                                            textTransform: 'uppercase'
                                                        }}>
                                                            {methodLabel}
                                                        </span>
                                                    </td>
                                                    <td>
                                                        {method === 'bank_transfer' ? (
                                                            tx.payment_proof_url ? (
                                                                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#047857', background: '#ecfdf5', padding: '0.2rem 0.5rem', borderRadius: '4px' }}>
                                                                    Screenshot Sent
                                                                </span>
                                                            ) : (
                                                                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#9a3412', background: '#fff7ed', padding: '0.2rem 0.5rem', borderRadius: '4px' }}>
                                                                    No Proof Yet
                                                                </span>
                                                            )
                                                        ) : (
                                                            <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>—</span>
                                                        )}
                                                    </td>
                                                    <td>
                                                        <span style={{
                                                            fontSize: '0.72rem',
                                                            fontWeight: 700,
                                                            padding: '0.22rem 0.6rem',
                                                            borderRadius: '4px',
                                                            textTransform: 'uppercase',
                                                            background: isPaid ? '#ecfdf5' : '#fff7ed',
                                                            color: isPaid ? '#047857' : '#c2410c',
                                                            border: `1px solid ${isPaid ? '#a7f3d0' : '#fdba74'}`
                                                        }}>
                                                            {isPaid ? 'Confirmed Paid' : 'Pending'}
                                                        </span>
                                                    </td>
                                                    <td style={{ fontWeight: 700 }}>
                                                        {Number(tx.amount || 0).toFixed(2)} {tx.currency || 'USD'}
                                                    </td>
                                                    <td style={{ color: '#047857', fontWeight: 700 }}>
                                                        {isPaid ? `${Number(tx.commission_amount || 0).toFixed(2)} ${tx.currency || 'USD'}` : '—'}
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Photographers List */}
                    <div className="table-section">
                        <div className="table-header photographers-table-header">
                            <div className="table-title-group">
                                <h2 className="table-title">Photographer Management</h2>
                                <span className="results-count">{filteredPhotographers.length} photographers</span>
                                {photographers.filter(p => p.is_approved === false && p.approval_status !== 'rejected').length > 0 && (
                                    <span style={{
                                        background: '#fff7ed',
                                        color: '#9a3412',
                                        border: '1px solid #fdba74',
                                        padding: '0.2rem 0.6rem',
                                        borderRadius: '999px',
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                        marginLeft: '0.5rem'
                                    }}>
                                        {photographers.filter(p => p.is_approved === false && p.approval_status !== 'rejected').length} pending approval
                                    </span>
                                )}
                            </div>

                            <div className="table-controls">
                                <div className="search-box-admin">
                                    <Search size={18} />
                                    <input
                                        type="text"
                                        placeholder="Search by name or email..."
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                    />
                                </div>

                                <div className="filter-select-group">
                                    <Filter size={16} />
                                    <select
                                        value={salesFilter}
                                        onChange={(e) => setSalesFilter(e.target.value)}
                                    >
                                        <option value="all">All Status</option>
                                        <option value="pending-approval">Pending Approval</option>
                                        <option value="approved">Approved</option>
                                        <option value="rejected">Rejected</option>
                                        <option value="with-sales">With Sales</option>
                                        <option value="no-sales">No Sales</option>
                                    </select>
                                </div>

                                <div className="filter-select-group">
                                    <ChevronDown size={16} />
                                    <select
                                        value={sortBy}
                                        onChange={(e) => setSortBy(e.target.value)}
                                    >
                                        <option value="name">Sort by Name</option>
                                        <option value="revenue-desc">Revenue (High to Low)</option>
                                        <option value="revenue-asc">Revenue (Low to High)</option>
                                    </select>
                                </div>

                                <Button variant="secondary" onClick={fetchAllData} className="refresh-btn">Refresh</Button>
                            </div>
                        </div>
                        <div className="table-wrapper">
                            <table className="admin-table">
                                <thead>
                                    <tr>
                                        <th>PHOTOGRAPHER</th>
                                        <th>APPROVAL</th>
                                        <th>STRIPE STATUS</th>
                                        <th>PLAN</th>
                                        <th>ALBUMS</th>
                                        <th>SALES</th>
                                        <th>PLATFORM FEES</th>
                                        <th>NET</th>
                                        <th>ACTIONS</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredPhotographers.length === 0 ? (
                                        <tr>
                                            <td colSpan="9" className="empty-results">
                                                No photographers found matching your filters.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredPhotographers.map(p => (
                                            <React.Fragment key={p.id}>
                                                <tr className={selectedPhotographer === p.id ? 'active-row' : ''}>
                                                    <td>
                                                        <div
                                                            className="user-info"
                                                            onClick={() => window.location.href = `/admin/photographer/${p.id}`}
                                                            style={{ cursor: 'pointer' }}
                                                        >
                                                            <div className="user-avatar">{p.full_name?.[0] || 'P'}</div>
                                                            <div className="user-details">
                                                                <span className="user-name">{p.full_name || 'No Name'}</span>
                                                                <span className="user-email">{p.email}</span>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td>
                                                        {p.is_approved === false ? (
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                                <span
                                                                    style={{
                                                                        background: p.approval_status === 'rejected' ? '#fef2f2' : '#fff7ed',
                                                                        color: p.approval_status === 'rejected' ? '#b91c1c' : '#c2410c',
                                                                        border: `1px solid ${p.approval_status === 'rejected' ? '#fecaca' : '#fdba74'}`,
                                                                        padding: '0.2rem 0.55rem',
                                                                        borderRadius: '4px',
                                                                        fontSize: '0.72rem',
                                                                        fontWeight: 700,
                                                                        textTransform: 'uppercase'
                                                                    }}
                                                                >
                                                                    {p.approval_status === 'rejected' ? 'Rejected' : 'Pending'}
                                                                </span>
                                                                <button
                                                                    onClick={() => handleApprovalUpdate(p.id, 'approved')}
                                                                    style={{
                                                                        background: '#10b981',
                                                                        color: '#fff',
                                                                        border: 'none',
                                                                        borderRadius: '4px',
                                                                        padding: '0.25rem 0.55rem',
                                                                        fontSize: '0.7rem',
                                                                        fontWeight: 700,
                                                                        cursor: 'pointer',
                                                                        textTransform: 'uppercase'
                                                                    }}
                                                                >
                                                                    Approve
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <span
                                                                style={{
                                                                    background: '#ecfdf5',
                                                                    color: '#047857',
                                                                    border: '1px solid #a7f3d0',
                                                                    padding: '0.2rem 0.55rem',
                                                                    borderRadius: '4px',
                                                                    fontSize: '0.72rem',
                                                                    fontWeight: 700,
                                                                    textTransform: 'uppercase'
                                                                }}
                                                            >
                                                                Approved
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td>
                                                        <span className={`status-chip ${p.stripe_account_id ? 'linked' : 'pending'}`}>
                                                            {p.stripe_account_id ? 'Verified' : 'Unlinked'}
                                                        </span>
                                                    </td>
                                                    <td>
                                                        <span className="type-badge standard" style={{ background: '#f1f5f9', color: '#475569', border: '1px solid #e2e8f0', padding: '0.2rem 0.6rem', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 700 }}>
                                                            {p.planName}
                                                        </span>
                                                    </td>
                                                    <td>{p.albumCount}</td>
                                                    <td>${p.totalRevenue.toFixed(2)}</td>
                                                    <td>${p.platformFees.toFixed(2)}</td>
                                                    <td className="net-earning">${p.netEarnings.toFixed(2)}</td>
                                                    <td>
                                                        <button
                                                            className="view-btn"
                                                            onClick={() => setSelectedPhotographer(selectedPhotographer === p.id ? null : p.id)}
                                                        >
                                                            {selectedPhotographer === p.id ? 'Hide' : 'Inspect'}
                                                        </button>
                                                    </td>
                                                </tr>
                                                {selectedPhotographer === p.id && (
                                                    <tr className="detail-row">
                                                        <td colSpan="9">
                                                            <div className="inspected-details">
                                                                <div className="detail-grid">
                                                                    <div className="detail-col">
                                                                        <h4>Recent Albums</h4>
                                                                        <div className="mini-list">
                                                                            {albums.filter(a => a.photographer_id === p.id).slice(0, 3).map(a => (
                                                                                <div key={a.id} className="mini-item">
                                                                                    <span>{a.title}</span>
                                                                                    <span className="mini-tag">{a.is_published ? 'Live' : 'Draft'}</span>
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                    <div className="detail-col">
                                                                        <h4>Contact Info</h4>
                                                                        <div className="stat-pill">WhatsApp: {p.whatsapp || 'N/A'}</div>
                                                                        <div className="stat-pill">Web: {p.website || 'N/A'}</div>
                                                                        <Button
                                                                            variant="orange"
                                                                            size="sm"
                                                                            onClick={() => window.location.href = `mailto:${p.email}`}
                                                                            style={{ marginTop: '0.75rem', padding: '0.4rem 0.8rem', fontSize: '0.75rem', height: 'auto', display: 'flex', alignItems: 'center', gap: '6px' }}
                                                                        >
                                                                            <Mail size={14} /> Contact User
                                                                        </Button>
                                                                    </div>
                                                                    <div className="detail-col">
                                                                        <h4>Subscription & Pricing</h4>
                                                                        <div className="stat-pill">Active Plan: <strong>{p.planName}</strong></div>
                                                                        <div style={{ display: 'flex', gap: '8px', marginTop: '0.75rem', alignItems: 'center' }}>
                                                                            <span style={{ fontSize: '0.85rem', color: '#64748b' }}>Change Plan:</span>
                                                                            <select
                                                                                value={p.plan_id || ''}
                                                                                onChange={async (e) => {
                                                                                    const newPlanId = e.target.value;
                                                                                    const { error } = await supabase
                                                                                        .from('profiles')
                                                                                        .update({ plan_id: newPlanId || null })
                                                                                        .eq('id', p.id);
                                                                                    if (error) {
                                                                                        alert('Failed to update plan: ' + error.message);
                                                                                    } else {
                                                                                        fetchAllData();
                                                                                    }
                                                                                }}
                                                                                style={{ padding: '0.3rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                                                                            >
                                                                                <option value="">-- No Plan --</option>
                                                                                {plans.map(pl => (
                                                                                    <option key={pl.id} value={pl.id}>
                                                                                        {pl.name} (${pl.price}/mo)
                                                                                    </option>
                                                                                ))}
                                                                            </select>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                )}
                                            </React.Fragment>
                                        )))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </>
            )}

            {/* Plans & Pricing Tab */}
            {activeTab === 'pricing-plans' && (
                <>
                    <div className="table-section" style={{ marginTop: '3rem' }}>
                        <div className="table-header">
                            <div>
                                <h2 className="table-title">Plans & Pricing Configuration</h2>
                                <p style={{ fontSize: '0.875rem', color: '#64748b', margin: '0.25rem 0 0' }}>
                                    Manage subscription tiers, photo upload limits, and platform fee commissions.
                                </p>
                            </div>
                            <Button
                                variant="orange"
                                onClick={() => {
                                    resetPlanForm();
                                    setIsEditingPlan(true);
                                }}
                            >
                                <Plus size={18} style={{ marginRight: '8px' }} />
                                Create New Plan
                            </Button>
                        </div>

                        <div className="popups-grid">
                            {plans.length === 0 ? (
                                <div className="empty-popups">No pricing plans configured. Create one to get started!</div>
                            ) : (
                                plans.map(p => {
                                    // Custom border color based on price to make it look extremely premium
                                    let borderTopStyle = '4px solid #cbd5e1';
                                    let badgeColor = { background: '#f1f5f9', color: '#64748b' };

                                    if (p.price === 0) {
                                        borderTopStyle = '4px solid #cbd5e1';
                                        badgeColor = { background: '#f1f5f9', color: '#64748b' };
                                    } else if (p.price > 0 && p.price < 40) {
                                        borderTopStyle = '4px solid #10b981';
                                        badgeColor = { background: '#dcfce7', color: '#166534' };
                                    } else {
                                        borderTopStyle = '4px solid #8b5cf6';
                                        badgeColor = { background: '#eeddff', color: '#6d28d9' };
                                    }

                                    return (
                                        <div key={p.id} className="popup-admin-card" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '260px', borderTop: borderTopStyle }}>
                                            <div className="p-card-header" style={{ paddingBottom: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <span className="p-type-badge" style={{ ...badgeColor, fontWeight: 700, textTransform: 'uppercase', fontSize: '0.7rem' }}>
                                                    Subscription Tier
                                                </span>
                                                <span style={{ fontSize: '0.8rem', color: '#94a3b8', fontWeight: 500 }}>ID: {p.id.substring(0, 8)}...</span>
                                            </div>
                                            <div className="p-card-body" style={{ flex: 1 }}>
                                                <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.5rem', fontWeight: 800, color: '#0f172a' }}>{p.name}</h3>

                                                <div style={{ display: 'flex', alignItems: 'baseline', margin: '0.5rem 0 1.25rem' }}>
                                                    <span style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--primary-blue)' }}>${p.price}</span>
                                                    <span style={{ fontSize: '0.875rem', color: '#64748b', marginLeft: '4px' }}>/ month</span>
                                                </div>

                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', background: '#fafafa', padding: '0.75rem', borderRadius: '10px', border: '1px solid #f1f5f9' }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                                                        <span style={{ color: '#64748b' }}>Photo Limit:</span>
                                                        <strong style={{ color: '#0f172a' }}>{p.upload_limit.toLocaleString()} photos</strong>
                                                    </div>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                                                        <span style={{ color: '#64748b' }}>Platform Commission:</span>
                                                        <strong style={{ color: '#10b981' }}>{p.commission_percent}%</strong>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="p-card-footer" style={{ borderTop: '1px solid #f1f5f9', paddingTop: '1rem', marginTop: '1rem', display: 'flex', gap: '0.5rem' }}>
                                                <button
                                                    className="p-action-btn edit"
                                                    style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '4px' }}
                                                    onClick={() => {
                                                        setCurrentPlan(p);
                                                        setPlanForm(p);
                                                        setIsEditingPlan(true);
                                                    }}
                                                >
                                                    <Edit size={14} />
                                                    Edit
                                                </button>
                                                <button
                                                    className="p-action-btn delete"
                                                    style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '4px' }}
                                                    onClick={() => handleDeletePlan(p.id)}
                                                    disabled={['00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003'].includes(p.id)}
                                                    title={['00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003'].includes(p.id) ? "Default system plan cannot be deleted" : "Delete plan"}
                                                >
                                                    <Trash2 size={14} />
                                                    Delete
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        {/* Plan Editor Modal */}
                        {isEditingPlan && (
                            <div className="popup-overlay-admin" onClick={(e) => e.target === e.currentTarget && setIsEditingPlan(false)}>
                                <div className="popup-modal-admin">
                                    <div className="modal-header-admin">
                                        <h3>{currentPlan ? 'Edit Pricing Plan' : 'Create Pricing Plan'}</h3>
                                        <button className="close-modal-admin" onClick={() => setIsEditingPlan(false)}>&times;</button>
                                    </div>
                                    <div className="modal-body-admin">
                                        <div className="form-group-admin">
                                            <label>Plan Name</label>
                                            <input
                                                type="text"
                                                value={planForm.name}
                                                onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                                                placeholder="e.g. Free, Starter, Pro, Business..."
                                                disabled={currentPlan && ['00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003'].includes(currentPlan.id)}
                                            />
                                        </div>
                                        <div className="form-row-admin">
                                            <div className="form-group-admin">
                                                <label>Monthly Price ($ USD)</label>
                                                <input
                                                    type="number"
                                                    value={planForm.price}
                                                    onChange={(e) => setPlanForm({ ...planForm, price: e.target.value })}
                                                    placeholder="0.00"
                                                    min="0"
                                                    step="0.01"
                                                />
                                            </div>
                                            <div className="form-group-admin">
                                                <label>Photo Upload Limit</label>
                                                <input
                                                    type="number"
                                                    value={planForm.upload_limit}
                                                    onChange={(e) => setPlanForm({ ...planForm, upload_limit: e.target.value })}
                                                    placeholder="100"
                                                    min="1"
                                                />
                                            </div>
                                        </div>
                                        <div className="form-group-admin">
                                            <label>Platform Commission Fee (%)</label>
                                            <input
                                                type="number"
                                                value={planForm.commission_percent}
                                                onChange={(e) => setPlanForm({ ...planForm, commission_percent: e.target.value })}
                                                placeholder="10"
                                                min="0"
                                                max="100"
                                                step="0.1"
                                            />
                                        </div>
                                    </div>
                                    <div className="modal-footer-admin">
                                        <Button variant="secondary" onClick={() => setIsEditingPlan(false)}>Cancel</Button>
                                        <Button variant="orange" onClick={handleSavePlan}>Save Plan</Button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </>
            )}

            {/* Popups Tab */}
            {activeTab === 'popups' && (
                <>
                    {/* Site Popups Management */}
                    <div className="table-section" style={{ marginTop: '3rem' }}>
                        <div className="table-header">
                            <div>
                                <h2 className="table-title">Site Popups</h2>
                                <p style={{ fontSize: '0.875rem', color: '#64748b', margin: '0.25rem 0 0' }}>Manage global announcements and platform messages</p>
                            </div>
                            <Button
                                variant="orange"
                                onClick={() => {
                                    resetPopupForm();
                                    setCurrentPopup(null);
                                    setIsEditingPopup(true);
                                }}
                            >
                                Create Global Popup
                            </Button>
                        </div>

                        <div className="popups-grid">
                            {popups.length === 0 ? (
                                <div className="empty-popups">No global popups configured.</div>
                            ) : (
                                popups.map(p => (
                                    <div key={p.id} className={`popup-admin-card ${p.is_active ? 'active' : 'inactive'}`}>
                                        <div className="p-card-header">
                                            <span className={`p-type-badge ${p.type}`}>{p.type}</span>
                                            <div className="p-status-toggle">
                                                <span className={`p-status-dot ${p.is_active ? 'on' : 'off'}`}></span>
                                                {p.is_active ? 'Active' : 'Inactive'}
                                            </div>
                                        </div>
                                        <div className="p-card-body">
                                            <h4>{p.title}</h4>
                                            <p>{p.message.length > 100 ? p.message.substring(0, 100) + '...' : p.message}</p>
                                            {(p.target_countries?.length > 0 || p.target_cities?.length > 0 || p.target_ips?.length > 0) && (
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '0.6rem' }}>
                                                    {p.target_countries?.length > 0 && (
                                                        <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '2px 7px', borderRadius: '4px', background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe' }}>
                                                            Countries: {p.target_countries.join(', ')}
                                                        </span>
                                                    )}
                                                    {p.target_cities?.length > 0 && (
                                                        <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '2px 7px', borderRadius: '4px', background: '#fff7ed', color: '#c2410c', border: '1px solid #fed7aa' }}>
                                                            Cities: {p.target_cities.join(', ')}
                                                        </span>
                                                    )}
                                                    {p.target_ips?.length > 0 && (
                                                        <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '2px 7px', borderRadius: '4px', background: '#f5f3ff', color: '#6d28d9', border: '1px solid #ddd6fe' }}>
                                                            IPs: {p.target_ips.join(', ')}
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        <div className="p-card-footer">
                                            <button
                                                className="p-action-btn edit"
                                                onClick={() => {
                                                    setCurrentPopup(p);
                                                    setPopupForm({
                                                        ...p,
                                                        target_countries: Array.isArray(p.target_countries) ? p.target_countries.join(', ') : '',
                                                        target_cities: Array.isArray(p.target_cities) ? p.target_cities.join(', ') : '',
                                                        target_ips: Array.isArray(p.target_ips) ? p.target_ips.join(', ') : ''
                                                    });
                                                    setIsEditingPopup(true);
                                                }}
                                            >
                                                Edit
                                            </button>
                                            <button
                                                className="p-action-btn delete"
                                                onClick={() => handleDeletePopup(p.id)}
                                            >
                                                Delete
                                            </button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        {isEditingPopup && (
                            <div className="popup-overlay-admin">
                                <div className="popup-modal-admin">
                                    <div className="modal-header-admin">
                                        <h3>{currentPopup ? 'Edit Site Popup' : 'New Site Popup'}</h3>
                                        <button className="close-modal-admin" onClick={() => setIsEditingPopup(false)}>&times;</button>
                                    </div>
                                    <div className="modal-body-admin">
                                        <div className="form-row-admin">
                                            <div className="form-group-admin">
                                                <label>Title</label>
                                                <input
                                                    type="text"
                                                    value={popupForm.title}
                                                    onChange={(e) => setPopupForm({ ...popupForm, title: e.target.value })}
                                                    placeholder="Catchy title..."
                                                />
                                            </div>
                                            <div className="form-group-admin">
                                                <label>Type</label>
                                                <select
                                                    value={popupForm.type}
                                                    onChange={(e) => setPopupForm({ ...popupForm, type: e.target.value })}
                                                >
                                                    <option value="announcement">Announcement</option>
                                                    <option value="album_welcome">Default Welcome</option>
                                                    <option value="discount">Promotion</option>
                                                </select>
                                            </div>
                                        </div>
                                        <div className="form-group-admin">
                                            <label>Message</label>
                                            <textarea
                                                value={popupForm.message}
                                                onChange={(e) => setPopupForm({ ...popupForm, message: e.target.value })}
                                                placeholder="Detailed content..."
                                            />
                                        </div>
                                        <div className="form-row-admin">
                                            <div className="form-group-admin">
                                                <label>Button Text</label>
                                                <input
                                                    type="text"
                                                    value={popupForm.button_text}
                                                    onChange={(e) => setPopupForm({ ...popupForm, button_text: e.target.value })}
                                                />
                                            </div>
                                            <div className="form-group-admin">
                                                <label>Button Link (URL)</label>
                                                <input
                                                    type="text"
                                                    value={popupForm.button_link}
                                                    onChange={(e) => setPopupForm({ ...popupForm, button_link: e.target.value })}
                                                    placeholder="https://..."
                                                />
                                            </div>
                                        </div>
                                        <div className="form-group-admin">
                                            <label>Image URL (Optional)</label>
                                            <input
                                                type="text"
                                                value={popupForm.image_url || ''}
                                                onChange={(e) => setPopupForm({ ...popupForm, image_url: e.target.value })}
                                                placeholder="https://images.unsplash.com/..."
                                            />
                                        </div>
                                        <div className="form-row-admin">
                                            <div className="form-group-admin">
                                                <label>Target Countries (Optional)</label>
                                                <input
                                                    type="text"
                                                    value={popupForm.target_countries || ''}
                                                    onChange={(e) => setPopupForm({ ...popupForm, target_countries: e.target.value })}
                                                    placeholder="MA, FR, US (blank = all)"
                                                />
                                            </div>
                                            <div className="form-group-admin">
                                                <label>Target Cities (Optional)</label>
                                                <input
                                                    type="text"
                                                    value={popupForm.target_cities || ''}
                                                    onChange={(e) => setPopupForm({ ...popupForm, target_cities: e.target.value })}
                                                    placeholder="Casablanca, Rabat"
                                                />
                                            </div>
                                        </div>
                                        <div className="form-group-admin">
                                            <label>Target IP Addresses (Optional)</label>
                                            <input
                                                type="text"
                                                value={popupForm.target_ips || ''}
                                                onChange={(e) => setPopupForm({ ...popupForm, target_ips: e.target.value })}
                                                placeholder="196.200.10.5, 41.140.20.1 (blank = all)"
                                            />
                                        </div>
                                        <div className="form-group-admin checkbox">
                                            <label>
                                                <input
                                                    type="checkbox"
                                                    checked={popupForm.is_active}
                                                    onChange={(e) => setPopupForm({ ...popupForm, is_active: e.target.checked })}
                                                />
                                                <span>Show this popup on the site</span>
                                            </label>
                                        </div>
                                    </div>
                                    <div className="modal-footer-admin">
                                        <Button variant="secondary" onClick={() => setIsEditingPopup(false)}>Cancel</Button>
                                        <Button variant="orange" onClick={handleSavePopup}>Save Popup</Button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </>
            )
            }

            {/* Blog Tab */}
            {
                activeTab === 'blog' && (
                    <>
                        {/* Blog Management Section */}
                        <div className="table-section" style={{ marginTop: '3rem' }}>
                            <div className="table-header">
                                <div>
                                    <h2 className="table-title">Blog Management</h2>
                                    <p style={{ fontSize: '0.875rem', color: '#64748b', margin: '0.25rem 0 0' }}>Write and publish SEO optimized articles</p>
                                </div>
                                <Button
                                    variant="orange"
                                    onClick={() => {
                                        resetBlogForm();
                                        setIsEditingBlog(true);
                                    }}
                                >
                                    <Plus size={18} style={{ marginRight: '8px' }} />
                                    New Blog Post
                                </Button>
                            </div>

                            <div className="popups-grid">
                                {blogPosts.length === 0 ? (
                                    <div className="empty-popups">No blog posts found. Start writing!</div>
                                ) : (
                                    blogPosts.map(post => (
                                        <div key={post.id} className="popup-admin-card">
                                            <div className="p-card-header">
                                                <span className={`p-type-badge ${post.is_published ? 'announcement' : 'album_welcome'}`}>
                                                    {post.is_published ? 'Published' : 'Draft'}
                                                </span>
                                                {post.video_url && <Video size={16} color="#64748b" />}
                                            </div>
                                            <div className="p-card-body">
                                                <h4>{post.title}</h4>
                                                <p>{post.excerpt || (post.content.length > 80 ? post.content.substring(0, 80) + '...' : post.content)}</p>
                                                <div style={{ marginTop: '0.5rem', fontSize: '0.75rem', color: '#94a3b8' }}>
                                                    Slug: {post.slug}
                                                </div>
                                            </div>
                                            <div className="p-card-footer">
                                                <button
                                                    className="p-action-btn edit"
                                                    onClick={() => {
                                                        setCurrentBlogPost(post);
                                                        setBlogForm(post);
                                                        setIsEditingBlog(true);
                                                    }}
                                                >
                                                    <Edit size={14} style={{ marginRight: '4px' }} />
                                                    Edit
                                                </button>
                                                <button
                                                    className="p-action-btn delete"
                                                    onClick={() => handleDeleteBlog(post.id)}
                                                >
                                                    <Trash2 size={14} style={{ marginRight: '4px' }} />
                                                    Delete
                                                </button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* Blog Editor Modal */}
                            {isEditingBlog && (
                                <div className="popup-overlay-admin" onClick={(e) => e.target === e.currentTarget && setIsEditingBlog(false)}>
                                    <div className="popup-modal-admin" style={{ maxWidth: '800px' }}>
                                        <div className="modal-header-admin">
                                            <h3>{currentBlogPost ? 'Edit Blog Post' : 'Create New Blog Post'}</h3>
                                            <button className="close-modal-admin" onClick={() => setIsEditingBlog(false)}>&times;</button>
                                        </div>
                                        <div className="modal-body-admin">
                                            <div className="form-group-admin">
                                                <label>Post Title</label>
                                                <input
                                                    type="text"
                                                    value={blogForm.title}
                                                    onChange={(e) => {
                                                        const title = e.target.value;
                                                        setBlogForm(prev => ({
                                                            ...prev,
                                                            title,
                                                            slug: prev.slug === generateSlug(prev.title) ? generateSlug(title) : prev.slug
                                                        }));
                                                    }}
                                                    placeholder="Enter an engaging title"
                                                />
                                            </div>

                                            <div className="form-row-admin">
                                                <div className="form-group-admin">
                                                    <label>SEO Slug (URL Segment)</label>
                                                    <input
                                                        type="text"
                                                        value={blogForm.slug}
                                                        onChange={(e) => setBlogForm({ ...blogForm, slug: e.target.value })}
                                                        placeholder="my-cool-post"
                                                    />
                                                </div>
                                                <div className="form-group-admin">
                                                    <label>Video URL (YouTube/Vimeo)</label>
                                                    <input
                                                        type="text"
                                                        value={blogForm.video_url || ''}
                                                        onChange={(e) => setBlogForm({ ...blogForm, video_url: e.target.value })}
                                                        placeholder="https://youtube.com/..."
                                                    />
                                                </div>
                                            </div>

                                            <div className="form-group-admin">
                                                <label>Featured Image URL</label>
                                                <input
                                                    type="text"
                                                    value={blogForm.featured_image || ''}
                                                    onChange={(e) => setBlogForm({ ...blogForm, featured_image: e.target.value })}
                                                    placeholder="https://images.unsplash.com/..."
                                                />
                                            </div>

                                            <div className="form-group-admin">
                                                <label>Content (supports HTML/Markdown style layout)</label>
                                                <textarea
                                                    value={blogForm.content}
                                                    onChange={(e) => setBlogForm({ ...blogForm, content: e.target.value })}
                                                    placeholder="Write your story here..."
                                                    style={{ minHeight: '300px' }}
                                                />
                                            </div>

                                            <div className="form-group-admin">
                                                <label>Excerpt (SEO Meta Description)</label>
                                                <textarea
                                                    value={blogForm.excerpt || ''}
                                                    onChange={(e) => setBlogForm({ ...blogForm, excerpt: e.target.value })}
                                                    placeholder="Short summary for search results..."
                                                    style={{ minHeight: '80px' }}
                                                />
                                            </div>

                                            <div className="form-row-admin">
                                                <div className="form-group-admin">
                                                    <label>SEO Meta Title</label>
                                                    <input
                                                        type="text"
                                                        value={blogForm.meta_title || ''}
                                                        onChange={(e) => setBlogForm({ ...blogForm, meta_title: e.target.value })}
                                                        placeholder="Custom title for Google"
                                                    />
                                                </div>
                                                <div className="form-group-admin checkbox">
                                                    <label>
                                                        <input
                                                            type="checkbox"
                                                            checked={blogForm.is_published}
                                                            onChange={(e) => setBlogForm({ ...blogForm, is_published: e.target.checked })}
                                                        />
                                                        <span>Publish this post immediately</span>
                                                    </label>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="modal-footer-admin">
                                            <Button variant="secondary" onClick={() => setIsEditingBlog(false)}>Cancel</Button>
                                            <Button variant="orange" onClick={handleSaveBlog}>
                                                {currentBlogPost ? 'Update Post' : 'Publish Blog Post'}
                                            </Button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    </>
                )
            }

            {/* Settings Tab */}
            {
                activeTab === 'settings' && (
                    <div className="table-section" style={{ marginTop: '3rem' }}>
                        <div className="table-header">
                            <div>
                                <h2 className="table-title">Platform Settings</h2>
                                <p style={{ fontSize: '0.875rem', color: '#64748b', margin: '0.25rem 0 0' }}>Configure integrations and platform-wide settings</p>
                            </div>
                        </div>

                        <div style={{ padding: '2rem' }}>
                            {/* Selfie Face Lab Feature Toggle */}
                            <div className="integration-card" style={{ marginBottom: '1.5rem' }}>
                                <div className="integration-header">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                        <div style={{ width: '40px', height: '40px', background: '#fffbeb', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706', border: '1px solid #fde68a' }}>
                                            <ScanFace size={20} />
                                        </div>
                                        <div>
                                            <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '700', color: '#0f172a' }}>
                                                Selfie Face Lab (Photographers)
                                            </h3>
                                            <p style={{ margin: 0, fontSize: '0.875rem', color: '#64748b' }}>
                                                Allow photographers to run browser-side face classification &amp; grouping on their albums (free via face-api.js)
                                            </p>
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                        <div className="integration-status">
                                            <div className={`status-dot ${selfieLabEnabled ? 'connected' : 'disconnected'}`}></div>
                                            <span style={{ fontSize: '0.875rem', fontWeight: '600', color: selfieLabEnabled ? '#10b981' : '#64748b' }}>
                                                {selfieLabEnabled ? 'Active' : 'Disabled'}
                                            </span>
                                        </div>
                                        <label style={{ position: 'relative', display: 'inline-block', width: '50px', height: '26px', cursor: savingSelfieLab ? 'wait' : 'pointer', flexShrink: 0 }}>
                                            <input
                                                type="checkbox"
                                                checked={selfieLabEnabled}
                                                disabled={savingSelfieLab}
                                                onChange={(e) => handleToggleSelfieLab(e.target.checked)}
                                                style={{ opacity: 0, width: 0, height: 0 }}
                                            />
                                            <span style={{
                                                position: 'absolute',
                                                inset: 0,
                                                backgroundColor: selfieLabEnabled ? '#F5A623' : '#cbd5e1',
                                                borderRadius: '34px',
                                                transition: 'background-color 0.25s'
                                            }}>
                                                <span style={{
                                                    position: 'absolute',
                                                    height: '18px',
                                                    width: '18px',
                                                    left: '4px',
                                                    bottom: '4px',
                                                    backgroundColor: '#ffffff',
                                                    borderRadius: '50%',
                                                    transition: 'transform 0.25s',
                                                    transform: selfieLabEnabled ? 'translateX(24px)' : 'translateX(0)'
                                                }} />
                                            </span>
                                        </label>
                                    </div>
                                </div>
                            </div>

                            {/* YouCan Pay Admin Test Section */}
                            <AdminYouCanPayTest />

                            {/* Resend.com Integration Card */}
                            <div className="integration-card">
                                <div className="integration-header">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                        <div style={{ width: '40px', height: '40px', background: '#f8fafc', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0f172a', border: '1px solid #e2e8f0' }}>
                                            <Mail size={20} />
                                        </div>
                                        <div>
                                            <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '700', color: '#0f172a' }}>
                                                Resend.com Email Marketing
                                            </h3>
                                            <p style={{ margin: 0, fontSize: '0.875rem', color: '#64748b' }}>
                                                Connect your Resend.com account to sync contacts and manage email marketing
                                            </p>
                                        </div>
                                    </div>
                                    <div className="integration-status">
                                        <div className={`status-dot ${resendStatus === 'connected' ? 'connected' : 'disconnected'}`}></div>
                                        <span style={{ fontSize: '0.875rem', fontWeight: '600', color: resendStatus === 'connected' ? '#10b981' : '#64748b' }}>
                                            {resendStatus === 'connected' ? 'Connected' : 'Not Connected'}
                                        </span>
                                    </div>
                                </div>

                                <div className="integration-body">
                                    <div className="form-group-admin" style={{ marginBottom: '1.5rem' }}>
                                        <label>Status</label>
                                        <div className="input-info-box">
                                            <ShieldCheck size={18} />
                                            <span>Managed securely via Supabase Secrets</span>
                                        </div>
                                        <p className="helper-text">
                                            To update your API key, use the Supabase Dashboard or CLI:
                                            <code>supabase secrets set RESEND_API_KEY=re_your_key</code>
                                        </p>
                                    </div>

                                    {resendTestResult && (
                                        <div style={{
                                            marginBottom: '1.5rem',
                                            padding: '1rem',
                                            borderRadius: '8px',
                                            backgroundColor: resendTestResult.success ? '#f0fdf4' : '#fef2f2',
                                            border: `1px solid ${resendTestResult.success ? '#bbf7d0' : '#fecaca'}`,
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.75rem'
                                        }}>
                                            <div style={{
                                                width: '8px',
                                                height: '8px',
                                                borderRadius: '50%',
                                                backgroundColor: resendTestResult.success ? '#22c55e' : '#ef4444'
                                            }}></div>
                                            <div style={{ fontSize: '0.875rem', color: resendTestResult.success ? '#166534' : '#991b1b' }}>
                                                <strong>{resendTestResult.success ? 'Success: ' : 'Error: '}</strong>
                                                {resendTestResult.message}
                                            </div>
                                        </div>
                                    )}

                                    <div style={{ display: 'flex', gap: '1rem' }}>
                                        <Button
                                            variant="orange"
                                            onClick={handleTestResend}
                                            disabled={savingResend}
                                        >
                                            {savingResend ? 'Testing...' : 'Test Connection'}
                                        </Button>
                                    </div>
                                </div>
                            </div>

                            {/* Gemini AI Integration Card */}
                            <div className="integration-card" style={{ marginTop: '2rem' }}>
                                <div className="integration-header">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                        <div style={{ width: '40px', height: '40px', background: '#f5f3ff', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8b5cf6' }}>
                                            <Sparkles size={20} />
                                        </div>
                                        <div>
                                            <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '700', color: '#0f172a' }}>
                                                Gemini AI Integration
                                            </h3>
                                            <p style={{ margin: 0, fontSize: '0.875rem', color: '#64748b' }}>
                                                Configure Google Gemini for automatic race number detection and photo analysis
                                            </p>
                                        </div>
                                    </div>
                                    <div className="integration-status">
                                        <div className={`status-dot ${geminiStatus === 'connected' ? 'connected' : 'disconnected'}`}></div>
                                        <span style={{ fontSize: '0.875rem', fontWeight: '600', color: geminiStatus === 'connected' ? '#10b981' : '#64748b' }}>
                                            {geminiStatus === 'connected' ? 'Connected' : 'Not Connected'}
                                        </span>
                                    </div>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
                                    <div className="integration-col">
                                        <div className="form-group-admin" style={{ marginBottom: '1.5rem' }}>
                                            <label>Integration Mode</label>
                                            <div className="input-info-box" style={{ background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                                                <ShieldCheck size={18} color="#10b981" />
                                                <div style={{ display: 'flex', flexDirection: 'column' }}>
                                                    <span style={{ fontWeight: 600, color: '#0f172a' }}>Direct Gemini API (Enabled)</span>
                                                    <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Connected directly to Google AI Studio for maximum performance.</span>
                                                </div>
                                            </div>
                                            <p className="helper-text" style={{ marginTop: '1rem' }}>
                                                Ensure the following secret is set in your Supabase project:
                                                <code style={{ display: 'block', padding: '0.5rem', background: '#f1f5f9', marginTop: '0.5rem', borderRadius: '4px', fontSize: '0.75rem' }}>
                                                    supabase secrets set GEMINI_API_KEY=AIza...
                                                </code>
                                            </p>
                                        </div>

                                        <div className="form-group-admin" style={{ marginBottom: '1.5rem' }}>
                                            <label>AI Module Configuration</label>
                                            <div className="input-info-box" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1rem' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                                    <div style={{ background: '#e0e7ff', padding: '6px', borderRadius: '6px' }}>
                                                        <Sparkles size={16} color="#4338ca" />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.05em' }}>Model</div>
                                                        <div style={{ fontWeight: 600, color: '#0f172a', fontFamily: 'monospace' }}>gemini-2.5-flash</div>
                                                    </div>
                                                </div>

                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                                    <div style={{ background: '#dcfce7', padding: '6px', borderRadius: '6px' }}>
                                                        <ImageIcon size={16} color="#15803d" />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.05em' }}>Capabilities</div>
                                                        <div style={{ fontWeight: 600, color: '#0f172a' }}>Multimodal Vision (Zero-Shot)</div>
                                                    </div>
                                                </div>

                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                                    <div style={{ background: '#fef3c7', padding: '6px', borderRadius: '6px' }}>
                                                        <Filter size={16} color="#b45309" />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.05em' }}>Batch Processing</div>
                                                        <div style={{ fontWeight: 600, color: '#0f172a' }}>Enabled (10 images/request)</div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        {geminiTestResult && (
                                            <div style={{
                                                marginBottom: '1.5rem',
                                                padding: '1.25rem',
                                                borderRadius: '12px',
                                                backgroundColor: geminiTestResult.success ? '#f0fdf4' : '#fef2f2',
                                                border: `1px solid ${geminiTestResult.success ? '#bbf7d0' : '#fecaca'}`,
                                            }}>
                                                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
                                                    <div style={{
                                                        width: '8px',
                                                        height: '8px',
                                                        borderRadius: '50%',
                                                        backgroundColor: geminiTestResult.success ? '#22c55e' : '#ef4444',
                                                        marginTop: '6px'
                                                    }}></div>
                                                    <div style={{ flex: 1 }}>
                                                        <div style={{
                                                            fontSize: '0.875rem',
                                                            fontWeight: '700',
                                                            color: geminiTestResult.success ? '#166534' : '#991b1b',
                                                            marginBottom: '0.25rem'
                                                        }}>
                                                            {geminiTestResult.success ? 'Connection Successful' : 'Connection Failed'}
                                                        </div>
                                                        <div style={{
                                                            fontSize: '0.8125rem',
                                                            color: geminiTestResult.success ? '#166534' : '#b91c1c',
                                                            whiteSpace: 'pre-wrap',
                                                            lineHeight: '1.4'
                                                        }}>
                                                            {geminiTestResult.message}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        <div style={{ display: 'flex', gap: '1rem' }}>
                                            <Button
                                                variant="orange"
                                                onClick={handleTestGemini}
                                                disabled={testingGemini}
                                            >
                                                <ShieldCheck size={18} style={{ marginRight: '8px' }} />
                                                {testingGemini ? 'Verifying AI Connection...' : 'Run Connectivity Check'}
                                            </Button>
                                            <Button
                                                variant="outline"
                                                onClick={handleListModels}
                                                className="ml-2"
                                            >
                                                List Available Models
                                            </Button>
                                        </div>
                                    </div>

                                    <div className="integration-col">
                                        <div className="form-group-admin">
                                            <label>System Prompts (Instructional AI)</label>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '1rem' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                                                        <Hash size={14} color="#64748b" />
                                                        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Bib Detection Prompt</span>
                                                    </div>
                                                    <pre style={{ margin: 0, fontSize: '0.75rem', whiteSpace: 'pre-wrap', color: '#1e293b', background: '#fff', padding: '0.75rem', borderRadius: '6px', border: '1px solid #f1f5f9', maxHeight: '150px', overflowY: 'auto' }}>
                                                        {`Identify all athlete bib numbers (race numbers) visible in these images. 
Follow these strict rules:
1. Return a JSON object where keys are the 0-indexed position of the image in the provided list.
2. For each key, the value should be an array of strings (the bib numbers found).
3. If no numbers are found, return an empty array [].
4. Do not include any other text or markers.
5. Return valid JSON only.`}
                                                    </pre>
                                                </div>

                                                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '1rem' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                                                        <Users size={14} color="#64748b" />
                                                        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Face Grouping Prompt</span>
                                                    </div>
                                                    <pre style={{ margin: 0, fontSize: '0.75rem', whiteSpace: 'pre-wrap', color: '#1e293b', background: '#fff', padding: '0.75rem', borderRadius: '6px', border: '1px solid #f1f5f9', maxHeight: '150px', overflowY: 'auto' }}>
                                                        {`Analyze these images to find and group faces of the same person.
YOUR PRIMARY GOAL IS TO GROUP FACES OF THE SAME INDIVIDUAL ACROSS MULTIPLE IMAGES.

1. Detect all faces in all provided images.
2. AGGRESSIVELY CLUSTER FACES: Compare every face with every other face. If two faces belong to the same person, they MUST be grouped under the same "Person X" key.
3. Return ONLY the valid JSON object.`}
                                                    </pre>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                </div>
                            </div>


                            {/* Stripe Connectivity Card */}
                            < div className="integration-card" style={{ marginTop: '2rem' }}>
                                <div className="integration-header">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                        <div style={{ width: '40px', height: '40px', background: '#ecfdf5', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10b981' }}>
                                            <CreditCard size={20} />
                                        </div>
                                        <div>
                                            <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '700', color: '#0f172a' }}>
                                                Stripe Connectivity
                                            </h3>
                                            <p style={{ margin: 0, fontSize: '0.875rem', color: '#64748b' }}>
                                                Test the secure backend connection to the Stripe Edge Function
                                            </p>
                                        </div>
                                    </div>
                                    <div className="integration-status">
                                        <div className={`status-dot ${stripeTestResult?.success ? 'connected' : 'disconnected'}`}></div>
                                        <span style={{ fontSize: '0.875rem', fontWeight: '600', color: stripeTestResult?.success ? '#10b981' : '#64748b' }}>
                                            {stripeTestResult?.success ? 'Connected' : 'Not Tested'}
                                        </span>
                                    </div>
                                </div>

                                <div className="integration-body">
                                    {stripeTestResult && (
                                        <div style={{
                                            marginBottom: '1.5rem',
                                            padding: '1rem',
                                            borderRadius: '8px',
                                            backgroundColor: stripeTestResult.success ? '#f0fdf4' : '#fef2f2',
                                            border: `1px solid ${stripeTestResult.success ? '#bbf7d0' : '#fecaca'}`,
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.75rem'
                                        }}>
                                            <div style={{
                                                width: '8px',
                                                height: '8px',
                                                borderRadius: '50%',
                                                backgroundColor: stripeTestResult.success ? '#22c55e' : '#ef4444'
                                            }}></div>
                                            <div style={{ fontSize: '0.875rem', color: stripeTestResult.success ? '#166534' : '#991b1b' }}>
                                                <strong>{stripeTestResult.success ? 'Success: ' : 'Error: '}</strong>
                                                {stripeTestResult.message}
                                            </div>
                                        </div>
                                    )}

                                    <div style={{ display: 'flex', gap: '1rem' }}>
                                        <Button
                                            variant="orange"
                                            onClick={handleTestStripe}
                                            disabled={testingStripe}
                                        >
                                            {testingStripe ? 'Testing Backend...' : 'Ping Stripe Edge Function'}
                                        </Button>
                                    </div>
                                </div>
                            </div >
                        </div >
                    </div >
                )
            }

            {/* Smart AI Detector Tab */}
            {
                activeTab === 'detector' && (
                    <div style={{ marginTop: '2rem' }}>
                        <AdminSmartDetector />
                    </div>
                )
            }

            {
                activeTab === 'selfie-lab' && (
                    <div style={{ marginTop: '2rem' }}>
                        <AdminSelfieSearch />
                    </div>
                )
            }

            {/* Buyers Directory Tab */}
            {
                activeTab === 'buyers' && (
                    <div style={{ marginTop: '2rem' }}>
                        <AdminBuyersDirectory />
                    </div>
                )
            }

            {/* Toast Notification */}
            {
                showToast && (
                    <div className="toast-notification">
                        <div className="toast-content">
                            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
                                <circle cx="10" cy="10" r="10" fill="#10b981" />
                                <path d="M6 10L9 13L14 7" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                            <span>{toastMessage}</span>
                        </div>
                    </div>
                )
            }

            <style>{`
                .admin-container {
                    padding: 3rem 2rem;
                    max-width: 1400px;
                    margin: 0 auto;
                    font-family: 'Inter', sans-serif;
                    box-sizing: border-box;
                    width: 100%;
                    overflow-x: hidden;
                }

                .admin-container *, .admin-container *:before, .admin-container *:after {
                    box-sizing: inherit;
                }

                .admin-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 2rem;
                }

                .admin-tabs {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 0.25rem;
                    margin-bottom: 2rem;
                    border-bottom: 2px solid #f1f5f9;
                    padding-bottom: 0;
                    overflow: visible;
                }

                .admin-tab {
                    padding: 0.7rem 1rem;
                    background: none;
                    border: none;
                    font-family: 'Montserrat', sans-serif;
                    font-size: 0.78rem;
                    font-weight: 700;
                    text-transform: uppercase;
                    letter-spacing: 0.03em;
                    white-space: nowrap;
                    color: #64748b;
                    cursor: pointer;
                    border-bottom: 2px solid transparent;
                    margin-bottom: -2px;
                    transition: all 0.2s;
                }

                .admin-tab:hover {
                    color: var(--primary-blue);
                }

                .admin-tab.active {
                    color: var(--primary-blue);
                    border-bottom-color: var(--primary-blue);
                }

                .integration-card {
                    background: white;
                    border: 1px solid #e2e8f0;
                    border-radius: 20px;
                    overflow: hidden;
                    transition: all 0.3s ease;
                }

                .integration-card:hover {
                    box-shadow: 0 10px 25px -5px rgba(0,0,0,0.05);
                    border-color: #cbd5e1;
                }

                .integration-header {
                    padding: 1.5rem 2rem;
                    border-bottom: 1px solid #f1f5f9;
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                }

                .integration-status {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                }

                .status-dot {
                    width: 10px;
                    height: 10px;
                    border-radius: 50%;
                }

                .status-dot.connected {
                    background: #10b981;
                    box-shadow: 0 0 8px rgba(16, 185, 129, 0.5);
                }

                .status-dot.disconnected {
                    background: #94a3b8;
                }

                .integration-body {
                    padding: 2rem;
                }

                .admin-title {
                    font-size: 2.5rem;
                    font-weight: 800;
                    color: #0f172a;
                    margin: 0;
                    letter-spacing: -0.02em;
                }

                .admin-subtitle {
                    color: #64748b;
                    margin: 0.5rem 0 0;
                    font-size: 1.1rem;
                }

                .filter-group {
                    display: flex;
                    align-items: center;
                    gap: 0.75rem;
                    background: white;
                    padding: 0.5rem 1rem;
                    border-radius: 12px;
                    border: 1px solid #e2e8f0;
                    color: #64748b;
                }

                .date-select {
                    border: none;
                    background: none;
                    font-weight: 600;
                    color: #0f172a;
                    cursor: pointer;
                    outline: none;
                }

                .stats-grid {
                    display: grid;
                    grid-template-columns: repeat(4, 1fr);
                    gap: 1.5rem;
                    margin-bottom: 3rem;
                }

                .admin-actions {
                    display: flex;
                    gap: 1rem;
                }
                
                .photographers-table-header {
                    display: flex;
                    flex-direction: column;
                    align-items: flex-start;
                    gap: 1.25rem;
                    width: 100%;
                }

                @media (min-width: 1024px) {
                    .photographers-table-header {
                        flex-direction: row;
                        align-items: center;
                        justify-content: space-between;
                        width: auto;
                    }
                }

                .table-title-group {
                    display: flex;
                    flex-direction: column;
                    gap: 0.25rem;
                }

                .results-count {
                    font-size: 0.8125rem;
                    color: #94a3b8;
                    font-weight: 500;
                }

                .table-controls {
                    display: flex;
                    align-items: center;
                    gap: 1rem;
                    flex-wrap: wrap;
                }

                .search-box-admin {
                    display: flex;
                    align-items: center;
                    gap: 0.75rem;
                    background: #f8fafc;
                    padding: 0.5rem 1rem;
                    border-radius: 12px;
                    border: 1px solid #e2e8f0;
                    min-width: 280px;
                    transition: all 0.2s ease;
                }

                .search-box-admin:focus-within {
                    background: white;
                    border-color: var(--primary-blue);
                    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
                }

                .search-box-admin input {
                    border: none;
                    background: none;
                    font-size: 0.875rem;
                    color: #0f172a;
                    width: 100%;
                    outline: none;
                }

                .filter-select-group {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    background: #f8fafc;
                    padding: 0.5rem 0.75rem;
                    border-radius: 12px;
                    border: 1px solid #e2e8f0;
                    color: #64748b;
                }

                .filter-select-group select {
                    border: none;
                    background: none;
                    font-size: 0.875rem;
                    font-weight: 600;
                    color: #334155;
                    cursor: pointer;
                    outline: none;
                    padding-right: 0.5rem;
                }

                .empty-results {
                    text-align: center;
                    padding: 3rem !important;
                    color: #64748b;
                    font-style: italic;
                }

                .stat-card {
                    background: white;
                    padding: 1.5rem;
                    border-radius: 20px;
                    border: 1px solid #e2e8f0;
                    display: flex;
                    align-items: center;
                    gap: 1.25rem;
                    transition: all 0.3s ease;
                }

                .stat-card:hover {
                    transform: translateY(-5px);
                    box-shadow: 0 10px 25px -5px rgba(0,0,0,0.05);
                }

                .stat-icon {
                    width: 48px;
                    height: 48px;
                    border-radius: 14px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }

                .stat-icon.revenue { background: #eff6ff; color: var(--primary-blue); }
                .stat-icon.commission { background: #ecfdf5; color: #10b981; }
                .stat-icon.members { background: #fef2f2; color: #ef4444; }
                .stat-icon.active-albs { background: #f5f3ff; color: #8b5cf6; }

                .stat-label {
                    display: block;
                    font-size: 0.875rem;
                    color: #64748b;
                    margin-bottom: 0.25rem;
                    font-weight: 500;
                }

                .stat-value {
                    margin: 0;
                    font-size: 1.5rem;
                    font-weight: 700;
                    color: #0f172a;
                }

                .analytics-section {
                    margin-bottom: 3rem;
                }

                .chart-card {
                    background: white;
                    padding: 2rem;
                    border-radius: 24px;
                    border: 1px solid #e2e8f0;
                }

                .chart-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 2rem;
                }

                .chart-title {
                    font-size: 1.25rem;
                    font-weight: 700;
                    color: #0f172a;
                    margin: 0;
                }

                .chart-legend {
                    display: flex;
                    gap: 1.5rem;
                }

                .legend-item {
                    font-size: 0.875rem;
                    font-weight: 600;
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                }

                .legend-item.sales::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--primary-blue); }
                .legend-item.fees::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #10b981; }

                .table-section {
                    background: white;
                    border-radius: 24px;
                    border: 1px solid #e2e8f0;
                    overflow: hidden;
                }

                .table-header {
                    padding: 1.5rem 2rem;
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    border-bottom: 1px solid #f1f5f9;
                    width: 100%;
                    box-sizing: border-box;
                }

                .table-title {
                    font-size: 1.125rem;
                    font-weight: 700;
                    margin: 0;
                }

                .refresh-btn {
                    padding: 0.5rem 1.25rem !important;
                    font-size: 0.875rem !important;
                }

                .table-wrapper {
                    overflow-x: auto;
                    -webkit-overflow-scrolling: touch;
                }

                .admin-table {
                    width: 100%;
                    border-collapse: collapse;
                }

                .admin-table th {
                    text-align: left;
                    padding: 1.25rem 2rem;
                    background: #f8fafc;
                    font-size: 0.75rem;
                    font-weight: 600;
                    color: #64748b;
                    text-transform: uppercase;
                    letter-spacing: 0.05em;
                }

                .admin-table td {
                    padding: 1.5rem 2rem;
                    border-bottom: 1px solid #f1f5f9;
                    font-size: 0.9375rem;
                    color: #334155;
                }

                .user-info {
                    display: flex;
                    align-items: center;
                    gap: 1rem;
                }

                .user-avatar {
                    width: 40px;
                    height: 40px;
                    background: #e2e8f0;
                    border-radius: 12px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-weight: 700;
                    color: #64748b;
                }

                .user-details {
                    display: flex;
                    flex-direction: column;
                }

                .user-name {
                    font-weight: 600;
                    color: #0f172a;
                }

                .user-email {
                    font-size: 0.8125rem;
                    color: #64748b;
                }

                .status-chip {
                    padding: 0.375rem 0.75rem;
                    border-radius: 8px;
                    font-size: 0.75rem;
                    font-weight: 700;
                    text-transform: uppercase;
                }

                .status-chip.linked { background: #ecfdf5; color: #10b981; }
                .status-chip.pending { background: #fff7ed; color: #f97316; }

                .net-earning {
                    font-weight: 700;
                    color: var(--primary-blue);
                }

                .view-btn {
                    background: none;
                    border: none;
                    color: var(--primary-blue);
                    font-weight: 600;
                    cursor: pointer;
                    padding: 0.5rem;
                    border-radius: 8px;
                }

                .view-btn:hover { background: #eff6ff; }

                .active-row { background: #f8fafc; }

                .detail-row { background: #fafafa; }

                .inspected-details {
                    padding: 2rem;
                    background: white;
                    margin: 0 2rem 2rem;
                    border-radius: 16px;
                    border: 1px solid #e2e8f0;
                }

                .detail-grid {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 3rem;
                }

                .detail-col h4 {
                    margin: 0 0 1rem;
                    font-size: 0.875rem;
                    color: #64748b;
                    text-transform: uppercase;
                }

                .mini-item {
                    display: flex;
                    justify-content: space-between;
                    padding: 0.75rem 0;
                    border-bottom: 1px dashed #e2e8f0;
                    font-size: 0.875rem;
                }

                .mini-tag {
                    font-size: 0.75rem;
                    background: #f1f5f9;
                    padding: 2px 8px;
                    border-radius: 6px;
                }

                .stat-pill {
                    background: #f8fafc;
                    padding: 0.75rem 1rem;
                    border-radius: 10px;
                    margin-bottom: 0.5rem;
                    font-size: 0.875rem;
                    font-weight: 500;
                }

                @media (max-width: 1024px) {
                    .stats-grid { grid-template-columns: repeat(2, 1fr); }
                    .detail-grid { grid-template-columns: 1fr; gap: 1.5rem; }
                    .form-row-admin { grid-template-columns: 1fr; }
                }

                @media (max-width: 768px) {
                    .admin-container { 
                        padding: 1.5rem 1rem; 
                        overflow-x: hidden;
                    }
                    .admin-header { 
                        flex-direction: column; 
                        align-items: stretch; 
                        gap: 1.5rem; 
                        text-align: center;
                        width: 100%;
                    }
                    .admin-title { font-size: 1.5rem; letter-spacing: -0.01em; }
                    .admin-subtitle { font-size: 0.9rem; }
                    .admin-actions { justify-content: center; width: 100%; }
                    
                    .stats-grid { gap: 1rem; margin-bottom: 2rem; width: 100%; }
                    .stat-card { padding: 1.25rem; gap: 1rem; }
                    .stat-value { font-size: 1.25rem; }
                    
                    .table-header { padding: 1.25rem 1rem; flex-direction: column; align-items: stretch; gap: 1.25rem; }
                    .table-title { font-size: 1rem; text-align: center; }
                    .results-count { text-align: center; }
                    
                    .table-controls { width: 100%; flex-direction: column; align-items: stretch; }
                    .search-box-admin { min-width: 0; width: 100%; }
                    .filter-select-group { width: 100%; justify-content: space-between; }
                    .filter-select-group select { flex: 1; min-width: 0; }
                    
                    .chart-card { padding: 1rem; margin-bottom: 2rem; }
                    .chart-header { flex-direction: column; align-items: center; text-align: center; gap: 1rem; }
                    .chart-title { font-size: 1.1rem; }
                    .chart-legend { justify-content: center; }
                    
                    .admin-table { min-width: 800px; }
                    .admin-table th, .admin-table td { padding: 0.75rem 1rem; font-size: 0.85rem; }
                    
                    .inspected-details { margin: 0 0.5rem 1rem; padding: 1rem; }
                    .detail-grid { gap: 1rem; }
                    
                    .popups-grid { padding: 1rem; grid-template-columns: 1fr; width: 100%; }
                    .p-action-btn { padding: 0.75rem; font-size: 0.75rem; }
                }

                @media (max-width: 480px) {
                    .stats-grid { grid-template-columns: 1fr; }
                    .admin-title { font-size: 1.5rem; }
                    .modal-body-admin { padding: 1.25rem; }
                    .popup-modal-admin { border-radius: 16px; }
                    .modal-header-admin { padding: 1.25rem 1.5rem; }
                    .modal-footer-admin { padding: 1.25rem 1.5rem; flex-direction: column; }
                    .modal-footer-admin button { width: 100%; }
                }

                .admin-loading {
                    display: flex;
                    justify-content: center;
                    align-items: center;
                    height: 100vh;
                    font-size: 1.25rem;
                    font-weight: 600;
                    color: var(--primary-blue);
                }

                /* Blog Card Special Hover and Video Indicator */
                .popup-admin-card.blog {
                    border-left: 4px solid #cbd5e1;
                }
                
                .popup-admin-card.blog.published {
                    border-left-color: var(--primary-blue);
                }

                .p-status-dot.video {
                    background: #f43f5e;
                }

                /* Site Popups Specific Styles */
                .popups-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
                    gap: 1.5rem;
                    padding: 2rem;
                    background: #f8fafc;
                }

                .empty-popups {
                    grid-column: 1 / -1;
                    text-align: center;
                    padding: 3rem;
                    color: #64748b;
                    font-style: italic;
                    background: white;
                    border-radius: 12px;
                    border: 1px dashed #cbd5e1;
                }

                .popup-admin-card {
                    background: white;
                    border-radius: 16px;
                    border: 1px solid #e2e8f0;
                    padding: 1.5rem;
                    display: flex;
                    flex-direction: column;
                    gap: 1rem;
                    box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);
                    transition: transform 0.2s, box-shadow 0.2s;
                }

                .popup-admin-card:hover {
                    transform: translateY(-2px);
                    box-shadow: 0 10px 15px -3px rgba(0,0,0,0.1);
                }

                .p-card-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                }

                .p-type-badge {
                    font-size: 0.7rem;
                    font-weight: 700;
                    text-transform: uppercase;
                    padding: 0.25rem 0.75rem;
                    border-radius: 20px;
                    letter-spacing: 0.05em;
                }

                .p-type-badge.announcement { background: #eff6ff; color: var(--primary-blue); }
                .p-type-badge.album_welcome { background: #fdf2f8; color: #db2777; }
                .p-type-badge.discount { background: #f0fdf4; color: #16a34a; }

                .p-status-toggle {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    font-size: 0.75rem;
                    font-weight: 600;
                    color: #64748b;
                }

                .p-status-dot {
                    width: 8px;
                    height: 8px;
                    border-radius: 50%;
                }

                .p-status-dot.on { background: #10b981; box-shadow: 0 0 8px rgba(16, 185, 129, 0.5); }
                .p-status-dot.off { background: #94a3b8; }

                .p-card-body h4 {
                    margin: 0 0 0.5rem;
                    font-size: 1.125rem;
                    color: #0f172a;
                    font-weight: 700;
                }

                .p-card-body p {
                    margin: 0;
                    font-size: 0.875rem;
                    color: #64748b;
                    line-height: 1.5;
                }

                .p-card-footer {
                    margin-top: auto;
                    display: flex;
                    gap: 0.75rem;
                    padding-top: 1rem;
                    border-top: 1px solid #f1f5f9;
                }

                .p-action-btn {
                    flex: 1;
                    padding: 0.5rem;
                    border-radius: 8px;
                    font-size: 0.8125rem;
                    font-weight: 600;
                    cursor: pointer;
                    transition: all 0.2s;
                }

                .p-action-btn.edit {
                    background: #f1f5f9;
                    color: #475569;
                    border: 1px solid #e2e8f0;
                }

                .p-action-btn.edit:hover { background: #e2e8f0; }

                .p-action-btn.delete {
                    background: #fef2f2;
                    color: #dc2626;
                    border: 1px solid #fee2e2;
                }

                .p-action-btn.delete:hover { background: #fee2e2; }

                /* Admin Modal Styles */
                .popup-overlay-admin {
                    position: fixed;
                    inset: 0;
                    background: rgba(15, 23, 42, 0.4);
                    backdrop-filter: blur(4px);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    z-index: 1000;
                    padding: 1.5rem;
                }

                .popup-modal-admin {
                    background: white;
                    width: 100%;
                    max-width: 600px;
                    border-radius: 24px;
                    box-shadow: 0 25px 50px -12px rgba(0,0,0,0.25);
                    overflow: hidden;
                    animation: modalIn 0.3s ease-out;
                }

                @keyframes modalIn {
                    from { transform: scale(0.95); opacity: 0; }
                    to { transform: scale(1); opacity: 1; }
                }

                .modal-header-admin {
                    padding: 1.5rem 2rem;
                    border-bottom: 1px solid #f1f5f9;
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                }

                .modal-header-admin h3 {
                    margin: 0;
                    font-size: 1.25rem;
                    font-weight: 700;
                    color: #0f172a;
                }

                .close-modal-admin {
                    background: none;
                    border: none;
                    font-size: 1.5rem;
                    color: #94a3b8;
                    cursor: pointer;
                }

                .modal-body-admin {
                    padding: 2rem;
                    max-height: 70vh;
                    overflow-y: auto;
                    display: flex;
                    flex-direction: column;
                    gap: 1.5rem;
                }

                .form-group-admin {
                    display: flex;
                    flex-direction: column;
                    gap: 0.5rem;
                }

                .form-group-admin.checkbox {
                    flex-direction: row;
                    align-items: center;
                    padding: 1rem;
                    background: #f8fafc;
                    border-radius: 12px;
                }

                .form-group-admin.checkbox label {
                    display: flex;
                    align-items: center;
                    gap: 0.75rem;
                    cursor: pointer;
                    font-weight: 600;
                    font-size: 0.9375rem;
                    color: #334155;
                }

                .form-row-admin {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 1.25rem;
                }

                .form-group-admin label {
                    font-size: 0.75rem;
                    font-weight: 700;
                    color: #64748b;
                    text-transform: uppercase;
                    letter-spacing: 0.05em;
                }

                .form-group-admin input,
                .form-group-admin select,
                .form-group-admin textarea {
                    padding: 0.75rem 1rem;
                    border: 1px solid #e2e8f0;
                    border-radius: 10px;
                    font-size: 0.9375rem;
                    color: #0f172a;
                    transition: border-color 0.2s;
                }

                .form-group-admin input:focus,
                .form-group-admin select:focus,
                .form-group-admin textarea:focus {
                    outline: none;
                    border-color: var(--primary-blue);
                    box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.1);
                }

                .form-group-admin textarea {
                    min-height: 100px;
                    resize: vertical;
                }

                .modal-footer-admin {
                    padding: 1.5rem 2rem;
                    background: #f8fafc;
                    border-top: 1px solid #f1f5f9;
                    display: flex;
                    justify-content: flex-end;
                    gap: 1rem;
                }

                /* Toast Notification */
                .toast-notification {
                    position: fixed;
                    top: 2rem;
                    right: 2rem;
                    z-index: 9999;
                    animation: slideIn 0.3s ease-out;
                }

                .toast-content {
                    background: white;
                    padding: 1rem 1.5rem;
                    border-radius: 12px;
                    box-shadow: 0 10px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04);
                    display: flex;
                    align-items: center;
                    gap: 0.75rem;
                    border: 1px solid #e2e8f0;
                    font-size: 0.9375rem;
                    font-weight: 500;
                    color: #0f172a;
                }

                @keyframes slideIn {
                    from {
                        transform: translateX(400px);
                        opacity: 0;
                    }
                    to {
                        transform: translateX(0);
                        opacity: 1;
                    }
                }
            `}</style>

        </div >
    );
};

export default AdminDashboard;
