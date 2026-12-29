import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import { stripeCountries } from '../utils/stripeCountries';
import SearchablePhonePrefixSelect from '../components/SearchablePhonePrefixSelect';
import { Check } from 'lucide-react';
import '../components/ui/ui.css';
import './AuthSplit.css';
import { supabase } from '../lib/supabase';

const Login = () => {
    const [authMethod, setAuthMethod] = useState('email'); // 'email' or 'phone'
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [phone, setPhone] = useState('');
    const [countryCode, setCountryCode] = useState('+1');
    const [phoneCountry, setPhoneCountry] = useState('US');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const { signIn, signInWithGoogle, signInWithPhonePassword } = useAuth();
    const navigate = useNavigate();

    const handleLogin = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);

        let loginData, loginError;

        if (authMethod === 'phone') {
            const fullPhoneNumber = countryCode + phone.replace(/^0+/, '');
            const { data, error } = await signInWithPhonePassword(fullPhoneNumber, password);
            loginData = data;
            loginError = error;
        } else {
            const { data, error } = await signIn(email, password);
            loginData = data;
            loginError = error;
        }

        if (loginError) {
            setError(loginError.message);
            setLoading(false);
        } else if (loginData?.user) {
            const params = new URLSearchParams(window.location.search);
            const redirect = params.get('redirect');
            const action = params.get('action');

            if (redirect) {
                const target = action ? `${redirect}?action=${action}` : redirect;
                navigate(target);
            } else {
                // Fetch user role for specific redirection
                try {
                    const { data: profile, error: profileError } = await supabase
                        .from('profiles')
                        .select('role')
                        .eq('id', loginData.user.id)
                        .single();

                    if (profileError) throw profileError;

                    if (profile.role === 'admin') {
                        navigate('/admin');
                    } else if (profile.role === 'creator' || profile.role === 'photographer') {
                        navigate('/photographer/dashboard');
                    } else {
                        navigate('/albums');
                    }
                } catch (err) {
                    console.error("Error fetching role for redirect:", err);
                    navigate('/'); // Fallback to home
                }
            }
        }
    };

    return (
        <div className="auth-split-wrapper">
            {/* Left Visual Brand Panel */}
            <div className="auth-visual-panel">
                <img
                    src="/hero_triathlon.png"
                    alt="Athletes racing"
                    className="auth-visual-bg"
                />
                <div className="auth-visual-overlay" />
                <div className="auth-visual-content">
                    <span className="auth-visual-eyebrow">WELCOME BACK</span>
                    <h1 className="auth-visual-title">
                        Every finish line deserves to be remembered.
                    </h1>
                    <p className="auth-visual-subtitle">
                        Sign in to access your purchased HD race photos or manage your event albums and sales.
                    </p>
                    <div className="auth-feature-list">
                        <div className="auth-feature-item">
                            <span className="auth-feature-dot"><Check size={13} strokeWidth={2.2} /></span>
                            <span>Fast Bib &amp; Selfie Photo Search</span>
                        </div>
                        <div className="auth-feature-item">
                            <span className="auth-feature-dot"><Check size={13} strokeWidth={2.2} /></span>
                            <span>Instant Watermark-Free Downloads</span>
                        </div>
                        <div className="auth-feature-item">
                            <span className="auth-feature-dot"><Check size={13} strokeWidth={2.2} /></span>
                            <span>Creator Dashboard &amp; Analytics</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Right Form Panel */}
            <div className="auth-form-panel">
                <div className="auth-form-inner">
                    <div className="auth-heading-block">
                        <h2 className="auth-heading">Log In</h2>
                        <p className="auth-subheading">
                            New to RunCaptures? <Link to={`/register${window.location.search}`}>Create Account</Link>
                        </p>
                    </div>

                    {error && <div className="auth-error-alert">{error}</div>}

                    <button
                        type="button"
                        className="auth-google-btn"
                        onClick={() => signInWithGoogle()}
                    >
                        <svg className="auth-google-icon" viewBox="0 0 24 24">
                            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                        </svg>
                        Continue with Google
                    </button>

                    <div className="auth-divider">or continue with</div>

                    <div className="auth-tabs">
                        <button
                            type="button"
                            className={`auth-tab-btn ${authMethod === 'email' ? 'active' : ''}`}
                            onClick={() => setAuthMethod('email')}
                        >
                            Email
                        </button>
                        <button
                            type="button"
                            className={`auth-tab-btn ${authMethod === 'phone' ? 'active' : ''}`}
                            onClick={() => setAuthMethod('phone')}
                        >
                            Phone
                        </button>
                    </div>

                    <form onSubmit={handleLogin}>
                        {authMethod === 'email' ? (
                            <>
                                <Input
                                    label="Email"
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="your@email.com"
                                    required
                                />
                                <Input
                                    label="Password"
                                    type="password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••"
                                    required
                                />
                            </>
                        ) : (
                            <>
                                <div className="input-group">
                                    <label className="input-label">Phone Number</label>
                                    <div className="auth-phone-row">
                                        <SearchablePhonePrefixSelect
                                            value={phoneCountry}
                                            onChange={(code) => {
                                                setPhoneCountry(code);
                                                const matched = stripeCountries.find(c => c.code === code);
                                                if (matched) {
                                                    setCountryCode(matched.prefix);
                                                }
                                            }}
                                            padding="0.65rem"
                                            fontSize="0.9rem"
                                            standalone={true}
                                        />
                                        <input
                                            className="input-field phone-field"
                                            type="tel"
                                            value={phone}
                                            onChange={(e) => setPhone(e.target.value)}
                                            placeholder="600 000 000"
                                            required
                                        />
                                    </div>
                                </div>
                                <Input
                                    label="Password"
                                    type="password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••"
                                    required
                                />
                            </>
                        )}
                        <button type="submit" className="auth-submit-btn" disabled={loading}>
                            {loading ? 'Signing In...' : 'Log In'}
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
};

export default Login;
