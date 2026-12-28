import React, { useState, useRef, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { watermarkImage } from '../utils/watermark';
import { sanitizeFileName } from '../utils/sanitize';
import Button from './ui/Button';
import './ui/ui.css';

const PhotoUpload = ({ albumId, onUploadComplete }) => {
    const [uploading, setUploading] = useState(false);
    const [isPaused, setIsPaused] = useState(false);
    const [isOffline, setIsOffline] = useState(!navigator.onLine);
    const [progress, setProgress] = useState({
        current: 0,
        total: 0,
        filename: '',
        percent: 0,
        success: 0,
        failed: 0,
        skipped: 0,
        speed: 0,
        eta: ''
    });
    const [uploadedPhotos, setUploadedPhotos] = useState([]);
    const [failedFiles, setFailedFiles] = useState([]);
    const [uploadSummary, setUploadSummary] = useState(null);
    const mockNetworkRef = useRef(false);
    const [devTestCount, setDevTestCount] = useState(20);
    const [devTestRealMode, setDevTestRealMode] = useState(false);

    const fileInputRef = useRef(null);

    // Refs for thread safety and memory-efficient queue processing
    const queueRef = useRef([]);
    const failedListRef = useRef([]);
    const failedFilesObjectsRef = useRef([]);
    const pendingDbRecordsRef = useRef([]);
    const activeUrlsRef = useRef([]);
    const uploadStartTimeRef = useRef(0);
    const isUploadingRef = useRef(false);
    const isPausedRef = useRef(false);
    const cachedWatermarkTextRef = useRef("© RUN CAPTURES");

    // Refs for throttled UI state rendering
    const lastUiUpdateRef = useRef(0);
    const uiUpdateTimeoutRef = useRef(null);
    const lastFailedUpdateRef = useRef(0);
    const failedUpdateTimeoutRef = useRef(null);
    const progressStateRef = useRef({
        current: 0,
        total: 0,
        filename: '',
        percent: 0,
        success: 0,
        failed: 0,
        skipped: 0,
        speed: 0,
        eta: ''
    });

    // Monitor online/offline events to pause/resume queue automatically
    useEffect(() => {
        const handleOnline = () => {
            setIsOffline(false);
            isPausedRef.current = false;
        };
        const handleOffline = () => {
            setIsOffline(true);
            isPausedRef.current = true;
        };

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
            // Clean up URLs to prevent leaks
            // eslint-disable-next-line react-hooks/exhaustive-deps
            activeUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
            if (uiUpdateTimeoutRef.current) {
                clearTimeout(uiUpdateTimeoutRef.current);
            }
            if (failedUpdateTimeoutRef.current) {
                clearTimeout(failedUpdateTimeoutRef.current);
            }
        };
    }, []);

    const handleButtonClick = () => {
        if (fileInputRef.current) {
            fileInputRef.current.click();
        }
    };

    const handleFileChange = async (e) => {
        const files = Array.from(e.target.files);
        if (!files.length) return;

        // Always perform real uploads when files are selected manually
        mockNetworkRef.current = false;

        // Reset summary and error log
        setUploadSummary(null);
        setFailedFiles([]);
        failedListRef.current = [];
        failedFilesObjectsRef.current = [];

        // Check subscription limits and get watermark text
        let customWatermarkText = "© RUN CAPTURES";
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (user) {
                const { data: profile } = await supabase
                    .from('profiles')
                    .select('watermark_text, plan_id')
                    .eq('id', user.id)
                    .single();

                if (profile && profile.watermark_text) {
                    customWatermarkText = profile.watermark_text;
                }
                cachedWatermarkTextRef.current = customWatermarkText;

                const planId = profile?.plan_id || '00000000-0000-0000-0000-000000000001';
                const { data: plan } = await supabase
                    .from('pricing_plans')
                    .select('*')
                    .eq('id', planId)
                    .single();

                const { data: userAlbums } = await supabase
                    .from('albums')
                    .select('id')
                    .eq('photographer_id', user.id);

                let currentUploadedCount = 0;
                if (userAlbums && userAlbums.length > 0) {
                    const albumIds = userAlbums.map(a => a.id);
                    const { count, error: countError } = await supabase
                        .from('photos')
                        .select('id', { count: 'exact', head: true })
                        .in('album_id', albumIds);

                    if (!countError) {
                        currentUploadedCount = count || 0;
                    }
                }

                const uploadLimit = plan ? plan.upload_limit : 100;
                if (currentUploadedCount + files.length > uploadLimit) {
                    alert(`Upload Blocked!\n\nYou have reached your subscription plan limit.\n\n- Current uploads: ${currentUploadedCount.toLocaleString()} photos\n- Attempting to upload: ${files.length.toLocaleString()} photos\n- Plan limit: ${uploadLimit.toLocaleString()} photos\n\nPlease upgrade your subscription plan in Settings to upload more photos.`);

                    if (fileInputRef.current) fileInputRef.current.value = '';
                    return;
                }
            }
        } catch (err) {
            console.warn("Could not validate pricing plan limits:", err);
        }

        await startUploadQueue(files, customWatermarkText);
    };

    const startUploadQueue = async (filesList, watermarkText) => {
        // Fetch all existing photo titles in the album once to optimize checks
        let existingTitles = new Set();
        try {
            let page = 0;
            const pageSize = 1000;
            let hasMore = true;
            while (hasMore) {
                const { data: dbPhotos, error: fetchError } = await supabase
                    .from('photos')
                    .select('title')
                    .eq('album_id', albumId)
                    .range(page * pageSize, (page + 1) * pageSize - 1);

                if (fetchError) throw fetchError;
                if (!dbPhotos || dbPhotos.length === 0) {
                    hasMore = false;
                } else {
                    dbPhotos.forEach(p => {
                        if (p.title) {
                            existingTitles.add(p.title.trim().toLowerCase());
                        }
                    });
                    if (dbPhotos.length < pageSize) {
                        hasMore = false;
                    } else {
                        page++;
                    }
                }
            }
        } catch (err) {
            console.error("Failed to pre-fetch existing photos for deduplication:", err);
        }

        queueRef.current = [...filesList];
        const totalFiles = filesList.length;

        let processedCount = 0;
        let successCount = 0;
        let failedCount = 0;
        let skippedCount = 0;

        uploadStartTimeRef.current = Date.now();
        isUploadingRef.current = true;
        setUploading(true);

        const CONCURRENCY_LIMIT = 6;
        const BATCH_INSERT_LIMIT = 50;

        const updateUI = (lastFilename = '', force = false) => {
            const elapsed = (Date.now() - uploadStartTimeRef.current) / 1000;
            let speed = 0;
            let eta = 'Calculating...';

            if (elapsed > 1 && processedCount > 0) {
                speed = Math.round((processedCount / elapsed) * 60); // photos per minute
                const remaining = totalFiles - processedCount;
                const remainingSec = remaining / (processedCount / elapsed);

                if (remainingSec > 3600) {
                    eta = `${Math.floor(remainingSec / 3600)}h ${Math.floor((remainingSec % 3600) / 60)}m`;
                } else if (remainingSec > 60) {
                    eta = `${Math.floor(remainingSec / 60)}m ${Math.floor(remainingSec % 60)}s`;
                } else {
                    eta = `${Math.floor(remainingSec)}s`;
                }
            }

            const newState = {
                current: processedCount,
                total: totalFiles,
                filename: lastFilename,
                percent: Math.round((processedCount / totalFiles) * 100),
                success: successCount,
                failed: failedCount,
                skipped: skippedCount,
                speed,
                eta
            };

            progressStateRef.current = newState;

            const now = Date.now();
            if (force || now - lastUiUpdateRef.current > 300) {
                setProgress(newState);
                lastUiUpdateRef.current = now;
                if (uiUpdateTimeoutRef.current) {
                    clearTimeout(uiUpdateTimeoutRef.current);
                    uiUpdateTimeoutRef.current = null;
                }
            } else {
                if (!uiUpdateTimeoutRef.current) {
                    uiUpdateTimeoutRef.current = setTimeout(() => {
                        setProgress(progressStateRef.current);
                        lastUiUpdateRef.current = Date.now();
                        uiUpdateTimeoutRef.current = null;
                    }, 300);
                }
            }
        };

        const flushDbRecords = async () => {
            if (pendingDbRecordsRef.current.length === 0) return;
            const recordsToInsert = [...pendingDbRecordsRef.current];
            pendingDbRecordsRef.current = [];

            try {
                const { error } = await supabase
                    .from('photos')
                    .insert(recordsToInsert);
                if (error) throw error;
            } catch (err) {
                console.error("Failed to insert batch of records into DB:", err);
                failedCount += recordsToInsert.length;
                successCount = Math.max(0, successCount - recordsToInsert.length);
                failedListRef.current.push({
                    name: `Database batch (${recordsToInsert.length} photos)`,
                    error: err.message || "Database insert failed"
                });
            }
        };

        const processFile = async (file) => {
            const normalizedName = file.name.trim().toLowerCase();
            try {
                // 1. Deduplication check: check if it already exists in the set (cached db + current batch processing)
                if (existingTitles.has(normalizedName)) {
                    skippedCount++;
                    return; // Skip completely
                }

                // Immediately reserve the filename so concurrent workers skip any duplicates of this file in the same selection batch
                existingTitles.add(normalizedName);

                if (mockNetworkRef.current) {
                    // Simulate randomized upload delay between 20ms and 70ms per file
                    await new Promise(resolve => setTimeout(resolve, Math.random() * 50 + 20));
                    successCount++;
                    return;
                }

                const sanitizedName = sanitizeFileName(file.name);
                const fileName = `${Date.now()}-${sanitizedName}`;

                // 2. Upload Original (Private Bucket)
                const { data: originalData, error: originalError } = await supabase.storage
                    .from('original-photos')
                    .upload(`${albumId}/${fileName}`, file);

                if (originalError) throw originalError;

                // 3. Generate Watermark
                const watermarkedBlob = await watermarkImage(file, watermarkText);

                // 4. Upload Watermarked Preview to Cloudflare R2 (zero egress)
                const publicObjectKey = `${albumId}/${fileName}`;
                const { data: r2Data, error: r2Error } = await supabase.functions.invoke('r2-upload', {
                    body: {
                        key: publicObjectKey,
                        contentType: 'image/jpeg'
                    }
                });

                if (r2Error || !r2Data?.uploadUrl || !r2Data?.publicUrl) {
                    throw new Error(r2Error?.message || r2Data?.error || 'Failed to get R2 upload URL');
                }

                const r2UploadResponse = await fetch(r2Data.uploadUrl, {
                    method: 'PUT',
                    body: watermarkedBlob,
                    headers: {
                        'Content-Type': 'image/jpeg'
                    }
                });

                if (!r2UploadResponse.ok) {
                    throw new Error(`R2 upload failed (HTTP ${r2UploadResponse.status})`);
                }

                // 5. Public R2 URL
                const publicUrl = r2Data.publicUrl;

                // 6. Buffer DB record
                pendingDbRecordsRef.current.push({
                    album_id: albumId,
                    title: file.name,
                    original_url: originalData.path,
                    watermarked_url: publicUrl
                });

                if (pendingDbRecordsRef.current.length >= BATCH_INSERT_LIMIT) {
                    await flushDbRecords();
                }

                // Render previews ONLY for small uploads (<= 10 photos) to prevent memory leak
                if (totalFiles <= 10) {
                    const objectUrl = URL.createObjectURL(file);
                    activeUrlsRef.current.push(objectUrl);
                    setUploadedPhotos(prev => [...prev, { name: file.name, url: objectUrl }]);
                }
                successCount++;

            } catch (error) {
                console.error(`Failed to upload ${file.name}:`, error);
                // Remove from existingTitles so that retry can run it again
                existingTitles.delete(normalizedName);
                failedCount++;
                failedListRef.current.push({ name: file.name, error: error.message || "Upload failed" });
                failedFilesObjectsRef.current.push(file);

                // Throttle updates to failed files list to prevent React flood
                const now = Date.now();
                if (now - lastFailedUpdateRef.current > 1000) {
                    setFailedFiles([...failedListRef.current]);
                    lastFailedUpdateRef.current = now;
                } else {
                    if (failedUpdateTimeoutRef.current) clearTimeout(failedUpdateTimeoutRef.current);
                    failedUpdateTimeoutRef.current = setTimeout(() => {
                        setFailedFiles([...failedListRef.current]);
                        lastFailedUpdateRef.current = Date.now();
                    }, 1000);
                }
            }
        };

        const uploadWorker = async () => {
            while (queueRef.current.length > 0) {
                // If offline or paused, block execution until reconnected
                if (isPausedRef.current || !navigator.onLine) {
                    setIsPaused(true);
                    await new Promise(resolve => {
                        const interval = setInterval(() => {
                            if (!isPausedRef.current && navigator.onLine) {
                                clearInterval(interval);
                                setIsPaused(false);
                                resolve();
                            }
                        }, 1000);
                    });
                }

                const file = queueRef.current.shift();
                if (!file) continue;

                updateUI(file.name);
                await processFile(file);
                processedCount++;
                updateUI(file.name);
            }
        };

        // Run worker pool
        const workers = [];
        const activeWorkers = Math.min(CONCURRENCY_LIMIT, totalFiles);
        for (let i = 0; i < activeWorkers; i++) {
            workers.push(uploadWorker());
        }

        await Promise.all(workers);
        await flushDbRecords(); // Final flush

        // Final UI and list updates
        updateUI('', true);
        if (failedUpdateTimeoutRef.current) {
            clearTimeout(failedUpdateTimeoutRef.current);
            failedUpdateTimeoutRef.current = null;
        }
        setFailedFiles([...failedListRef.current]);

        setUploading(false);
        setUploadSummary({
            total: totalFiles,
            success: successCount,
            skipped: skippedCount,
            failed: failedCount
        });

        if (onUploadComplete) onUploadComplete();
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const handleRetry = async () => {
        const filesToRetry = [...failedFilesObjectsRef.current];
        failedFilesObjectsRef.current = [];
        failedListRef.current = [];
        setFailedFiles([]);
        setUploadSummary(null);
        await startUploadQueue(filesToRetry, cachedWatermarkTextRef.current);
    };

    /**
     * Generates N distinct, visible placeholder image blobs using an in-memory
     * canvas. Each image is 400×300px with a unique gradient colour palette
     * and a centre label, so they look like real photos in the gallery.
     * We pre-generate only 12 unique palettes and cycle through them to keep
     * generation instant even for 20,000 files.
     */
    const generateMockImageBlobs = (count) => {
        const PALETTES = [
            ['#1a1a2e', '#16213e', '#0f3460', '#e94560'],
            ['#2d6a4f', '#40916c', '#74c69d', '#b7e4c7'],
            ['#6a0572', '#ab2d8c', '#e94090', '#ffb3c6'],
            ['#03071e', '#370617', '#6a040f', '#f48c06'],
            ['#0077b6', '#00b4d8', '#90e0ef', '#caf0f8'],
            ['#3d405b', '#81b29a', '#f2cc8f', '#f4f1de'],
            ['#2b2d42', '#8d99ae', '#edf2f4', '#ef233c'],
            ['#10002b', '#240046', '#5a189a', '#e0aaff'],
            ['#004e64', '#00a5cf', '#9fffcb', '#25a18e'],
            ['#1b263b', '#415a77', '#778da9', '#e0e1dd'],
            ['#7400b8', '#6930c3', '#5e60ce', '#56cfe1'],
            ['#582f0e', '#7f4f24', '#936639', '#dda15e'],
        ];

        return new Promise((resolve) => {
            const canvas = document.createElement('canvas');
            canvas.width = 400;
            canvas.height = 300;
            const ctx = canvas.getContext('2d');

            // Pre-generate one blob per palette
            const paletteBlobs = [];
            let pending = PALETTES.length;

            PALETTES.forEach((palette, idx) => {
                const [bg1, bg2, accent, text] = palette;

                // Gradient background
                const grad = ctx.createLinearGradient(0, 0, 400, 300);
                grad.addColorStop(0, bg1);
                grad.addColorStop(1, bg2);
                ctx.fillStyle = grad;
                ctx.fillRect(0, 0, 400, 300);

                // Accent circle
                ctx.beginPath();
                ctx.arc(200, 130, 60, 0, Math.PI * 2);
                ctx.fillStyle = accent + '55';
                ctx.fill();

                // Camera icon (simple shapes)
                ctx.strokeStyle = accent;
                ctx.lineWidth = 3;
                ctx.strokeRect(172, 108, 56, 44);
                ctx.beginPath();
                ctx.arc(200, 130, 14, 0, Math.PI * 2);
                ctx.strokeStyle = accent;
                ctx.stroke();
                // Lens dot
                ctx.beginPath();
                ctx.arc(200, 130, 5, 0, Math.PI * 2);
                ctx.fillStyle = accent;
                ctx.fill();

                // Label text
                ctx.font = 'bold 15px sans-serif';
                ctx.fillStyle = text;
                ctx.textAlign = 'center';
                ctx.fillText('MOCK PHOTO', 200, 210);
                ctx.font = '12px sans-serif';
                ctx.fillStyle = text + 'aa';
                ctx.fillText(`Palette ${idx + 1} · RUN CAPTURES`, 200, 232);

                canvas.toBlob((blob) => {
                    paletteBlobs[idx] = blob;
                    pending--;
                    if (pending === 0) {
                        // Build the full file list by cycling through palettes
                        const files = [];
                        for (let i = 1; i <= count; i++) {
                            const palette = paletteBlobs[(i - 1) % PALETTES.length];
                            files.push(new File([palette], `mock_photo_${i}.jpg`, { type: 'image/jpeg' }));
                        }
                        resolve(files);
                    }
                }, 'image/jpeg', 0.75);
            });
        });
    };

    const handleDevTestUpload = async () => {
        const isRealMode = devTestRealMode;
        const count = devTestCount;

        // Safety confirmation
        const confirmMsg = isRealMode
            ? `[DEV TEST — REAL MODE] This will upload ${count.toLocaleString()} visible placeholder photos to Supabase and write records to the database.\n\nContinue?`
            : `[DEV TEST — SIMULATED] Generate ${count.toLocaleString()} in-memory files and run them through the upload queue.\n\nNo files will be uploaded to Supabase. Continue?`;

        if (!window.confirm(confirmMsg)) return;

        // For real mode, warn again if count is large
        if (isRealMode && count > 100) {
            if (!window.confirm(`⚠️ You are about to upload ${count.toLocaleString()} REAL photos to Supabase storage.\n\nThis will consume real storage quota. Are you sure?`)) return;
        }

        // Set network mode
        const prevMockNetwork = mockNetworkRef.current;
        mockNetworkRef.current = !isRealMode;

        // Always perform real uploads when files are selected manually
        mockNetworkRef.current = false;

        // Reset summary and error logs
        setUploadSummary(null);
        setFailedFiles([]);
        failedListRef.current = [];
        failedFilesObjectsRef.current = [];

        // Generate visible mock images
        const mockFiles = await generateMockImageBlobs(count);

        await startUploadQueue(mockFiles, cachedWatermarkTextRef.current);

        // Restore original mock setting after test
        mockNetworkRef.current = prevMockNetwork;
    };

    return (
        <div className="upload-container">
            <input
                type="file"
                multiple
                accept="image/*"
                onChange={handleFileChange}
                style={{ display: 'none' }}
                ref={fileInputRef}
                disabled={uploading}
            />

            {!uploading && !uploadSummary && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}>
                    <Button variant="secondary" onClick={handleButtonClick} disabled={uploading}>
                        Select Photos to Upload
                    </Button>

                    {import.meta.env.DEV && (
                        <div style={{
                            marginTop: '1.5rem',
                            padding: '1rem 1.25rem',
                            border: '1.5px dashed #f59e0b',
                            borderRadius: '12px',
                            background: '#fffbeb',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'stretch',
                            gap: '0.75rem',
                            width: '100%',
                            maxWidth: '460px'
                        }}>
                            {/* Header */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', justifyContent: 'center' }}>
                                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#b45309', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                                    🧪 Dev Test Harness
                                </span>
                            </div>

                            {/* Controls row */}
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                                {/* Photo count selector */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                    <label style={{ fontSize: '0.68rem', fontWeight: 700, color: '#92400e', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                                        Photo Count
                                    </label>
                                    <select
                                        value={devTestCount}
                                        onChange={(e) => setDevTestCount(Number(e.target.value))}
                                        disabled={uploading}
                                        style={{
                                            padding: '0.4rem 0.6rem',
                                            borderRadius: '6px',
                                            border: '1px solid #fcd34d',
                                            background: '#fff',
                                            fontSize: '0.8rem',
                                            color: '#78350f',
                                            fontWeight: 600,
                                            cursor: 'pointer'
                                        }}
                                    >
                                        <option value={5}>5 photos</option>
                                        <option value={20}>20 photos</option>
                                        <option value={100}>100 photos</option>
                                        <option value={1000}>1,000 photos</option>
                                        <option value={5000}>5,000 photos</option>
                                        <option value={20000}>20,000 photos</option>
                                    </select>
                                </div>

                                {/* Upload mode toggle */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                    <label style={{ fontSize: '0.68rem', fontWeight: 700, color: '#92400e', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                                        Upload Mode
                                    </label>
                                    <label style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.5rem',
                                        padding: '0.4rem 0.6rem',
                                        borderRadius: '6px',
                                        border: `1px solid ${devTestRealMode ? '#ef4444' : '#fcd34d'}`,
                                        background: devTestRealMode ? '#fef2f2' : '#fff',
                                        cursor: uploading ? 'not-allowed' : 'pointer',
                                        userSelect: 'none'
                                    }}>
                                        <input
                                            type="checkbox"
                                            checked={devTestRealMode}
                                            onChange={(e) => setDevTestRealMode(e.target.checked)}
                                            disabled={uploading}
                                            style={{ accentColor: '#ef4444' }}
                                        />
                                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: devTestRealMode ? '#dc2626' : '#78350f' }}>
                                            {devTestRealMode ? '🔴 Real Upload' : '🟡 Simulated'}
                                        </span>
                                    </label>
                                </div>
                            </div>

                            {/* Mode description */}
                            <p style={{ margin: 0, fontSize: '0.72rem', color: devTestRealMode ? '#991b1b' : '#92400e', textAlign: 'center', lineHeight: 1.5, padding: '0.35rem 0.5rem', background: devTestRealMode ? '#fee2e2' : '#fef3c7', borderRadius: '6px' }}>
                                {devTestRealMode ? (
                                    <><strong>⚠️ Real Mode:</strong> Colorful placeholder images will be <strong>watermarked, uploaded to Supabase Storage</strong> and saved to the database. They will appear in the gallery &amp; public album page.</>
                                ) : (
                                    <><strong>Simulated Mode:</strong> {devTestCount.toLocaleString()} in-memory images run through the queue. <strong style={{ color: '#b45309' }}>Nothing is written to Supabase.</strong></>
                                )}
                            </p>

                            <Button
                                variant={devTestRealMode ? 'danger' : 'outline'}
                                type="button"
                                onClick={handleDevTestUpload}
                                style={{
                                    fontSize: '0.8rem',
                                    padding: '0.55rem 1.25rem',
                                    borderColor: devTestRealMode ? '#ef4444' : '#f59e0b',
                                    color: devTestRealMode ? '#fff' : '#b45309',
                                    fontWeight: 700
                                }}
                                disabled={uploading}
                            >
                                {devTestRealMode ? `🚀 Upload ${devTestCount.toLocaleString()} Real Photos` : `▶ Simulate ${devTestCount.toLocaleString()} Photo Upload`}
                            </Button>
                        </div>
                    )}
                </div>
            )}

            {/* Offline Alert Banner */}
            {isOffline && (
                <div className="offline-banner">
                    <span className="warning-icon">⚠️</span>
                    <span>You are currently offline. Upload will pause until connection is restored.</span>
                </div>
            )}

            {/* Upload Queue Progress Panel */}
            {uploading && (
                <div className="progress-dashboard">
                    <div className="dashboard-header">
                        <h3>Uploading {progress.current} of {progress.total} photos</h3>
                        {isPaused && <span className="paused-badge">Paused (Reconnecting...)</span>}
                    </div>

                    <div className="progress-bar-bg">
                        <div
                            className={`progress-bar-fill ${isPaused ? 'paused' : ''}`}
                            style={{ width: `${progress.percent}%` }}
                        ></div>
                    </div>

                    <div className="stats-grid">
                        <div className="stat-card success">
                            <span className="stat-value">{progress.success}</span>
                            <span className="stat-label">Uploaded</span>
                        </div>
                        <div className="stat-card skipped">
                            <span className="stat-value">{progress.skipped}</span>
                            <span className="stat-label">Skipped (Dupes)</span>
                        </div>
                        <div className="stat-card failed">
                            <span className="stat-value">{progress.failed}</span>
                            <span className="stat-label">Failed</span>
                        </div>
                        <div className="stat-card speed">
                            <span className="stat-value">{progress.speed}</span>
                            <span className="stat-label">Photos/Min</span>
                        </div>
                        <div className="stat-card eta">
                            <span className="stat-value">{progress.eta || '--'}</span>
                            <span className="stat-label">Remaining</span>
                        </div>
                    </div>
                </div>
            )}

            {/* Upload Summary Panel */}
            {uploadSummary && (
                <div className="summary-dashboard" style={{ marginTop: '1.5rem' }}>

                    {/* Header accent bar */}
                    <div style={{
                        height: '3px',
                        background: 'linear-gradient(90deg, #0A162B 0%, #F5A623 60%, #10B981 100%)',
                        margin: '-2rem -2rem 1.5rem -2rem',
                        borderRadius: 'var(--radius-md) var(--radius-md) 0 0'
                    }} />

                    {/* Title row */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.5rem' }}>
                        <div style={{
                            background: '#10B981',
                            color: 'white',
                            width: '32px',
                            height: '32px',
                            borderRadius: '4px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '1rem',
                            flexShrink: 0
                        }}>✓</div>
                        <div>
                            <h3 style={{
                                margin: 0,
                                fontSize: '0.95rem',
                                fontFamily: 'var(--font-family-heading)',
                                fontWeight: 800,
                                textTransform: 'uppercase',
                                letterSpacing: '0.05em',
                                color: 'var(--text-primary)',
                                lineHeight: 1.2
                            }}>Upload Complete</h3>
                            <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-tertiary)', fontFamily: 'var(--font-family)' }}>
                                {uploadSummary.total} photo{uploadSummary.total !== 1 ? 's' : ''} processed
                            </p>
                        </div>
                    </div>

                    {/* Metric Cards Grid */}
                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(4, 1fr)',
                        gap: '0.6rem',
                        marginBottom: '1.5rem'
                    }}>
                        {/* Total */}
                        <div style={{
                            background: '#0A162B',
                            border: '2px solid #0A162B',
                            borderRadius: '4px',
                            padding: '0.85rem 0.5rem',
                            textAlign: 'center',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.2rem'
                        }}>
                            <span style={{
                                fontSize: '1.5rem',
                                fontWeight: 800,
                                fontFamily: 'var(--font-family-heading)',
                                color: '#F5A623',
                                lineHeight: 1
                            }}>{uploadSummary.total}</span>
                            <span style={{
                                fontSize: '0.6rem',
                                fontWeight: 700,
                                fontFamily: 'var(--font-family-heading)',
                                textTransform: 'uppercase',
                                letterSpacing: '0.08em',
                                color: 'rgba(255,255,255,0.65)'
                            }}>Total</span>
                        </div>

                        {/* Uploaded */}
                        <div style={{
                            background: '#ecfdf5',
                            border: '2px solid #10B981',
                            borderRadius: '4px',
                            padding: '0.85rem 0.5rem',
                            textAlign: 'center',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.2rem'
                        }}>
                            <span style={{
                                fontSize: '1.5rem',
                                fontWeight: 800,
                                fontFamily: 'var(--font-family-heading)',
                                color: '#059669',
                                lineHeight: 1
                            }}>{uploadSummary.success}</span>
                            <span style={{
                                fontSize: '0.6rem',
                                fontWeight: 700,
                                fontFamily: 'var(--font-family-heading)',
                                textTransform: 'uppercase',
                                letterSpacing: '0.08em',
                                color: '#065f46'
                            }}>Uploaded</span>
                        </div>

                        {/* Skipped */}
                        <div style={{
                            background: '#F8F9FA',
                            border: '2px solid #D1D5DB',
                            borderRadius: '4px',
                            padding: '0.85rem 0.5rem',
                            textAlign: 'center',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.2rem'
                        }}>
                            <span style={{
                                fontSize: '1.5rem',
                                fontWeight: 800,
                                fontFamily: 'var(--font-family-heading)',
                                color: '#6B7280',
                                lineHeight: 1
                            }}>{uploadSummary.skipped}</span>
                            <span style={{
                                fontSize: '0.6rem',
                                fontWeight: 700,
                                fontFamily: 'var(--font-family-heading)',
                                textTransform: 'uppercase',
                                letterSpacing: '0.08em',
                                color: '#9CA3AF'
                            }}>Skipped</span>
                        </div>

                        {/* Failed */}
                        <div style={{
                            background: uploadSummary.failed > 0 ? '#fef2f2' : '#F8F9FA',
                            border: `2px solid ${uploadSummary.failed > 0 ? '#EF4444' : '#D1D5DB'}`,
                            borderRadius: '4px',
                            padding: '0.85rem 0.5rem',
                            textAlign: 'center',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.2rem'
                        }}>
                            <span style={{
                                fontSize: '1.5rem',
                                fontWeight: 800,
                                fontFamily: 'var(--font-family-heading)',
                                color: uploadSummary.failed > 0 ? '#DC2626' : '#6B7280',
                                lineHeight: 1
                            }}>{uploadSummary.failed}</span>
                            <span style={{
                                fontSize: '0.6rem',
                                fontWeight: 700,
                                fontFamily: 'var(--font-family-heading)',
                                textTransform: 'uppercase',
                                letterSpacing: '0.08em',
                                color: uploadSummary.failed > 0 ? '#991b1b' : '#9CA3AF'
                            }}>Failed</span>
                        </div>
                    </div>

                    {/* Action Buttons */}
                    {uploadSummary.failed > 0 ? (
                        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                            <Button variant="orange" onClick={handleRetry} style={{
                                height: '38px',
                                padding: '0 1.25rem',
                                fontSize: '0.78rem',
                                letterSpacing: '0.05em',
                                fontFamily: 'var(--font-family-heading)',
                                textTransform: 'uppercase',
                                fontWeight: 800
                            }}>
                                ↩ Retry Failed ({uploadSummary.failed})
                            </Button>
                            <Button variant="secondary" onClick={() => setUploadSummary(null)} style={{
                                height: '38px',
                                padding: '0 1.25rem',
                                fontSize: '0.78rem',
                                letterSpacing: '0.05em',
                                fontFamily: 'var(--font-family-heading)',
                                textTransform: 'uppercase',
                                fontWeight: 800
                            }}>
                                Close
                            </Button>
                        </div>
                    ) : (
                        <Button variant="orange" onClick={() => setUploadSummary(null)} style={{
                            height: '38px',
                            padding: '0 1.5rem',
                            fontSize: '0.78rem',
                            letterSpacing: '0.05em',
                            fontFamily: 'var(--font-family-heading)',
                            textTransform: 'uppercase',
                            fontWeight: 800,
                            backgroundColor: '#F5A623',
                            color: '#0A162B',
                            border: 'none'
                        }}>
                            + Upload More Photos
                        </Button>
                    )}
                </div>
            )}

            {/* Error Log Panel */}
            {failedFiles.length > 0 && (
                <div className="error-log-panel">
                    <h4>⚠️ Failed Files ({failedFiles.length})</h4>
                    <div className="error-list">
                        {failedFiles.map((file, index) => (
                            <div key={index} className="error-item">
                                <span className="error-filename">{file.name}</span>
                                <span className="error-message">{file.error}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Uploaded Photos Preview List (Only for small batches) */}
            {!uploading && uploadedPhotos.length > 0 && (
                <div className="uploaded-preview-grid">
                    {uploadedPhotos.map((photo, index) => (
                        <div key={index} className="uploaded-item">
                            <img src={photo.url} alt={photo.name} />
                        </div>
                    ))}
                </div>
            )}

            <style>{`
                .upload-container {
                    border: 2px dashed var(--border-subtle);
                    padding: 2.5rem;
                    text-align: center;
                    border-radius: var(--radius-lg);
                    background: var(--bg-secondary);
                    max-width: 800px;
                    margin: 0 auto;
                }

                .offline-banner {
                    background: #fef2f2;
                    border: 1px solid #fecaca;
                    color: #991b1b;
                    padding: 0.75rem 1rem;
                    border-radius: 8px;
                    margin-bottom: 1.5rem;
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    font-size: 0.9rem;
                    text-align: left;
                }

                .progress-dashboard, .summary-dashboard {
                    background: var(--bg-tertiary);
                    border: 1px solid var(--border-subtle);
                    padding: 2rem;
                    border-radius: var(--radius-md);
                    text-align: left;
                    box-shadow: var(--shadow-sm);
                }

                .dashboard-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 1rem;
                }

                .dashboard-header h3, .summary-dashboard h3 {
                    margin: 0;
                    font-size: 1.2rem;
                    color: var(--text-primary);
                }

                .paused-badge {
                    background: #fef3c7;
                    border: 1px solid #fcd34d;
                    color: #d97706;
                    padding: 0.25rem 0.5rem;
                    font-size: 0.75rem;
                    font-weight: 600;
                    border-radius: 4px;
                    animation: pulse 1.5s infinite;
                }

                .active-file {
                    font-size: 0.85rem;
                    color: var(--text-secondary);
                    margin: 0.5rem 0 1.5rem 0;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }

                .active-file code {
                    background: var(--bg-secondary);
                    padding: 0.2rem 0.4rem;
                    border-radius: 4px;
                    color: var(--text-primary);
                }

                .progress-bar-bg {
                    width: 100%;
                    height: 10px;
                    background: var(--bg-secondary);
                    border-radius: 6px;
                    overflow: hidden;
                    margin-bottom: 2rem;
                }

                .progress-bar-fill {
                    height: 100%;
                    background: var(--primary-blue);
                    transition: width 0.3s ease;
                }

                .progress-bar-fill.paused {
                    background: #f59e0b;
                }

                .stats-grid {
                    display: grid;
                    grid-template-columns: repeat(5, 1fr);
                    gap: 1rem;
                }

                .stat-card {
                    padding: 0.75rem;
                    border-radius: 8px;
                    text-align: center;
                    background: var(--bg-secondary);
                    border: 1px solid var(--border-subtle);
                    display: flex;
                    flex-direction: column;
                    gap: 0.25rem;
                }

                .stat-value {
                    font-size: 1.25rem;
                    font-weight: 700;
                    font-family: monospace;
                    color: var(--text-primary);
                }

                .stat-label {
                    font-size: 0.75rem;
                    color: var(--text-secondary);
                    text-transform: uppercase;
                    letter-spacing: 0.05em;
                }

                .stat-card.success .stat-value { color: #10b981; }
                .stat-card.failed .stat-value { color: #ef4444; }
                .stat-card.skipped .stat-value { color: #6b7280; }

                .summary-stats {
                    margin: 1.5rem 0;
                    display: flex;
                    flex-direction: column;
                    gap: 0.5rem;
                }

                .summary-stats p {
                    margin: 0;
                    font-size: 0.95rem;
                    color: var(--text-secondary);
                }

                .text-success { color: #10b981 !important; }
                .text-danger { color: #ef4444 !important; }
                .text-muted { color: #6b7280 !important; }

                .retry-action, .done-action {
                    margin-top: 1.5rem;
                }

                .error-log-panel {
                    margin-top: 1.5rem;
                    background: #fff5f5;
                    border: 1px solid #fee2e2;
                    padding: 1.25rem;
                    border-radius: var(--radius-md);
                    text-align: left;
                }

                .error-log-panel h4 {
                    margin: 0 0 0.75rem 0;
                    font-size: 0.95rem;
                    color: #b91c1c;
                }

                .error-list {
                    max-height: 150px;
                    overflow-y: auto;
                    display: flex;
                    flex-direction: column;
                    gap: 0.5rem;
                }

                .error-item {
                    display: flex;
                    justify-content: space-between;
                    font-size: 0.8rem;
                    border-bottom: 1px solid #fee2e2;
                    padding-bottom: 0.25rem;
                }

                .error-filename {
                    font-weight: 600;
                    color: #374151;
                }

                .error-message {
                    color: #b91c1c;
                }

                .uploaded-preview-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
                    gap: 1rem;
                    margin-top: 2rem;
                }

                .uploaded-item {
                    border-radius: 8px;
                    overflow: hidden;
                    background: var(--bg-tertiary);
                    box-shadow: var(--shadow-sm);
                }

                .uploaded-item img {
                    width: 100%;
                    height: auto;
                    display: block;
                }

                @keyframes pulse {
                    0%, 100% { opacity: 1; }
                    50% { opacity: 0.5; }
                }

                @media (max-width: 600px) {
                    .stats-grid {
                        grid-template-columns: repeat(3, 1fr);
                    }
                }
            `}</style>
        </div>
    );
};

export default PhotoUpload;
