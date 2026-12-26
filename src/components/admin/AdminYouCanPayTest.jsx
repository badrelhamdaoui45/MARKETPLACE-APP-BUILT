import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import Button from '../ui/Button';
import { CreditCard, ShieldCheck, ExternalLink, CheckCircle, AlertTriangle, Loader2, RefreshCw } from 'lucide-react';

const AdminYouCanPayTest = () => {
    const [config, setConfig] = useState(null);
    const [checking, setChecking] = useState(false);
    const [amount, setAmount] = useState('10');
    const [currency, setCurrency] = useState('MAD');
    const [sandbox, setSandbox] = useState(true);
    const [creating, setCreating] = useState(false);
    const [testResult, setTestResult] = useState(null);
    const [returnStatus, setReturnStatus] = useState(null);

    useEffect(() => {
        // Read return status when redirected back from YouCan Pay
        const params = new URLSearchParams(window.location.search);
        const status = params.get('youcan_test');
        if (status) {
            setReturnStatus({
                status,
                orderId: params.get('order_id') || '',
                amount: params.get('amount') || '',
                currency: params.get('currency') || '',
            });
            // Clean URL query params
            window.history.replaceState({}, document.title, window.location.pathname);
        }
        checkConfig();
    }, []);

    const invokeWithAuth = async (body) => {
        const { data: { session } } = await supabase.auth.getSession();
        const headers = session?.access_token
            ? { Authorization: `Bearer ${session.access_token}` }
            : {};
        return await supabase.functions.invoke('youcan-pay-service', { body, headers });
    };

    const checkConfig = async () => {
        setChecking(true);
        try {
            const { data, error } = await invokeWithAuth({ action: 'check-config' });
            if (error) throw error;
            setConfig(data);
            if (data?.keyMode === 'live') setSandbox(false);
            if (data?.keyMode === 'sandbox') setSandbox(true);
        } catch (err) {
            setConfig({ configured: false, error: err.message });
        } finally {
            setChecking(false);
        }
    };

    const handleTestBuy = async (e) => {
        e.preventDefault();
        setCreating(true);
        setTestResult(null);
        try {
            const numericAmount = parseFloat(amount);
            if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
                throw new Error('Please enter a valid price greater than 0.');
            }

            const { data, error } = await invokeWithAuth({
                action: 'create-test-payment',
                payload: {
                    amount: numericAmount,
                    currency,
                    sandbox,
                    origin: window.location.origin,
                },
            });

            if (error) {
                let message = error.message;
                if (error?.context?.json) {
                    try {
                        const errBody = await error.context.json();
                        message = errBody.error || message;
                    } catch {
                        // ignore parse error
                    }
                }
                throw new Error(message);
            }

            if (data?.error) throw new Error(data.error);

            setTestResult({ success: true, ...data });
        } catch (err) {
            setTestResult({ success: false, error: err.message });
        } finally {
            setCreating(false);
        }
    };

    return (
        <div className="integration-card" style={{ marginBottom: '1.5rem' }}>
            <div className="integration-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <div style={{
                        width: '40px',
                        height: '40px',
                        background: '#ecfdf5',
                        borderRadius: '10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#059669',
                        border: '1px solid #a7f3d0',
                    }}>
                        <CreditCard size={20} />
                    </div>
                    <div>
                        <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '700', color: '#0f172a' }}>
                            YouCan Pay — Admin Test Lab
                        </h3>
                        <p style={{ margin: 0, fontSize: '0.875rem', color: '#64748b' }}>
                            Test YouCan Pay checkout right here in the Admin Console (not visible to runners or photographers)
                        </p>
                    </div>
                </div>
                <div className="integration-status">
                    <div className={`status-dot ${config?.configured ? 'connected' : 'disconnected'}`}></div>
                    <span style={{ fontSize: '0.875rem', fontWeight: '600', color: config?.configured ? '#10b981' : '#64748b' }}>
                        {checking
                            ? 'Checking...'
                            : config?.configured
                                ? `Configured (${config.keyMode || 'key set'})`
                                : 'Not Configured'}
                    </span>
                </div>
            </div>

            <div className="integration-body">
                {returnStatus && (
                    <div style={{
                        marginBottom: '1.25rem',
                        padding: '0.9rem 1rem',
                        borderRadius: '8px',
                        backgroundColor: returnStatus.status === 'success' ? '#f0fdf4' : '#fef2f2',
                        border: `1px solid ${returnStatus.status === 'success' ? '#bbf7d0' : '#fecaca'}`,
                        color: returnStatus.status === 'success' ? '#166534' : '#991b1b',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.6rem',
                        fontSize: '0.875rem',
                        fontWeight: 600,
                    }}>
                        {returnStatus.status === 'success' ? <CheckCircle size={18} /> : <AlertTriangle size={18} />}
                        <span>
                            {returnStatus.status === 'success'
                                ? `Test payment succeeded! Order ${returnStatus.orderId} (${returnStatus.amount} ${returnStatus.currency}).`
                                : `Test payment failed or cancelled. Order ${returnStatus.orderId}.`}
                        </span>
                    </div>
                )}

                <div className="form-group-admin" style={{ marginBottom: '1.25rem' }}>
                    <label>Setup Required (Once)</label>
                    <div className="input-info-box">
                        <ShieldCheck size={18} />
                        <span>Keys are stored securely in Supabase Edge Function Secrets</span>
                    </div>
                    <p className="helper-text">
                        Set your private key and deploy the function:
                        <code style={{ display: 'block', marginTop: '0.4rem' }}>
                            npx supabase secrets set YOUCAN_PRIVATE_KEY=pri_sandbox_your_key
                        </code>
                        <code style={{ display: 'block', marginTop: '0.25rem' }}>
                            npx supabase functions deploy youcan-pay-service --no-verify-jwt --yes
                        </code>
                    </p>
                </div>

                <form
                    onSubmit={handleTestBuy}
                    style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                        gap: '1rem',
                        alignItems: 'end',
                        marginBottom: '1rem',
                        padding: '1rem',
                        background: '#f8fafc',
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                    }}
                >
                    <div className="form-group-admin" style={{ margin: 0 }}>
                        <label>Test Price</label>
                        <input
                            type="number"
                            min="1"
                            step="0.01"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            required
                            style={{
                                width: '100%',
                                padding: '0.6rem 0.75rem',
                                borderRadius: '8px',
                                border: '1px solid #cbd5e1',
                                background: '#fff',
                                fontSize: '0.95rem',
                                fontWeight: 600,
                            }}
                        />
                    </div>

                    <div className="form-group-admin" style={{ margin: 0 }}>
                        <label>Currency</label>
                        <select
                            value={currency}
                            onChange={(e) => setCurrency(e.target.value)}
                            style={{
                                width: '100%',
                                padding: '0.6rem 0.75rem',
                                borderRadius: '8px',
                                border: '1px solid #cbd5e1',
                                background: '#fff',
                                fontSize: '0.95rem',
                                fontWeight: 600,
                            }}
                        >
                            <option value="MAD">MAD</option>
                            <option value="USD">USD</option>
                            <option value="EUR">EUR</option>
                        </select>
                    </div>

                    <div className="form-group-admin" style={{ margin: 0 }}>
                        <label>Environment</label>
                        <select
                            value={sandbox ? 'sandbox' : 'live'}
                            onChange={(e) => setSandbox(e.target.value === 'sandbox')}
                            style={{
                                width: '100%',
                                padding: '0.6rem 0.75rem',
                                borderRadius: '8px',
                                border: '1px solid #cbd5e1',
                                background: '#fff',
                                fontSize: '0.95rem',
                                fontWeight: 600,
                            }}
                        >
                            <option value="sandbox">Sandbox (Test)</option>
                            <option value="live">Live (Real Money)</option>
                        </select>
                    </div>

                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <Button
                            type="submit"
                            disabled={creating}
                            style={{
                                flex: 1,
                                background: '#F5A623',
                                borderColor: '#F5A623',
                                color: '#fff',
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '0.4rem',
                            }}
                        >
                            {creating ? <Loader2 size={16} className="spin" /> : <CreditCard size={16} />}
                            {creating ? 'Creating...' : 'Test Buy'}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={checkConfig}
                            disabled={checking}
                            title="Re-check secret status"
                            style={{ padding: '0.6rem 0.75rem' }}
                        >
                            <RefreshCw size={16} />
                        </Button>
                    </div>
                </form>

                {testResult && (
                    <div style={{
                        padding: '1rem',
                        borderRadius: '8px',
                        backgroundColor: testResult.success ? '#f0fdf4' : '#fef2f2',
                        border: `1px solid ${testResult.success ? '#bbf7d0' : '#fecaca'}`,
                        fontSize: '0.875rem',
                        color: testResult.success ? '#166534' : '#991b1b',
                    }}>
                        {testResult.success ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700 }}>
                                    <CheckCircle size={18} />
                                    YouCan Pay checkout ready — {testResult.amount} {testResult.currency} ({testResult.mode})
                                </div>
                                <div style={{ fontSize: '0.8rem', wordBreak: 'break-all' }}>
                                    <strong>Order ID:</strong> {testResult.orderId}
                                </div>
                                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                                    <a
                                        href={testResult.paymentUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '0.4rem',
                                            background: '#059669',
                                            color: '#fff',
                                            padding: '0.55rem 1rem',
                                            borderRadius: '6px',
                                            fontWeight: 700,
                                            textDecoration: 'none',
                                        }}
                                    >
                                        Open YouCan Pay Checkout <ExternalLink size={14} />
                                    </a>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => { window.location.href = testResult.paymentUrl; }}
                                    >
                                        Continue Here
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
                                <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '1px' }} />
                                <div>
                                    <strong>Error:</strong> {testResult.error}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default AdminYouCanPayTest;
