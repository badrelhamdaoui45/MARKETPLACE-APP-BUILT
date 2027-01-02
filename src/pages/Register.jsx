
import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useNavigate, Link } from 'react-router-dom';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import { countries } from '../utils/countries';
import { stripeCountries } from '../utils/stripeCountries';
import SearchablePhonePrefixSelect from '../components/SearchablePhonePrefixSelect';
import { getVisitorGeo } from '../utils/geo';
import { Medal, Camera, Check } from 'lucide-react';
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
    const { t } = useLanguage();
    const navigate = useNavigate();

    useEffect(() => {
        let active = true;
        getVisitorGeo().then((geo) => {
            if (!active || !geo?.country) return;
            const matched = stripeCountries.find(
                (c) => c.code.toUpperCase() === geo.country.toUpperCase()
            );
            if (matched) {
                setPhoneCountry(matched.code);
                if (matched.prefix) setCountryCode(matched.prefix);
                const countryOption = countries.find(
                    (name) => name.toLowerCase() === matched.name.toLowerCase()
                );
                if (countryOption) {
                    setCountry((prev) => prev || countryOption);
                }
            }
        });
        return () => { active = false; };
    }, []);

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
                        {role === 'creator' ? t('auth_hero_eyebrow_creator') : t('auth_hero_eyebrow_athlete')}
                    </span>
                    <h1 className="auth-visual-title">
                        {role === 'creator' ? t('auth_hero_title_creator') : t('auth_hero_title_athlete')}
                    </h1>
                    <p className="auth-visual-subtitle">
                        {role === 'creator' ? t('auth_hero_sub_creator') : t('auth_hero_sub_athlete')}
                    </p>
                    <div className="auth-feature-list">
                        <div className="auth-feature-item">
                            <span className="auth-feature-dot"><Check size={13} strokeWidth={2.2} /></span>
                            <span>{role === 'creator' ? t('auth_feat1_creator') : t('auth_feat1_athlete')}</span>
                        </div>
                        <div className="auth-feature-item">
                            <span className="auth-feature-dot"><Check size={13} strokeWidth={2.2} /></span>
                            <span>{role === 'creator' ? t('auth_feat2_creator') : t('auth_feat2_athlete')}</span>
                        </div>
                        <div className="auth-feature-item">
                            <span className="auth-feature-dot"><Check size={13} strokeWidth={2.2} /></span>
                            <span>{role === 'creator' ? t('auth_feat3_creator') : t('auth_feat3_athlete')}</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Right Form Panel */}
            <div className="auth-form-panel">
                <div className="auth-form-inner">
                    <div className="auth-heading-block">
                        <h2 className="auth-heading">{t('auth_create_account')}</h2>
                        <p className="auth-subheading">
                            {t('auth_have_account')} <Link to={`/login${window.location.search}`}>{t('auth_login_btn')}</Link>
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
                                    <Medal size={18} strokeWidth={1.6} />
                                </div>
                                <div className="auth-role-meta">
                                    <span className="auth-role-name">{t('auth_runner')}</span>
                                    <span className="auth-role-desc">{t('auth_athlete_desc')}</span>
                                </div>
                            </button>
                            <button
                                type="button"
                                className={`auth-role-card ${role === 'creator' ? 'active' : ''}`}
                                onClick={() => setRole('creator')}
                            >
                                <div className="auth-role-icon">
                                    <Camera size={18} strokeWidth={1.6} />
                                </div>
                                <div className="auth-role-meta">
                                    <span className="auth-role-name">{t('auth_photographer')}</span>
                                    <span className="auth-role-desc">{t('auth_creator_desc')}</span>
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
                                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                            </svg>
                            {t('auth_signup_google')}
                        </button>

                        <div className="auth-divider">{t('auth_or_continue')}</div>

                        <div className="auth-tabs">
                            <button
                                type="button"
                                className={`auth-tab-btn ${authMethod === 'email' ? 'active' : ''}`}
                                onClick={() => setAuthMethod('email')}
                            >
                                {t('auth_email_tab')}
                            </button>
                            <button
                                type="button"
                                className={`auth-tab-btn ${authMethod === 'phone' ? 'active' : ''}`}
                                onClick={() => setAuthMethod('phone')}
                            >
                                {t('auth_phone_tab')}
                            </button>
                        </div>

                        <Input
                            label={t('auth_full_name')}
                            type="text"
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder={t('auth_name_placeholder')}
                            required
                        />

                        {authMethod === 'email' ? (
                            <>
                                <Input
                                    label={t('auth_email_tab')}
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder={t('auth_email_placeholder')}
                                    required
                                />
                                <Input
                                    label={t('auth_password_label')}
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
                                    <label className="input-label">{t('auth_phone_label')}</label>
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
                                    label={t('auth_password_label')}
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
                                label={t('auth_country_label')}
                                value={country}
                                onChange={(e) => setCountry(e.target.value)}
                                options={countries}
                                required
                            />
                        )}

                        <button type="submit" className="auth-submit-btn" disabled={loading}>
                            {loading ? t('auth_creating_account') : t('auth_create_account')}
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
};

export default Register;
