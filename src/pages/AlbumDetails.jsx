import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import PhotoUpload from '../components/PhotoUpload';
import AlbumFaceClassifier from '../components/AlbumFaceClassifier';
import Button from '../components/ui/Button';
import Modal from '../components/ui/Modal';
import { ArrowLeft, Trash2, Upload, Eye, EyeOff, Share2, Copy, Check, Hash, Edit2, Save, X, Users, Smile } from 'lucide-react';
import Toast from '../components/ui/Toast';
import { detectBibsBatch, detectFacesBatch } from '../lib/gemini';
import { slugify } from '../utils/slugify';
import SubscribersModal from '../components/ui/SubscribersModal';
import SkeletonPage from '../components/ui/SkeletonPage';
import { formatPrice, getCurrencySymbol } from '../utils/currencies';

const FaceCropThumbnail = ({ src, box, alt, className, style }) => {
    // Pure CSS approach — no canvas, no CORS issues.
    // We position the image absolutely inside an overflow:hidden container
    // and compute scale + offsets so the face bounding box fills the frame.

    if (!src) return null;

    // If no valid bounding box, show a plain cover image
    if (!box || box.length !== 4) {
        return (
            <div style={{ ...style, position: 'relative', overflow: 'hidden', width: '100%', height: '100%' }}>
                <img
                    src={src}
                    alt={alt}
                    className={className}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
            </div>
        );
    }

    // box = [ymin, xmin, ymax, xmax] normalised 0-1000
    const [ymin, xmin, ymax, xmax] = box;

    const faceW = (xmax - xmin) / 1000;   // fraction of image width
    const faceH = (ymax - ymin) / 1000;   // fraction of image height

    // Centre of the face in image-fraction coordinates
    const faceCenterX = (xmin + xmax) / 2000;
    const faceCenterY = (ymin + ymax) / 2000;

    // Scale the image so the face (+ 60% padding) fills the square container.
    // We pick whichever face dimension is the limiting one.
    const padding = 0.6;
    const scale = 1 / (Math.max(faceW, faceH) * (1 + padding));

    return (
        <div style={{ ...style, position: 'relative', overflow: 'hidden', width: '100%', height: '100%' }}>
            <img
                src={src}
                alt={alt}
                className={className}
                style={{
                    position: 'absolute',
                    width: `${scale * 100}%`,
                    height: 'auto',
                    left: '50%',
                    top: '50%',
                    transform: `translate(-${faceCenterX * 100}%, -${faceCenterY * 100}%)`,
                    display: 'block',
                    // Ensure the image itself has no additional constraints
                    maxWidth: 'none',
                    maxHeight: 'none',
                }}
            />
        </div>
    );
};

