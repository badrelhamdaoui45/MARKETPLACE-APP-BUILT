
import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import { countries } from '../utils/countries';
import { stripeCountries } from '../utils/stripeCountries';
import SearchablePhonePrefixSelect from '../components/SearchablePhonePrefixSelect';
import '../components/ui/ui.css';
import './AuthSplit.css';

const Register = () => {
    const [authMethod, setAuthMethod] = useState('email'); // 'email' or 'phone'
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [phone, setPhone] = useState('');
    const [countryCode, setCountryCode] = useState('+1');
    const [phoneCountry, setPhoneCountry] = useState('US');
    const [fullName, setFullName] = useState('');
    const [role, setRole] = useState('athlete');
    const [country, setCountry] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const { signUp, signInWithGoogle, signUpWithPhone } = useAuth();
    const navigate = useNavigate();

    const handleRegister = async (e) => {
        e.preventDefault();
        setError('');

        if (role === 'creator' && !country) {
            setError('Please select your country.');
            return;
        }

        setLoading(true);

        if (authMethod === 'phone') {
            const fullPhoneNumber = countryCode + phone.replace(/^0+/, '');
            const { error: phoneError } = await signUpWithPhone(fullPhoneNumber, password, fullName, role, {
                country: role === 'creator' ? country : null
            });
            
            if (phoneError) {
                setError(phoneError.message);
                setLoading(false);
            } else {
                const params = new URLSearchParams(window.location.search);
                const redirect = params.get('redirect');
                const action = params.get('action');

                if (redirect) {
                    const target = action ? `${redirect}?action=${action}` : redirect;
                    navigate(target);
                } else {
                    if (role === 'creator') {
                        navigate('/photographer/dashboard');
                    } else {
                        navigate('/albums');
                    }
                }
            }
            return;
        }

        const { error } = await signUp(email, password, fullName, role, { country });
        if (error) {
            setError(error.message);
            setLoading(false);
        } else {
            const params = new URLSearchParams(window.location.search);
            const redirect = params.get('redirect');
            const action = params.get('action');

            if (redirect) {
                const target = action ? `${redirect}?action=${action}` : redirect;
                navigate(target);
            } else {
                if (role === 'creator') {
                    navigate('/photographer/dashboard');
                } else {
                    navigate('/albums');
                }
            }
        }
    };

    return (
        <div className="auth-split-wrapper">
            {/* Left Visual Brand Panel */}
            <div className="auth-visual-panel">
                <img
                    src="/hero_trail_running.png"
                    alt="Sports event photography"
                    className="auth-visual-bg"
                />
                <div className="auth-visual-overlay" />
                <div className="auth-visual-content">
                    <span className="auth-visual-eyebrow">
                        {role === 'creator' ? 'FOR PHOTOGRAPHERS & CLUBS' : 'SPORTS EVENT PHOTOS'}
                    </span>
                    <h1 className="auth-visual-title">
                        {role === 'creator'
                            ? 'Turn every race into revenue.'
                            : 'Your race photos, found in seconds.'}
                    </h1>
                    <p className="auth-visual-subtitle">
                        {role === 'creator'
                            ? 'Upload watermarked galleries, organize with AI bib & face search, and sell high-res downloads directly.'
                            : 'Search by bib number or selfie, unlock watermark-free HD memories, and download anytime.'}
                    </p>
                    <div className="auth-feature-list">
                        <div className="auth-feature-item">
                            <span className="auth-feature-dot">&#10003;</span>
                            <span>{role === 'creator' ? 'Auto Bib & Selfie Face Search' : 'Instant Bib & Selfie Search'}</span>
                        </div>
                        <div className="auth-feature-item">
                            <span className="auth-feature-dot">&#10003;</span>
                            <span>{role === 'creator' ? 'Stripe & Direct Bank Payouts' : 'Watermark-Free HD Downloads'}</span>
                        </div>
                        <div className="auth-feature-item">
                            <span className="auth-feature-dot">&#10003;</span>
                            <span>{role === 'creator' ? 'Custom Watermarks & Pricing' : 'Keep All Orders in One Place'}</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Right Form Panel */}
            <div className="auth-form-panel">
                <div className="auth-form-inner">
                    <div className="auth-heading-block">
                        <h2 className="auth-heading">Create Account</h2>
                        <p className="auth-subheading">
                            Already have an account? <Link to={`/login${window.location.search}`}>Log In</Link>
                        </p>
                    </div>

                    {error && <div className="auth-error-alert">{error}</div>}

                    <form onSubmit={handleRegister}>
                        {/* Role Switcher Cards */}
                        <div className="auth-role-grid">
                            <button
                                type="button"
                                className={`auth-role-card ${role === 'athlete' ? 'active' : ''}`}
                                onClick={() => setRole('athlete')}
                            >
                                <div className="auth-role-icon">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <circle cx="11" cy="11" r="8"></circle>
                                        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                                    </svg>
                                </div>
                                <div className="auth-role-meta">
                                    <span className="auth-role-name">Athlete</span>
                                    <span className="auth-role-desc">Find my photos</span>
                                </div>
                            </button>
                            <button
                                type="button"
                                className={`auth-role-card ${role === 'creator' ? 'active' : ''}`}
                                onClick={() => setRole('creator')}
                            >
                                <div className="auth-role-icon">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
                                        <circle cx="12" cy="13" r="4"></circle>
                                    </svg>
                                </div>
                                <div className="auth-role-meta">
                                    <span className="auth-role-name">Creator</span>
                                    <span className="auth-role-desc">Sell my photos</span>
                                </div>
                            </button>
                        </div>

                        <button
                            type="button"
                            className="auth-google-btn"
                            onClick={() => {
                                localStorage.setItem('oauth_pending_role', role);
                                if (role === 'creator' && country) {
                                    localStorage.setItem('oauth_pending_country', country);
                                }
                                signInWithGoogle();
                            }}
                        >
                            <svg className="auth-google-icon" viewBox="0 0 24 24">
                                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                            </svg>
                            Sign up with Google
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

                        <Input
                            label="Full Name"
                            type="text"
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder="John Doe"
                            required
                        />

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

                        {role === 'creator' && (
                            <Select
                                label="Country"
                                value={country}
                                onChange={(e) => setCountry(e.target.value)}
                                options={countries}
                                required
                            />
                        )}

                        <button type="submit" className="auth-submit-btn" disabled={loading}>
                            {loading ? 'Creating Account...' : 'Create Account'}
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
};

export default Register;
