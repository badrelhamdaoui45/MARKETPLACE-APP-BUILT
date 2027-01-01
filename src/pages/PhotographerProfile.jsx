import React, { useEffect, useState, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import Button from '../components/ui/Button';
import { ArrowLeft, ArrowRight, Camera, Images, Phone, Globe, Pencil, Loader2 } from 'lucide-react';

const PhotographerProfile = () => {
    const { name } = useParams();
    const { user, profile: authProfile, refreshProfile } = useAuth();
    const [photographer, setPhotographer] = useState(null);
    const [albums, setAlbums] = useState([]);
    const [loading, setLoading] = useState(true);
    const [stats, setStats] = useState({ albumCount: 0, photoCount: 0 });
    const [uploadingAvatar, setUploadingAvatar] = useState(false);
    const [uploadingBanner, setUploadingBanner] = useState(false);
    const avatarInputRef = useRef(null);
    const bannerInputRef = useRef(null);

    const canEdit = Boolean(
        user &&
        photographer &&
        (user.id === photographer.id || authProfile?.role === 'admin')
    );

    const handleAvatarUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file || !photographer?.id) return;
        setUploadingAvatar(true);
        try {
            const fileExt = file.name.split('.').pop();
            const filePath = `logos/${photographer.id}/logo_${Date.now()}.${fileExt}`;

            const { error: uploadError } = await supabase.storage
                .from('public-photos')
                .upload(filePath, file, { contentType: file.type });
            if (uploadError) throw uploadError;

            const { data: { publicUrl } } = supabase.storage
                .from('public-photos')
                .getPublicUrl(filePath);

            const { error: updateError } = await supabase
                .from('profiles')
                .update({ logo_url: publicUrl })
                .eq('id', photographer.id);
            if (updateError) throw updateError;

            setPhotographer((prev) => ({ ...prev, logo_url: publicUrl }));
            if (user?.id === photographer.id && refreshProfile) refreshProfile();
        } catch (err) {
            console.error('Avatar upload error:', err);
            alert('Failed to update profile icon: ' + err.message);
        } finally {
            setUploadingAvatar(false);
            e.target.value = '';
        }
    };

    const handleBannerUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file || !photographer?.id) return;
        setUploadingBanner(true);
        try {
            const fileExt = file.name.split('.').pop();
            const filePath = `profile-banners/${photographer.id}/banner_${Date.now()}.${fileExt}`;

            const { error: uploadError } = await supabase.storage
                .from('public-photos')
                .upload(filePath, file, { contentType: file.type });
            if (uploadError) throw uploadError;

            const { data: { publicUrl } } = supabase.storage
                .from('public-photos')
                .getPublicUrl(filePath);

            const { error: updateError } = await supabase
                .from('profiles')
                .update({ banner_url: publicUrl })
                .eq('id', photographer.id);
            if (updateError) throw updateError;

            setPhotographer((prev) => ({ ...prev, banner_url: publicUrl }));
            if (user?.id === photographer.id && refreshProfile) refreshProfile();
        } catch (err) {
            console.error('Banner upload error:', err);
            if (err.message?.includes('banner_url')) {
                alert('Please run supabase/migration_profile_banner.sql in Supabase SQL Editor first.');
            } else {
                alert('Failed to update background banner: ' + err.message);
            }
        } finally {
            setUploadingBanner(false);
            e.target.value = '';
        }
    };

    useEffect(() => {
        fetchPhotographerData();
    }, [name]);

    const fetchPhotographerData = async () => {
        try {
            const decodedParam = decodeURIComponent(name);
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decodedParam);

            let photographerData = null;

            // 1. Find matching profile(s)
            if (isUuid) {
                const { data } = await supabase
                    .from('profiles')
                    .select('*')
                    .eq('id', decodedParam)
                    .maybeSingle();
                photographerData = data;
            }

            if (!photographerData) {
                const normalized = decodedParam.trim().replace(/-/g, ' ');
                const { data: candidates, error: candErr } = await supabase
                    .from('profiles')
                    .select('*')
                    .ilike('full_name', normalized);

                if (!candErr && candidates && candidates.length > 0) {
                    // Prefer a creator/admin profile that actually owns published albums
                    if (candidates.length === 1) {
                        photographerData = candidates[0];
                    } else {
                        const candidateIds = candidates.map(c => c.id);
                        const { data: albumOwners } = await supabase
                            .from('albums')
                            .select('photographer_id')
                            .in('photographer_id', candidateIds)
                            .eq('is_published', true);

                        const ownerSet = new Set((albumOwners || []).map(a => a.photographer_id));
                        photographerData =
                            candidates.find(c => ownerSet.has(c.id) && c.role === 'creator') ||
                            candidates.find(c => ownerSet.has(c.id)) ||
                            candidates.find(c => c.role === 'creator') ||
                            candidates.find(c => c.role === 'admin') ||
                            candidates[0];
                    }
                }
            }

            if (!photographerData) {
                setLoading(false);
                return;
            }

            setPhotographer(photographerData);

            // 2. Fetch Published Albums
            const { data: albumsData, error: albumsError } = await supabase
                .from('albums')
                .select('*')
                .eq('photographer_id', photographerData.id)
                .eq('is_published', true)
                .order('created_at', { ascending: false });

            if (albumsError) throw albumsError;
            setAlbums(albumsData || []);

            // 3. Calculate Stats
            const albumCount = albumsData?.length || 0;
            let photoCount = 0;

            if (albumsData && albumsData.length > 0) {
                const albumIds = albumsData.map(a => a.id);
                const { count } = await supabase
                    .from('photos')
                    .select('*', { count: 'exact', head: true })
                    .in('album_id', albumIds);
                photoCount = count || 0;
            }

            setStats({ albumCount, photoCount });

        } catch (error) {
            console.error('Error fetching photographer data:', error);
        } finally {
            setLoading(false);
        }
    };

    if (loading) {
        return (
            <div className="profile-loading-screen" style={{
                padding: '10rem 2rem',
                textAlign: 'center',
                background: 'linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%)',
                minHeight: '100vh'
            }}>
                <div className="spinner" style={{
                    width: '40px',
                    height: '40px',
                    border: '4px solid rgba(59, 130, 246, 0.1)',
                    borderTopColor: 'var(--primary-blue)',
                    borderRadius: '50%',
                    margin: '0 auto 1.5rem',
                    animation: 'spin 1s linear infinite'
                }}></div>
                <p style={{ color: 'var(--text-secondary)', fontWeight: '600' }}>Loading photographer profile...</p>
                <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
            </div>
        );
    }

    if (!photographer) {
        return (
            <div className="profile-error-screen" style={{
                padding: '8rem 2rem',
                textAlign: 'center',
                background: 'linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%)',
                minHeight: '100vh'
            }}>
                <div style={{ maxWidth: '400px', margin: '0 auto', background: 'white', padding: '3rem', borderRadius: '24px', boxShadow: 'var(--shadow-xl)' }}>
                    <div style={{ width: '80px', height: '80px', background: '#fee2e2', color: '#ef4444', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
                        <Camera size={40} />
                    </div>
                    <h2 style={{ fontSize: '1.5rem', fontWeight: '800', marginBottom: '1rem' }}>Creator not found</h2>
                    <p style={{ color: 'var(--text-secondary)', marginBottom: '2rem' }}>The profile you are looking for might have been moved or renamed.</p>
                    <Link to="/albums">
                        <Button variant="orange" style={{ width: '100%', background: '#F5A623', color: '#0A162B', border: 'none', fontWeight: 800 }}>Explore Marketplace</Button>
                    </Link>
                </div>
            </div>
        );
    }


    return (
        <div className="profile-container">
            {/* Photographer Header */}
            <div className="profile-header-card">
                <div
                    className="header-bg-gradient"
                    style={
                        photographer.banner_url
                            ? {
                                backgroundImage: `linear-gradient(to top, rgba(10, 22, 43, 0.55) 0%, rgba(10, 22, 43, 0.15) 100%), url(${photographer.banner_url})`,
                                backgroundSize: 'cover',
                                backgroundPosition: 'center',
                                opacity: 1,
                            }
                            : undefined
                    }
                >
                    {canEdit && (
                        <>
                            <button
                                type="button"
                                className="edit-banner-btn"
                                onClick={() => bannerInputRef.current?.click()}
                                disabled={uploadingBanner}
                                title="Edit background banner"
                            >
                                {uploadingBanner ? <Loader2 size={14} className="profile-spin" /> : <Camera size={14} />}
                                <span>{uploadingBanner ? 'Uploading...' : 'Edit Banner'}</span>
                            </button>
                            <input
                                ref={bannerInputRef}
                                type="file"
                                accept="image/*"
                                hidden
                                onChange={handleBannerUpload}
                            />
                        </>
                    )}
                </div>

                <div className="header-content">
                    <div className="photographer-avatar-wrap">
                        <div className="photographer-avatar-large">
                            {photographer.logo_url ? (
                                <img src={photographer.logo_url} alt={photographer.full_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            ) : (
                                photographer.full_name?.charAt(0).toUpperCase() || 'P'
                            )}
                        </div>
                        {canEdit && (
                            <>
                                <button
                                    type="button"
                                    className="edit-avatar-btn"
                                    onClick={() => avatarInputRef.current?.click()}
                                    disabled={uploadingAvatar}
                                    title="Edit profile icon"
                                    aria-label="Edit profile icon"
                                >
                                    {uploadingAvatar ? <Loader2 size={14} className="profile-spin" /> : <Pencil size={14} />}
                                </button>
                                <input
                                    ref={avatarInputRef}
                                    type="file"
                                    accept="image/*"
                                    hidden
                                    onChange={handleAvatarUpload}
                                />
                            </>
                        )}
                    </div>
                    <div className="photographer-main-info">
                        <h1 className="photographer-name">{photographer.full_name}</h1>
                        <p className="photographer-email">{photographer.email}</p>

                        {photographer.bio && (
                            <p className="photographer-bio">{photographer.bio}</p>
                        )}

                        <div className="photographer-social-links">
                            {photographer.country && (
                                <span className="social-link country-badge">
                                    <Globe size={16} /> {photographer.country}
                                </span>
                            )}
                            {photographer.whatsapp && (
                                <a href={`https://wa.me/${photographer.whatsapp.replace(/\s+/g, '')}`} target="_blank" rel="noopener noreferrer" className="social-link whatsapp">
                                    <Phone size={16} /> WhatsApp
                                </a>
                            )}
                            {photographer.website && (
                                <a href={photographer.website.startsWith('http') ? photographer.website : `https://${photographer.website}`} target="_blank" rel="noopener noreferrer" className="social-link website">
                                    <Globe size={16} /> Website
                                </a>
                            )}
                        </div>
                    </div>

                    {/* Stats */}
                    <div className="photographer-stats">
                        <div className="stat-item">
                            <span className="stat-value">{stats.albumCount}</span>
                            <span className="stat-label">Albums</span>
                        </div>
                        <div className="stat-divider"></div>
                        <div className="stat-item">
                            <span className="stat-value">{stats.photoCount}</span>
                            <span className="stat-label">Photos</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Albums Section */}
            <div className="albums-section-container">
                <div className="section-header">
                    <h2 className="section-title">Published Albums</h2>
                    <Link to="/albums" className="back-to-market">
                        <span className="icon"><ArrowLeft size={18} /></span> Albums
                    </Link>
                </div>

                {albums.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-icon"><Images size={64} strokeWidth={1} /></div>
                        <p className="empty-text">
                            This photographer hasn't published any albums yet.
                        </p>
                    </div>
                ) : (
                    <div className="profile-albums-grid">
                        {albums.map(album => (
                            <Link
                                key={album.id}
                                to={`/albums/${encodeURIComponent(photographer.full_name)}/${encodeURIComponent(album.slug || album.title)}`}
                                className="album-card-link"
                            >
                                <div className="profile-album-card">
                                    <div className="album-card-image">
                                        {album.cover_image_url ? (
                                            <img src={album.cover_image_url} alt={album.title} loading="lazy" />
                                        ) : (
                                            <div className="no-cover"><Camera size={48} strokeWidth={1} /></div>
                                        )}

                                        {album.pre_inscription_enabled && (
                                            <div style={{
                                                position: 'absolute',
                                                top: '1rem',
                                                left: '1rem',
                                                background: '#f97316',
                                                color: 'white',
                                                padding: '0.4rem 0.8rem',
                                                borderRadius: '6px',
                                                fontSize: '0.7rem',
                                                fontWeight: 800,
                                                zIndex: 5
                                            }}>PRÉ-INSCRIPTION</div>
                                        )}
                                        {album.is_free && (
                                            <div style={{
                                                position: 'absolute',
                                                top: '1rem',
                                                right: '1rem',
                                                background: '#10b981',
                                                color: 'white',
                                                padding: '0.4rem 0.8rem',
                                                borderRadius: '6px',
                                                fontSize: '0.7rem',
                                                fontWeight: 800,
                                                zIndex: 5
                                            }}>GRATUIT</div>
                                        )}
                                    </div>

                                    <div className="album-card-info">
                                        <h3 className="album-title">{album.title}</h3>
                                        <p className="album-desc">
                                            {album.description || 'Professional collection'}
                                        </p>
                                    </div>
                                </div>
                            </Link>
                        ))}
                    </div>
                )}
            </div>

            <style>{`
                .profile-container {
                    padding: 0 4rem;
                    max-width: 1800px;
                    margin: 0 auto;
                    width: 100%;
                    text-align: left;
                }

                .profile-header-card {
                    position: relative;
                    background: var(--bg-primary);
                    border-radius: 14px;
                    overflow: hidden;
                    border: 1px solid var(--border-light);
                    margin-bottom: 1.75rem;
                    box-shadow: var(--shadow-md);
                    width: 100%;
                }

                .header-bg-gradient {
                    position: relative;
                    height: 135px;
                    background: linear-gradient(135deg, var(--primary-blue) 0%, var(--secondary-cyan) 100%);
                    opacity: 0.95;
                }

                .edit-banner-btn {
                    position: absolute;
                    top: 12px;
                    right: 14px;
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    background: rgba(10, 22, 43, 0.72);
                    color: #ffffff;
                    border: 1px solid rgba(255, 255, 255, 0.25);
                    border-radius: 6px;
                    padding: 6px 11px;
                    font-size: 0.74rem;
                    font-weight: 700;
                    cursor: pointer;
                    backdrop-filter: blur(6px);
                    transition: background 0.2s, transform 0.15s;
                    z-index: 6;
                }

                .edit-banner-btn:hover:not(:disabled) {
                    background: rgba(10, 22, 43, 0.92);
                    transform: translateY(-1px);
                }

                .edit-banner-btn:disabled {
                    opacity: 0.7;
                    cursor: wait;
                }

                .header-content {
                    padding: 0 1.5rem 1.25rem;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    margin-top: -50px;
                    text-align: center;
                    width: 100%;
                }

                .photographer-avatar-wrap {
                    position: relative;
                    width: 96px;
                    height: 96px;
                    margin-bottom: 0.65rem;
                    z-index: 5;
                }

                .photographer-avatar-large {
                    width: 96px;
                    height: 96px;
                    border-radius: 50%;
                    background: var(--bg-primary);
                    border: 3px solid var(--bg-primary);
                    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.14);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 2.5rem;
                    font-weight: 800;
                    color: var(--primary-blue);
                    position: relative;
                    overflow: hidden;
                }

                .edit-avatar-btn {
                    position: absolute;
                    bottom: 0;
                    right: 0;
                    width: 30px;
                    height: 30px;
                    border-radius: 50%;
                    border: 2px solid #ffffff;
                    background: #F5A623;
                    color: #ffffff;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    cursor: pointer;
                    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
                    transition: transform 0.15s, background 0.2s;
                }

                .edit-avatar-btn:hover:not(:disabled) {
                    background: #d98c10;
                    transform: scale(1.08);
                }

                .profile-spin {
                    animation: profileSpin 0.9s linear infinite;
                }

                @keyframes profileSpin {
                    from { transform: rotate(0deg); }
                    to { transform: rotate(360deg); }
                }

                .photographer-main-info {
                    margin-bottom: 0.85rem;
                    width: 100%;
                    max-width: 720px;
                }

                .photographer-name {
                    font-size: clamp(1.45rem, 3.5vw, 2rem);
                    font-weight: 800;
                    color: var(--text-primary);
                    margin-bottom: 0.15rem;
                    width: 100%;
                }

                .photographer-email {
                    color: var(--text-secondary);
                    font-size: 0.88rem;
                    margin-bottom: 0.5rem;
                }

                .photographer-bio {
                    max-width: 560px;
                    margin: 0 auto 0.65rem;
                    color: var(--text-secondary);
                    line-height: 1.5;
                    font-size: 0.88rem;
                }

                .photographer-social-links {
                    display: flex;
                    gap: 0.5rem;
                    justify-content: center;
                    margin-bottom: 0.65rem;
                    flex-wrap: wrap;
                }

                .country-badge {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    padding: 0.5rem 1rem;
                    border-radius: var(--radius-full);
                    font-size: var(--font-size-sm);
                    font-weight: 600;
                    background: #f1f5f9;
                    color: #64748b;
                    border: 1px solid #e2e8f0;
                }

                .social-link {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    padding: 0.5rem 1rem;
                    border-radius: var(--radius-full);
                    font-size: var(--font-size-sm);
                    font-weight: 600;
                    text-decoration: none;
                    transition: all 0.2s ease;
                }

                .social-link.whatsapp {
                    background: #25d366;
                    color: white;
                }

                .social-link.website {
                    background: var(--primary-blue);
                    color: white;
                }

                .social-link:hover {
                    transform: translateY(-2px);
                    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
                }

                .photographer-stats {
                    display: inline-flex;
                    align-items: center;
                    background: var(--bg-secondary);
                    padding: 0.55rem 1.5rem;
                    border-radius: 10px;
                    gap: 1.5rem;
                }

                .stat-item {
                    display: flex;
                    flex-direction: column;
                }

                .stat-value {
                    font-size: var(--font-size-2xl);
                    font-weight: 800;
                    color: var(--text-primary);
                    line-height: 1;
                }

                .stat-label {
                    font-size: var(--font-size-xs);
                    text-transform: uppercase;
                    letter-spacing: 0.05em;
                    color: var(--text-tertiary);
                    font-weight: 600;
                    margin-top: 4px;
                }

                .stat-divider {
                    width: 1px;
                    height: 40px;
                    background: var(--border-light);
                }

                .albums-section-container {
                    width: 100%;
                }

                .section-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: var(--spacing-xl);
                    width: 100%;
                }

                .section-title {
                    font-size: var(--font-size-2xl);
                    font-weight: 800;
                }

                .back-to-market {
                    display: flex;
                    align-items: center;
                    gap: var(--spacing-sm);
                    color: var(--primary-blue);
                    text-decoration: none;
                    font-weight: 600;
                    font-size: var(--font-size-sm);
                    transition: transform var(--transition-fast);
                }

                .back-to-market:hover {
                    transform: translateX(-4px);
                }

                .profile-albums-grid {
                    column-count: 4;
                    column-gap: 1.5rem;
                    margin-top: 2rem;
                    width: 100%;
                }

                .album-card-link {
                    text-decoration: none;
                    color: inherit;
                    display: block;
                }

                .profile-album-card {
                    background: var(--bg-primary);
                    border-radius: 8px;
                    overflow: hidden;
                    border: 1px solid var(--border-light);
                    transition: all 0.3s ease;
                    display: inline-block; /* Essential for column-count masonry */
                    width: 100%;
                    margin-bottom: 1.5rem;
                    break-inside: avoid;
                }

                .profile-album-card:hover {
                    box-shadow: var(--shadow-lg);
                    transform: translateY(-4px);
                    border-color: var(--border-subtle);
                }

                .album-card-image {
                    background: var(--bg-tertiary);
                    position: relative;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }

                .album-card-image img {
                    width: 100%;
                    height: auto;
                    display: block;
                }

                .album-price-overlay {
                    position: absolute;
                    bottom: var(--spacing-md);
                    right: var(--spacing-md);
                }



                .album-card-info {
                    padding: var(--spacing-lg);
                    flex: 1;
                    display: flex;
                    flex-direction: column;
                }

                .album-title {
                    font-size: var(--font-size-xl);
                    margin-bottom: var(--spacing-xs);
                    color: var(--text-primary);
                }

                .album-desc {
                    color: var(--text-secondary);
                    font-size: var(--font-size-sm);
                    margin-bottom: var(--spacing-lg);
                    display: -webkit-box;
                    -webkit-line-clamp: 2;
                    -webkit-box-orient: vertical;
                    overflow: hidden;
                }

                .album-card-action {
                    margin-top: auto;
                    display: flex;
                    align-items: center;
                    gap: var(--spacing-sm);
                    font-size: var(--font-size-sm);
                    font-weight: 700;
                    color: var(--primary-blue);
                    text-transform: uppercase;
                    letter-spacing: 0.05em;
                }

                .album-card-action .arrow {
                    transition: transform var(--transition-base);
                    display: flex;
                    align-items: center;
                }

                .profile-album-card:hover .album-card-action .arrow {
                    transform: translateX(6px);
                }

                .empty-state {
                    text-align: center;
                    padding: 6rem var(--spacing-xl);
                    background: var(--bg-tertiary);
                    border-radius: var(--radius-2xl);
                    color: var(--text-tertiary);
                }

                .empty-icon {
                    color: var(--text-tertiary);
                    margin-bottom: var(--spacing-md);
                    display: flex;
                    justify-content: center;
                }
                
                .no-cover {
                    color: var(--text-tertiary);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    width: 100%;
                    padding: 3rem 0;
                }

                @media (max-width: 1280px) {
                     .profile-albums-grid {
                        column-count: 3;
                    }
                }

                @media (max-width: 1024px) {
                    .profile-albums-grid {
                        column-count: 2;
                    }
                }

                @media (max-width: 768px) {
                    .profile-container {
                        padding: 0 1rem;
                    }
                    .header-content {
                        padding: 0 var(--spacing-md) var(--spacing-xl);
                    }
                    .photographer-stats {
                        padding: var(--spacing-md) var(--spacing-lg);
                        gap: var(--spacing-lg);
                    }
                    .profile-albums-grid {
                        column-count: 1;
                        column-gap: 0;
                        margin-top: 1.5rem;
                    }
                }
            `}</style>
        </div>
    );
};

export default PhotographerProfile;