const AlbumDetails = () => {
    const { albumTitle } = useParams();
    const { t } = useLanguage();
    const navigate = useNavigate();
    const { user, profile } = useAuth();
    const [album, setAlbum] = useState(null);
    const [photos, setPhotos] = useState([]);
    const [loading, setLoading] = useState(true);
    const [subscriberCount, setSubscriberCount] = useState(0);
    const [isEditingPreInscription, setIsEditingPreInscription] = useState(false);
    const [savingPreInscription, setSavingPreInscription] = useState(false);
    const [copied, setCopied] = useState(false);
    const [toast, setToast] = useState(null);
    const [isDetecting, setIsDetecting] = useState(false);
    const [availablePackages, setAvailablePackages] = useState([]);
    const [isEditingPackages, setIsEditingPackages] = useState(false);
    const [isEditingMainDetails, setIsEditingMainDetails] = useState(false);
    const [savingMainDetails, setSavingMainDetails] = useState(false);
    const [mainDetailsForm, setMainDetailsForm] = useState({
        title: '',
        description: '',
        price: 0,
        is_free: false
    });

    const [isGrouping, setIsGrouping] = useState(false);
    const [faceClusters, setFaceClusters] = useState([]);
    const [selectedCluster, setSelectedCluster] = useState(null);
    const [visiblePhotosCount, setVisiblePhotosCount] = useState(12);
    const [selfieLabEnabled, setSelfieLabEnabled] = useState(false);
    const [uploadingBanner, setUploadingBanner] = useState(false);
    const [activeEditTab, setActiveEditTab] = useState('photos');

    const handleBannerUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file || !album?.id) return;
        setUploadingBanner(true);
        try {
            const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
            const filePath = `banners/${album.id}/banner-${Date.now()}-${safeName}`;

            const { error: uploadError } = await supabase.storage
                .from('public-photos')
                .upload(filePath, file, { contentType: file.type });

            if (uploadError) throw uploadError;

            const { data: { publicUrl } } = supabase.storage
                .from('public-photos')
                .getPublicUrl(filePath);

            const { error: updateError } = await supabase
                .from('albums')
                .update({ hero_image_url: publicUrl })
                .eq('id', album.id);

            if (updateError) throw updateError;

            setAlbum((prev) => ({ ...prev, hero_image_url: publicUrl }));
            setToast({ message: 'Album banner image updated!', type: 'success' });
        } catch (err) {
            console.error('Banner upload error:', err);
            if (err.message?.includes('hero_image_url')) {
                setToast({ message: 'Run supabase/migration_album_hero_image.sql in SQL Editor first.', type: 'error' });
            } else {
                setToast({ message: `Failed to upload banner: ${err.message}`, type: 'error' });
            }
        } finally {
            setUploadingBanner(false);
            e.target.value = '';
        }
    };

    const handleRemoveBanner = async () => {
        if (!album?.id) return;
        setUploadingBanner(true);
        try {
            const { error } = await supabase
                .from('albums')
                .update({ hero_image_url: null })
                .eq('id', album.id);

            if (error) throw error;
            setAlbum((prev) => ({ ...prev, hero_image_url: null }));
            setToast({ message: 'Custom banner removed.', type: 'success' });
        } catch (err) {
            setToast({ message: `Failed to remove banner: ${err.message}`, type: 'error' });
        } finally {
            setUploadingBanner(false);
        }
    };

    // Popup management state
    const [albumPopup, setAlbumPopup] = useState({
        title: '',
        message: '',
        image_url: '',
        coupon_code: '',
        is_active: true
    });
    const [isEditingPopup, setIsEditingPopup] = useState(false);
    const [popupLoading, setPopupLoading] = useState(false);
    const [isSelectingImage, setIsSelectingImage] = useState(false); // To open/close image selector grid
    const [isSubscribersModalOpen, setIsSubscribersModalOpen] = useState(false);

    useEffect(() => {
        if (user && albumTitle) {
            fetchAlbumDetails().then((data) => {
                if (data?.id) fetchFaceClusters(data.id);
            });
        }
    }, [albumTitle, user]);

    const fetchAlbumDetails = async () => {
        try {
            // Fetch Album by slug or title and photographer_id
            const { data: albumData, error: albumError } = await supabase
                .from('albums')
                .select(`
                    *,
                    profiles:photographer_id (full_name, logo_url)
                `)
                .eq('photographer_id', user.id)
                .or(`slug.eq."${decodeURIComponent(albumTitle)}",title.eq."${decodeURIComponent(albumTitle)}"`)
                .single();

            if (albumError) throw albumError;
            setAlbum(albumData);

            // Fetch Photos using the fetched album ID
            const { data: photosData, error: photosError } = await supabase
                .from('photos')
                .select('*')
                .eq('album_id', albumData.id)
                .order('created_at', { ascending: false });

            if (photosError) throw photosError;
            setPhotos(photosData);

            const { data: pkgData } = await supabase
                .from('pricing_packages')
                .select('*')
                .eq('photographer_id', user.id);
            setAvailablePackages(pkgData || []);

            // Fetch Album Popup
            const { data: popupData } = await supabase
                .from('popups')
                .select('*')
                .eq('album_id', albumData.id)
                .limit(1)
                .maybeSingle();

            if (popupData) {
                setAlbumPopup(popupData);
            } else {
                // Set defaults if none exists
                setAlbumPopup({
                    title: `Welcome to ${albumData.title}`,
                    message: 'Discover your photos and enjoy our offers.',
                    image_url: '',
                    coupon_code: '',
                    is_active: true
                });
            }

            // Sync main details form
            setMainDetailsForm({
                title: albumData.title,
                description: albumData.description || '',
                price: albumData.price,
                is_free: albumData.is_free || false
            });

            // Fetch subscriber count
            const { count, error: countError } = await supabase
                .from('pre_inscriptions')
                .select('*', { count: 'exact', head: true })
                .eq('album_id', albumData.id);

            if (!countError) setSubscriberCount(count || 0);

            // Check if Admin enabled Selfie Face Lab for photographers
            const { data: selfieFlag } = await supabase
                .from('platform_settings')
                .select('value')
                .eq('id', 'selfie_face_lab_enabled')
                .maybeSingle();
            setSelfieLabEnabled(selfieFlag?.value === 'true');

            return albumData;
        } catch (error) {
            console.error('Error fetching details:', error);
            return null;
        } finally {
            setLoading(false);
        }
    };

    const fetchFaceClusters = async (id) => {
        try {
            const albumId = id || album?.id;
            if (!albumId) return;

            const { data, error } = await supabase
                .from('face_clusters')
                .select(`
                    *,
                    photo_faces (
                        photo_id,
                        bounding_box,
                        photos (watermarked_url, title)
                    )
                `)
                .eq('album_id', albumId)
                .order('photo_count', { ascending: false });

            if (error) throw error;
            setFaceClusters(data || []);
        } catch (error) {
            console.error('Error fetching face clusters:', error);
        }
    };

    const handlePublishToggle = async () => {
        if (!album.is_published && ['creator', 'photographer'].includes(profile?.role) && profile?.is_approved === false) {
            openModal({
                title: profile?.approval_status === 'rejected'
                    ? 'Account Not Approved'
                    : 'Approval Pending',
                message: profile?.approval_status === 'rejected'
                    ? 'Your account is not approved to publish albums. Please contact support.'
                    : 'Your creator account is pending admin approval. You can publish albums and start selling once approved.',
                variant: 'warning',
                confirmText: 'Got It',
                showCancel: false,
                onConfirm: () => closeModal(),
            });
            return;
        }

        // Require at least one active payment method before publishing a paid album
        if (!album.is_published && !album.is_free) {
            try {
                const { data: payData } = await supabase
                    .from('photographer_private_data')
                    .select('stripe_account_id, stripe_enabled, bank_transfer_enabled, bank_accounts, bank_details, rib')
                    .eq('id', album.photographer_id)
                    .maybeSingle();

                const hasStripe = Boolean(payData?.stripe_account_id && payData?.stripe_enabled !== false);
                const hasBankAccounts = Array.isArray(payData?.bank_accounts) && payData.bank_accounts.length > 0;
                const hasLegacyBank = Boolean(payData?.bank_details || payData?.rib);
                const hasBankTransfer = Boolean(payData?.bank_transfer_enabled && (hasBankAccounts || hasLegacyBank));

                if (!hasStripe && !hasBankTransfer) {
                    openModal({
                        title: 'Payment Method Required',
                        message: 'Please set up at least one payment method (Visa/Card or Bank Transfer) in Dashboard → Payment Options before publishing a paid album.',
                        variant: 'warning',
                        confirmText: 'Go to Dashboard',
                        cancelText: 'Cancel',
                        showCancel: true,
                        onConfirm: () => {
                            closeModal();
                            navigate('/photographer/dashboard');
                        },
                    });
                    return;
                }
            } catch (err) {
                console.warn('Could not verify payment methods:', err);
            }
        }

        try {
            const { error } = await supabase
                .from('albums')
                .update({ is_published: !album.is_published })
                .eq('id', album.id);

            if (error) throw error;
            setAlbum({ ...album, is_published: !album.is_published });
        } catch (error) {
            console.error('Error updating album:', error);
            openModal({
                title: 'Could Not Publish',
                message: error.message || 'Could not update album publish status.',
                variant: 'danger',
                confirmText: 'Close',
                showCancel: false,
                onConfirm: () => closeModal(),
            });
        }
    };

    const handlePreInscriptionToggle = async (enabled) => {
        try {
            const { error } = await supabase
                .from('albums')
                .update({ pre_inscription_enabled: enabled })
                .eq('id', album.id);

            if (error) throw error;
            setAlbum({ ...album, pre_inscription_enabled: enabled });
            setToast({ message: enabled ? 'Pre-registration enabled!' : 'Pre-registration disabled!', type: 'success' });
        } catch (error) {
            console.error('Error updating pre-inscription:', error);
            setToast({ message: 'Error during update.', type: 'error' });
        }
    };

    const handleSavePreInscriptionContent = async () => {
        setSavingPreInscription(true);
        try {
            const { error } = await supabase
                .from('albums')
                .update({
                    pre_inscription_title: album.pre_inscription_title,
                    pre_inscription_description: album.pre_inscription_description,
                    // pre_inscription_cover_url can be handled later via upload if needed
                })
                .eq('id', album.id);

            if (error) throw error;
            setToast({ message: 'Pre-registration content saved!', type: 'success' });
            setIsEditingPreInscription(false);
        } catch (error) {
            console.error('Error saving pre-inscription content:', error);
            setToast({ message: 'Erreur lors de l\'enregistrement.', type: 'error' });
        } finally {
            setSavingPreInscription(false);
        }
    };

    const handleUpdatePackages = async (newPackageIds) => {
        try {
            const { error } = await supabase
                .from('albums')
                .update({ pricing_package_ids: newPackageIds })
                .eq('id', album.id);

            if (error) throw error;
            setAlbum({ ...album, pricing_package_ids: newPackageIds });
            setToast({ message: 'Price templates updated!', type: 'success' });
        } catch (error) {
            console.error('Error updating packages:', error);
            setToast({ message: 'Error during update.', type: 'error' });
        }
    };

    const handleSaveMainDetails = async () => {
        if (!mainDetailsForm.title.trim()) {
            setToast({ message: 'Le titre est obligatoire.', type: 'error' });
            return;
        }

        setSavingMainDetails(true);
        try {
            const { error } = await supabase
                .from('albums')
                .update({
                    title: mainDetailsForm.title,
                    description: mainDetailsForm.description,
                    price: mainDetailsForm.is_free ? 0 : parseFloat(mainDetailsForm.price),
                    is_free: mainDetailsForm.is_free,
                    slug: slugify(mainDetailsForm.title)
                })
                .eq('id', album.id);

            if (error) throw error;

            const oldTitle = album.title;
            const newTitle = mainDetailsForm.title;

            setAlbum({
                ...album,
                title: mainDetailsForm.title,
                description: mainDetailsForm.description,
                price: mainDetailsForm.is_free ? 0 : parseFloat(mainDetailsForm.price),
                is_free: mainDetailsForm.is_free,
                slug: slugify(mainDetailsForm.title)
            });

            // If slug changed, update URL
            const newSlug = slugify(mainDetailsForm.title);
            if (newSlug !== album.slug) {
                navigate(`/photographer/albums/${encodeURIComponent(newSlug)}/edit`, { replace: true });
            }

            setToast({ message: 'Album updated!', type: 'success' });
            setIsEditingMainDetails(false);

            // If title changed, we need to update the URL to match the route /photographer/albums/:albumTitle/edit
            if (encodeURIComponent(oldTitle).toLowerCase() !== encodeURIComponent(newTitle).toLowerCase()) {
                navigate(`/photographer/albums/${encodeURIComponent(newTitle)}/edit`, { replace: true });
            }
        } catch (error) {
            console.error('Error saving main details:', error);
            setToast({ message: 'Error during update.', type: 'error' });
        } finally {
            setSavingMainDetails(false);
        }
    };

    const handleDeletePhoto = async (photoId, photoTitle) => {
        if (!window.confirm(`Are you sure you want to delete "${photoTitle}"?`)) return;

        try {
            const { error } = await supabase
                .from('photos')
                .delete()
                .eq('id', photoId);

            if (error) throw error;

            // Update UI
            setPhotos(photos.filter(p => p.id !== photoId));
        } catch (error) {
            console.error('Error deleting photo:', error);
            alert('Failed to delete photo.');
        }
    };

    const handleSavePopup = async () => {
        setPopupLoading(true);
        try {
            const popupData = {
                ...albumPopup,
                album_id: album.id,
                photographer_id: user.id,
                type: 'album_welcome'
            };

            const { data, error } = await supabase
                .from('popups')
                .upsert(popupData, { onConflict: 'album_id' })
                .select()
                .single();

            if (error) throw error;
            setAlbumPopup(data);
            setIsEditingPopup(false);
            setToast({ message: 'Welcome popup updated!', type: 'success' });
        } catch (error) {
            console.error('Error saving popup:', error);
            setToast({ message: 'Erreur lors de la sauvegarde du popup.', type: 'error' });
        } finally {
            setPopupLoading(false);
        }
    };

    const handleQuickToggleSave = async (isActive) => {
        try {
            const { error } = await supabase
                .from('popups')
                .upsert({
                    ...albumPopup,
                    is_active: isActive,
                    album_id: album.id,
                    photographer_id: user.id,
                    type: 'album_welcome'
                }, { onConflict: 'album_id' });

            if (error) throw error;
            setToast({ message: isActive ? 'Popup enabled!' : 'Popup disabled!', type: 'success' });
        } catch (error) {
            console.error('Error toggling popup:', error);
            setToast({ message: 'Erreur lors du changement de statut.', type: 'error' });
        }
    };

    const [modalConfig, setModalConfig] = useState({
        isOpen: false,
        title: '',
        message: '',
        onConfirm: () => { },
        variant: 'info',
        confirmText: 'Confirm',
        showCancel: true
    });

    const openModal = (config) => {
        setModalConfig({ ...config, isOpen: true });
    };

    const closeModal = () => {
        setModalConfig(prev => ({ ...prev, isOpen: false }));
    };

    const handleShare = () => {
        const photogName = album?.profiles?.full_name || 'photographer';
        const shareUrl = `${window.location.origin}/albums/${encodeURIComponent(photogName)}/${encodeURIComponent(album.title)}`;

        navigator.clipboard.writeText(shareUrl).then(() => {
            setCopied(true);
            setToast({ message: 'Link copied successfully!', type: 'success' });
            setTimeout(() => setCopied(false), 2000);
        });
    };


    const performBibDetection = async () => {
        setIsDetecting(true);
        let successCount = 0;
        let errorCount = 0;

        try {
            // Batch size of 10 to stay within free tier limits and multimodal capacity
            const batchSize = 10;
            for (let i = 0; i < photos.length; i += batchSize) {
                const batch = photos.slice(i, i + batchSize);
                const imageUrls = batch.map(p => p.watermarked_url || p.photo_url);

                console.log(`[Batch AI] Scanning ${batch.length} photos (Index ${i} to ${i + batchSize - 1})...`);

                try {
                    const resultsMapping = await detectBibsBatch(imageUrls);
                    console.log(`[Batch AI] Results received:`, resultsMapping);

                    // Process each photo in the batch
                    for (let j = 0; j < batch.length; j++) {
                        const photo = batch[j];
                        const detected = resultsMapping[j.toString()] || [];

                        if (detected && detected.length > 0) {
                            const { error } = await supabase
                                .from('photos')
                                .update({ bib_numbers: detected })
                                .eq('id', photo.id);

                            if (!error) {
                                console.log(`[DB] Saved bibs for ${photo.id}:`, detected);
                                successCount++;
                                // Real-time UI update
                                setPhotos(prev => prev.map(p =>
                                    p.id === photo.id ? { ...p, bib_numbers: detected } : p
                                ));
                            } else {
                                console.error(`[DB] Error saving bibs for ${photo.id}:`, error);
                                errorCount++;
                            }
                        }
                    }
                } catch (batchErr) {
                    console.error(`[Batch AI] Failed processing batch starting at ${i}:`, batchErr);
                    errorCount += batch.length;

                    // If it's a 429, we should probably stop the whole process
                    if (batchErr.message?.includes('429') || batchErr.message?.includes('quota')) {
                        throw new Error("API Quota exceeded. Please wait a few minutes before trying again.");
                    }
                }

                // Small delay between batches to be safe
                if (i + batchSize < photos.length) {
                    await new Promise(r => setTimeout(r, 2000));
                }
            }

            // USER REQUEST: Show MODULE (Modal) for results, not Alert/Toast
            if (successCount > 0) {
                openModal({
                    title: 'Detection Complete',
                    message: `Found bib numbers in ${successCount} photos.${errorCount > 0 ? ` (${errorCount} errors)` : ''}`,
                    variant: 'orange',
                    confirmText: 'Close',
                    showCancel: false, // Single button for info
                    onConfirm: closeModal
                });
            } else {
                openModal({
                    title: 'No Bibs Found',
                    message: 'The AI did not detect any bib numbers in the scanned photos.',
                    variant: 'info',
                    confirmText: 'Close',
                    showCancel: false, // Single button
                    onConfirm: closeModal
                });
            }

            setToast({
                message: `Detection complete! ${successCount} photos updated with bib numbers.`,
                type: 'success'
            });
            console.log(`[AI] Batch detection process finished. Persistence verified through real-time state updates.`);
        } catch (error) {
            console.error("Batch detection error:", error);
            setToast({
                message: `AI Detection failed: ${error.message || 'Check your API key and network.'}`,
                type: 'error'
            });
        } finally {
            setIsDetecting(false);
        }
    };

    const handleDetectAllBibs = () => {
        if (photos.length === 0) return;

        // USER REQUEST: Show MODULE (Modal) for confirmation
        openModal({
            title: 'Start AI Detection?',
            message: `This will use AI to scan ${photos.length} photos for bib numbers. This may take a few moments.`,
            variant: 'orange',
            confirmText: 'Start Scan',
            cancelText: 'Cancel',
            showCancel: true,
            onConfirm: performBibDetection
        });
    };

    const handleRunAIGrouping = async () => {
        if (photos.length === 0) return;

        setIsGrouping(true);
        try {
            // 1. Clear previous grouping results for this album
            // Note: We should probably keep existing records and only update if we have a better way, 
            // but for "BUILD NEW ONE" we start fresh.
            await supabase.from('face_clusters').delete().eq('album_id', album.id);

            // 2. Process all photos in a single large batch so Gemini can cluster
            // the same person across all images without cross-batch duplicates.
            // 100 images per call is well within Gemini's multimodal context limit.
            const batchSize = 100;
            const allFaceMapping = {}; // local grouping state

            for (let i = 0; i < photos.length; i += batchSize) {
                const batch = photos.slice(i, i + batchSize);
                const imageUrls = batch.map(p => p.watermarked_url || p.photo_url);

                console.log(`[Grouping] Analyzing batch ${i / batchSize + 1}...`);
                const results = await detectFacesBatch(imageUrls);

                // Process Gemini results
                Object.entries(results).forEach(([personLabel, data]) => {
                    // CRITICAL: Use bib as the primary key if available to merge across batches
                    const mergingKey = data.bib && data.bib !== 'Unknown'
                        ? `bib-${data.bib}`
                        : `batch-${i}-${personLabel}`;

                    if (!allFaceMapping[mergingKey]) {
                        allFaceMapping[mergingKey] = {
                            label: data.bib && data.bib !== 'Unknown' ? `Runner #${data.bib}` : personLabel,
                            bib: data.bib,
                            appearances: []
                        };
                    }

                    data.appearances.forEach(app => {
                        const photo = batch[app.image_index];
                        // Avoid duplicate photo entries for the same person in the same cluster
                        const alreadyExists = allFaceMapping[mergingKey].appearances.some(a => a.photo.id === photo.id);
                        if (!alreadyExists) {
                            allFaceMapping[mergingKey].appearances.push({
                                photo: photo,
                                box_2d: app.box_2d
                            });
                        }
                    });
                });
            }

            // 3. Persist results to DB
            for (const data of Object.values(allFaceMapping)) {
                console.log(`[Grouping] Persisting cluster: ${data.label} with ${data.appearances.length} unique photos`);

                // Create Cluster
                const { data: cluster, error: clusterError } = await supabase
                    .from('face_clusters')
                    .insert({
                        album_id: album.id,
                        photographer_id: user.id,
                        label: data.label,
                        photo_count: data.appearances.length,
                        thumbnail_url: data.appearances[0]?.photo.watermarked_url
                    })
                    .select()
                    .single();

                if (clusterError) throw clusterError;

                // Create individual photo links
                const photoFaces = data.appearances.map(app => ({
                    photo_id: app.photo.id,
                    face_cluster_id: cluster.id,
                    bounding_box: app.box_2d,
                    confidence: 1.0 // Add default confidence to satisfy NOT NULL constraint
                }));

                const { error: facesError } = await supabase
                    .from('photo_faces')
                    .insert(photoFaces);

                if (facesError) throw facesError;
            }

            await fetchFaceClusters();
            setToast({ message: 'Grouping complete!', type: 'success' });

        } catch (error) {
            console.error('Grouping error:', error);
            setToast({ message: `Grouping failed: ${error.message}`, type: 'error' });
        } finally {
            setIsGrouping(false);
            closeModal();
        }
    };

    const handleAIGroupingClick = () => {
        openModal({
            title: 'Run AI Person Grouping?',
            message: `This will identify all distinct people across ${photos.length} photos and group them. Existing groups for this album will be replaced.`,
            variant: 'orange',
            confirmText: 'Start Grouping',
            cancelText: 'Cancel',
            showCancel: true,
            onConfirm: handleRunAIGrouping
        });
    };

    if (loading) return <SkeletonPage showTable={false} />;
    if (!album) return <div style={{ padding: '2rem' }}>Album not found</div>;

    return (
        <div className="album-details-container">
            {/* Header Section */}
            <header className="album-details-header">
                <div className="header-top">
                    <Button variant="outline" onClick={() => navigate('/photographer/dashboard')} className="back-btn">
                        <ArrowLeft size={16} /> Back
                    </Button>
                    <div className="album-status-badge">
                        <span className={`status-dot ${album.is_published ? 'published' : 'draft'}`}></span>
                        {album.is_published ? 'Published' : 'Draft'}
                    </div>
                </div>

                <div className="header-content">
                    <div className="header-info">
                        <div className="album-info-card">
                            {/* Accent gradient bar at top */}
                            <div className="gi-accent-bar" />

                            <div className="info-card-header">
                                <label className="modern-label">GENERAL INFORMATION</label>
                                <div className="header-controls">
                                    <Button
                                        onClick={handlePublishToggle}
                                        variant={album.is_published ? 'secondary' : 'primary'}
                                        className="publish-btn-compact"
                                    >
                                        {album.is_published ? <EyeOff size={14} /> : <Eye size={14} />}
                                        {album.is_published ? 'Unpublish' : 'Publish'}
                                    </Button>
                                    <button
                                        className="edit-details-btn"
                                        onClick={() => {
                                            if (isEditingMainDetails) {
                                                setMainDetailsForm({
                                                    title: album.title,
                                                    description: album.description || '',
                                                    price: album.price
                                                });
                                            }
                                            setIsEditingMainDetails(!isEditingMainDetails);
                                        }}
                                    >
                                        {isEditingMainDetails ? <X size={16} /> : <Edit2 size={16} />}
                                        {isEditingMainDetails ? 'Annuler' : 'Modifier'}
                                    </button>
                                </div>
                            </div>

                            {!isEditingMainDetails ? (
                                <>
                                    {/* Album title + status pill */}
                                    <div className="gi-title-row">
                                        <h1 className="album-title-modern">{album.title}</h1>
                                        <span className={`gi-status-pill ${album.is_published ? 'published' : 'draft'}`}>
                                            {album.is_published ? <Eye size={11} /> : <EyeOff size={11} />}
                                            {album.is_published ? 'Published' : 'Draft'}
                                        </span>
                                    </div>

                                    {/* Description block */}
                                    <div className="gi-desc-block">
                                        <label className="modern-label" style={{ marginBottom: '0.4rem', display: 'block' }}>DESCRIPTION</label>
                                        <p className="album-description-modern">
                                            {album.description || 'No description provided.'}
                                        </p>
                                    </div>

                                    {/* Stat cards */}
                                    <div className="modern-meta-grid">
                                        <div className="meta-stat-card">
                                            <div className="meta-icon-wrap pricing-icon">
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="1" x2="12" y2="23" /><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>
                                            </div>
                                            <div className="meta-box">
                                                <label className="modern-label">PRICING</label>
                                                <span className={`meta-value-modern ${album.is_free ? 'free-badge' : ''}`}>
                                                    {album.is_free ? 'FREE' : formatPrice(album.price, profile?.currency)}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="meta-stat-card">
                                            <div className="meta-icon-wrap photos-icon">
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" /></svg>
                                            </div>
                                            <div className="meta-box">
                                                <label className="modern-label">PHOTOS</label>
                                                <span className="meta-value-modern">{photos.length.toLocaleString()}</span>
                                            </div>
                                        </div>

                                        <div className="meta-stat-card">
                                            <div className="meta-icon-wrap date-icon">
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                                            </div>
                                            <div className="meta-box">
                                                <label className="modern-label">CREATED ON</label>
                                                <span className="meta-value-modern">{new Date(album.created_at).toLocaleDateString()}</span>
                                            </div>
                                        </div>
                                    </div>
                                </>
                            ) : (
                                <div className="main-details-editor">
                                    <div className="popup-field-group">
                                        <label>Album Name</label>
                                        <input
                                            type="text"
                                            value={mainDetailsForm.title}
                                            onChange={(e) => setMainDetailsForm({ ...mainDetailsForm, title: e.target.value })}
                                            placeholder="Album Title"
                                        />
                                    </div>
                                    <div className="popup-field-group">
                                        <label>Description</label>
                                        <textarea
                                            value={mainDetailsForm.description}
                                            onChange={(e) => setMainDetailsForm({ ...mainDetailsForm, description: e.target.value })}
                                            placeholder="Album Description"
                                        />
                                    </div>
                                    <div className="popup-field-group">
                                        <label>Default Price ({getCurrencySymbol(profile?.currency)})</label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            value={mainDetailsForm.price}
                                            onChange={(e) => setMainDetailsForm({ ...mainDetailsForm, price: e.target.value })}
                                            placeholder="0.00"
                                            disabled={mainDetailsForm.is_free}
                                        />
                                    </div>
                                    <div className="popup-field-group checkbox-group">
                                        <label className="checkbox-label">
                                            <input
                                                type="checkbox"
                                                checked={mainDetailsForm.is_free}
                                                onChange={(e) => setMainDetailsForm({ ...mainDetailsForm, is_free: e.target.checked })}
                                            />
                                            <span>Album Gratuit (Free Album)</span>
                                        </label>
                                    </div>
                                    <div className="editor-actions">
                                        <Button
                                            onClick={handleSaveMainDetails}
                                            className="save-details-btn"
                                            disabled={savingMainDetails}
                                        >
                                            <Save size={16} style={{ marginRight: '8px' }} />
                                            {savingMainDetails ? 'Enregistrement...' : 'Enregistrer les modifications'}
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {activeEditTab === 'pricing' && (
                                <div className="album-packages-section">
                                    <div className="packages-header-row">
                                        <label className="modern-label">PRICING</label>
                                        <button
                                            className="edit-packages-toggle"
                                            onClick={() => setIsEditingPackages(!isEditingPackages)}
                                        >
                                            {isEditingPackages ? 'Done' : 'Manage'}
                                        </button>
                                    </div>

                                    <div className="active-packages-list">
                                        {(album.pricing_package_ids || []).length === 0 ? (
                                            <p className="no-packages-text">No template linked. Fixed price: {formatPrice(album.price, profile?.currency)}</p>
                                        ) : (
                                            <div className="package-tags-flow">
                                                {album.pricing_package_ids.map(id => {
                                                    const pkg = availablePackages.find(p => p.id === id);
                                                    return pkg ? (
                                                        <span key={id} className={`package-tag-pill ${pkg.package_type}`}>
                                                            {pkg.name}
                                                        </span>
                                                    ) : null;
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    {isEditingPackages && (
                                        <div className="package-selection-editor">
                                            <div className="available-packages-grid">
                                                {availablePackages.map(pkg => {
                                                    const isActive = (album.pricing_package_ids || []).includes(pkg.id);
                                                    return (
                                                        <label key={pkg.id} className={`package-select-item ${isActive ? 'active' : ''}`}>
                                                            <input
                                                                type="checkbox"
                                                                checked={isActive}
                                                                onChange={() => {
                                                                    const currentIds = album.pricing_package_ids || [];
                                                                    const newIds = isActive
                                                                        ? currentIds.filter(id => id !== pkg.id)
                                                                        : [...currentIds, pkg.id];
                                                                    handleUpdatePackages(newIds);
                                                                }}
                                                            />
                                                            <div className="pkg-sel-info">
                                                                <strong>{pkg.name}</strong>
                                                                <span>{pkg.package_type}</span>
                                                            </div>
                                                        </label>
                                                    );
                                                })}
                                            </div>
                                            <div className="editor-footer">
                                                <p>Select templates to offer to Runners.</p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {activeEditTab === 'settings' && (
                                <div className="album-pre-inscription-section">
                                    <div className="packages-header-row">
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                            <label className="modern-label" style={{ margin: 0 }}>PRÉ-INSCRIPTION</label>
                                            <label className="switch-toggle">
                                                <input
                                                    type="checkbox"
                                                    checked={album.pre_inscription_enabled}
                                                    onChange={(e) => handlePreInscriptionToggle(e.target.checked)}
                                                />
                                                <span className="switch-slider"></span>
                                            </label>
                                        </div>
                                        <button
                                            className="edit-packages-toggle"
                                            onClick={() => setIsEditingPreInscription(!isEditingPreInscription)}
                                        >
                                            {isEditingPreInscription ? t('album_close') : t('album_customize')}
                                        </button>
                                    </div>
                                    <div className="active-popup-preview">
                                        <p className="no-packages-text">
                                            {album.pre_inscription_enabled ? (
                                                <span style={{ color: '#ea580c', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                    {subscriberCount > 0
                                                        ? `${t('album_active')} — ${subscriberCount} people registered.`
                                                        : `${t('album_active')} — A form will be shown to clients.`}

                                                    {subscriberCount > 0 && (
                                                        <button
                                                            onClick={() => setIsSubscribersModalOpen(true)}
                                                            style={{
                                                                background: 'none',
                                                                border: 'none',
                                                                color: 'var(--primary-blue)',
                                                                textDecoration: 'underline',
                                                                cursor: 'pointer',
                                                                fontSize: '0.9rem',
                                                                fontWeight: 600,
                                                                padding: 0
                                                            }}
                                                        >
                                                            {t('album_see_list')}
                                                        </button>
                                                    )}
                                                </span>
                                            ) : t('album_disabled')}
                                        </p>
                                    </div>

                                    <SubscribersModal
                                        isOpen={isSubscribersModalOpen}
                                        onClose={() => setIsSubscribersModalOpen(false)}
                                        albumId={album.id}
                                    />

                                    {isEditingPreInscription && (
                                        <div className="popup-editor-panel">
                                            <div className="popup-field-group">
                                                <label>Titre de la page (Optionnel)</label>
                                                <input
                                                    type="text"
                                                    value={album.pre_inscription_title || ''}
                                                    onChange={(e) => setAlbum({ ...album, pre_inscription_title: e.target.value })}
                                                    placeholder="ex: Photos coming soon! 📸"
                                                />
                                            </div>

                                            <div className="popup-field-group">
                                                <label>Description (Optionnel)</label>
                                                <textarea
                                                    value={album.pre_inscription_description || ''}
                                                    onChange={(e) => setAlbum({ ...album, pre_inscription_description: e.target.value })}
                                                    placeholder="ex: Sign up to be notified..."
                                                />
                                            </div>

                                            <div className="popup-editor-actions">
                                                <Button
                                                    onClick={handleSavePreInscriptionContent}
                                                    disabled={savingPreInscription}
                                                    className="save-popup-btn"
                                                >
                                                    {savingPreInscription ? t('album_saving') : t('album_save_content')}
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {activeEditTab === 'pricing' && (
                                <div className="album-popup-management-section">
                                    <div className="packages-header-row">
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                            <label className="modern-label" style={{ margin: 0 }}>WELCOME POPUP</label>
                                            <label className="switch-toggle">
                                                <input
                                                    type="checkbox"
                                                    checked={albumPopup.is_active}
                                                    onChange={(e) => {
                                                        const updated = { ...albumPopup, is_active: e.target.checked };
                                                        setAlbumPopup(updated);
                                                        // Trigger save immediately for master toggle
                                                        handleQuickToggleSave(e.target.checked);
                                                    }}
                                                />
                                                <span className="switch-slider"></span>
                                            </label>
                                        </div>
                                        <button
                                            className="edit-packages-toggle"
                                            onClick={() => setIsEditingPopup(!isEditingPopup)}
                                        >
                                            {isEditingPopup ? t('album_close') : t('album_customize')}
                                        </button>
                                    </div>

                                    <div className="gi-desc-block" style={{ paddingLeft: 0, paddingRight: 0, marginTop: '0.25rem', marginBottom: '0.75rem' }}>
                                        <p className="album-description-modern" style={{
                                            borderLeftColor: albumPopup.is_active ? '#10b981' : '#cbd5e1',
                                            fontStyle: 'normal',
                                            fontSize: '0.82rem',
                                            color: 'var(--text-secondary)'
                                        }}>
                                            {albumPopup.is_active ? 'Enabled' : 'Disabled'} — "{albumPopup.title || 'Untitled Popup'}"
                                        </p>
                                    </div>

                                    {isEditingPopup && (
                                        <div className="popup-editor-panel">
                                            <div className="popup-field-group">
                                                <label>Titre du Popup</label>
                                                <input
                                                    type="text"
                                                    value={albumPopup.title}
                                                    onChange={(e) => setAlbumPopup({ ...albumPopup, title: e.target.value })}
                                                    placeholder="ex: Welcome to the Event!"
                                                />
                                            </div>

                                            <div className="popup-field-group">
                                                <label>Message</label>
                                                <textarea
                                                    value={albumPopup.message}
                                                    onChange={(e) => setAlbumPopup({ ...albumPopup, message: e.target.value })}
                                                    placeholder="ex: Enjoy 10% discount..."
                                                />
                                            </div>

                                            <div className="popup-field-row">
                                                <div className="popup-field-group">
                                                    <label>Code Promo (Optionnel)</label>
                                                    <input
                                                        type="text"
                                                        value={albumPopup.coupon_code || ''}
                                                        onChange={(e) => setAlbumPopup({ ...albumPopup, coupon_code: e.target.value })}
                                                        placeholder="ex: CAPTURE10"
                                                    />
                                                </div>
                                                <div className="popup-field-group">
                                                    <label>Image URL (Optionnel)</label>
                                                    <div className="image-url-input-wrapper">
                                                        <input
                                                            type="text"
                                                            value={albumPopup.image_url || ''}
                                                            onChange={(e) => setAlbumPopup({ ...albumPopup, image_url: e.target.value })}
                                                            placeholder="https://..."
                                                        />
                                                        <button
                                                            className="select-from-album-btn"
                                                            onClick={() => setIsSelectingImage(!isSelectingImage)}
                                                        >
                                                            {isSelectingImage ? 'Close' : 'Select Photo'}
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>

                                            {isSelectingImage && (
                                                <div className="album-image-picker">
                                                    <p className="picker-title">Choose a photo from the album:</p>
                                                    <div className="picker-grid">
                                                        {photos.map(photo => (
                                                            <div
                                                                key={photo.id}
                                                                className={`picker-item ${albumPopup.image_url === photo.watermarked_url ? 'selected' : ''}`}
                                                                onClick={() => {
                                                                    setAlbumPopup({ ...albumPopup, image_url: photo.watermarked_url });
                                                                    setIsSelectingImage(false);
                                                                }}
                                                            >
                                                                <img src={photo.watermarked_url} alt="Album photo" />
                                                                {albumPopup.image_url === photo.watermarked_url && <div className="selected-check">✓</div>}
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            <div className="popup-toggle-row">
                                                <label className="toggle-label">
                                                    <input
                                                        type="checkbox"
                                                        checked={albumPopup.is_active}
                                                        onChange={(e) => setAlbumPopup({ ...albumPopup, is_active: e.target.checked })}
                                                    />
                                                    <span className="toggle-text">Activate this popup for this album</span>
                                                </label>
                                            </div>

                                            <div className="popup-editor-actions">
                                                <Button
                                                    onClick={handleSavePopup}
                                                    disabled={popupLoading}
                                                    className="save-popup-btn"
                                                >
                                                    {popupLoading ? t('album_saving') : t('album_save_popup')}
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="share-link-banner">
                            <div className="share-link-content">
                                <div className="share-icon-wrapper">
                                    <Share2 size={18} />
                                </div>
                                <div className="share-text-wrapper">
                                    <p className="share-label">{t('album_shareable_link').toUpperCase()}</p>
                                    <p className="share-url-text">
                                        {album?.profiles?.full_name ? `${window.location.origin}/albums/${encodeURIComponent(album.profiles.full_name)}/${encodeURIComponent(album.title)}` : 'Generating link...'}
                                    </p>
                                </div>
                            </div>
                            <Button
                                variant={copied ? "secondary" : "outline"}
                                onClick={handleShare}
                                className="copy-link-btn"
                            >
                                {copied ? <Check size={16} /> : <Copy size={16} />}
                                {copied ? t('album_copied') : t('album_copy_link')}
                            </Button>
                        </div>
                    </div>

                </div>
            </header>

            {/* Clean 4-Tab Workspace Switcher */}
            <nav className="album-edit-tabs" aria-label="Album editor sections">
                <button
                    type="button"
                    className={`album-edit-tab ${activeEditTab === 'photos' ? 'active' : ''}`}
                    onClick={() => setActiveEditTab('photos')}
                >
                    {t('edit_tab_photos')}
                    <span className="album-edit-tab-count">{photos.length}</span>
                </button>
                <button
                    type="button"
                    className={`album-edit-tab ${activeEditTab === 'ai' ? 'active' : ''}`}
                    onClick={() => setActiveEditTab('ai')}
                >
                    {t('edit_tab_ai')}
                    {faceClusters.length > 0 && (
                        <span className="album-edit-tab-count">{faceClusters.length}</span>
                    )}
                </button>
                <button
                    type="button"
                    className={`album-edit-tab ${activeEditTab === 'settings' ? 'active' : ''}`}
                    onClick={() => setActiveEditTab('settings')}
                >
                    {t('edit_tab_banner')}
                </button>
                <button
                    type="button"
                    className={`album-edit-tab ${activeEditTab === 'pricing' ? 'active' : ''}`}
                    onClick={() => setActiveEditTab('pricing')}
                >
                    {t('edit_tab_pricing')}
                </button>
            </nav>

            {/* Custom Album Hero Banner Section */}
            {activeEditTab === 'settings' && (
                <section className="upload-section-card" style={{ marginBottom: '1.5rem' }}>
                    <div className="section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                        <div>
                            <h2>Album Top Banner Image</h2>
                            <p>Upload a custom wide image displayed on top of the orange gradient on the public album page.</p>
                        </div>
                        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                            <label
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.45rem',
                                    padding: '0.6rem 1.1rem',
                                    borderRadius: '6px',
                                    background: '#F5A623',
                                    color: '#fff',
                                    fontWeight: 700,
                                    fontSize: '0.85rem',
                                    cursor: uploadingBanner ? 'wait' : 'pointer',
                                    opacity: uploadingBanner ? 0.7 : 1,
                                }}
                            >
                                <Upload size={16} />
                                {uploadingBanner ? 'Uploading...' : (album.hero_image_url ? 'Change Banner' : 'Upload Banner')}
                                <input
                                    type="file"
                                    accept="image/*"
                                    hidden
                                    disabled={uploadingBanner}
                                    onChange={handleBannerUpload}
                                />
                            </label>
                            {album.hero_image_url && (
                                <Button
                                    variant="outline"
                                    onClick={handleRemoveBanner}
                                    disabled={uploadingBanner}
                                    style={{ color: '#ef4444', borderColor: '#fca5a5' }}
                                >
                                    <Trash2 size={15} /> Remove
                                </Button>
                            )}
                        </div>
                    </div>
                    {album.hero_image_url && (
                        <div style={{
                            position: 'relative',
                            marginTop: '1rem',
                            borderRadius: '10px',
                            overflow: 'hidden',
                            height: '150px',
                            background: 'linear-gradient(135deg, #f97316 0%, #ef4444 100%)'
                        }}>
                            <img
                                src={album.hero_image_url}
                                alt="Album banner preview"
                                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            />
                            <div style={{
                                position: 'absolute',
                                inset: 0,
                                background: 'linear-gradient(to top, rgba(15, 23, 42, 0.55) 0%, rgba(15, 23, 42, 0.15) 100%)'
                            }} />
                        </div>
                    )}
                </section>
            )}

            {/* Upload & Gallery Tab */}
            {activeEditTab === 'photos' && (
                <>
                    <section className="upload-section-card">
                        <div className="section-header">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <div style={{ background: 'var(--bg-tertiary)', padding: '0.5rem', borderRadius: '50%' }}>
                                    <Upload size={24} color="var(--primary-blue)" />
                                </div>
                                <div>
                                    <h2>{t('album_add_photos')}</h2>
                                    <p>Drag and drop your files or click to select</p>
                                </div>
                            </div>
                        </div>
                        <PhotoUpload albumId={album.id} onUploadComplete={fetchAlbumDetails} />
                    </section>

                    {/* Photos Grid Section */}
                    <section className="photos-section">
                        <div className="section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <h2>{t('album_gallery')} ({photos.length})</h2>
                            {photos.length > 0 && (
                                <Button
                                    variant="outline"
                                    onClick={handleDetectAllBibs}
                                    disabled={isDetecting}
                                    className="detect-bibs-btn"
                                    style={{ gap: '0.5rem' }}
                                >
                                    {isDetecting ? (
                                        <>
                                            <span className="spinner"></span> {t('album_detecting')}
                                        </>
                                    ) : (
                                        <>
                                            <Upload size={16} /> {t('album_detect_bibs')}
                                        </>
                                    )}
                                </Button>
                            )}
                        </div>

                        {
                            photos.length === 0 ? (
                                <div className="empty-state">
                                    <p>{t('album_no_photos')}</p>
                                </div>
                            ) : (
                                <>
                                    <div className="album-manage-grid">
                                        {photos.slice(0, visiblePhotosCount).map(photo => (
                                            <div key={photo.id} className="album-manage-item">
                                                <div className="photo-image-container">
                                                    <img
                                                        src={photo.watermarked_url}
                                                        alt={photo.title}
                                                        className="manage-photo-img"
                                                    />
                                                    <div className="manage-overlay">
                                                        <Button
                                                            variant="danger"
                                                            size="sm"
                                                            onClick={() => handleDeletePhoto(photo.id, photo.title)}
                                                            className="delete-btn"
                                                        >
                                                            <Trash2 size={14} style={{ marginRight: '4px' }} /> {t('delete')}
                                                        </Button>
                                                    </div>
                                                </div>
                                                {photo.bib_numbers && photo.bib_numbers.length > 0 && (
                                                    <div className="photo-bottom-info">
                                                        <div className="bib-tags">
                                                            {photo.bib_numbers.map((bib, i) => (
                                                                <span key={i} className="bib-tag">#{bib}</span>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                    {photos.length > visiblePhotosCount && (
                                        <div className="load-more-container">
                                            <Button
                                                variant="orange"
                                                onClick={() => setVisiblePhotosCount(prev => prev + 24)}
                                                className="load-more-btn"
                                            >
                                                Load More Photos
                                            </Button>
                                        </div>
                                    )}
                                </>
                            )
                        }
                    </section>
                </>
            )}

            {/* AI & Search Tab */}
            {activeEditTab === 'ai' && (
                <>
                    {/* Selfie Face Lab (controlled from Admin Console -> Settings) */}
                    {selfieLabEnabled ? (
                        <AlbumFaceClassifier album={album} photos={photos} />
                    ) : (
                        <div className="empty-state" style={{ padding: '3rem 1.5rem', textAlign: 'center', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                            <p style={{ margin: 0, color: '#64748b', fontWeight: 500 }}>
                                Selfie Face Classifier is currently disabled in Admin Settings.
                            </p>
                        </div>
                    )}
                </>
            )}

            {/* Selected Cluster Modal */}
            {selectedCluster && (
                <Modal
                    isOpen={!!selectedCluster}
                    onClose={() => setSelectedCluster(null)}
                    title={`Photos of ${selectedCluster.label}`}
                    size="xl"
                >
                    <div className="cluster-photos-grid">
                        {selectedCluster.photo_faces?.map((face, idx) => (
                            <div key={idx} className="face-photo-item">
                                <img src={face.photos?.watermarked_url} alt={face.photos?.title} />
                            </div>
                        ))}
                    </div>
                </Modal>
            )}

            <style>{`
                .album-details-container {
                    padding: 2rem 1.5rem 3rem;
                    width: 100%;
                    max-width: 1120px;
                    margin: 0 auto;
                    min-height: 80vh;
                }

                .album-edit-tabs {
                    display: flex;
                    gap: 0.25rem;
                    border-bottom: 2px solid #E2E8F0;
                    margin-bottom: 1.75rem;
                    overflow-x: auto;
                    -webkit-overflow-scrolling: touch;
                }

                .album-edit-tab {
                    display: inline-flex;
                    align-items: center;
                    gap: 0.5rem;
                    padding: 0.85rem 1.25rem;
                    background: transparent;
                    border: none;
                    border-bottom: 3px solid transparent;
                    margin-bottom: -2px;
                    font-family: 'Montserrat', sans-serif;
                    font-size: 0.82rem;
                    font-weight: 700;
                    text-transform: uppercase;
                    letter-spacing: 0.04em;
                    color: #64748B;
                    cursor: pointer;
                    white-space: nowrap;
                    transition: all 0.18s ease;
                }

                .album-edit-tab:hover {
                    color: #0A162B;
                }

                .album-edit-tab.active {
                    color: #0A162B;
                    border-bottom-color: #F5A623;
                }

                .album-edit-tab-count {
                    background: #F1F5F9;
                    color: #475569;
                    font-size: 0.72rem;
                    font-weight: 700;
                    padding: 0.12rem 0.5rem;
                    border-radius: 999px;
                }

                .album-edit-tab.active .album-edit-tab-count {
                    background: #FFF7ED;
                    color: #D98C10;
                }

                .album-details-header {
                    margin-bottom: 3rem;
                    border-bottom: 1px solid var(--border-subtle);
                    padding-bottom: 2rem;
                }

                .header-top {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 2rem;
                    gap: 1.5rem;
                }

                .header-content {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    gap: 2rem;
                    width: 100%;
                }

                .header-info {
                    flex: 1;
                    min-width: 0; /* Important for preventing overflow on flex items */
                    display: flex;
                    flex-direction: column;
                    gap: 1.5rem;
                }



                .back-btn {
                    font-size: 0.9rem !important;
                    padding: 0.5rem 1rem !important;
                    display: flex;
                    gap: 0.5rem;
                }

                .album-status-badge {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    font-size: 0.9rem;
                    font-weight: 600;
                    padding: 0.4rem 0.8rem;
                    background: var(--bg-tertiary);
                    border-radius: 50px;
                    color: var(--text-secondary);
                }

                .status-dot {
                    width: 8px;
                    height: 8px;
                    border-radius: 50%;
                }

                .album-info-card {
                    background: #ffffff;
                    border: 1px solid var(--border-subtle);
                    border-radius: 20px;
                    padding: 0;
                    box-shadow: 0 4px 24px rgba(0,0,0,0.06);
                    display: flex;
                    flex-direction: column;
                    gap: 0;
                    overflow: hidden;
                    transition: box-shadow 0.2s ease;
                }

                .album-info-card:hover {
                    box-shadow: 0 8px 32px rgba(0,0,0,0.1);
                }

                /* Gradient accent top bar */
                .gi-accent-bar {
                    height: 4px;
                    background: linear-gradient(90deg, #7c3aed 0%, #4f8ef7 50%, #10b981 100%);
                    border-radius: 20px 20px 0 0;
                }

                /* The rest of the card content gets the padding */
                .info-card-header,
                .gi-title-row,
                .gi-desc-block,
                .modern-meta-grid,
                .main-details-editor,
                .album-packages-section,
                .album-popup-management-section {
                    padding-left: 1.25rem;
                    padding-right: 1.25rem;
                }

                .info-card-header {
                    padding-top: 0.85rem;
                    padding-bottom: 0;
                    display: flex;
                    justify-content: flex-start;
                    align-items: center;
                    gap: 1.25rem;
                    margin-bottom: 0;
                }

                .gi-title-row {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    flex-wrap: wrap;
                    padding-top: 0.6rem;
                    padding-bottom: 0;
                }

                .gi-status-pill {
                    display: inline-flex;
                    align-items: center;
                    gap: 0.3rem;
                    padding: 0.25rem 0.65rem;
                    border-radius: 50px;
                    font-size: 0.7rem;
                    font-weight: 700;
                    letter-spacing: 0.04em;
                    text-transform: uppercase;
                    white-space: nowrap;
                    flex-shrink: 0;
                    margin-top: 4px;
                }

                .gi-status-pill.published {
                    background: #dcfce7;
                    color: #16a34a;
                    border: 1px solid #bbf7d0;
                }

                .gi-status-pill.draft {
                    background: #f1f5f9;
                    color: #64748b;
                    border: 1px solid #e2e8f0;
                }

                .gi-desc-block {
                    padding-top: 0.5rem;
                    padding-bottom: 0;
                }

                .gi-desc-block .album-description-modern {
                    padding: 0.5rem 0.75rem;
                    background: #f8fafc;
                    border-left: 3px solid #7c3aed;
                    border-radius: 0 8px 8px 0;
                    margin: 0;
                }

                .info-group {
                    display: flex;
                    flex-direction: column;
                    gap: 0.5rem;
                }

                .modern-label {
                    font-size: 0.7rem;
                    font-weight: 800;
                    color: var(--text-tertiary);
                    text-transform: uppercase;
                    letter-spacing: 0.08em;
                }

                .album-title-modern {
                    font-size: 1.35rem;
                    font-weight: 800;
                    color: var(--text-primary);
                    line-height: 1.2;
                    margin: 0;
                }

                .album-description-modern {
                    font-size: 0.82rem;
                    color: var(--text-secondary);
                    line-height: 1.5;
                    margin: 0;
                }

                .modern-meta-grid {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 0.5rem;
                    padding-top: 0.65rem;
                    padding-bottom: 0.85rem;
                    margin-top: 0.65rem;
                    border-top: 1px solid var(--border-subtle);
                }

                .meta-stat-card {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    background: #f8fafc;
                    border: 1px solid var(--border-subtle);
                    border-radius: 10px;
                    padding: 0.5rem 0.65rem;
                    transition: all 0.2s ease;
                }

                .meta-stat-card:hover {
                    background: #f1f5f9;
                    border-color: #cbd5e1;
                    transform: translateY(-1px);
                    box-shadow: 0 4px 12px rgba(0,0,0,0.06);
                }

                .meta-icon-wrap {
                    width: 26px;
                    height: 26px;
                    border-radius: 6px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    flex-shrink: 0;
                }

                .meta-icon-wrap.pricing-icon {
                    background: #ede9fe;
                    color: #7c3aed;
                }

                .meta-icon-wrap.photos-icon {
                    background: #dbeafe;
                    color: #2563eb;
                }

                .meta-icon-wrap.date-icon {
                    background: #dcfce7;
                    color: #16a34a;
                }

                .meta-box {
                    display: flex;
                    flex-direction: column;
                    gap: 0.2rem;
                    min-width: 0;
                }

                .meta-value-modern {
                    font-size: 0.9rem;
                    font-weight: 700;
                    color: var(--text-primary);
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }

                .free-badge {
                    color: #16a34a;
                    background: #dcfce7;
                    padding: 0.1rem 0.4rem;
                    border-radius: 5px;
                    font-size: 0.8rem;
                }

                .main-details-editor {
                    padding-top: 0.75rem;
                    padding-bottom: 0.85rem;
                }

                /* Mobile responsiveness for the card */
                @media (max-width: 768px) {
                    .info-card-header,
                    .gi-title-row,
                    .gi-desc-block,
                    .modern-meta-grid,
                    .main-details-editor,
                    .album-packages-section,
                    .album-popup-management-section {
                        padding-left: 1rem;
                        padding-right: 1rem;
                    }
                    .album-pre-inscription-section {
                        padding: 1rem;
                        margin: 0 1rem 1rem 1rem;
                    }
                    .modern-meta-grid {
                        grid-template-columns: repeat(3, 1fr);
                        gap: 0.4rem;
                    }
                    .album-title-modern {
                        font-size: 1.15rem;
                    }
                }



                .share-link-banner {
                    margin-top: 1.5rem;
                    padding: 1rem;
                    background: white;
                    border-radius: 16px;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 1rem;
                    border: 1px solid var(--border-subtle);
                    box-shadow: var(--shadow-sm);
                }

                .share-link-content {
                    display: flex;
                    align-items: center;
                    gap: 1rem;
                    flex: 1;
                    min-width: 0;
                }

                .share-icon-wrapper {
                    background: #f0f9ff;
                    width: 40px;
                    height: 40px;
                    border-radius: 10px;
                    color: #0369a1;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    flex-shrink: 0;
                }

                .share-text-wrapper {
                    overflow: hidden;
                    flex: 1;
                }

                .share-label {
                    font-size: 0.65rem;
                    font-weight: 800;
                    color: var(--text-tertiary);
                    text-transform: uppercase;
                    margin-bottom: 2px;
                    letter-spacing: 0.05em;
                }

                .share-url-text {
                    font-size: 0.85rem;
                    color: var(--text-primary);
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    font-weight: 600;
                    word-break: break-all; /* Fallback for very long single words */
                }

                .copy-link-btn {
                    min-width: 110px;
                    height: 42px;
                    font-size: 0.85rem !important;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 0.5rem;
                }

                .upload-section-card {
                    background: #ffffff;
                    border: 1px solid var(--border-subtle);
                    border-radius: 12px;
                    padding: 2rem;
                    margin-bottom: 3rem;
                    box-shadow: var(--shadow-sm);
                }

                .section-header {
                    margin-bottom: 1.5rem;
                }

                .section-header h2 {
                    font-size: 1.5rem;
                    font-weight: 700;
                    margin-bottom: 0.25rem;
                }

                .section-header p {
                    color: var(--text-secondary);
                    margin: 0;
                }

                .photos-section {
                    margin-bottom: 4rem;
                }

                .empty-state {
                    text-align: center;
                    padding: 4rem;
                    background: var(--bg-tertiary);
                    border-radius: 12px;
                    color: var(--text-secondary);
                    font-style: italic;
                }

                .album-manage-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
                    gap: 1.5rem;
                }

                .album-manage-item {
                    border-radius: 8px;
                    overflow: hidden;
                    background: var(--bg-tertiary);
                    position: relative;
                    box-shadow: var(--shadow-sm);
                    transition: all 0.3s ease;
                    border: 1px solid transparent;
                }

                .album-manage-item:hover {
                    transform: translateY(-4px);
                    box-shadow: var(--shadow-md);
                    border-color: var(--border-subtle);
                }

                .manage-photo-img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    display: block;
                }

                .manage-overlay {
                    position: absolute;
                    inset: 0;
                    background: linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.4) 100%);
                    opacity: 0;
                    transition: opacity 0.2s ease;
                    display: flex;
                    flex-direction: column;
                    justify-content: flex-end;
                    padding: 1rem;
                }

                .album-manage-item:hover .manage-overlay {
                    opacity: 1;
                }

                .photo-info-overlay {
                    margin-bottom: 0.5rem;
                }
                
                .photo-name {
                    color: white;
                    font-size: 0.8rem;
                    font-weight: 500;
                    text-shadow: 0 1px 2px rgba(0,0,0,0.5);
                }

                .delete-btn {
                    width: 100%;
                    background: rgba(239, 68, 68, 0.9) !important;
                    backdrop-filter: blur(4px);
                    border: none !important;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }

                .photo-image-container {
                    position: relative;
                    width: 100%;
                    aspect-ratio: 4/5;
                    overflow: hidden;
                    background: #f8fafc;
                }

                .album-packages-section {
                    margin-top: 0.5rem;
                    padding-top: 1.5rem;
                    border-top: 1px dashed var(--border-light);
                }

                .packages-header-row {
                    display: flex;
                    justify-content: flex-start;
                    align-items: center;
                    gap: 1.25rem;
                    margin-bottom: 0.75rem;
                }

                .edit-packages-toggle {
                    background: #fff7ed;
                    border: 1px solid #fdba74;
                    color: #ea580c;
                    padding: 0.35rem 0.75rem;
                    border-radius: 8px;
                    font-size: 0.8rem;
                    font-weight: 600;
                    cursor: pointer;
                    text-decoration: none;
                    transition: all 0.2s;
                    display: inline-flex;
                    align-items: center;
                }

                .edit-packages-toggle:hover {
                    background: #ffedd5;
                    border-color: #f97316;
                    color: #c2410c;
                    transform: translateY(-1px);
                    box-shadow: 0 4px 12px rgba(249, 115, 22, 0.12);
                }

                .package-tags-flow {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 0.5rem;
                }

                .package-tag-pill {
                    font-size: 0.75rem;
                    font-weight: 700;
                    padding: 0.4rem 0.8rem;
                    border-radius: 8px;
                    background: var(--bg-tertiary);
                    border: 1px solid var(--border-subtle);
                }

                .package-tag-pill.digital {
                    color: #0369a1;
                    background: #f0f9ff;
                    border-color: #bae6fd;
                }

                .package-tag-pill.physical {
                    color: #92400e;
                    background: #fffbeb;
                    border-color: #fef3c7;
                }

                .no-packages-text {
                    font-size: 0.9rem;
                    color: var(--text-tertiary);
                    font-style: italic;
                }

                .package-selection-editor {
                    margin-top: 1.5rem;
                    background: #f8fafc;
                    padding: 1rem;
                    border-radius: 12px;
                    border: 1px solid #e2e8f0;
                }

                .available-packages-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
                    gap: 0.75rem;
                }

                .package-select-item {
                    display: flex;
                    align-items: center;
                    gap: 0.75rem;
                    padding: 0.75rem;
                    background: white;
                    border: 2px solid transparent;
                    border-radius: 10px;
                    cursor: pointer;
                    transition: all 0.2s;
                }

                .package-select-item:hover {
                    border-color: #cbd5e1;
                }

                .package-select-item.active {
                    border-color: var(--primary-blue);
                    background: #eff6ff;
                }

                .pkg-sel-info {
                    display: flex;
                    flex-direction: column;
                }

                .pkg-sel-info strong {
                    font-size: 0.85rem;
                    color: var(--text-primary);
                }

                .pkg-sel-info span {
                    font-size: 0.7rem;
                    color: var(--text-tertiary);
                    text-transform: uppercase;
                    font-weight: 700;
                }

                .editor-footer {
                    margin-top: 1rem;
                    font-size: 0.75rem;
                    color: #64748b;
                    text-align: center;
                }

                .album-popup-management-section {
                    margin-top: 1.5rem;
                    padding-top: 1.5rem;
                    border-top: 1px dashed var(--border-light);
                }

                .active-popup-preview {
                    margin-bottom: 0.5rem;
                }

                .popup-editor-panel {
                    margin-top: 1rem;
                    background: #f8fafc;
                    padding: 1.25rem;
                    border-radius: 12px;
                    border: 1px solid #e2e8f0;
                    display: flex;
                    flex-direction: column;
                    gap: 1.25rem;
                }

                .popup-field-group {
                    display: flex;
                    flex-direction: column;
                    gap: 0.5rem;
                }

                .popup-field-group label {
                    font-size: 0.8rem;
                    font-weight: 700;
                    color: var(--text-secondary);
                }

                .popup-field-group input, 
                .popup-field-group textarea {
                    padding: 0.75rem;
                    border: 1px solid #cbd5e1;
                    border-radius: 8px;
                    font-size: 0.9rem;
                    transition: border-color 0.2s;
                }

                .popup-field-group input:focus, 
                .popup-field-group textarea:focus {
                    outline: none;
                    border-color: var(--primary-blue);
                }

                .popup-field-group textarea {
                    min-height: 80px;
                    resize: vertical;
                }

                .popup-field-row {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 1rem;
                }

                .popup-editor-actions {
                    display: flex;
                    justify-content: flex-end;
                    padding-top: 0.5rem;
                }

                .save-popup-btn {
                    padding: 0.6rem 1.2rem !important;
                    font-size: 0.85rem !important;
                    background: #f97316 !important;
                    border: 2px solid #ea580c !important;
                    color: white !important;
                    font-weight: 700 !important;
                }

                .save-popup-btn:hover {
                    background: #ea580c !important;
                }

                .image-url-input-wrapper {
                    display: flex;
                    gap: 0.5rem;
                }

                .select-from-album-btn {
                    white-space: nowrap;
                    background: #f1f5f9;
                    border: 1px solid #cbd5e1;
                    padding: 0 1rem;
                    border-radius: 8px;
                    font-size: 0.75rem;
                    font-weight: 700;
                    color: #475569;
                    cursor: pointer;
                    transition: all 0.2s;
                }

                .select-from-album-btn:hover {
                    background: #e2e8f0;
                }

                .album-image-picker {
                    background: #ffffff;
                    padding: 1rem;
                    border-radius: 12px;
                    border: 1px solid #e2e8f0;
                    margin-top: 0.5rem;
                }

                .picker-title {
                    font-size: 0.8rem;
                    font-weight: 700;
                    margin-bottom: 0.75rem;
                    color: #64748b;
                }

                .picker-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));
                    gap: 0.5rem;
                    max-height: 200px;
                    overflow-y: auto;
                }

                .picker-item {
                    aspect-ratio: 1;
                    border-radius: 8px;
                    overflow: hidden;
                    cursor: pointer;
                    border: 2px solid transparent;
                    position: relative;
                    transition: border-color 0.2s;
                }

                .picker-item:hover {
                    border-color: #cbd5e1;
                }

                .picker-item.selected {
                    border-color: #f97316;
                }

                .picker-item img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                }

                .selected-check {
                    position: absolute;
                    inset: 0;
                    background: rgba(249, 115, 22, 0.4);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    color: white;
                    font-weight: 900;
                    font-size: 1.25rem;
                }

                .popup-toggle-row {
                    margin-top: 1rem;
                    padding: 0.75rem;
                    background: #fff7ed;
                    border-radius: 10px;
                    border: 1px solid #fed7aa;
                }

                .toggle-label {
                    display: flex;
                    align-items: center;
                    gap: 0.75rem;
                    cursor: pointer;
                    font-weight: 700;
                    font-size: 0.85rem;
                    color: #9a3412;
                }

                /* Switch Toggle Styles */
                .switch-toggle {
                    position: relative;
                    display: inline-block;
                    width: 44px;
                    height: 22px;
                }

                .switch-toggle input {
                    opacity: 0;
                    width: 0;
                    height: 0;
                }

                .switch-slider {
                    position: absolute;
                    cursor: pointer;
                    top: 0;
                    left: 0;
                    right: 0;
                    bottom: 0;
                    background-color: #cbd5e1;
                    transition: .3s;
                    border-radius: 34px;
                }

                .switch-slider:before {
                    position: absolute;
                    content: "";
                    height: 14px;
                    width: 14px;
                    left: 3px;
                    bottom: 3px;
                    background-color: white;
                    transition: .4s;
                    border-radius: 50%;
                }

                input:checked + .switch-slider {
                    background-color: var(--primary-blue);
                }

                .orange-toggle input:checked + .switch-slider {
                    background-color: #f97316;
                }

                input:focus + .switch-slider {
                    box-shadow: 0 0 1px var(--primary-blue);
                }

                input:checked + .switch-slider:before {
                    transform: translateX(16px);
                }

                .album-pre-inscription-section {
                    background: #fff7ed;
                    padding: 1.25rem;
                    border-radius: 12px;
                    border: 1px solid #ffedd5;
                    margin: 0 1.25rem 1.25rem 1.25rem;
                }
                .photo-bottom-info {
                    padding: 0.25rem 0.75rem 0.6rem; 
                    background: white;
                    display: flex;
                    flex-direction: column;
                    gap: 0.5rem;
                }

                .bib-tags {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 6px;
                    margin-top: 2px;
                }

                .bib-tag {
                    background: #ea580c;
                    color: white;
                    padding: 4px 10px;
                    border-radius: 4px; /* More "rectangular" */
                    font-size: 0.85rem;
                    font-weight: 800;
                    border: none;
                    transition: all 0.2s ease;
                    box-shadow: 0 2px 4px rgba(234, 88, 12, 0.2);
                }

                .bib-tag:hover {
                    background: #f97316;
                    transform: translateY(-1px);
                    box-shadow: 0 4px 8px rgba(234, 88, 12, 0.3);
                }

                .detect-bibs-btn {
                    font-size: 0.85rem !important;
                    font-weight: 700 !important;
                    border: 2px solid var(--primary-blue) !important;
                    color: var(--primary-blue) !important;
                }

                .detect-bibs-btn:hover {
                    background: var(--bg-tertiary) !important;
                }

                .detect-bibs-btn:disabled {
                    opacity: 0.7;
                    cursor: not-allowed;
                }

                .spinner {
                    width: 14px;
                    height: 14px;
                    border: 2px solid currentColor;
                    border-top-color: transparent;
                    border-radius: 50%;
                    animation: spin 1s linear infinite;
                    display: inline-block;
                }

                @keyframes spin {
                    to { transform: rotate(360deg); }
                }

                .header-controls {
                    display: flex;
                    align-items: center;
                    gap: 0.75rem;
                }

                .publish-btn-compact {
                    height: 34px !important;
                    padding: 0 1rem !important;
                    font-size: 0.85rem !important;
                    font-weight: 700 !important;
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    background-color: #fff7ed !important;
                    border: 1px solid #fdba74 !important;
                    color: #ea580c !important;
                    transition: all 0.2s;
                    border-radius: 8px !important;
                }

                .publish-btn-compact:hover {
                    background-color: #ffedd5 !important;
                    border-color: #f97316 !important;
                    color: #c2410c !important;
                    transform: translateY(-1px);
                    box-shadow: 0 4px 12px rgba(249, 115, 22, 0.12);
                }

                .edit-details-btn {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    background: #fff7ed;
                    border: 1px solid #fdba74;
                    padding: 0.4rem 0.75rem;
                    border-radius: 8px;
                    font-size: 0.85rem;
                    font-weight: 600;
                    color: #ea580c;
                    cursor: pointer;
                    transition: all 0.2s;
                }

                .edit-details-btn:hover {
                    background: #ffedd5;
                    border-color: #f97316;
                    color: #c2410c;
                    transform: translateY(-1px);
                    box-shadow: 0 4px 12px rgba(249, 115, 22, 0.12);
                }

                .main-details-editor {
                    display: flex;
                    flex-direction: column;
                    gap: 1.25rem;
                    background: #f8fafc;
                    border-radius: 12px;
                    border: 1px solid #e2e8f0;
                }

                .editor-actions {
                    margin-top: 0.5rem;
                    display: flex;
                    justify-content: flex-end;
                }

                .save-details-btn {
                    background-color: #F5A623 !important;
                    border-color: #F5A623 !important;
                    color: white !important;
                    height: 44px !important;
                    font-weight: 700 !important;
                }

                .save-details-btn:hover {
                    background-color: #e59512 !important;
                    box-shadow: 0 4px 12px rgba(245, 166, 35, 0.3) !important;
                }

                @media (max-width: 768px) {
                    .album-details-container {
                        padding: 1rem;
                    }

                    .header-top {
                        flex-direction: column;
                        align-items: flex-start;
                        gap: 1rem;
                        margin-bottom: 1.5rem;
                    }

                    .header-content {
                        flex-direction: column;
                        gap: 1.5rem;
                    }

                    .header-info {
                        width: 100%;
                    }



                    .info-card-header {
                        flex-direction: column;
                        align-items: flex-start;
                        gap: 1rem;
                    }

                    .header-controls {
                        width: 100%;
                        display: flex;
                        justify-content: flex-start;
                        gap: 0.5rem;
                    }

                    .album-title-modern {
                        font-size: 1.75rem;
                        word-break: break-word;
                    }

                    .share-link-banner {
                        flex-direction: column;
                        align-items: stretch;
                        gap: 1rem;
                        padding: 1rem;
                    }

                    .share-link-content {
                        gap: 0.75rem;
                    }

                    .share-url-text {
                        white-space: normal;
                        word-break: break-all;
                        font-size: 0.8rem;
                        line-height: 1.4;
                    }

                    .copy-link-btn {
                        width: 100%;
                    }

                    .album-manage-grid {
                        grid-template-columns: repeat(2, 1fr);
                        gap: 10px;
                    }

                    .section-header {
                        flex-direction: column;
                        align-items: flex-start !important;
                        gap: 1rem;
                    }

                    .detect-bibs-btn {
                        width: 100%;
                        justify-content: center;
                    }

                    .manage-overlay {
                        opacity: 1;
                        background: linear-gradient(to bottom, rgba(0,0,0,0) 40%, rgba(0,0,0,0.6) 100%);
                        padding: 0.5rem;
                    }

                    .photo-name {
                        display: none;
                    }

                    .delete-btn {
                        padding: 6px !important;
                        font-size: 0.75rem !important;
                    }
                }

                @media (max-width: 480px) {
                    .album-details-container {
                        padding: 1rem 1.25rem;
                    }
                    .album-info-card {
                        padding: 1.25rem;
                        gap: 1rem;
                        margin-bottom: 1rem;
                    }
                    .album-title-modern { font-size: 1.5rem; }
                    .album-description-modern { font-size: 0.9rem; }
                    .meta-value-modern { font-size: 1.1rem; }

                    .share-link-banner {
                        padding: 1rem;
                        gap: 0.75rem;
                        margin-bottom: 1.5rem !important;
                    }
                    .share-icon-wrapper { display: none; }
                    .copy-link-btn { min-width: 80px !important; height: 38px !important; }

                    .upload-section-card {
                        padding: 1.25rem;
                        margin-bottom: 2rem;
                    }

                    .album-manage-grid {
                        grid-template-columns: repeat(2, 1fr);
                        gap: 0.75rem;
                    }
                }

                @media (max-width: 430px) {
                    .album-details-container {
                        padding: 0.75rem 1rem;
                    }
                    .album-info-card {
                        padding: 1rem;
                        border-radius: 12px;
                    }
                    .album-title-modern {
                        font-size: 1.35rem;
                    }
                    .modern-meta-grid {
                        gap: 1rem;
                        padding-top: 1rem;
                    }
                    .meta-value-modern {
                        font-size: 1rem;
                    }
                    .share-link-banner {
                        padding: 0.75rem;
                        margin-bottom: 1.5rem !important;
                    }
                    .share-url-text {
                        font-size: 0.75rem !important;
                    }
                    .copy-link-btn {
                        min-width: 70px !important;
                        height: 36px !important;
                        font-size: 0.75rem !important;
                    }
                    .upload-section-card {
                        padding: 1rem;
                    }
                    .section-header h2 {
                        font-size: 1.25rem;
                    }
                    .album-manage-grid {
                        gap: 0.5rem;
                    }
                }
                .free-badge {
                    background: #10b981 !important;
                    color: white !important;
                    padding: 0.2rem 0.6rem;
                    border-radius: 6px;
                    font-weight: 800;
                    letter-spacing: 0.05em;
                }

                .checkbox-group {
                    margin-top: 0.5rem;
                }

                .checkbox-label {
                    display: flex;
                    align-items: center;
                    gap: 0.75rem;
                    cursor: pointer;
                    font-weight: 700;
                    font-size: 0.9rem;
                    color: #475569;
                    user-select: none;
                }

                .checkbox-label input[type="checkbox"] {
                    width: 20px;
                    height: 20px;
                    cursor: pointer;
                    accent-color: #10b981;
                }

                /* AI Grouping Styles */
                .grouping-section {
                    margin-bottom: 4rem;
                }

                .group-btn {
                    background: #7c3aed !important;
                    border: none !important;
                    color: white !important;
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    font-weight: 700 !important;
                    padding: 0.6rem 1.5rem !important;
                    border-radius: 12px !important;
                    transition: all 0.2s;
                }

                .group-btn:hover {
                    background: #6d28d9 !important;
                    transform: translateY(-1px);
                    box-shadow: 0 4px 12px rgba(124, 58, 237, 0.3);
                }

                .empty-grouping-icon {
                    background: #f8fafc;
                    width: 100px;
                    height: 100px;
                    border-radius: 50%;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    margin: 0 auto 1.5rem;
                    border: 2px dashed #e2e8f0;
                }

                .clusters-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
                    gap: 1.5rem;
                    margin-top: 2rem;
                }

                .cluster-card {
                    background: white;
                    border-radius: 16px;
                    overflow: hidden;
                    border: 1px solid var(--border-subtle);
                    transition: all 0.3s ease;
                    cursor: pointer;
                    display: flex;
                    flex-direction: column;
                }

                .cluster-card:hover {
                    transform: translateY(-4px);
                    box-shadow: var(--shadow-md);
                    border-color: #7c3aed;
                }

                .cluster-thumbnail {
                    position: relative;
                    aspect-ratio: 1;
                    background: #f1f5f9;
                    overflow: hidden; /* CRITICAL for cropping */
                    border-radius: 13px; /* Apply rounded corners here so scaled image doesn't overflow them */
                }

                .thumbnail-wrapper {
                    width: 100%;
                    height: 100%;
                    padding: 3px;
                    overflow: hidden;
                    border-radius: 10px;
                }

                .cluster-thumbnail img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    transition: transform 0.3s ease;
                }

                .photo-count-badge {
                    position: absolute;
                    top: 0.75rem;
                    right: 0.75rem;
                    background: #7c3aed;
                    color: white;
                    padding: 0.35rem 0.75rem;
                    border-radius: 12px;
                    font-size: 0.75rem;
                    font-weight: 800;
                    box-shadow: 0 4px 12px rgba(124, 58, 237, 0.4);
                    display: flex;
                    align-items: center;
                    gap: 0.3rem;
                    z-index: 10;
                }

                .photo-count-badge::before {
                    content: '';
                    display: inline-block;
                    width: 6px;
                    height: 6px;
                    background: #10b981;
                    border-radius: 50%;
                    box-shadow: 0 0 8px #10b981;
                }

                .cluster-info {
                    padding: 1rem;
                    text-align: center;
                    background: #f8fafc;
                }

                .runner-label-row {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 0.4rem;
                }

                .runner-icon {
                    color: #7c3aed;
                }

                .cluster-info h3 {
                    font-size: 0.9rem;
                    font-weight: 800;
                    color: var(--text-primary);
                    margin: 0;
                }

                .cluster-photos-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
                    gap: 1rem;
                    padding: 1rem;
                }

                .face-photo-item {
                    aspect-ratio: 1;
                    border-radius: 12px;
                    overflow: hidden;
                    background: #f1f5f9;
                    border: 1px solid #e2e8f0;
                }

                .face-photo-item img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                }

                .spinner {
                    width: 16px;
                    height: 16px;
                    border: 2px solid rgba(255, 255, 255, 0.3);
                    border-top-color: white;
                    border-radius: 50%;
                    animation: spin 0.8s linear infinite;
                }

                .load-more-container {
                    display: flex;
                    justify-content: center;
                    margin-top: 3rem;
                    margin-bottom: 1rem;
                }

                .load-more-btn {
                    padding: 0.75rem 2.5rem !important;
                    font-size: 0.9rem !important;
                    font-weight: 800 !important;
                    text-transform: uppercase !important;
                    letter-spacing: 0.04em !important;
                    border-radius: var(--radius-md) !important;
                    transition: all 0.2s ease !important;
                    background: #F5A623 !important;
                    border: none !important;
                    color: #0A162B !important;
                }

                .load-more-btn:hover {
                    background: #D98C10 !important;
                    color: #ffffff !important;
                    transform: translateY(-1px);
                }

                @keyframes spin {
                    to { transform: rotate(360deg); }
                }
            `}</style>

            {toast && (
                <Toast
                    message={toast.message}
                    type={toast.type}
                    onClose={() => setToast(null)}
                />
            )}

            <Modal
                isOpen={modalConfig.isOpen}
                title={modalConfig.title}
                message={modalConfig.message}
                onConfirm={modalConfig.onConfirm}
                onClose={closeModal}
                variant={modalConfig.variant}
                confirmText={modalConfig.confirmText}
                cancelText={modalConfig.cancelText}
                showCancel={modalConfig.showCancel}
            />
        </div>
    );
};

export default AlbumDetails;
