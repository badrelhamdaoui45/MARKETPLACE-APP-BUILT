import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Button from '../components/ui/Button';
import { Search, Camera, ChevronLeft, ChevronRight, Image as ImageIcon, Zap, Shield, Globe, Smartphone, CreditCard, Layers, Users, Trophy, Flag, Briefcase, PlayCircle, ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../context/LanguageContext';

const Home = () => {
    const { t } = useLanguage();
    const [recentAlbums, setRecentAlbums] = useState([]);
    const [recentBlogs, setRecentBlogs] = useState([]);
    const [loading, setLoading] = useState(true);
    const navigate = useNavigate();

    const [currentSportIndex, setCurrentSportIndex] = useState(0);
    const [activeUserType, setActiveUserType] = useState('photographer');
    const [albumSearch, setAlbumSearch] = useState('');

    const handleAlbumSearchSubmit = (e) => {
        e.preventDefault();
        const query = albumSearch.trim();
        if (query) {
            navigate(`/albums?q=${encodeURIComponent(query)}`);
        } else {
            navigate('/albums');
        }
    };

    const userTypeData = {
        photographer: {
            title: t('home_for_photographers'),
            desc: t('home_for_photographers_desc'),
            features: ["Automated AI Indexing", "Instant Stripe Payouts", "Custom Watermarking", "Portfolio Page"],
            icon: <Camera size={120} strokeWidth={1} />,
            cta: t('home_start_selling')
        },
        agency: {
            title: t('home_for_agencies'),
            desc: t('home_for_agencies_desc'),
            features: ["Multi-Photographer Management", "Centralized Analytics", "Bulk Album Processing", "Team Permissions"],
            icon: <Briefcase size={120} strokeWidth={1} />,
            cta: t('home_scale_business')
        },
        organizer: {
            title: t('home_for_organizers'),
            desc: t('home_for_organizers_desc'),
            features: ["Zero Cost Setup", "Boost Event Visibility", "Seamless Photo Distribution", "Sponsor Branding Options"],
            icon: <Flag size={120} strokeWidth={1} />,
            cta: t('home_partner_with_us')
        },
        club: {
            title: t('home_for_clubs'),
            desc: t('home_for_clubs_desc'),
            features: ["Fundraising Opportunities", "Private Galleries", "Parent/Fan Engagement", "Season Archives"],
            icon: <Trophy size={120} strokeWidth={1} />,
            cta: t('home_create_club')
        }
    };

    const heroData = [
        { text: "your trail running", image: "/hero_trail_running.png" },
        { text: "your equestrian", image: "/hero_equestrian.png" },
        { text: "your rugby", image: "/hero_rugby.png" },
        { text: "your triathlon", image: "/hero_triathlon.png" },
        { text: "your football", image: "/hero_football.png" },
        { text: "your rally", image: "/hero_rally.png" }
    ];

    useEffect(() => {
        const interval = setInterval(() => {
            setCurrentSportIndex((prev) => (prev + 1) % heroData.length);
        }, 3500); // Slightly slower for better readability
        return () => clearInterval(interval);
    }, []);

    useEffect(() => {
        fetchRecentAlbums();
        fetchBlogPosts();
    }, []);

    const fetchBlogPosts = async () => {
        try {
            const { data, error } = await supabase
                .from('blog_posts')
                .select('*')
                .eq('is_published', true)
                .order('created_at', { ascending: false })
                .limit(3);

            if (error) throw error;
            setRecentBlogs(data || []);
        } catch (error) {
            console.error('Error fetching blog posts:', error);
        }
    };

    const fetchRecentAlbums = async () => {
        try {
            const { data, error } = await supabase
                .from('albums')
                .select(`
                    *,
                    profiles:photographer_id(full_name)
                `)
                .eq('is_published', true)
                .order('created_at', { ascending: false })
                .limit(8);

            if (error) throw error;
            setRecentAlbums(data || []);
        } catch (error) {
            console.error('Error fetching recent albums:', error);
        } finally {
            setLoading(false);
        }
    };

    const scrollCarousel = (direction) => {
        const carousel = document.getElementById('albums-carousel');
        if (carousel) {
            const scrollAmount = 320;
            carousel.scrollBy({
                left: direction === 'left' ? -scrollAmount : scrollAmount,
                behavior: 'smooth'
            });
        }
    };

    return (
        <div className="home-container">
            <div className="home-content">
                {/* Hero Section */}
                <div className="hero-section">
                    <div className="hero-text">
                        <h1 className="hero-headline">
                            {t('home_hero_headline')} <br />
                            <span className="animated-sport">
                                {heroData[currentSportIndex].text.toUpperCase()}
                            </span> <br />
                            {t('home_hero_photo')}
                        </h1>
                        <p className="hero-subtext">
                            {t('home_hero_subtext')}
                        </p>
                        <p className="hero-ai-hint">
                            <strong>{t('home_hero_ai')}</strong> {t('home_hero_ai_sub')}
                        </p>
                        <div className="hero-actions">
                            <Button variant="outline" className="hero-btn-contact" onClick={() => navigate('/contact')}>
                                {t('home_contact_us')}
                            </Button>
                            <Button className="hero-btn-try action-btn" onClick={() => navigate('/onboarding')}>
                                {t('home_try')}
                            </Button>
                        </div>
                    </div>
                    <div className="hero-image-container">
                        <div className="bg-box-orange"></div>
                        <div className="bg-box-blue"></div>
                        <div className="hero-images-stack">
                            {heroData.map((item, idx) => (
                                <img
                                    key={idx}
                                    src={item.image}
                                    alt={`Professional ${item.text} photography management`}
                                    className={`hero-main-img ${idx === currentSportIndex ? 'active' : ''}`}
                                />
                            ))}
                        </div>
                    </div>
                </div>

                {/* Album Search Banner Section */}
                <section className="home-album-search-banner">
                    <div className="home-search-bg">
                        <img src="/hero_trail_running.png" alt="" aria-hidden="true" />
                        <div className="home-search-overlay"></div>
                    </div>
                    <div className="home-search-inner">
                        <span className="home-search-eyebrow">SPORTS EVENT PHOTOS</span>
                        <h2 className="home-search-title">
                            Your race photos,<br />found in seconds.
                        </h2>
                        <p className="home-search-subtitle">
                            Search for your event, then find yourself with your bib number or a selfie.
                        </p>

                        <form className="home-search-form" onSubmit={handleAlbumSearchSubmit}>
                            <Search size={20} className="home-search-icon" />
                            <input
                                type="text"
                                value={albumSearch}
                                onChange={(e) => setAlbumSearch(e.target.value)}
                                placeholder="Event or photographer"
                                className="home-search-input"
                                aria-label="Search event or photographer"
                            />
                            <button type="submit" className="home-search-btn">
                                SEARCH
                            </button>
                        </form>

                        <Link to="/register" className="home-search-pro-link">
                            <span>Are you a photographer, an organiser or a club?</span>
                            <ArrowRight size={16} />
                        </Link>
                    </div>
                </section>

                <div className="home-grid">
                    {/* Runner Section */}
                    <div className="home-card runner-card">
                        <div className="home-card-icon">
                            <Search size={80} strokeWidth={1} />
                        </div>
                        <p className="home-card-text">
                            {t('home_runner_text')}
                        </p>
                        <Link to="/albums" className="home-card-link">
                            <Button className="home-btn runner-btn">
                                {t('home_runner_btn')}
                            </Button>
                        </Link>
                    </div>

                    {/* Photographer Section */}
                    <div className="home-card photographer-card">
                        <div className="home-card-icon">
                            <Camera size={80} strokeWidth={1} />
                        </div>
                        <p className="home-card-text">
                            {t('home_photog_text')}
                        </p>
                        <Link to="/login" className="home-card-link">
                            <Button variant="primary" className="home-btn photographer-btn">
                                {t('home_photog_btn')}
                            </Button>
                        </Link>
                    </div>
                </div>

                {/* Comparison Table Section */}
                <div style={{ marginTop: '6rem', marginBottom: '6rem' }}>
                    <div className="section-header">
                        <h2 className="section-title">{t('home_why_title')}</h2>
                        <p className="section-subtitle">{t('home_why_sub')}</p>
                    </div>

                    <div className="comparison-table-container">
                        <div className="comparison-header-row">
                            <div className="col-feature">
                                <span className="d-none-mobile">{t('home_feature_col')}</span>
                            </div>
                            <div className="col-us">
                                <span className="brand-text-logo">
                                    <span className="brand-run">RUN</span>
                                    <span className="brand-capture">CAPTURES</span>
                                </span>
                            </div>
                            <div className="col-others">{t('home_others_col')}</div>
                        </div>

                        {[
                            { feature: t('home_comp_starting_cost'), us: t('free'), others: t('home_comp_monthly_fees') },
                            { feature: t('home_comp_ai_detection'), us: t('home_comp_unlimited'), others: t('home_comp_addon_none') },
                            { feature: t('home_comp_payouts'), us: t('home_comp_instant'), others: t('home_comp_monthly') },
                            { feature: t('home_comp_commission'), us: t('home_comp_fair'), others: t('home_comp_high') },
                            { feature: t('home_comp_watermark'), us: t('home_comp_custom'), others: t('home_comp_fixed') },
                            { feature: t('home_comp_setup'), us: t('home_comp_instant'), others: t('home_comp_manual') },
                        ].map((row, idx) => (
                            <div key={idx} className={`comparison-row ${idx % 2 === 0 ? 'bg-stripe' : ''}`}>
                                <div className="col-feature">{row.feature}</div>
                                <div className="col-us">
                                    <span className="check-icon">✓</span> {row.us}
                                </div>
                                <div className="col-others">
                                    <span className="cross-icon">✕</span> {row.others}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Pricing Section */}
                <div id="pricing" className="pricing-section">
                    <div className="section-header">
                        <h2 className="section-title">{t('home_pricing_title')}</h2>
                        <p className="section-subtitle">{t('home_pricing_sub')}</p>
                    </div>

                    <div className="pricing-grid">
                        {/* Free Tier */}
                        <div className="pricing-card">
                            <div className="pricing-header">
                                <h3 className="pricing-tier">{t('home_free_tier')}</h3>
                                <div className="pricing-price">$0<span className="pricing-period">/mo</span></div>
                                <p className="pricing-desc">{t('home_free_desc')}</p>
                            </div>
                            <ul className="pricing-features">
                                <li><span className="check-icon">✓</span> {t('home_unlimited_uploads')}</li>
                                <li><span className="check-icon">✓</span> {t('home_ai_detection')}</li>
                                <li><span className="check-icon">✓</span> <strong>15%</strong> {t('home_commission')}</li>
                                <li><span className="check-icon">✓</span> {t('home_standard_support')}</li>
                            </ul>
                            <Button variant="outline" className="pricing-btn" onClick={() => navigate('/register')}>
                                {t('home_get_started')}
                            </Button>
                        </div>

                        {/* Starter Tier */}
                        <div className="pricing-card popular">
                            <div className="popular-badge">{t('home_most_popular')}</div>
                            <div className="pricing-header">
                                <h3 className="pricing-tier">{t('home_starter_tier')}</h3>
                                <div className="pricing-price">$19<span className="pricing-period">/mo</span></div>
                                <p className="pricing-desc">{t('home_starter_desc')}</p>
                            </div>
                            <ul className="pricing-features">
                                <li><span className="check-icon">✓</span> {t('home_all_free')}</li>
                                <li><span className="check-icon">✓</span> <strong>10%</strong> {t('home_commission')}</li>
                                <li><span className="check-icon">✓</span> {t('home_priority_processing')}</li>
                                <li><span className="check-icon">✓</span> {t('home_portfolio_page')}</li>
                            </ul>
                            <Button className="pricing-btn btn-primary" onClick={() => navigate('/register?plan=starter')}>
                                {t('home_start_trial')}
                            </Button>
                        </div>

                        {/* Premium Tier */}
                        <div className="pricing-card">
                            <div className="pricing-header">
                                <h3 className="pricing-tier">{t('home_premium_tier')}</h3>
                                <div className="pricing-price">$49<span className="pricing-period">/mo</span></div>
                                <p className="pricing-desc">{t('home_premium_desc')}</p>
                            </div>
                            <ul className="pricing-features">
                                <li><span className="check-icon">✓</span> {t('home_all_starter')}</li>
                                <li><span className="check-icon">✓</span> <strong>5%</strong> {t('home_commission')}</li>
                                <li><span className="check-icon">✓</span> {t('home_white_labeling')}</li>
                                <li><span className="check-icon">✓</span> {t('home_dedicated_manager')}</li>
                            </ul>
                            <Button variant="outline" className="pricing-btn" onClick={() => navigate('/contact')}>
                                {t('home_contact_sales')}
                            </Button>
                        </div>
                    </div>
                </div>

                {/* Timeline Section */}
                <div id="how-it-works" className="timeline-section">
                    <div className="section-header">
                        <h2 className="section-title">{t('home_how_title')}</h2>
                        <p className="section-subtitle">{t('home_how_sub')}</p>
                    </div>

                    <div className="timeline-container">
                        {[
                            { title: t('home_step1_title'), desc: t('home_step1_desc'), icon: "1" },
                            { title: t('home_step2_title'), desc: t('home_step2_desc'), icon: "2" },
                            { title: t('home_step3_title'), desc: t('home_step3_desc'), icon: "3" },
                            { title: t('home_step4_title'), desc: t('home_step4_desc'), icon: "4" }
                        ].map((step, i) => (
                            <div key={i} className="timeline-step">
                                <div className="step-number">{step.icon}</div>
                                <div className="step-content">
                                    <h3>{step.title}</h3>
                                    <p>{step.desc}</p>
                                </div>
                                {i < 3 && <div className="step-connector"></div>}
                            </div>
                        ))}
                    </div>

                    <div style={{ textAlign: 'center', marginTop: '3rem' }}>
                        <Button className="pricing-btn btn-primary" style={{ maxWidth: '300px', margin: '0 auto' }} onClick={() => navigate('/register')}>
                            {t('home_join_now')}
                        </Button>
                    </div>
                </div>

                {/* Features Section */}
                <div className="features-section">
                    <div className="section-header">
                        <h2 className="section-title">{t('home_features_title')}</h2>
                        <p className="section-subtitle">{t('home_features_sub')}</p>
                    </div>

                    <div className="features-grid">
                        {[
                            { icon: <Zap size={32} />, title: t('home_feat_instant'), desc: t('home_feat_instant_desc') },
                            { icon: <Shield size={32} />, title: t('home_feat_secure'), desc: t('home_feat_secure_desc') },
                            { icon: <Globe size={32} />, title: t('home_feat_global'), desc: t('home_feat_global_desc') },
                            { icon: <Smartphone size={32} />, title: t('home_feat_mobile'), desc: t('home_feat_mobile_desc') },
                            { icon: <CreditCard size={32} />, title: t('home_feat_low_comm'), desc: t('home_feat_low_comm_desc') },
                            { icon: <Layers size={32} />, title: t('home_feat_album_mgmt'), desc: t('home_feat_album_mgmt_desc') }
                        ].map((item, i) => (
                            <div key={i} className="feature-card">
                                <div className="feature-icon">{item.icon}</div>
                                <h3>{item.title}</h3>
                                <p>{item.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>

                {/* User Type Switcher Section */}
                <div className="switcher-section">
                    <div className="section-header">
                        <h2 className="section-title">{t('home_who_title')}</h2>
                        <p className="section-subtitle">{t('home_who_sub')}</p>
                    </div>

                    <div className="switcher-img-box">
                        {/* Optional: Add a subtle background graphic or shape here */}
                    </div>

                    <div className="switcher-container">
                        <div className="switcher-tabs">
                            <button className={`switcher-tab ${activeUserType === 'photographer' ? 'active' : ''}`} onClick={() => setActiveUserType('photographer')}>
                                <Camera size={18} /> {t('home_photographer_tab')}
                            </button>
                            <button className={`switcher-tab ${activeUserType === 'agency' ? 'active' : ''}`} onClick={() => setActiveUserType('agency')}>
                                <Briefcase size={18} /> {t('home_agency_tab')}
                            </button>
                            <button className={`switcher-tab ${activeUserType === 'organizer' ? 'active' : ''}`} onClick={() => setActiveUserType('organizer')}>
                                <Flag size={18} /> {t('home_organizer_tab')}
                            </button>
                            <button className={`switcher-tab ${activeUserType === 'club' ? 'active' : ''}`} onClick={() => setActiveUserType('club')}>
                                <Trophy size={18} /> {t('home_club_tab')}
                            </button>
                        </div>

                        <div className="switcher-content-card">
                            <div className="switcher-text-col">
                                <h3>{userTypeData[activeUserType].title}</h3>
                                <p className="switcher-desc">{userTypeData[activeUserType].desc}</p>
                                <ul className="switcher-features">
                                    {userTypeData[activeUserType].features.map((feat, i) => (
                                        <li key={i}><span className="check-icon">✓</span> {feat}</li>
                                    ))}
                                </ul>
                                <Button className="switcher-cta-btn" onClick={() => navigate('/register')}>
                                    {userTypeData[activeUserType].cta}
                                </Button>
                            </div>
                            <div className="switcher-icon-col">
                                <div className="switcher-large-icon">
                                    {userTypeData[activeUserType].icon}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <style>{`
                    .comparison-table-container {
                        max-width: 900px;
                        margin: 0 auto;
                        background: white;
                        border-radius: 16px;
                        box-shadow: 0 10px 40px rgba(0,0,0,0.08);
                        overflow: hidden;
                        border: 1px solid var(--border-subtle);
                    }

                    .comparison-header-row {
                        display: grid;
                        grid-template-columns: 1.2fr 1.4fr 1.2fr;
                        background: #f8fafc;
                        padding: 1.5rem;
                        border-bottom: 2px solid #e2e8f0;
                        font-weight: 800;
                        color: var(--text-primary);
                        align-items: center;
                    }

                    .brand-text-logo {
                        font-family: 'Montserrat', sans-serif;
                        font-weight: 900;
                        font-size: 1.2rem;
                        letter-spacing: -0.02em;
                        text-transform: uppercase;
                        display: inline-block;
                        cursor: default;
                    }

                    .brand-run {
                        color: #0A162B; /* Dark Slate Grey */
                        transition: color 0.3s ease;
                    }

                    .brand-capture {
                        color: #F5A623; /* Safety Orange */
                    }

                    .col-us:hover .brand-run {
                        color: #F5A623;
                    }

                    .col-feature { 
                        display: flex; 
                        align-items: center; 
                        color: var(--text-secondary);
                        font-weight: 700;
                        font-size: 0.95rem;
                    }

                    .col-us { 
                        display: flex; 
                        align-items: center; 
                        justify-content: center; 
                        font-weight: 800;
                        color: var(--text-primary);
                        position: relative;
                        background: rgba(255, 255, 255, 0.5);
                    }

                    .col-others { 
                        display: flex; 
                        align-items: center; 
                        justify-content: center; 
                        color: var(--text-tertiary);
                        font-weight: 600;
                        text-align: center;
                        font-size: 0.95rem;
                    }

                    .brand-badge {
                        background: var(--primary-blue);
                        color: white;
                        padding: 0.5rem 1rem;
                        border-radius: 50px;
                        font-size: 0.9rem;
                        letter-spacing: 0.05em;
                        box-shadow: 0 4px 12px rgba(37, 99, 235, 0.3);
                    }

                    .comparison-row {
                        display: grid;
                        grid-template-columns: 1.2fr 1.4fr 1.2fr;
                        padding: 1.25rem 1.5rem;
                        border-bottom: 1px solid #f1f5f9;
                        transition: background 0.2s;
                        align-items: center;
                    }

                    /* Highlight the middle column */
                    .comparison-row .col-us {
                        color: var(--primary-blue);
                        font-weight: 700;
                        background: #eff6ff;
                        margin: -1.25rem 0;
                        padding: 1.25rem 0;
                        border-left: 1px solid #dbeafe;
                        border-right: 1px solid #dbeafe;
                        font-size: 1rem;
                    }
                    
                    /* Header middle column highlight */
                    .comparison-header-row .col-us {
                        background: transparent;
                        justify-content: center;
                    }

                    .comparison-row:last-child {
                        border-bottom: none;
                    }

                    .comparison-row:hover {
                        background: #f8fafc !important;
                    }

                    .bg-stripe {
                        background: #fff;
                    }

                    .check-icon {
                        color: #10b981;
                        font-weight: 900;
                        margin-right: 0.5rem;
                        font-size: 1.1rem;
                    }

                    .cross-icon {
                        color: #ef4444;
                        font-weight: 900;
                        margin-right: 0.5rem;
                        font-size: 1.1rem;
                    }

                    @media (max-width: 768px) {
                        .comparison-table-container {
                            border-radius: 12px;
                            font-size: 0.9rem;
                        }
                        
                        .comparison-header-row, .comparison-row {
                            padding: 1rem 0.5rem;
                            grid-template-columns: 1fr 1fr 1fr;
                            gap: 0.25rem;
                        }

                        .comparison-logo {
                            height: 24px;
                        }

                        .col-feature {
                            font-size: 0.8rem;
                            padding-left: 0.5rem;
                        }

                        .col-others {
                            font-size: 0.8rem;
                        }
                        
                        .comparison-row .col-us {
                            font-size: 0.85rem;
                            padding: 1rem 0;
                            margin: -1rem 0;
                        }
                    }

                    @media (max-width: 480px) {
                        .comparison-table-container {
                            font-size: 0.75rem;
                        }
                        
                        .comparison-header-row, .comparison-row {
                            padding: 0.75rem 0.25rem;
                            grid-template-columns: 0.8fr 1.2fr 0.8fr; /* Give more space to middle column */
                        }
                        
                        .col-feature {
                            justify-content: flex-start; /* Align text left */
                            text-align: left;
                            font-size: 0.75rem;
                        }

                        .check-icon, .cross-icon {
                            font-size: 0.9rem;
                            margin-right: 0.25rem;
                        }
                        
                        .comparison-row .col-us {
                            font-weight: 800;
                            background: #eff6ff;
                        }
                    }
                button {
                        font-family: inherit;
                    }

                    /* Pricing Section Styles */
                    .pricing-section {
                        margin-bottom: 6rem;
                        padding: 0 1rem;
                    }

                    .pricing-grid {
                        display: grid;
                        grid-template-columns: repeat(3, 1fr);
                        gap: 2rem;
                        max-width: 1100px;
                        margin: 3rem auto 0;
                    }

                    .pricing-card {
                        background: white;
                        border: 1px solid var(--border-subtle);
                        border-radius: 16px;
                        padding: 2.5rem 2rem;
                        display: flex;
                        flex-direction: column;
                        position: relative;
                        transition: transform 0.3s ease, box-shadow 0.3s ease;
                    }

                    .pricing-card:hover {
                        transform: translateY(-8px);
                        box-shadow: 0 20px 40px rgba(0,0,0,0.08);
                        border-color: #cbd5e1;
                    }

                    .pricing-card.popular {
                        border: 2px solid var(--primary-blue);
                        box-shadow: 0 10px 30px rgba(15, 23, 42, 0.1);
                        transform: scale(1.05);
                        z-index: 2;
                    }

                    .pricing-card.popular:hover {
                        transform: scale(1.05) translateY(-8px);
                    }

                    .popular-badge {
                        position: absolute;
                        top: -12px;
                        left: 50%;
                        transform: translateX(-50%);
                        background: var(--primary-blue);
                        color: white;
                        padding: 0.25rem 1rem;
                        border-radius: 50px;
                        font-size: 0.75rem;
                        font-weight: 800;
                        letter-spacing: 0.05em;
                        text-transform: uppercase;
                    }

                    .pricing-header {
                        text-align: center;
                        margin-bottom: 2rem;
                        padding-bottom: 2rem;
                        border-bottom: 1px solid var(--border-light);
                    }

                    .pricing-tier {
                        font-size: 1.25rem;
                        font-weight: 800;
                        color: var(--text-primary);
                        margin-bottom: 0.5rem;
                    }

                    .pricing-price {
                        font-size: 3rem;
                        font-weight: 900;
                        color: var(--text-primary);
                        line-height: 1;
                        margin-bottom: 0.5rem;
                    }

                    .pricing-period {
                        font-size: 1rem;
                        color: var(--text-secondary);
                        font-weight: 500;
                    }

                    .pricing-desc {
                        color: var(--text-secondary);
                        font-size: 0.95rem;
                    }

                    .pricing-features {
                        list-style: none;
                        padding: 0;
                        margin: 0 0 2rem;
                        flex-grow: 1;
                    }

                    .pricing-features li {
                        display: flex;
                        align-items: center;
                        margin-bottom: 1rem;
                        font-size: 0.95rem;
                        color: var(--text-secondary);
                    }
                    
                    .pricing-features li strong {
                        color: var(--text-primary);
                        font-weight: 700;
                        margin-right: 0.25rem;
                        margin-left: 0.25rem;
                    }

                    .pricing-btn {
                        width: 100%;
                        justify-content: center;
                        font-weight: 700;
                        text-transform: uppercase;
                        letter-spacing: 0.02em;
                    }
                    
                    .pricing-btn.btn-primary {
                        background: var(--primary-blue);
                        color: white;
                    }
                    
                    .pricing-btn.btn-primary:hover {
                        background: var(--primary-blue-dark);
                    }

                    @media (max-width: 1024px) {
                        .pricing-grid {
                            grid-template-columns: repeat(2, 1fr);
                            gap: 1.5rem;
                        }
                        .pricing-card.popular {
                            transform: scale(1);
                            order: -1; /* Show popular first on tablet */
                            grid-column: span 2; /* Full width on tablet */
                        }
                         .pricing-card.popular:hover {
                            transform: translateY(-8px);
                        }
                    }

                    @media (max-width: 768px) {
                        .pricing-grid {
                            grid-template-columns: 1fr;
                            margin-top: 2rem;
                        }
                        .pricing-card.popular {
                            grid-column: span 1;
                        }
                        .pricing-price {
                            font-size: 2.5rem;
                        }
                    }

                    /* Timeline Section */
                    .timeline-section {
                        margin-bottom: 6rem;
                        padding: 0 1rem;
                    }

                    .timeline-container {
                        display: flex;
                        justify-content: space-between;
                        max-width: 1000px;
                        margin: 3rem auto 0;
                        position: relative;
                        gap: 2rem;
                    }

                    .timeline-step {
                        display: flex;
                        flex-direction: column;
                        align-items: center;
                        text-align: center;
                        position: relative;
                        flex: 1;
                        z-index: 2;
                        cursor: pointer; /* Added cursor pointer to indicate hoverability */
                    }
                    
                    /* Added hover effect for timeline number */
                    .timeline-step:hover .step-number {
                        background: #F5A623; /* Safety Orange */
                        transform: scale(1.1);
                        transition: all 0.3s ease;
                    }

                    .step-number {
                        width: 50px;
                        height: 50px;
                        background: var(--primary-blue);
                        color: white;
                        border-radius: 50%;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        font-weight: 800;
                        font-size: 1.25rem;
                        margin-bottom: 1.5rem;
                        box-shadow: 0 4px 12px rgba(37, 99, 235, 0.3);
                        border: 4px solid white;
                        z-index: 2;
                    }

                    .step-content h3 {
                        font-size: 1.1rem;
                        font-weight: 800;
                        margin-bottom: 0.5rem;
                        color: var(--text-primary);
                    }

                    .step-content p {
                        font-size: 0.9rem;
                        color: var(--text-secondary);
                        line-height: 1.5;
                    }

                    .step-connector {
                        position: absolute;
                        top: 25px;
                        left: 50%;
                        width: 100%;
                        height: 2px;
                        background: #e2e8f0;
                        z-index: -1;
                        transform: translateY(-50%);
                    }

                    @media (max-width: 768px) {
                        .timeline-container {
                            flex-direction: column;
                            align-items: flex-start;
                            max-width: 400px;
                            gap: 0;
                        }

                        .timeline-step {
                            flex-direction: row;
                            text-align: left;
                            margin-bottom: 2rem;
                            width: 100%;
                            align-items: flex-start;
                        }

                        .step-number {
                            margin-right: 1.5rem;
                            margin-bottom: 0;
                            flex-shrink: 0;
                        }

                        .step-connector {
                            width: 2px;
                            height: 100%;
                            left: 23px; /* Center of the 50px circle (approx) - actually 25px, minus 1px width? */
                            top: 25px;
                            transform: none;
                        }
                        
                         /* Fix connector alignment for mobile */
                        .timeline-step:nth-child(1) .step-connector,
                        .timeline-step:nth-child(2) .step-connector,
                        .timeline-step:nth-child(3) .step-connector {
                            height: calc(100% + 2rem); /* Reach next circle */
                        }
                    }

                    /* Features Section */
                    .features-section {
                        margin-bottom: 6rem;
                        padding: 0 1rem;
                    }

                    .features-grid {
                        display: grid;
                        grid-template-columns: repeat(3, 1fr);
                        gap: 2rem;
                        max-width: 1100px;
                        margin: 3rem auto 0;
                    }

                    .feature-card {
                        background: white;
                        padding: 2rem;
                        border-radius: 16px;
                        border: 1px solid var(--border-subtle);
                        transition: all 0.3s ease;
                    }

                    .feature-card:hover {
                        transform: translateY(-5px);
                        box-shadow: 0 20px 40px rgba(245, 166, 35, 0.15); /* Orange Shadow */
                        border-color: #F5A623; /* Orange Border */
                    }

                    .feature-icon {
                        width: 60px;
                        height: 60px;
                        background: #eff6ff;
                        color: var(--primary-blue);
                        border-radius: 12px;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        margin-bottom: 1.5rem;
                    }

                    .feature-card h3 {
                        font-size: 1.25rem;
                        font-weight: 800;
                        margin-bottom: 0.75rem;
                        color: var(--text-primary);
                    }

                    .feature-card p {
                        color: var(--text-secondary);
                        line-height: 1.6;
                        font-size: 0.95rem;
                    }

                    @media (max-width: 1024px) {
                        .features-grid {
                            grid-template-columns: repeat(2, 1fr);
                        }
                    }

                    @media (max-width: 640px) {
                        .features-grid {
                            grid-template-columns: 1fr;
                        }
                    }

                    /* Switcher Section */
                    .switcher-section {
                        margin-bottom: 6rem;
                        padding: 0 1rem;
                        position: relative;
                    }

                    .switcher-container {
                        max-width: 1000px;
                        margin: 0 auto;
                    }

                    .switcher-tabs {
                        display: flex;
                        justify-content: center;
                        gap: 1rem;
                        margin-bottom: 2rem;
                        flex-wrap: wrap;
                    }

                    .switcher-tab {
                        display: flex;
                        align-items: center;
                        gap: 0.5rem;
                        padding: 0.75rem 1.5rem;
                        border-radius: 50px;
                        background: white;
                        border: 1px solid var(--border-subtle);
                        color: var(--text-secondary);
                        font-weight: 600;
                        cursor: pointer;
                        transition: all 0.2s ease;
                        font-size: 0.95rem;
                    }

                    .switcher-tab:hover {
                        background: #f8fafc;
                        transform: translateY(-2px);
                    }

                    .switcher-tab.active {
                        background: var(--primary-blue);
                        color: white;
                        border-color: var(--primary-blue);
                        box-shadow: 0 4px 12px rgba(37, 99, 235, 0.3);
                    }

                    .switcher-content-card {
                        background: white;
                        border-radius: 24px;
                        padding: 3rem;
                        display: grid;
                        grid-template-columns: 1.2fr 0.8fr;
                        gap: 3rem;
                        align-items: center;
                        box-shadow: 0 20px 50px rgba(0,0,0,0.08); /* Soft large shadow */
                        border: 1px solid var(--border-subtle);
                        min-height: 400px;
                        animation: fadeIn 0.4s ease-out;
                    }
                    
                    @keyframes fadeIn {
                        from { opacity: 0; transform: translateY(10px); }
                        to { opacity: 1; transform: translateY(0); }
                    }

                    .switcher-text-col h3 {
                        font-size: 2rem;
                        font-weight: 800;
                        margin-bottom: 1rem;
                        color: var(--text-primary);
                    }

                    .switcher-desc {
                        font-size: 1.1rem;
                        color: var(--text-secondary);
                        line-height: 1.6;
                        margin-bottom: 2rem;
                    }

                    .switcher-features {
                        list-style: none;
                        padding: 0;
                        margin-bottom: 2.5rem;
                        display: grid;
                        grid-template-columns: 1fr 1fr;
                        gap: 1rem;
                    }

                    .switcher-features li {
                        display: flex;
                        align-items: center;
                        font-weight: 600;
                        color: var(--text-primary);
                    }

                    .switcher-cta-btn {
                        padding: 0.8rem 2rem;
                        font-size: 1rem;
                        background: #0A162B; /* Dark button for contrast */
                        color: white;
                        border: none;
                    }
                    
                    .switcher-cta-btn:hover {
                         background: #1a2c4e;
                    }

                    .switcher-icon-col {
                        display: flex;
                        justify-content: center;
                        align-items: center;
                    }

                    .switcher-large-icon {
                        color: #eff6ff;
                        background: var(--primary-blue);
                        width: 200px;
                        height: 200px;
                        border-radius: 40px;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        transform: rotate(-5deg);
                        box-shadow: 0 20px 40px rgba(37, 99, 235, 0.2);
                    }
                    
                    .switcher-large-icon svg {
                        color: white !important;
                        filter: drop-shadow(0 4px 6px rgba(0,0,0,0.1));
                    }

                    @media (max-width: 900px) {
                        .switcher-content-card {
                            grid-template-columns: 1fr;
                            padding: 2rem;
                            text-align: center;
                            gap: 2rem;
                        }

                        .switcher-features {
                             text-align: left;
                             max-width: 400px;
                             margin-left: auto;
                             margin-right: auto;
                        }
                        
                        .switcher-icon-col {
                            order: -1; /* Show icon on top on mobile */
                        }
                        
                        .switcher-large-icon {
                             width: 120px;
                             height: 120px;
                        }
                        
                        .switcher-large-icon svg {
                             width: 60px;
                             height: 60px;
                        }
                    }
            `}</style>

                {/* Recent Albums Carousel */}
                {!loading && recentAlbums.length > 0 && (
                    <div className="recent-albums-section">
                        <div className="section-header">
                            <h2 className="section-title">Recent Albums</h2>
                            <p className="section-subtitle">Discover the latest photo collections</p>
                        </div>

                        <div className="carousel-container">
                            <button
                                className="carousel-nav carousel-nav-left"
                                onClick={() => scrollCarousel('left')}
                                aria-label="Scroll left"
                            >
                                <ChevronLeft size={24} />
                            </button>

                            <div className="albums-carousel" id="albums-carousel">
                                {recentAlbums.map((album) => (
                                    <div
                                        key={album.id}
                                        className="album-card"
                                        onClick={() => {
                                            const photogName = album.profiles?.full_name || 'unknown';
                                            const albumIdentifier = album.slug || album.title;
                                            navigate(`/albums/${encodeURIComponent(photogName)}/${encodeURIComponent(albumIdentifier)}`);
                                        }}
                                    >
                                        <div className="album-badges">
                                            {album.is_free && (
                                                <span className="badge-free">FREE</span>
                                            )}
                                            {album.pre_inscription_enabled && (
                                                <span className="badge-pre">PRE-INSCRIPTION</span>
                                            )}
                                        </div>

                                        <div className="album-cover">
                                            {album.cover_image_url ? (
                                                <img src={album.cover_image_url} alt={album.title} />
                                            ) : (
                                                <div className="album-placeholder">
                                                    <ImageIcon size={40} />
                                                </div>
                                            )}
                                        </div>
                                        <div className="album-info">
                                            <h3 className="album-title">{album.title}</h3>
                                            <p className="album-photographer">
                                                by <Link
                                                    to={`/photographer/${encodeURIComponent(album.profiles?.full_name)}`}
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="photographer-link"
                                                >
                                                    {album.profiles?.full_name || 'Unknown'}
                                                </Link>
                                            </p>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <button
                                className="carousel-nav carousel-nav-right"
                                onClick={() => scrollCarousel('right')}
                                aria-label="Scroll right"
                            >
                                <ChevronRight size={24} />
                            </button>
                        </div>
                    </div>
                )}

                {/* Latest Blog Posts Section */}
                {!loading && recentBlogs.length > 0 && (
                    <div className="recent-albums-section" style={{ marginTop: '5rem', marginBottom: '4rem' }}>
                        <div className="section-header">
                            <h2 className="section-title">Latest from the Blog</h2>
                            <p className="section-subtitle">Insights, tips, and updates for the community</p>
                        </div>

                        <div className="blog-posts-grid">
                            {recentBlogs.map((post) => (
                                <div
                                    key={post.id}
                                    className="blog-item-card"
                                    onClick={() => navigate(`/blog/${post.slug}`)}
                                >
                                    <div className="blog-item-image">
                                        {post.featured_image ? (
                                            <img src={post.featured_image} alt={post.title} />
                                        ) : (
                                            <div className="blog-item-placeholder">
                                                <ImageIcon size={48} />
                                            </div>
                                        )}
                                        {post.video_url && (
                                            <div className="blog-video-icon">
                                                <PlayCircle size={32} />
                                            </div>
                                        )}
                                    </div>
                                    <div className="blog-item-content">
                                        <h3 className="blog-item-title">{post.title}</h3>
                                        <p className="blog-item-excerpt">
                                            {post.excerpt || (post.content.length > 100 ? post.content.substring(0, 100) + '...' : post.content)}
                                        </p>
                                        <div className="blog-item-footer">
                                            <span className="read-more-btn">
                                                Read Article <ArrowRight size={14} style={{ marginLeft: '4px' }} />
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            <style>{`
                .home-container {
                    min-height: calc(100vh - 80px);
                    background: #ffffff;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    padding: 2rem;
                }

                .home-content {
                    max-width: 1200px;
                    width: 100%;
                }

                .hero-section {
                    display: grid;
                    grid-template-columns: 1.2fr 1fr;
                    gap: 4rem;
                    align-items: center;
                    margin-bottom: 6rem;
                    padding: 2rem 0;
                }

                .hero-headline {
                    font-size: 3.5rem;
                    font-weight: 900;
                    line-height: 1;
                    color: #0f172a;
                    margin-bottom: 1.5rem;
                    letter-spacing: -0.02em;
                }

                .animated-sport {
                    color: #ff9f1c;
                    display: inline-block;
                    min-height: 1em;
                    animation: fadeScale 0.8s ease-out;
                }

                @keyframes fadeScale {
                    from { opacity: 0; transform: translateY(15px); }
                    to { opacity: 1; transform: translateY(0); }
                }

                .hero-subtext {
                    font-size: 1.25rem;
                    color: #475569;
                    margin-bottom: 1.5rem;
                    line-height: 1.6;
                    max-width: 500px;
                }

                .hero-ai-hint {
                    background: #f1f5f9;
                    padding: 1rem 1.5rem;
                    border-radius: 12px;
                    font-size: 0.95rem;
                    color: #334155;
                    margin-bottom: 2.5rem;
                    border-left: 4px solid var(--primary-blue);
                }

                .hero-actions {
                    display: flex;
                    gap: 1.5rem;
                }

                .hero-btn-contact {
                    border: 1.5px solid #0f172a !important;
                    color: #0f172a !important;
                    height: 56px;
                    min-width: 160px;
                }

                .hero-btn-try {
                    background: #0f172a !important;
                    color: white !important;
                    height: 56px;
                    min-width: 160px;
                }

                .hero-image-container {
                    position: relative;
                    padding: 2rem;
                    height: 500px; /* Fixed height for consistent layout */
                    display: flex;
                    align-items: center;
                    width: 100%;
                    max-width: 600px;
                    margin: 0 auto;
                }

                .hero-images-stack {
                    position: relative;
                    width: 100%;
                    height: 100%;
                    z-index: 2;
                }

                .bg-box-orange {
                    position: absolute;
                    top: 0;
                    right: 0;
                    width: 70%;
                    height: 50%;
                    background: #ffb703;
                    border-radius: 20px;
                    z-index: 1;
                    opacity: 0.9;
                }

                .bg-box-blue {
                    position: absolute;
                    bottom: 0;
                    left: 0;
                    width: 40%;
                    height: 30%;
                    background: #a2d2ff;
                    border-radius: 12px;
                    z-index: 1;
                    opacity: 0.6;
                }

                .hero-main-img {
                    position: absolute;
                    top: 0;
                    left: 0;
                    width: 100%;
                    height: 100%;
                    border-radius: 20px;
                    box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
                    object-fit: cover;
                    opacity: 0;
                    transition: opacity 1s ease-in-out, transform 1s ease-in-out;
                    transform: scale(1.05);
                }

                .hero-main-img.active {
                    opacity: 1;
                    transform: scale(1);
                }

                .home-grid {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 2rem;
                }

                .home-card {
                    background: #ffffff;
                    border: 1px solid #f3f4f6;
                    border-radius: 12px;
                    padding: 3rem 2rem;
                    text-align: center;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: space-between;
                    transition: all 0.2s ease;
                }

                .home-card-icon {
                    width: 100px;
                    height: 100px;
                    color: #4b5563;
                    margin-bottom: 2rem;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }

                .home-card-text {
                    font-size: 1.1rem;
                    font-weight: 700;
                    color: #1f2937;
                    line-height: 1.5;
                    margin-bottom: 2.5rem;
                    max-width: 380px;
                }

                .home-card-link {
                    width: 100%;
                }

                .home-btn {
                    width: 100%;
                    height: 60px;
                    font-weight: 800 !important;
                    font-size: 1rem !important;
                    text-transform: uppercase;
                    border: none !important;
                    border-radius: 6px !important;
                }

                .runner-btn {
                    background: #ffb703 !important;
                    color: #1f2937 !important;
                }

                .runner-btn:hover {
                    background: #ffc300 !important;
                    transform: translateY(-2px);
                }

                .photographer-btn {
                    background: #022e44 !important;
                    color: #ffffff !important;
                }

                .photographer-btn:hover {
                    background: #033a55 !important;
                    transform: translateY(-2px);
                }

                /* Recent Albums Carousel Section */
                .recent-albums-section {
                    margin-top: 6rem;
                    width: 100%;
                    position: relative;
                }

                .section-header {
                    text-align: center;
                    margin-bottom: 3rem;
                }

                .section-title {
                    font-size: 2.25rem;
                    font-weight: 900;
                    color: #1f2937;
                    margin-bottom: 0.75rem;
                    letter-spacing: -0.02em;
                }

                .section-subtitle {
                    font-size: 1.1rem;
                    color: #6b7280;
                    font-weight: 500;
                }

                .carousel-container {
                    position: relative;
                    max-width: 1240px;
                    margin: 0 auto;
                    padding: 0 1rem;
                }
                
                .carousel-nav {
                    position: absolute;
                    top: 50%;
                    transform: translateY(-50%);
                    width: 48px;
                    height: 48px;
                    border-radius: 50%;
                    background: white;
                    border: 1px solid #e2e8f0;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.1);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    cursor: pointer;
                    z-index: 10;
                    color: #1f2937;
                    transition: all 0.2s ease;
                }
                
                .carousel-nav:hover {
                    background: #f8fafc;
                    box-shadow: 0 8px 16px rgba(0,0,0,0.15);
                    color: var(--primary-blue);
                }
                
                .carousel-nav-left {
                    left: -24px;
                }
                
                .carousel-nav-right {
                    right: -24px;
                }

                .albums-carousel {
                    display: flex;
                    gap: 1.5rem;
                    overflow-x: auto;
                    scroll-behavior: smooth;
                    padding: 1rem 0.5rem 2rem;
                    -webkit-overflow-scrolling: touch;
                    scrollbar-width: none; /* Hide scrollbar for cleaner look */
                }
                
                .albums-carousel::-webkit-scrollbar {
                    display: none;
                }

                .album-card {
                    flex: 0 0 300px;
                    background: white;
                    border-radius: 20px;
                    overflow: hidden;
                    cursor: pointer;
                    transition: all 0.4s cubic-bezier(0.4, 0, 0.2, 1);
                    border: 1px solid rgba(226, 232, 240, 0.8);
                    box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05), 0 2px 4px -1px rgba(0, 0, 0, 0.03);
                    position: relative;
                }

                .album-card:hover {
                    transform: translateY(-8px);
                    box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
                    border-color: rgba(59, 130, 246, 0.3);
                }

                .album-badges {
                    position: absolute;
                    top: 1rem;
                    left: 1rem;
                    z-index: 5;
                    display: flex;
                    flex-direction: column;
                    gap: 0.5rem;
                    align-items: flex-start;
                }
                
                .badge-free {
                    background: #10b981;
                    color: white;
                    padding: 0.35rem 0.75rem;
                    border-radius: 50px;
                    font-size: 0.75rem;
                    font-weight: 800;
                    box-shadow: 0 2px 4px rgba(16, 185, 129, 0.3);
                }
                
                .badge-pre {
                    background: #f97316;
                    color: white;
                    padding: 0.35rem 0.75rem;
                    border-radius: 50px;
                    font-size: 0.75rem;
                    font-weight: 800;
                    box-shadow: 0 2px 4px rgba(249, 115, 22, 0.3);
                }

                .album-cover {
                    width: 100%;
                    height: 220px;
                    background: #f1f5f9;
                    position: relative;
                    overflow: hidden;
                }

                .album-cover img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    transition: transform 0.6s ease;
                }

                .album-card:hover .album-cover img {
                    transform: scale(1.1);
                }

                .album-placeholder {
                    width: 100%;
                    height: 100%;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    color: #cbd5e1;
                }

                .album-info {
                    padding: 1.5rem;
                }

                .album-title {
                    font-size: 1.15rem;
                    font-weight: 800;
                    color: #1f2937;
                    margin-bottom: 0.4rem;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    letter-spacing: -0.01em;
                }

                .album-photographer {
                    font-size: 0.9rem;
                    color: #64748b;
                    font-weight: 500;
                }
                
                .photographer-link {
                    color: #64748b;
                    text-decoration: none;
                    transition: color 0.2s;
                }
                
                .photographer-link:hover {
                    color: var(--primary-blue);
                    text-decoration: underline;
                }

                .album-price {
                    font-size: 1.25rem;
                    font-weight: 800;
                    color: var(--primary-blue);
                }

                .carousel-nav {
                    position: absolute;
                    top: 50%;
                    transform: translateY(-50%);
                    width: 48px;
                    height: 48px;
                    border-radius: 50%;
                    background: white;
                    border: 2px solid #e5e7eb;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    cursor: pointer;
                    transition: all 0.2s ease;
                    z-index: 10;
                    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
                }

                .carousel-nav:hover {
                    background: var(--primary-blue);
                    border-color: var(--primary-blue);
                    color: white;
                }

                .free-badge, .pre-badge {
                    position: absolute;
                    top: 1rem;
                    right: 1rem;
                    padding: 0.4rem 0.8rem;
                    border-radius: 6px;
                    font-size: 0.7rem;
                    font-weight: 800;
                    letter-spacing: 0.05em;
                    color: white;
                    z-index: 5;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                }

                .free-badge {
                    background: #10b981;
                }

                .pre-badge {
                    background: #f97316;
                }
                    color: white;
                }

                .carousel-nav-left {
                    left: -24px;
                }

                .carousel-nav-right {
                    right: -24px;
                }

                @media (max-width: 1024px) {
                    .hero-section {
                        grid-template-columns: 1fr;
                        gap: 3rem;
                        text-align: center;
                    }

                    .hero-headline {
                        font-size: 3rem;
                    }

                    .hero-subtext, .hero-ai-hint {
                        margin-left: auto;
                        margin-right: auto;
                    }

                    .hero-actions {
                        justify-content: center;
                    }

                    .hero-image-container {
                        width: 100%;
                        max-width: 550px;
                        height: 450px; /* Taller on tablet to fit square images better */
                        margin: 0 auto;
                        padding: 1rem;
                    }
                }

                @media (max-width: 768px) {
                    .home-container {
                        padding: 1.5rem 1rem;
                        min-height: calc(100vh - 70px);
                    }

                    .hero-section {
                        margin-bottom: 4rem;
                        gap: 2rem;
                    }

                    .hero-headline {
                        font-size: 2.25rem;
                    }

                    .hero-subtext {
                        font-size: 1.1rem;
                        margin-bottom: 1rem;
                    }

                    .hero-ai-hint {
                        font-size: 0.85rem;
                        padding: 0.75rem 1rem;
                        margin-bottom: 2rem;
                    }

                    .hero-image-container {
                        width: 100%;
                        height: 400px; /* Taller on mobile to prevent excessive cropping */
                        padding: 0.5rem;
                        margin: 2rem auto;
                    }

                    .hero-actions {
                        flex-direction: column;
                        gap: 1rem;
                        width: 100%;
                        max-width: 320px;
                        margin: 0 auto;
                    }

                    .hero-btn-contact, .hero-btn-try {
                        width: 100%;
                        min-width: unset;
                    }

                    .home-grid {
                        grid-template-columns: 1fr;
                        gap: 1.5rem;
                    }
                    .home-card {
                        padding: 2.5rem 1.5rem;
                    }
                    .home-card-icon {
                        width: 80px;
                        height: 80px;
                        margin-bottom: 1.5rem;
                    }
                    .home-card-text {
                        font-size: 1rem;
                        margin-bottom: 2rem;
                    }
                    .home-btn {
                        height: 56px;
                        font-size: 0.9rem !important;
                    }
                    
                    /* Carousel Mobile Styles */
                    .recent-albums-section {
                        margin-top: 3rem;
                    }
                    .section-title {
                        font-size: 1.75rem;
                    }
                    .section-subtitle {
                        font-size: 0.95rem;
                    }
                    .carousel-container {
                        padding: 0 1rem;
                    }
                    .carousel-nav {
                        display: none;
                    }
                    .albums-carousel {
                        gap: 1rem;
                        padding: 1rem 0;
                    }
                    .album-card {
                        flex: 0 0 260px;
                    }
                    .album-cover {
                        height: 180px;
                    }
                }
                
                @media (max-width: 480px) {
                    .home-container {
                        padding: 1rem 0.75rem;
                    }

                    .hero-section {
                        margin-bottom: 3rem;
                        padding: 1rem 0;
                    }

                    .hero-headline {
                        font-size: 1.85rem;
                    }

                    .hero-image-container {
                        height: 100vw; /* Use viewport width to maintain square aspect ratio on small mobile */
                        max-height: 350px;
                        padding: 0;
                        margin: 1.5rem auto;
                    }

                    .bg-box-orange {
                        width: 90%;
                        height: 60%;
                    }

                    .bg-box-blue {
                        width: 60%;
                        height: 40%;
                    }
                    
                    .home-card {
                        padding: 2rem 1.25rem;
                        border-radius: 8px;
                    }
                    .home-card-icon {
                        width: 70px;
                        height: 70px;
                        margin-bottom: 1.25rem;
                    }
                    .home-card-text {
                        font-size: 0.95rem;
                        line-height: 1.4;
                    }
                    .home-btn {
                        height: 52px;
                        font-size: 0.85rem !important;
                        padding: 0.75rem 1rem !important;
                    }
                    
                    /* Carousel Extra Small Mobile */
                    .recent-albums-section {
                        margin-top: 2.5rem;
                    }
                    .section-title {
                        font-size: 1.5rem;
                    }
                    .section-header {
                        margin-bottom: 1.5rem;
                    }
                    .carousel-container {
                        padding: 0 0.5rem;
                    }
                    .albums-carousel {
                        gap: 0.75rem;
                    }
                    .album-card {
                        flex: 0 0 240px;
                    }
                    .album-cover {
                        height: 160px;
                    }
                    .album-info {
                        padding: 1rem;
                    }
                    .album-title {
                        font-size: 1rem;
                    }
                    .album-price {
                        font-size: 1.1rem;
                    }
                }

                /* Blog Posts Grid Styles */
                .blog-posts-grid {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 2rem;
                    max-width: 1200px;
                    margin: 0 auto;
                    padding: 0 1rem;
                }

                .blog-item-card {
                    background: white;
                    border-radius: 20px;
                    overflow: hidden;
                    cursor: pointer;
                    transition: all 0.3s ease;
                    border: 1px solid #f1f5f9;
                    display: flex;
                    flex-direction: column;
                }

                .blog-item-card:hover {
                    transform: translateY(-8px);
                    box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
                    border-color: var(--primary-blue);
                }

                .blog-item-image {
                    width: 100%;
                    height: 200px;
                    position: relative;
                    background: #f8fafc;
                    overflow: hidden;
                }

                .blog-item-image img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    transition: transform 0.5s ease;
                }

                .blog-item-card:hover .blog-item-image img {
                    transform: scale(1.05);
                }

                .blog-item-placeholder {
                    width: 100%;
                    height: 100%;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    color: #cbd5e1;
                }

                .blog-video-icon {
                    position: absolute;
                    top: 50%;
                    left: 50%;
                    transform: translate(-50%, -50%);
                    color: white;
                    background: rgba(37, 99, 235, 0.8);
                    border-radius: 50%;
                    padding: 8px;
                    backdrop-filter: blur(4px);
                    box-shadow: 0 4px 12px rgba(0,0,0,0.2);
                    opacity: 0.9;
                    transition: all 0.3s ease;
                }

                .blog-item-card:hover .blog-video-icon {
                    transform: translate(-50%, -50%) scale(1.1);
                    background: var(--primary-blue);
                    opacity: 1;
                }

                .blog-item-content {
                    padding: 1.5rem;
                    flex: 1;
                    display: flex;
                    flex-direction: column;
                }

                .blog-item-title {
                    font-size: 1.25rem;
                    font-weight: 800;
                    color: #0f172a;
                    margin-bottom: 0.75rem;
                    line-height: 1.4;
                    display: -webkit-box;
                    -webkit-line-clamp: 2;
                    -webkit-box-orient: vertical;
                    overflow: hidden;
                    letter-spacing: -0.01em;
                }

                .blog-item-excerpt {
                    font-size: 0.95rem;
                    color: #64748b;
                    line-height: 1.6;
                    margin-bottom: 1.5rem;
                    display: -webkit-box;
                    -webkit-line-clamp: 3;
                    -webkit-box-orient: vertical;
                    overflow: hidden;
                }

                .blog-item-footer {
                    margin-top: auto;
                }

                .read-more-btn {
                    display: inline-flex;
                    align-items: center;
                    font-size: 0.875rem;
                    font-weight: 700;
                    color: var(--primary-blue);
                    transition: gap 0.2s;
                }

                .blog-item-card:hover .read-more-btn {
                    gap: 8px;
                }

                @media (max-width: 1024px) {
                    .blog-posts-grid {
                        grid-template-columns: repeat(2, 1fr);
                    }
                }

                @media (max-width: 640px) {
                    .blog-posts-grid {
                        grid-template-columns: 1fr;
                        gap: 1.5rem;
                    }
                    .blog-item-image {
                        height: 180px;
                    }
                }
                /* Album Search Banner Section */
                .home-album-search-banner {
                    position: relative;
                    border-radius: 16px;
                    overflow: hidden;
                    margin: 2rem 0 3rem;
                    min-height: 360px;
                    display: flex;
                    align-items: center;
                    padding: 3.5rem 2.5rem;
                    box-shadow: 0 20px 40px -15px rgba(10, 22, 43, 0.35);
                }

                .home-search-bg {
                    position: absolute;
                    inset: 0;
                    z-index: 0;
                }

                .home-search-bg img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    object-position: center 25%;
                    filter: grayscale(35%) brightness(0.65);
                }

                .home-search-overlay {
                    position: absolute;
                    inset: 0;
                    background: linear-gradient(
                        180deg,
                        rgba(15, 23, 42, 0.72) 0%,
                        rgba(15, 23, 42, 0.84) 100%
                    );
                }

                .home-search-inner {
                    position: relative;
                    z-index: 1;
                    max-width: 680px;
                    width: 100%;
                    margin: 0 auto;
                    text-align: left;
                }

                .home-search-eyebrow {
                    display: inline-block;
                    color: #F5A623;
                    font-size: 0.78rem;
                    font-weight: 800;
                    letter-spacing: 0.08em;
                    text-transform: uppercase;
                    margin-bottom: 0.75rem;
                }

                .home-search-title {
                    color: #ffffff;
                    font-size: clamp(2rem, 5vw, 3rem);
                    font-weight: 900;
                    line-height: 1.08;
                    letter-spacing: -0.02em;
                    margin: 0 0 0.85rem;
                }

                .home-search-subtitle {
                    color: rgba(255, 255, 255, 0.88);
                    font-size: 1.05rem;
                    line-height: 1.5;
                    margin: 0 0 1.75rem;
                    max-width: 520px;
                }

                .home-search-form {
                    display: flex;
                    align-items: center;
                    background: #ffffff;
                    border-radius: 10px;
                    padding: 6px 6px 6px 14px;
                    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.25);
                    gap: 10px;
                    margin-bottom: 1.35rem;
                }

                .home-search-icon {
                    color: #94a3b8;
                    flex-shrink: 0;
                }

                .home-search-input {
                    flex: 1;
                    min-width: 0;
                    border: none;
                    outline: none;
                    background: transparent;
                    font-size: 1rem;
                    color: #0f172a;
                    padding: 0.65rem 0;
                }

                .home-search-input::placeholder {
                    color: #94a3b8;
                }

                .home-search-btn {
                    background: #F5A623;
                    color: #0A162B;
                    border: none;
                    border-radius: 8px;
                    padding: 0.8rem 1.4rem;
                    font-size: 0.85rem;
                    font-weight: 800;
                    letter-spacing: 0.04em;
                    cursor: pointer;
                    flex-shrink: 0;
                    transition: background 0.2s, transform 0.15s;
                }

                .home-search-btn:hover {
                    background: #e09612;
                    transform: translateY(-1px);
                }

                .home-search-pro-link {
                    display: inline-flex;
                    align-items: center;
                    gap: 0.45rem;
                    color: rgba(255, 255, 255, 0.92);
                    font-size: 0.9rem;
                    font-weight: 600;
                    text-decoration: none;
                    transition: color 0.2s, gap 0.2s;
                }

                .home-search-pro-link:hover {
                    color: #F5A623;
                    gap: 0.65rem;
                }

                @media (max-width: 640px) {
                    .home-album-search-banner {
                        padding: 2.25rem 1.25rem;
                        min-height: 300px;
                        border-radius: 12px;
                        margin: 1.25rem 0 2rem;
                    }

                    .home-search-subtitle {
                        font-size: 0.92rem;
                        margin-bottom: 1.25rem;
                    }

                    .home-search-form {
                        padding: 5px 5px 5px 12px;
                        gap: 8px;
                    }

                    .home-search-input {
                        font-size: 0.9rem;
                        padding: 0.5rem 0;
                    }

                    .home-search-btn {
                        padding: 0.7rem 1rem;
                        font-size: 0.78rem;
                    }

                    .home-search-pro-link {
                        font-size: 0.82rem;
                    }
                }
            `}</style>
        </div>
    );
};

export default Home;
